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
var { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
var { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
var { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");
var { ExtensionError } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs").ExtensionUtils;

/**
 * Translates between shortcut strings ("Ctrl+Shift+M", "1", "Slash") and XUL <key> attributes.
 * Canonical form: modifiers in the order Ctrl, MacCtrl, Alt, Shift, Meta, then the key. "Command" is an alias of
 * "Ctrl" (accel). On non-macOS platforms "MacCtrl" is the same key as "Ctrl" and is canonicalized to it; "Meta" (the
 * Windows/Super key) is not valid on macOS, where the Command key is "Ctrl".
 */
const ShortcutKeys = (() => {
  const isMac = Services.appinfo.OS == "Darwin";
  const MODIFIER_ORDER = ["Ctrl", "MacCtrl", "Alt", "Shift", "Meta"];

  const NAMED_KEYCODES = {
    Comma: "VK_COMMA",
    Period: "VK_PERIOD",
    Slash: "VK_SLASH",
    Backslash: "VK_BACK_SLASH",
    Semicolon: "VK_SEMICOLON",
    Quote: "VK_QUOTE",
    BracketLeft: "VK_OPEN_BRACKET",
    BracketRight: "VK_CLOSE_BRACKET",
    Minus: "VK_HYPHEN_MINUS",
    Equal: "VK_EQUALS",
    Backquote: "VK_BACK_QUOTE",
    Space: "VK_SPACE",
    Enter: "VK_RETURN",
    Backspace: "VK_BACK",
    Delete: "VK_DELETE",
    Insert: "VK_INSERT",
    Home: "VK_HOME",
    End: "VK_END",
    PageUp: "VK_PAGE_UP",
    PageDown: "VK_PAGE_DOWN",
    Up: "VK_UP",
    Down: "VK_DOWN",
    Left: "VK_LEFT",
    Right: "VK_RIGHT",
    Tab: "VK_TAB",
    Escape: "VK_ESCAPE",
  };
  for (let i = 1; i <= 24; i++) {
    NAMED_KEYCODES["F" + i] = "VK_F" + i;
  }
  const KEYCODE_NAMES = Object.fromEntries(Object.entries(NAMED_KEYCODES).map(([k, v]) => [v, k]));
  KEYCODE_NAMES.VK_ENTER = "Enter";
  KEYCODE_NAMES.VK_ADD = "Equal";
  KEYCODE_NAMES.VK_SUBTRACT = "Minus";
  KEYCODE_NAMES.VK_PLUS = "Equal";
  KEYCODE_NAMES.VK_EQUALS = "Equal";
  for (let d = 0; d <= 9; d++) {
    KEYCODE_NAMES["VK_" + d] = String(d);
    KEYCODE_NAMES["VK_NUMPAD" + d] = String(d);
  }
  for (let c = 65; c <= 90; c++) {
    KEYCODE_NAMES["VK_" + String.fromCharCode(c)] = String.fromCharCode(c);
  }

  // Characters used in XUL key="" attributes → key names.
  const CHAR_NAMES = {
    ",": "Comma", ".": "Period", "/": "Slash", "\\": "Backslash", ";": "Semicolon", "'": "Quote",
    "[": "BracketLeft", "]": "BracketRight", "-": "Minus", "=": "Equal", "`": "Backquote", " ": "Space",
    "+": "Equal", "_": "Minus",
  };

  const KEY_PATTERN = /^([A-Z0-9]|F[1-9]|F1[0-9]|F2[0-4]|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Minus|Equal|Backquote|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Tab|Escape)$/;
  const NAVIGATION_KEYS = new Set(["Space", "Enter", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown"]);

  /** Parses "Ctrl+Shift+M" → {modifiers: Set<canonical>, key}. Throws on syntax errors. */
  function parse(shortcut) {
    const parts = shortcut.split("+");
    // "Ctrl++" style is not supported: '+' is "Equal" with Shift.
    const key = parts.pop();
    if (!KEY_PATTERN.test(key)) {
      throw new Error(`Invalid key "${key}" in shortcut "${shortcut}"`);
    }
    const modifiers = new Set();
    for (let m of parts) {
      if (m == "Command") {
        m = "Ctrl";
      }
      if (m == "MacCtrl" && !isMac) {
        m = "Ctrl";
      }
      if (!MODIFIER_ORDER.includes(m)) {
        throw new Error(`Invalid modifier "${m}" in shortcut "${shortcut}"`);
      }
      if (m == "Meta" && isMac) {
        throw new Error(`"Meta" is not available on macOS; use "Command" in shortcut "${shortcut}"`);
      }
      if (modifiers.has(m)) {
        throw new Error(`Duplicate modifier "${m}" in shortcut "${shortcut}"`);
      }
      modifiers.add(m);
    }
    return { modifiers, key };
  }

  function format({ modifiers, key }) {
    return [...MODIFIER_ORDER.filter(m => modifiers.has(m)), key].join("+");
  }

  function canonical(shortcut) {
    return format(parse(shortcut));
  }

  /** True if the shortcut has no modifier other than Shift. */
  function isBareOrShiftOnly({ modifiers }) {
    return [...modifiers].every(m => m == "Shift");
  }

  /** Semantic checks beyond the schema pattern (spec: experiment-extended-shortcuts.md, Validation). */
  function validate(shortcut, contexts) {
    const parsed = parse(shortcut);
    if (parsed.key == "Tab" || parsed.key == "Escape") {
      throw new Error(`"${shortcut}": Tab and Escape cannot be used`);
    }
    if (isBareOrShiftOnly(parsed)) {
      if (NAVIGATION_KEYS.has(parsed.key)) {
        throw new Error(`"${shortcut}": navigation keys need a modifier other than Shift`);
      }
      const textual = (contexts ?? []).filter(c => ["messageCompose", "content", "chat"].includes(c));
      if (textual.length) {
        throw new Error(`"${shortcut}": shortcuts without a non-Shift modifier are not allowed in ${textual.join(", ")}`);
      }
    }
    return parsed;
  }

  const XUL_MODIFIERS = { Ctrl: "accel", MacCtrl: "control", Alt: "alt", Shift: "shift", Meta: "meta" };

  /**
   * XUL <key> attributes for a parsed shortcut.
   * - Letters match by character on keypress (like Thunderbird's own keys, and commands).
   * - Everything else matches by key code on keydown: keypress carries no keyCode for printable keys, and the
   *   character produced by digits/punctuation changes with Shift/Alt and the layout. (Verified on TB 148:
   *   keycode+keypress never fires for "Quote"; key="2"+shift doesn't match Shift+2.) Callers skip keys that a
   *   built-in <key> already binds, so keydown doesn't let them preempt Thunderbird's keypress keys.
   */
  function toXul({ modifiers, key }) {
    const mods = MODIFIER_ORDER.filter(m => modifiers.has(m)).map(m => XUL_MODIFIERS[m]).join(",");
    if (/^[A-Z]$/.test(key)) {
      return [{ modifiers: mods, key: key.toLowerCase() }];
    }
    if (/^[0-9]$/.test(key)) {
      return [
        { modifiers: mods, keycode: "VK_" + key, event: "keydown" },
        { modifiers: mods, keycode: "VK_NUMPAD" + key, event: "keydown" },
      ];
    }
    return [{ modifiers: mods, keycode: NAMED_KEYCODES[key], event: "keydown" }];
  }

  /** Canonical shortcut for a XUL <key> element's attributes, or null if it can't be expressed. */
  function fromXul({ modifiers = "", key = "", keycode = "" }) {
    const set = new Set();
    let anyShift = false;
    for (const m of modifiers.split(/[,\s]+/).filter(Boolean)) {
      switch (m) {
        case "accel":
          set.add("Ctrl");
          break;
        case "control":
          set.add(isMac ? "MacCtrl" : "Ctrl");
          break;
        case "alt":
          set.add("Alt");
          break;
        case "shift":
          set.add("Shift");
          break;
        case "meta":
          set.add(isMac ? "Ctrl" : "Meta");
          break;
        case "os":
          set.add("Meta");
          break;
        case "access":
          set.add(isMac ? "MacCtrl" : "Alt");
          break;
        case "any":
          anyShift = true;
          break;
      }
    }
    let name = null;
    if (key) {
      const c = key.length == 1 ? key : null;
      if (c && /[a-z0-9]/i.test(c)) {
        name = c.toUpperCase();
      } else if (c && CHAR_NAMES[c]) {
        name = CHAR_NAMES[c];
      }
    } else if (keycode) {
      name = KEYCODE_NAMES[keycode.toUpperCase()] ?? null;
    }
    if (!name) {
      return null;
    }
    return { shortcut: format({ modifiers: set, key: name }), anyShift };
  }

  return { isMac, parse, format, canonical, validate, toXul, fromXul, isBareOrShiftOnly, NAVIGATION_KEYS };
})();

/** Hard-coded toolkit and widget handling (ShortcutUtils.getSystemActionForEvent + list/tree navigation). */
const SYSTEM_SHORTCUTS = [
  "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+PageUp", "Ctrl+PageDown", "Ctrl+Shift+PageUp", "Ctrl+Shift+PageDown",
  ...(AppConstants.platform == "macosx"
    ? ["Ctrl+Alt+Left", "Ctrl+Alt+Right", "Ctrl+Shift+BracketLeft", "Ctrl+Shift+BracketRight"]
    : ["Ctrl+F4"]),
  "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown", "Space", "Enter",
  "Shift+Up", "Shift+Down", "Shift+Home", "Shift+End", "Shift+PageUp", "Shift+PageDown", "Shift+Space",
];

/** Localized label of the menu item or button a built-in <key> belongs to, or undefined. */
async function keyLabel(doc, keyEl) {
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

/** Name of the add-on owning an extension keyset: its id holds the uuid (this API) or the widget id (commands). */
function extensionName(id) {
  return WebExtensionPolicy.getActiveExtensions().find(
    policy => policy.mozExtensionHostname == id || ExtensionCommon.makeWidgetId(policy.id) == id
  )?.name;
}

/** Shortcuts Thunderbird handles in JavaScript rather than with <key> elements (Spaces, …), as {shortcut, label}. */
function scriptShortcuts() {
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
    const parsed = ShortcutKeys.fromXul({ key: s.key });
    if (!parsed) {
      continue;
    }
    result.push({
      shortcut: ShortcutKeys.format({ modifiers, key: ShortcutKeys.parse(parsed.shortcut).key }),
      label: s.name,
    });
  }
  return result;
}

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
      for (const attrs of ShortcutKeys.toXul(ShortcutKeys.parse(command.shortcut))) {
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
      const parsed = ShortcutKeys.fromXul({
        modifiers: key.getAttribute("modifiers") ?? "",
        key: key.getAttribute("key") ?? "",
        keycode: key.getAttribute("keycode") ?? "",
      });
      if (parsed) {
        result.add(parsed.shortcut);
        if (parsed.anyShift) {
          result.add(ShortcutKeys.format({ ...ShortcutKeys.parse(parsed.shortcut), modifiers: new Set([...ShortcutKeys.parse(parsed.shortcut).modifiers, "Shift"]) }));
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
    if (isEditable(focused) && ShortcutKeys.isBareOrShiftOnly(ShortcutKeys.parse(this.commands.get(name)?.shortcut ?? "A"))) {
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
        ShortcutKeys.validate(def.shortcut, def.contexts);
        canonical = ShortcutKeys.canonical(def.shortcut);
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
      return shortcut ? ShortcutKeys.canonical(shortcut) : "";
    } catch (e) {
      throw new ExtensionError(e.message);
    }
  }

  /**
   * Labels of whatever else a key press of the shortcut would trigger: Thunderbird's own shortcuts in open 3-pane and
   * message windows, and other extensions' shortcuts. "" for a shortcut without a label; empty array if it is free.
   */
  async lookup(shortcut) {
    const wanted = ShortcutKeys.parse(shortcut);
    const target = ShortcutKeys.format(wanted);
    wanted.modifiers.delete("Shift");
    const withoutShift = ShortcutKeys.format(wanted);
    const labels = [];
    for (const windowType of ["mail:3pane", "mail:messageWindow"]) {
      const doc = Services.wm.getMostRecentWindow(windowType)?.document;
      for (const key of doc?.querySelectorAll("keyset > key:not([disabled])") ?? []) {
        const keysetId = key.parentElement.id;
        if (keysetId == this.keysetId) {
          continue;
        }
        const parsed = ShortcutKeys.fromXul({
          modifiers: key.getAttribute("modifiers") ?? "",
          key: key.getAttribute("key") ?? "",
          keycode: key.getAttribute("keycode") ?? "",
        });
        if (!parsed || (parsed.shortcut != target && !(parsed.anyShift && parsed.shortcut == withoutShift))) {
          continue;
        }
        const extensionId = /^ext-keyset-id-(.+?)(-xc)?$/.exec(keysetId)?.[1];
        labels.push(
          extensionId
            ? extensionName(extensionId)
            : await keyLabel(doc, key)
        );
      }
    }
    for (const { shortcut: other, label } of scriptShortcuts()) {
      if (other == target) {
        labels.push(label);
      }
    }
    if (SYSTEM_SHORTCUTS.includes(target)) {
      labels.push("");
    }
    return labels.map(label => label ?? "");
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
        lookup: async shortcut => {
          try {
            return await this.lookup(shortcut);
          } catch (e) {
            console.error(e);
            throw new ExtensionError(`extendedCommands.lookup: ${e.message ?? e}`);
          }
        },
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
