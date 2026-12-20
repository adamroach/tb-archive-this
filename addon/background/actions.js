// What bindings and menu items do: run filters, move/copy to a folder, open the folder picker, go to a folder,
// create a filter from a message.

import { log } from "./log.js";
import { suggestFilter } from "./rule-suggest.js";

const t = (key, subs) => browser.i18n.getMessage(key, subs);

async function listAll(list) {
  const messages = [...list.messages];
  while (list.id) {
    list = await browser.messages.continueList(list.id);
    messages.push(...list.messages);
  }
  return messages;
}

const FIELD_LABELS = { from: "From", to: "To", cc: "Cc", subject: "Subject" };

/** Text for the user about a messageFilters.apply() result with an error. */
function describeFailure({ error, failedFilter }) {
  const reasons = { missingFolder: t("invalidFolder"), fetchBody: t("fetchBodyUnsupported") };
  const reason = reasons[error] ?? error;
  return failedFilter ? t("filterFailed", [failedFilter, reason]) : reason;
}

export class Actions {
  /** @param {{folders: import("./folders.js").FolderIndex, history: () => Promise<import("../shared/history.js").FolderHistory>, saveHistory: () => Promise<void>}} deps */
  constructor({ folders, history, saveHistory }) {
    this.folders = folders;
    this.history = history;
    this.saveHistory = saveHistory;
  }

  /**
   * Selected messages of a mail tab, or the displayed message(s) of a message tab/window. Messages opened from a file
   * are left out: they have no folder to move from and no account whose filters could run.
   */
  async selection(tab) {
    return (await this.#displayed(tab)).filter(m => m.folder);
  }

  async #displayed(tab) {
    try {
      if (tab?.type == "mail") {
        return await listAll(await browser.mailTabs.getSelectedMessages(tab.id));
      }
      if (tab?.type == "messageDisplay") {
        return await listAll(await browser.messageDisplay.getDisplayedMessages(tab.id));
      }
    } catch (e) {
      log.warn("selection failed", e);
    }
    return [];
  }

  /** @param {boolean} suggest - offer a new filter when a single message matches nothing (keyboard path, as in 1.x) */
  async runFilters(tab, messages = null, { suggest = false } = {}) {
    messages ??= await this.selection(tab);
    if (!messages.length) {
      return;
    }
    const results = await browser.messageFilters.apply(
      messages.map(m => m.id),
      { trigger: "manual" }
    );
    log.debug("run filters", results);
    const unmatched = results.filter(r => !r.matched.length && !r.error).map(r => r.messageId);
    if (suggest && messages.length == 1 && unmatched.length == 1) {
      await this.suggestFilter(messages[0]);
      return;
    }
    if (tab?.type == "mail" && unmatched.length && unmatched.length < messages.length) {
      // Leave the messages that stayed behind selected, as 1.x did.
      await browser.mailTabs.setSelectedMessages(tab.id, unmatched).catch(e => log.debug("reselect", e));
    }
    const failures = new Set(results.filter(r => r.error).map(describeFailure));
    if (failures.size) {
      throw new Error([...failures].join("\n"));
    }
  }

  /** Opens Thunderbird's Filter Editor prefilled from the message (list header or sender, guessed folder). */
  async suggestFilter(message) {
    const headers = await browser.messages.getHeaders(message.id, { decodeHeaders: true });
    const prefill = suggestFilter({
      headers: headers ?? {},
      author: message.author,
      accountId: message.folder.accountId,
      folders: await this.folders.list(),
      nameFor: (field, value, folderName) =>
        t("filterNameContains", [FIELD_LABELS[field] ?? field, value, folderName ?? "…"]),
    });
    log.debug("suggest", prefill);
    return browser.messageFilters.openEditor(message.folder.accountId, prefill);
  }

  async createFilterFromMessage(tab, messages = null) {
    messages ??= await this.selection(tab);
    if (messages.length) {
      await this.suggestFilter(messages[0]);
    }
  }

  /** Destination folder id for a binding target, for a message in the given account. */
  async destination(target, accountId) {
    if (target?.special) {
      return this.folders.special(accountId, target.special);
    }
    return (await this.folders.resolve(target?.folder))?.id ?? null;
  }

