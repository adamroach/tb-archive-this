/* Experiment: extendedCommands. Keyboard shortcuts for Thunderbird views with a wider key space than the commands
 * API (no modifier, Shift only, up to four modifiers, punctuation), scoped to tab types.
 * Spec: .context/experiment-extended-shortcuts.md.
 *
 * Shortcuts are XUL <key> elements in an extension keyset appended after Thunderbird's own keysets, using the
 * default keypress phase so built-in shortcuts keep precedence. Editors consume printable keys before <key>
 * handlers run, so bare keys never fire while typing. Keys outside their contexts are disabled (and disabled keys
 * don't swallow the event). Registrations live as long as the extension runs; the add-on re-registers on startup. */

"use strict";

// Experiment parent scripts share one global: keep everything but the API class in this closure.
var extendedCommands = (() => {

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
var { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");
var { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

const WINDOW_URLS = [
  "chrome://messenger/content/messenger.xhtml",
  "chrome://messenger/content/messageWindow.xhtml",
  "chrome://messenger/content/messengercompose/messengercompose.xhtml",
];

const TAB_MODE_TYPES = {
  mail3PaneTab: "mail",
  mailMessageTab: "messageDisplay",
  addressBookTab: "addressBook",
  calendar: "calendar",
  calendarEvent: "calendar",
  tasks: "tasks",
  calendarTask: "tasks",
  chat: "chat",
};

/** Tab type (tabs.Tab.type vocabulary) of the active tab in a window. */
function activeTabType(win) {
  switch (win.document.documentElement.getAttribute("windowtype")) {
    case "mail:messageWindow":
      return "messageDisplay";
    case "msgcompose":
      return "messageCompose";
    case "mail:3pane": {
      const mode = win.document.getElementById("tabmail")?.currentTabInfo?.mode?.name;
      return TAB_MODE_TYPES[mode] ?? "content";
    }
    default:
      return null;
  }
}

function isEditable(element) {
  if (!element) {
    return false;
  }
  if (element.isContentEditable) {
    return true;
  }
  const name = element.localName;
  return name == "textarea" || (name == "input" && !["checkbox", "radio", "button", "submit"].includes(element.type));
}

return class extends ExtensionCommon.ExtensionAPIPersistent {
  /** name → {name, description, shortcut, contexts} */
  commands = new Map();
  emitter = new ExtensionCommon.EventEmitter();
  windows = new Set();

  get keys() {
    if (!this._keys) {
      const scope = { Services };
      Services.scriptloader.loadSubScript(this.extension.rootURI.resolve("experiments/shared/shortcut-keys.js"), scope);
      this._keys = scope.ShortcutKeys;
    }
    return this._keys;
  }

  get keysetId() {
    // The "ext-keyset-id" prefix makes ShortcutUtils.isSystem() treat these as extension keys.
    return `ext-keyset-id-${this.extension.uuid}-xc`;
  }

  onStartup() {
    ExtensionSupport.registerWindowListener(this.listenerId, {
      chromeURLs: WINDOW_URLS,
      onLoadWindow: win => this.attach(win),
      onUnloadWindow: win => this.windows.delete(win),
    });
  }

  onShutdown(isAppShutdown) {
    ExtensionSupport.unregisterWindowListener(this.listenerId);
    if (isAppShutdown) {
      return;
    }
    for (const win of this.windows) {
      win.document.getElementById(this.keysetId)?.remove();
      this.detachTabListener(win);
    }
    this.windows.clear();
  }

  get listenerId() {
    return `ext-extendedCommands-${this.extension.id}`;
  }

  attach(win) {
    this.windows.add(win);
    const tabmail = win.document.getElementById("tabmail");
    if (tabmail && !win[this.listenerId]) {
      const onTabSelect = () => this.updateDisabled(win);
      win[this.listenerId] = onTabSelect;
      tabmail.tabContainer.addEventListener("TabSelect", onTabSelect);
    }
    this.buildKeyset(win);
  }

  detachTabListener(win) {
    const listener = win[this.listenerId];
    if (listener) {
      win.document.getElementById("tabmail")?.tabContainer.removeEventListener("TabSelect", listener);
      delete win[this.listenerId];
    }
  }

  rebuildAll() {
    for (const win of this.windows) {
      this.buildKeyset(win);
    }
  }

  buildKeyset(win) {
    const doc = win.document;
    doc.getElementById(this.keysetId)?.remove();
    const keyset = doc.createXULElement("keyset");
    keyset.id = this.keysetId;
    const builtIn = this.builtInShortcuts(doc);
    for (const command of this.commands.values()) {
      if (!command.shortcut || builtIn.has(command.shortcut)) {
        // Built-in shortcuts always win (spec); a keydown key would otherwise preempt a keypress built-in.
        continue;
      }
      for (const attrs of this.keys.toXul(this.keys.parse(command.shortcut))) {
        const key = doc.createXULElement("key");
        key.setAttribute("modifiers", attrs.modifiers);
        if (attrs.key) {
          key.setAttribute("key", attrs.key);
        } else {
          key.setAttribute("keycode", attrs.keycode);
        }
        if (attrs.event) {
          key.setAttribute("event", attrs.event);
        }
        key.setAttribute("reserved", "false");
        key.setAttribute("oncommand", "//");
        key.dataset.command = command.name;
        key.dataset.contexts = command.contexts.join(" ");
        key.addEventListener("command", () => this.onKey(win, command.name));
        keyset.appendChild(key);
      }
    }
    doc.documentElement.appendChild(keyset);
    this.updateDisabled(win);
  }

  /** Canonical shortcuts of Thunderbird's own enabled <key> elements in a document. */
  builtInShortcuts(doc) {
    const result = new Set();
    for (const key of doc.querySelectorAll("keyset > key")) {
      if (key.parentElement.id.startsWith("ext-keyset-id") || key.hasAttribute("disabled")) {
        continue;
      }
      const parsed = this.keys.fromXul({
        modifiers: key.getAttribute("modifiers") ?? "",
        key: key.getAttribute("key") ?? "",
        keycode: key.getAttribute("keycode") ?? "",
      });
      if (parsed) {
        result.add(parsed.shortcut);
        if (parsed.anyShift) {
          result.add(this.keys.format({ ...this.keys.parse(parsed.shortcut), modifiers: new Set([...this.keys.parse(parsed.shortcut).modifiers, "Shift"]) }));
        }
      }
    }
    return result;
  }

  updateDisabled(win) {
    const type = activeTabType(win);
    for (const key of win.document.getElementById(this.keysetId)?.children ?? []) {
      key.toggleAttribute("disabled", !key.dataset.contexts.split(" ").includes(type));
    }
  }

  onKey(win, name) {
    // Defensive: editors normally consume printable keys before <key> handlers run.
    const focused = Services.focus.focusedElement;
    if (isEditable(focused) && this.keys.isBareOrShiftOnly(this.keys.parse(this.commands.get(name)?.shortcut ?? "A"))) {
      return;
    }
    const command = this.commands.get(name);
    if (!command || !command.contexts.includes(activeTabType(win))) {
      return;
    }
    this.emitter.emit("command", name);
  }

  validate(definitions) {
    const merged = new Map(this.commands);
    for (const def of definitions) {
      merged.set(def.name, def);
    }
    const seen = new Map(); // canonical shortcut → [{name, contexts}]
    for (const def of merged.values()) {
      if (!def.shortcut) {
        continue;
      }
      let canonical;
      try {
        this.keys.validate(def.shortcut, def.contexts);
        canonical = this.keys.canonical(def.shortcut);
      } catch (e) {
        throw new ExtensionError(e.message);
      }
      for (const other of seen.get(canonical) ?? []) {
        if (other.contexts.some(c => def.contexts.includes(c))) {
          throw new ExtensionError(`"${def.shortcut}" is used by both "${other.name}" and "${def.name}"`);
        }
      }
      seen.set(canonical, [...(seen.get(canonical) ?? []), def]);
    }
  }

  PERSISTENT_EVENTS = {
    onCommand({ fire }) {
      const { extension } = this;
      const listener = async (event, name) => {
        if (fire.wakeup) {
          await fire.wakeup();
        }
        const { tabTracker } = ExtensionParent.apiManager.global;
        const nativeTab = tabTracker.activeTab;
        fire.async(name, nativeTab ? extension.tabManager.convert(nativeTab) : null);
      };
      this.emitter.on("command", listener);
      return {
        unregister: () => this.emitter.off("command", listener),
        convert(newFire) {
          fire = newFire;
        },
      };
    },
    onChanged({ fire }) {
      const listener = async (event, changeInfo) => {
        if (fire.wakeup) {
          await fire.wakeup();
        }
        fire.async(changeInfo);
      };
      this.emitter.on("changed", listener);
      return {
        unregister: () => this.emitter.off("changed", listener),
        convert(newFire) {
          fire = newFire;
        },
      };
    },
  };

  canonical(shortcut) {
    try {
      return shortcut ? this.keys.canonical(shortcut) : "";
    } catch (e) {
      throw new ExtensionError(e.message);
    }
  }

  getAPI(context) {
    const describe = c => ({ name: c.name, description: c.description, shortcut: c.shortcut, contexts: [...c.contexts] });
    return {
      extendedCommands: {
        register: async definitions => {
          const defs = definitions.map(d => ({
            name: d.name,
            description: d.description ?? undefined,
            shortcut: this.canonical(d.shortcut),
            contexts: [...d.contexts],
          }));
          this.validate(defs);
          for (const def of defs) {
            const old = this.commands.get(def.name);
            this.commands.set(def.name, def);
            if (old && old.shortcut != def.shortcut) {
              this.emitter.emit("changed", { name: def.name, oldShortcut: old.shortcut, newShortcut: def.shortcut });
            }
          }
          this.rebuildAll();
        },
        update: async detail => {
          const old = this.commands.get(detail.name);
          if (!old) {
            throw new ExtensionError(`Unknown command "${detail.name}"`);
          }
          const def = {
            ...old,
            ...(detail.description != null && { description: detail.description }),
            ...(detail.shortcut != null && { shortcut: this.canonical(detail.shortcut) }),
            ...(detail.contexts != null && { contexts: [...detail.contexts] }),
          };
          this.validate([def]);
          this.commands.set(def.name, def);
          this.rebuildAll();
          if (old.shortcut != def.shortcut) {
            this.emitter.emit("changed", { name: def.name, oldShortcut: old.shortcut, newShortcut: def.shortcut });
          }
        },
        unregister: async names => {
          for (const name of names ?? [...this.commands.keys()]) {
            this.commands.delete(name);
          }
          this.rebuildAll();
        },
        getAll: async () => [...this.commands.values()].map(describe),
        onCommand: new ExtensionCommon.EventManager({
          context,
          module: "extendedCommands",
          event: "onCommand",
          inputHandling: true,
          extensionApi: this,
        }).api(),
        onChanged: new ExtensionCommon.EventManager({
          context,
          module: "extendedCommands",
          event: "onChanged",
          extensionApi: this,
        }).api(),
      },
    };
  }
};
})();
