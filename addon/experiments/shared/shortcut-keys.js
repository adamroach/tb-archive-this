/* Shared by the extendedCommands and appShortcuts experiments (loaded with Services.scriptloader.loadSubScript).
 * Translates between the extendedCommands shortcut grammar ("Ctrl+Shift+M", "1", "Slash") and XUL <key> attributes.
 *
 * Canonical form: modifiers in the order Ctrl, MacCtrl, Alt, Shift, Meta, then the key. "Command" is an alias of
 * "Ctrl" (accel). On non-macOS platforms "MacCtrl" is the same key as "Ctrl" and is canonicalized to it; "Meta" (the
 * Windows/Super key) is not valid on macOS, where the Command key is "Ctrl". */

"use strict";

var ShortcutKeys = (() => {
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