  /** Moves (or copies) the messages, grouped by destination. Messages already there are left alone. */
  async transfer(tab, target, { copy = false, messages = null } = {}) {
    messages ??= await this.selection(tab);
    const groups = new Map();
    let missing = false;
    for (const m of messages) {
      const dest = await this.destination(target, m.folder.accountId);
      if (!dest) {
        missing = true;
        continue;
      }
      if (dest == m.folder.id && !copy) {
        continue;
      }
      if (!groups.has(dest)) {
        groups.set(dest, []);
      }
      groups.get(dest).push(m.id);
    }
    for (const [dest, ids] of groups) {
      log.debug(copy ? "copy" : "move", ids, "→", dest);
      await (copy ? browser.messages.copy : browser.messages.move)(ids, dest, { isUserAction: true });
    }
    if (missing) {
      throw new Error(`${t("invalidFolder")}: ${target?.special ?? target?.folder?.path ?? ""}`);
    }
  }

  async goTo(tab, folderId) {
    let mailTab = tab?.type == "mail" ? tab : null;
    if (!mailTab) {
      const tabs = await browser.mailTabs.query(tab?.windowId ? { windowId: tab.windowId } : {});
      mailTab = tabs.find(t => t.active) ?? tabs[0] ?? (await browser.mailTabs.query({}))[0];
    }
    if (!mailTab) {
      return;
    }
    await browser.mailTabs.update(mailTab.id, { displayedFolderId: folderId });
    await browser.tabs.update(mailTab.id, { active: true });
    await browser.windows.update(mailTab.windowId, { focused: true });
  }

  // --- Folder picker -------------------------------------------------------------------------------------------

  async openPicker(tab, mode) {
    const messages = mode == "go" ? [] : await this.selection(tab);
    if (mode != "go" && !messages.length) {
      return;
    }
    // Sessions live in storage.session: the background may be suspended while the picker is open.
    const token = crypto.randomUUID();
    await browser.storage.session.set({ [`picker:${token}`]: { mode, tab, messages } });
    await browser.windows.create({
      type: "popup",
      url: `/ui/picker/picker.html?token=${token}`,
      width: 560,
      height: 520,
      allowScriptsToClose: true,
    });
  }

  /** Data the picker page needs to render. */
  async pickerContext(token) {
    const session = await this.#session(token);
    if (!session) {
      return null;
    }
    const { mode, tab, messages } = session;
    this.folders.invalidate(); // Thunderbird sends no event for new search folders
    const folders = mode == "go" ? await this.folders.listForGo() : await this.folders.list();
    const accounts = await this.folders.accounts();
    const one = (values, fallback = "") =>
      new Set(values).size > 1 ? t("several") : values[0] ?? fallback;
    let currentAccountId = messages[0]?.folder.accountId ?? null;
    if (!currentAccountId && tab?.type == "mail") {
      currentAccountId = (await browser.mailTabs.get(tab.id).catch(() => null))?.displayedFolder?.accountId ?? null;
    }
    return {
      mode,
      folders,
      tree: await this.folders.tree(),
      history: (await this.history()).toJSON(),
      currentAccountId,
      summary: messages.length
        ? {
            subject: one(messages.map(m => m.subject)),
            from: one(messages.map(m => m.author)),
            to: one(messages.map(m => m.recipients.join(", "))),
            account: one(messages.map(m => accounts.find(a => a.id == m.folder.accountId)?.name ?? "")),
          }
        : null,
    };
  }

  async pickerChoose(token, folderId, query) {
    const session = await this.#session(token);
    await this.pickerClosed(token);
    if (!session || !folderId) {
      return;
    }
    if (query) {
      (await this.history()).record(query, folderId);
      await this.saveHistory();
    }
    const { mode, tab, messages } = session;
    if (mode == "go") {
      await this.goTo(tab, folderId);
    } else {
      const folder = await this.folders.byId(folderId);
      await this.transfer(tab, { folder }, { copy: mode == "copy", messages });
    }
  }

  async #session(token) {
    const key = `picker:${token}`;
    return (await browser.storage.session.get(key))[key] ?? null;
  }

  pickerClosed(token) {
    return browser.storage.session.remove(`picker:${token}`);
  }
}
