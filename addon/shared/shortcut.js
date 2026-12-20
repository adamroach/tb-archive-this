// Shortcut strings in the extendedCommands grammar ("Ctrl+Shift+M", "Q", "Alt+Slash"): parsing, canonical form,
// display, recording from keyboard events, and conversion from Archive This 1.x key prefs.
// Pure module: used by the background, the options page and the unit tests. Experiments can't import it, so
// experiments/extendedCommands has its own table of key codes.

export const MODIFIERS = ["Ctrl", "MacCtrl", "Alt", "Shift", "Meta"];

const NAMED_KEYS = [
  "Comma", "Period", "Slash", "Backslash", "Semicolon", "Quote", "BracketLeft", "BracketRight", "Minus", "Equal",
  "Backquote", "Space", "Enter", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown",
  "Up", "Down", "Left", "Right",
];
const functionKeys = count => Array.from({ length: count }, (_, i) => `F${i + 1}`);

/** Keys offered in the key dropdown, in display order. */
export const KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", ...functionKeys(12), ...NAMED_KEYS];

/** Keys a shortcut can have. Some keyboards have more function keys, which can be recorded. */
const VALID_KEYS = new Set([...KEYS, ...functionKeys(24)]);

const KEY_LABELS = {
  Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Semicolon: ";", Quote: "'", BracketLeft: "[",
  BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`", Up: "↑", Down: "↓", Left: "←", Right: "→",
};

/** {modifiers: Set, key} or null if the string is not a valid shortcut. "" → null. */
export function parse(shortcut, { isMac = false } = {}) {
  if (!shortcut) {
    return null;
  }
  const parts = shortcut.split("+");
  const key = parts.pop();
  if (!VALID_KEYS.has(key)) {
    return null;
  }
  const modifiers = new Set();
  for (let m of parts) {
    if (m == "Command") {
      m = "Ctrl";
    }
    if (m == "MacCtrl" && !isMac) {
      m = "Ctrl";
    }
    if (!MODIFIERS.includes(m) || modifiers.has(m) || (m == "Meta" && isMac)) {
      return null;
    }
    modifiers.add(m);
  }
  return { modifiers, key };
}

export function format({ modifiers, key }) {
  return [...MODIFIERS.filter(m => modifiers.has(m)), key].join("+");
}

export function canonical(shortcut, options) {
  const parsed = parse(shortcut, options);
  return parsed ? format(parsed) : "";
}

/** Name of the Meta key: the Windows key on Windows, Super on Linux and other systems. */
export const metaName = os => (os == "win" ? "Win" : "Super");

/** Human-readable form: "⌃⌥⇧M" style on macOS, "Ctrl+Alt+M" elsewhere. os: runtime.PlatformOs ("win", "linux"…). */
export function display(shortcut, { isMac = false, os = isMac ? "mac" : "win" } = {}) {
  const parsed = parse(shortcut, { isMac });
  if (!parsed) {
    return "";
  }
  const key = KEY_LABELS[parsed.key] ?? parsed.key;
  if (isMac) {
    const symbols = { MacCtrl: "⌃", Alt: "⌥", Shift: "⇧", Ctrl: "⌘" };
    const order = ["MacCtrl", "Alt", "Shift", "Ctrl"];
    return order.filter(m => parsed.modifiers.has(m)).map(m => symbols[m]).join("") + key;
  }
  const names = { Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: metaName(os) };
  return [...MODIFIERS.filter(m => parsed.modifiers.has(m)).map(m => names[m]), key].join("+");
}

const CODE_KEYS = {
  Comma: "Comma", Period: "Period", Slash: "Slash", Backslash: "Backslash", Semicolon: "Semicolon",
  Quote: "Quote", BracketLeft: "BracketLeft", BracketRight: "BracketRight", Minus: "Minus", Equal: "Equal",
  Backquote: "Backquote", Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Backspace: "Backspace",
  Delete: "Delete", Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
};

/**
 * Shortcut for a keydown event, or null for modifier-only presses and unsupported keys.
 * Letters follow the layout (as the experiment matches them by character); other keys use the physical key.
 */
export function fromKeyboardEvent(event, { isMac = false } = {}) {
  let key = null;
  if (/^[a-z]$/i.test(event.key)) {
    key = event.key.toUpperCase();
  } else if (/^Key[A-Z]$/.test(event.code)) {
    key = event.code.slice(3);
  } else if (/^(Digit|Numpad)[0-9]$/.test(event.code)) {
    key = event.code.slice(-1);
  } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
    key = event.code;
  } else {
    key = CODE_KEYS[event.code] ?? null;
  }
  if (!key) {
    return null;
  }
  const modifiers = new Set();
  if (event.metaKey) {
    modifiers.add(isMac ? "Ctrl" : "Meta");
  }
  if (event.ctrlKey) {
    modifiers.add(isMac ? "MacCtrl" : "Ctrl");
  }
  if (event.altKey) {
    modifiers.add("Alt");
  }
  if (event.shiftKey) {
    modifiers.add("Shift");
  }
  return format({ modifiers, key });
}

const LEGACY_CHARS = {
  ",": "Comma", ".": "Period", "/": "Slash", "\\": "Backslash", ";": "Semicolon", "'": "Quote", "[": "BracketLeft",
  "]": "BracketRight", "-": "Minus", "=": "Equal", "`": "Backquote", " ": "Space",
};
const LEGACY_KEYCODES = {
  VK_RETURN: "Enter", VK_ENTER: "Enter", VK_BACK: "Backspace", VK_DELETE: "Delete", VK_INSERT: "Insert",
  VK_HOME: "Home", VK_END: "End", VK_PAGE_UP: "PageUp", VK_PAGE_DOWN: "PageDown", VK_UP: "Up", VK_DOWN: "Down",
  VK_LEFT: "Left", VK_RIGHT: "Right", VK_SPACE: "Space", VK_COMMA: "Comma", VK_PERIOD: "Period", VK_SLASH: "Slash",
  VK_BACK_SLASH: "Backslash", VK_SEMICOLON: "Semicolon", VK_QUOTE: "Quote", VK_OPEN_BRACKET: "BracketLeft",
  VK_CLOSE_BRACKET: "BracketRight", VK_HYPHEN_MINUS: "Minus", VK_SUBTRACT: "Minus", VK_EQUALS: "Equal",
  VK_BACK_QUOTE: "Backquote",
};

