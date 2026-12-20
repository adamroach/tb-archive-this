// Background entry point. Listeners are registered synchronously at top level so a suspended background is
// woken for them; the services are created lazily on first use.

import { Settings } from "./settings.js";
import { FolderIndex } from "./folders.js";
import { Actions } from "./actions.js";
import { registerShortcuts } from "./bindings.js";
import { Menus } from "./menus.js";
import { migrate } from "./migration.js";
import { log } from "./log.js";
import { FolderHistory, isInFolder } from "../shared/history.js";

const t = (key, subs) => browser.i18n.getMessage(key, subs);

/** Returns a function that runs async tasks one after another, in the order they were passed. */
function serialQueue() {
  let last = Promise.resolve();
  return task => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}

class App {
  settings = new Settings();
  folders = new FolderIndex();
  menus = new Menus();
  #history = null;
  actions = new Actions({
    folders: this.folders,
    history: () => this.history(),
    saveHistory: () => this.saveHistory(),
  });

  static async create() {
    const app = new App();
    await app.settings.load();
    log.enabled = app.settings.data.debug;
    app.isMac = (await browser.runtime.getPlatformInfo()).os == "mac";
    return app;
  }

  /** The one FolderHistory everybody shares. Only the background changes it. */
  history() {
    this.#history ??= browser.storage.local.get("history").then(({ history }) => new FolderHistory(history));
    return this.#history;
  }

  async saveHistory() {
    await browser.storage.local.set({ history: (await this.history()).toJSON() });
  }

  async replaceHistory(history) {
    this.#history = Promise.resolve(history);
    await this.saveHistory();
  }

  /** Migrates once, then registers shortcuts and menus. Harmless to repeat. */
  async setup() {
    try {
      await migrate(this.settings, h => this.replaceHistory(h), { isMac: this.isMac });
    } catch (e) {
      log.error("migration failed", e);
    }
    await this.refresh();
  }

  async folderLabel(binding) {
    if (binding.target?.special) {
      return t("specialFolderTarget", [await this.folders.specialName(binding.target.special)]);
    }
    const folder = await this.folders.resolve(binding.target?.folder);
    return folder ? folder.name : t("invalidFolder");
  }

  async describe(binding) {
    switch (binding.action) {
      case "runFilters":
        return t("runFilters");
      case "moveTo":
        return t("moveToNamed", [await this.folderLabel(binding)]);
      case "picker":
        return t({ move: "actionMoveMessage", copy: "actionCopyMessage", go: "actionGoToFolder" }[binding.mode]);
    }
    return binding.action;
  }

  #refreshQueue = serialQueue();

  /** Serialized: storage changes and setup may ask for it concurrently. */
  refresh() {
    return this.#refreshQueue(() => this.#refresh());
  }

