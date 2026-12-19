/* Experiment: appShortcuts. Read-only access to Thunderbird's own keyboard shortcuts, to detect conflicts before
 * assigning extension shortcuts. Spec: .context/experiment-builtin-shortcut-lookup.md.
 *
 * Sources: <key> elements of open windows (per window type; the last snapshot is cached for types with no open
 * window), Thunderbird's script-handled ShortcutsManager entries (Spaces, …), and a static list of toolkit and
 * tree-navigation keys. Matching compares canonical modifier sets, so "accel, shift" style attributes are found. */

"use strict";

// Experiment parent scripts share one global: keep everything but the API class in this closure.
var appShortcuts = (() => {

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
var { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

const WINDOW_TYPES = {
  normal: "mail:3pane",
  messageDisplay: "mail:messageWindow",
  messageCompose: "msgcompose",
};

/** Hard-coded toolkit and widget handling (ShortcutUtils.getSystemActionForEvent + list/tree navigation). */
const SYSTEM_SHORTCUTS = [
  "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+PageUp", "Ctrl+PageDown", "Ctrl+Shift+PageUp", "Ctrl+Shift+PageDown",
  ...(AppConstants.platform == "macosx"
    ? ["Ctrl+Alt+Left", "Ctrl+Alt+Right", "Ctrl+Shift+BracketLeft", "Ctrl+Shift+BracketRight"]
    : ["Ctrl+F4"]),
  "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown", "Space", "Enter",
  "Shift+Up", "Shift+Down", "Shift+Home", "Shift+End", "Shift+PageUp", "Shift+PageDown", "Shift+Space",
];

return class extends ExtensionCommon.ExtensionAPI {
  /** windowType → ShortcutInfo[] from the last open window of that type. */
  snapshots = new Map();

  get keys() {
    if (!this._keys) {
      const scope = { Services };
      Services.scriptloader.loadSubScript(this.extension.rootURI.resolve("experiments/shared/shortcut-keys.js"), scope);
      this._keys = scope.ShortcutKeys;
    }
    return this._keys;
  }

  async label(doc, keyEl) {
    const esc = doc.defaultView.CSS.escape;
    const command = keyEl.getAttribute("command");
    const candidates = [
      keyEl.id && doc.querySelector(`[key="${esc(keyEl.id)}"]`),
      command && doc.getElementById(command),
      command && doc.querySelector(`menuitem[command="${esc(command)}"], toolbarbutton[command="${esc(command)}"]`),
    ];
    for (const el of candidates) {
      if (!el) {
        continue;
      }
      const label = el.getAttribute("label");
      if (label) {
        return label;
      }
      const l10nId = el.getAttribute("data-l10n-id");
      if (l10nId && doc.l10n) {
        try {
          const [msg] = await doc.l10n.formatMessages([{ id: l10nId, args: JSON.parse(el.getAttribute("data-l10n-args") ?? "null") }]);
          const value = msg?.attributes?.find(a => a.name == "label")?.value ?? msg?.value;
          if (value) {
            return value;
          }
        } catch (e) {
          // fall through
        }
      }
    }
    return undefined;
  }

  async scanWindow(windowType, win, includeExtensions, extensionNames) {
    const doc = win.document;
    const result = [];
    for (const keyEl of doc.querySelectorAll("keyset key")) {
      const keysetId = keyEl.closest("keyset")?.id ?? "";
      const fromExtension = keysetId.startsWith("ext-keyset-id");
      if (fromExtension && (!includeExtensions || keysetId.includes(this.extension.uuid))) {
        continue;
      }
      const parsed = this.keys.fromXul({
        modifiers: keyEl.getAttribute("modifiers") ?? "",
        key: keyEl.getAttribute("key") ?? "",
        keycode: keyEl.getAttribute("keycode") ?? "",
      });
      if (!parsed) {
        continue;
      }
      const info = {
        shortcut: parsed.shortcut,
        anyShift: parsed.anyShift,
        source: fromExtension ? "extension" : "application",
        handler: "keyset",
        windowTypes: [windowType],
        disabled: keyEl.hasAttribute("disabled"),
      };
      if (fromExtension) {
        const uuid = /^ext-keyset-id-(.+?)(-xc)?$/.exec(keysetId)?.[1];
        const ext = WebExtensionPolicy.getByHostname(uuid ?? "")?.extension;
        if (ext && extensionNames) {
          info.extensionId = ext.id;
          info.label = ext.name;
        }
      } else {
        info.id = keyEl.id || undefined;
        info.label = await this.label(doc, keyEl);
      }
      result.push(info);
    }
    return result;
  }

  scriptShortcuts(windowTypes) {
    let manager;
    try {
      ({ ShortcutsManager: manager } = ChromeUtils.importESModule("resource:///modules/ShortcutsManager.sys.mjs"));
    } catch (e) {
      return [];
    }
    const platform = AppConstants.platform == "macosx" ? "macosx" : AppConstants.platform == "win" ? "win" : "linux";
    const isMac = platform == "macosx";
    const result = [];
    for (const s of manager.shortcuts ?? []) {
      const m = s.modifiers?.[platform];
      if (!m || !s.key) {
        continue;
      }
      const modifiers = new Set();
      if (m.metaKey) {
        modifiers.add(isMac ? "Ctrl" : "Meta");
      }
      if (m.ctrlKey) {
        modifiers.add(isMac ? "MacCtrl" : "Ctrl");
      }
      if (m.altKey) {
        modifiers.add("Alt");
      }
      if (m.shiftKey) {
        modifiers.add("Shift");
      }
      const parsed = this.keys.fromXul({ key: s.key });
      if (!parsed) {
        continue;
      }
      result.push({
        shortcut: this.keys.format({ modifiers, key: this.keys.parse(parsed.shortcut).key }),
        anyShift: false,
        label: s.name,
        id: s.id,
        source: "application",
        handler: "script",
        windowTypes,
        disabled: false,
      });
    }
    return result;
  }

  async collect(filter) {
    const windowTypes = filter?.windowTypes ?? Object.keys(WINDOW_TYPES);
    const includeExtensions = filter?.includeExtensions ?? false;
    const extensionNames = this.extension.hasPermission("management");
    const all = [];
    for (const type of windowTypes) {
      const win = Services.wm.getMostRecentWindow(WINDOW_TYPES[type]);
      if (win) {
        this.snapshots.set(type, await this.scanWindow(type, win, includeExtensions, extensionNames));
      }
      all.push(...(this.snapshots.get(type) ?? []).filter(i => includeExtensions || i.source == "application"));
    }
    all.push(...this.scriptShortcuts(windowTypes.filter(t => t != "messageCompose")));
    for (const shortcut of SYSTEM_SHORTCUTS) {
      all.push({ shortcut: this.keys.canonical(shortcut), anyShift: false, source: "application", handler: "system", windowTypes, disabled: false });
    }
    return all;
  }

  getAPI(context) {
    return {
      appShortcuts: {
        getAll: async filter => {
          try {
            return await this.collect(filter);
          } catch (e) {
            console.error(e);
            throw new ExtensionError(`appShortcuts.getAll: ${e.message ?? e}`);
          }
        },
        lookup: async (shortcut, filter) => {
          let wanted;
          try {
            wanted = this.keys.parse(shortcut);
          } catch (e) {
            throw new ExtensionError(e.message);
          }
          const target = this.keys.format(wanted);
          const withoutShift = this.keys.format({ ...wanted, modifiers: new Set([...wanted.modifiers].filter(m => m != "Shift")) });
          let all;
          try {
            all = await this.collect(filter);
          } catch (e) {
            console.error(e);
            throw new ExtensionError(`appShortcuts.lookup: ${e.message ?? e}`);
          }
          return all.filter(
            info => !info.disabled && (info.shortcut == target || (info.anyShift && info.shortcut == withoutShift))
          );
        },
      },
    };
  }
};
})();