/**
 * Converts an Archive This 1.x (modifiers, key) pair to a shortcut string.
 * modifiers: XUL modifier names separated by spaces/commas ("control alt", "" = none).
 * key: a single character, or a VK_ key code name. Returns "" if the key is empty or can't be expressed.
 */
export function fromLegacy(modifiers, key, { isMac = false } = {}) {
  if (!key) {
    return "";
  }
  let name = null;
  if (key.length == 1) {
    name = /[a-z0-9]/i.test(key) ? key.toUpperCase() : LEGACY_CHARS[key] ?? null;
  } else {
    const upper = key.toUpperCase();
    name = LEGACY_KEYCODES[upper] ?? (/^VK_F([1-9]|1[0-9]|2[0-4])$/.test(upper) ? upper.slice(3) : null);
    name ??= /^VK_[A-Z0-9]$/.test(upper) ? upper.slice(3) : null;
  }
  if (!name) {
    return "";
  }
  const set = new Set();
  for (const m of (modifiers ?? "").split(/[,\s]+/).filter(Boolean)) {
    switch (m) {
      case "control":
        set.add(isMac ? "MacCtrl" : "Ctrl");
        break;
      case "accel":
        set.add("Ctrl");
        break;
      case "meta":
        set.add(isMac ? "Ctrl" : "Meta");
        break;
      case "alt":
        set.add("Alt");
        break;
      case "shift":
        set.add("Shift");
        break;
    }
  }
  return format({ modifiers: set, key: name });
}