  async #refresh() {
    const bindings = this.settings.data.bindings;
    const descriptions = new Map();
    for (const b of bindings) {
      descriptions.set(b.id, await this.describe(b));
    }
    await registerShortcuts(bindings, { isMac: this.isMac });
    await this.menus.build(bindings, async b => descriptions.get(b.id));
  }

  async run(binding, tab, messages = null, { fromKeyboard = false } = {}) {
    log.debug("run", binding, tab?.id);
    switch (binding.action) {
      case "runFilters":
        return this.actions.runFilters(tab, messages, { suggest: fromKeyboard });
      case "moveTo":
        return this.actions.transfer(tab, binding.target, { messages });
      case "picker":
        return this.actions.openPicker(tab, binding.mode);
    }
  }

  async onCommand(name, tab) {
    const binding = this.settings.data.bindings.find(b => b.id == name);
    if (binding) {
      await this.run(binding, tab, null, { fromKeyboard: true });
    }
  }

  async onMenu(info, tab) {
    const id = String(info.menuItemId);
    let messages = null;
    if (info.selectedMessages) {
      messages = [...info.selectedMessages.messages];
      for (let list = info.selectedMessages; list.id; ) {
        list = await browser.messages.continueList(list.id);
        messages.push(...list.messages);
      }
    }
    if (id == "runFilters") {
      return this.actions.runFilters(tab, messages);
    }
    if (id == "createFilter") {
      return this.actions.createFilterFromMessage(tab, messages);
    }
    if (id == "options") {
      return browser.runtime.openOptionsPage();
    }
    if (id.startsWith("picker:")) {
      return this.actions.openPicker(tab, id.slice(7));
    }
    if (id.startsWith("bind:")) {
      const binding = this.settings.data.bindings.find(b => b.id == id.slice(5));
      return binding && this.run(binding, tab, messages);
    }
  }

  async onMessage(msg) {
    switch (msg?.type) {
      case "picker:context":
        return this.actions.pickerContext(msg.token);
      case "picker:choose":
        return this.actions.pickerChoose(msg.token, msg.folderId, msg.query);
      case "picker:closed":
        return this.actions.pickerClosed(msg.token);
      case "describe":
        return this.describe(msg.binding);
    }
  }

  async onStorageChanged(changes) {
    const keys = this.settings.applyChanges(changes);
    if (keys.includes("debug")) {
      log.enabled = this.settings.data.debug;
    }
    if (keys.includes("bindings")) {
      await this.refresh();
    }
  }

  /** Folder events come in bursts. Each handler reads, changes and writes settings, so they must not overlap. */
  #folderQueue = serialQueue();

  onFolderReplaced(oldFolder, newFolder) {
    return this.#folderQueue(async () => {
      // Deleting a folder moves it to the trash. Following it there would file mail into the trash.
      const ancestors = await browser.folders.getParentFolders(newFolder.id);
      return ancestors.some(f => f.specialUse.includes("trash"))
        ? this.#removeFolder(oldFolder)
        : this.#replaceFolder(oldFolder, newFolder);
    });
  }

  onFolderDeleted(folder) {
    return this.#folderQueue(() => this.#removeFolder(folder));
  }

  /** A folder moved or was renamed: follow it and its subfolders, which get no events, in bindings and history. */
  async #replaceFolder(oldFolder, newFolder) {
    this.folders.invalidate();
    let changed = false;
    const bindings = this.settings.data.bindings.map(b => {
      const folder = b.target?.folder;
      if (!folder || !isInFolder(folder.id, oldFolder.id)) {
        return b;
      }
      changed = true;
      const moved = {
        id: newFolder.id + folder.id.slice(oldFolder.id.length),
        accountId: newFolder.accountId,
        path: newFolder.path + folder.path.slice(oldFolder.path.length),
      };
      return { ...b, target: { folder: moved } };
    });
    if (changed) {
      await this.settings.set({ bindings }); // storage.onChanged → refresh
    }
    (await this.history()).replaceFolder(oldFolder.id, newFolder.id);
    await this.saveHistory();
  }

  async #removeFolder(folder) {
    this.folders.invalidate();
    (await this.history()).removeFolder(folder.id);
    await this.saveHistory();
    await this.refresh(); // labels of bindings to the deleted folder
  }
}

let appPromise = null;
const getApp = () => (appPromise ??= App.create());

/** Wraps an event handler: passes it the App, and logs what goes wrong. */
const handle = fn => async (...args) => {
  try {
    return await fn(await getApp(), ...args);
  } catch (e) {
    log.error(e);
  }
};

/** Like handle(), for something the user asked for: also tells them that it failed. */
const handleAction = fn =>
  handle(async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      await notify(e.message);
      throw e;
    }
  });

function notify(message) {
  return browser.notifications.create({ type: "basic", title: "Archive This", message, iconUrl: "/icon.png" });
}

const onMessage = handleAction((app, msg) => app.onMessage(msg));

browser.extendedCommands.onCommand.addListener(handleAction((app, name, tab) => app.onCommand(name, tab)));
browser.menus.onClicked.addListener(handleAction((app, info, tab) => app.onMenu(info, tab)));
// Nothing to do here, but without a listener Thunderbird wouldn't start the background until the first other event.
browser.runtime.onStartup.addListener(() => {});
browser.runtime.onMessage.addListener((msg, sender) =>
  sender.id == browser.runtime.id && msg?.type ? onMessage(msg) : false
);
browser.storage.onChanged.addListener(
  handle((app, changes, area) => (area == "local" ? app.onStorageChanged(changes) : null))
);
browser.folders.onRenamed.addListener(handle((app, from, to) => app.onFolderReplaced(from, to)));
browser.folders.onMoved.addListener(handle((app, from, to) => app.onFolderReplaced(from, to)));
browser.folders.onDeleted.addListener(handle((app, folder) => app.onFolderDeleted(folder)));
browser.folders.onCreated.addListener(handle(app => app.folders.invalidate()));
browser.accounts.onCreated.addListener(handle(app => app.folders.invalidate()));
browser.accounts.onDeleted.addListener(handle(app => app.folders.invalidate()));
browser.accounts.onUpdated.addListener(handle(app => app.folders.invalidate()));

// On every background start, not from onInstalled/onStartup: neither fires when a disabled add-on is enabled again,
// and the Experiment forgets its shortcuts when the add-on is disabled.
handle(app => app.setup())();
