/* Experiment: extendedCommands. Keyboard shortcuts in mail and message tabs, and a lookup of who else uses a shortcut.
 *
 * Why not the commands API: it rejects shortcuts without Ctrl, Alt or Meta, which users of Archive This 1.x rely on,
 * and it can't tell which shortcuts Thunderbird itself uses.
 *
 * Like the commands API, this adds a <keyset> with one <key> per shortcut to each window. Thunderbird's own shortcuts
 * are never overridden. Shortcuts last as long as the extension runs: the background calls setAll() when it starts. */

"use strict";

// All Experiments of an add-on share one global, so everything but the API class stays inside this function.
var extendedCommands = (() => {
  const { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
  const { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");
  const { ShortcutsManager } = ChromeUtils.importESModule("resource:///modules/ShortcutsManager.sys.mjs");

  const isMac = Services.appinfo.OS == "Darwin";

  // --- Shortcut strings and <key> elements ---------------------------------------------------------------------

  // Shortcuts are strings such as "Ctrl+Shift+M" or "Slash", with the modifiers always in this order, so that they can
  // be compared. "Ctrl" is the Command key on macOS, where "MacCtrl" is the Control key.
  const XUL_MODIFIERS = { Ctrl: "accel", MacCtrl: "control", Alt: "alt", Shift: "shift", Meta: "meta" };

  const KEYCODES = {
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
  };

  /** Key names for the other ways in which Thunderbird's <key> elements name these keys. */
  const KEY_ALIASES = {
    ",": "Comma",
    ".": "Period",
    "/": "Slash",
    "\\": "Backslash",
    ";": "Semicolon",
    "'": "Quote",
    "[": "BracketLeft",
    "]": "BracketRight",
    "-": "Minus",
    "_": "Minus",
    "=": "Equal",
    "+": "Equal",
    "`": "Backquote",
    " ": "Space",
    VK_ENTER: "Enter",
    VK_SUBTRACT: "Minus",
    VK_ADD: "Equal",
    VK_PLUS: "Equal",
    ...Object.fromEntries(Object.entries(KEYCODES).map(([name, keycode]) => [keycode, name])),
  };

  function formatShortcut(modifiers, key) {
    return [...Object.keys(XUL_MODIFIERS).filter(m => modifiers.has(m)), key].join("+");
  }

  /**
   * Attributes of the <key> elements for a shortcut. Letters match the typed character on keypress, as Thunderbird's
   * own keys do. Other keys match the key code on keydown, because the character they type changes with Shift, Alt and
   * the keyboard layout, and keypress events have no key code for them.
   */
  function keyAttributes(shortcut) {
    const names = shortcut.split("+");
    const key = names.pop();
    const modifiers = names.map(name => XUL_MODIFIERS[name]).join(",");
    if (/^[A-Z]$/.test(key)) {
      return [{ modifiers, key: key.toLowerCase() }];
    }
    const keycodes = /^[0-9]$/.test(key) ? [`VK_${key}`, `VK_NUMPAD${key}`] : [KEYCODES[key] ?? `VK_${key}`];
    return keycodes.map(keycode => ({ modifiers, keycode, event: "keydown" }));
  }

  /** The shortcuts that trigger a <key> element; none if it uses a key or modifier we don't support. */
  function shortcutsOf(keyElement) {
    const { modifiers: modifierList = "", key = "", keycode = "" } = Object.fromEntries(
      [...keyElement.attributes].map(({ name, value }) => [name, value])
    );
    const modifiers = new Set();
    let anyShift = false;
    for (const name of modifierList.split(/[,\s]+/)) {
      switch (name) {
        case "accel":
          modifiers.add("Ctrl");
          break;
        case "control":
          modifiers.add(isMac ? "MacCtrl" : "Ctrl");
          break;
        case "alt":
          modifiers.add("Alt");
          break;
        case "shift":
          modifiers.add("Shift");
          break;
        case "meta":
          modifiers.add(isMac ? "Ctrl" : "Meta");
          break;
        case "any": // "shift any": with or without Shift
          anyShift = true;
          break;
      }
    }
    const name = keyName(key || keycode);
    if (!name) {
      return [];
    }
    const shortcuts = [formatShortcut(modifiers, name)];
    if (anyShift) {
      shortcuts.push(formatShortcut(new Set([...modifiers, "Shift"]), name));
    }
    return shortcuts;
  }

  /** Our name for a character or key code, or undefined. */
  function keyName(keyOrCode) {
    const upper = keyOrCode.toUpperCase();
    return KEY_ALIASES[upper] ?? /^(?:VK_|VK_NUMPAD)?([A-Z0-9]|F[0-9]{1,2})$/.exec(upper)?.[1];
  }

  // --- Shortcuts used by others --------------------------------------------------------------------------------

  /** Keys that Thunderbird handles in list, tree and tab code. Nothing lists them. */
  const NAVIGATION_KEYS = ["Space", "Enter", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown"];
  const SYSTEM_SHORTCUTS = [
    ...NAVIGATION_KEYS,
    ...NAVIGATION_KEYS.map(key => `Shift+${key}`),
    "Ctrl+PageUp",
    "Ctrl+PageDown",
    "Ctrl+Shift+PageUp",
    "Ctrl+Shift+PageDown",
    ...(isMac
      ? ["Ctrl+Alt+Left", "Ctrl+Alt+Right", "Ctrl+Shift+BracketLeft", "Ctrl+Shift+BracketRight"]
      : ["Ctrl+F4"]),
  ];

  const EXTENSION_KEYSET = /^ext-keyset-id-(.+?)(-xc)?$/;

  function* enabledKeys(doc) {
    for (const key of doc.querySelectorAll("keyset > key:not([disabled])")) {
      const [, extensionId] = EXTENSION_KEYSET.exec(key.parentElement.id) ?? [];
      yield { key, extensionId };
    }
  }

  /** Shortcuts that Thunderbird itself uses in a window. */
  function builtInShortcuts(doc) {
    const keys = [...enabledKeys(doc)].filter(({ extensionId }) => !extensionId);
    return new Set([...SYSTEM_SHORTCUTS, ...keys.flatMap(({ key }) => shortcutsOf(key))]);
  }

  /** Name of the add-on that owns an extension keyset. Its id has the uuid (here) or a "widget id" (commands API). */
  function extensionName(id) {
    return WebExtensionPolicy.getActiveExtensions().find(
      policy => policy.mozExtensionHostname == id || ExtensionCommon.makeWidgetId(policy.id) == id
    )?.name;
  }

  /** Localized label of the menu item or button that belongs to a built-in <key>, or undefined. */
  async function keyLabel(doc, key) {
    const { CSS } = doc.defaultView;
    const command = CSS.escape(key.getAttribute("command") ?? "");
    const selectors = [
      key.id && `[key="${CSS.escape(key.id)}"]`,
      command && `#${command}`,
      command && `menuitem[command="${command}"], toolbarbutton[command="${command}"]`,
    ];
    for (const selector of selectors.filter(Boolean)) {
      const element = doc.querySelector(selector);
      const { id, args } = element ? doc.l10n.getAttributes(element) : {};
      const [message] = id ? await doc.l10n.formatMessages([{ id, args }]) : [];
      const label =
        element?.getAttribute("label") || message?.attributes?.find(a => a.name == "label")?.value || message?.value;
      if (label) {
        return label;
      }
    }
    return undefined;
  }

  /** Shortcuts that Thunderbird handles without <key> elements, such as those of the Spaces toolbar. */
  function managedShortcuts() {
    const platform = { Darwin: "macosx", WINNT: "win" }[Services.appinfo.OS] ?? "linux";
    const result = [];
    for (const { key, modifiers: byPlatform, name: label } of ShortcutsManager.shortcuts) {
      const { metaKey, ctrlKey, altKey, shiftKey } = byPlatform?.[platform] ?? {};
      const name = keyName(key ?? "");
      if (name) {
        const modifiers = new Set([
          metaKey && (isMac ? "Ctrl" : "Meta"),
          ctrlKey && (isMac ? "MacCtrl" : "Ctrl"),
          altKey && "Alt",
          shiftKey && "Shift",
        ]);
        result.push({ shortcut: formatShortcut(modifiers, name), label });
      }
    }
    return result;
  }

  // --- Windows -------------------------------------------------------------------------------------------------

  const WINDOW_URLS = [
    "chrome://messenger/content/messenger.xhtml",
    "chrome://messenger/content/messageWindow.xhtml",
  ];

  /** Whether the window shows mail: a message window, or a 3-pane window with a folder or message tab in front. */
  function isMailTabActive(win) {
    const tabmail = win.document.getElementById("tabmail");
    return !tabmail || ["mail3PaneTab", "mailMessageTab"].includes(tabmail.currentTabInfo?.mode?.name);
  }

  function isTextFieldFocused() {
    const element = Services.focus.focusedElement;
    const isTextInput =
      element?.localName == "input" && !["checkbox", "radio", "button", "submit"].includes(element.type);
    return isTextInput || element?.localName == "textarea" || !!element?.isContentEditable;
  }

  // --- API -----------------------------------------------------------------------------------------------------

  return class extends ExtensionCommon.ExtensionAPIPersistent {
    /** [{name, shortcut}] as passed to setAll() */
    commands = [];
    emitter = new ExtensionCommon.EventEmitter();
    windows = new Set();

    get listenerId() {
      return `ext-extendedCommands-${this.extension.id}`;
    }

    get keysetId() {
      // With the prefix of the commands API, Thunderbird knows that these aren't its own keys.
      return `ext-keyset-id-${this.extension.uuid}-xc`;
    }

    onStartup() {
      ExtensionSupport.registerWindowListener(this.listenerId, {
        chromeURLs: WINDOW_URLS,
        onLoadWindow: win => {
          this.windows.add(win);
          win.addEventListener("keydown", this.onKeyDown, true);
          this.buildKeyset(win);
        },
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
        win.removeEventListener("keydown", this.onKeyDown, true);
      }
      this.windows.clear();
      // Covers all Experiments of this add-on: an update must not run the old version's cached scripts.
      Services.obs.notifyObservers(null, "startupcache-invalidate");
    }

    buildKeyset(win) {
      const doc = win.document;
      doc.getElementById(this.keysetId)?.remove();
      const keyset = doc.createXULElement("keyset");
      keyset.id = this.keysetId;
      const taken = builtInShortcuts(doc);
      for (const { name, shortcut } of this.commands) {
        if (taken.has(shortcut)) {
          continue;
        }
        taken.add(shortcut);
        for (const attributes of keyAttributes(shortcut)) {
          const key = doc.createXULElement("key");
          for (const [attribute, value] of Object.entries(attributes)) {
            key.setAttribute(attribute, value);
          }
          key.dataset.command = name;
          key.dataset.bare = !/Ctrl|Alt|Meta/.test(shortcut);
          key.addEventListener("command", () => this.onCommandKey(win, name));
          keyset.append(key);
        }
      }
      doc.documentElement.append(keyset);
    }

    /**
     * Runs before any <key> handler: turns our keys on or off for this key press. Keys without Ctrl, Alt or Meta are
     * off while a text field has focus. Most of them act on keydown, which would otherwise swallow the character.
     */
    onKeyDown = ({ currentTarget: win }) => {
      const isActive = isMailTabActive(win);
      const isTyping = isTextFieldFocused();
      for (const key of win.document.getElementById(this.keysetId)?.children ?? []) {
        if (!isActive || (isTyping && key.dataset.bare == "true")) {
          key.setAttribute("disabled", "true"); // Thunderbird 148 ignores other values
        } else {
          key.removeAttribute("disabled");
        }
      }
    };

    onCommandKey(win, name) {
      // Look the tab up now: waking the background takes time, in which the user may switch windows or tabs.
      const nativeTab = win.document.getElementById("tabmail")?.selectedTab ?? win;
      this.emitter.emit("command", name, this.extension.tabManager.convert(nativeTab));
    }

    /** Labels of what else a press of the shortcut would trigger; "" where there is no label. */
    async lookup(shortcut) {
      const labels = [];
      for (const windowType of ["mail:3pane", "mail:messageWindow"]) {
        const doc = Services.wm.getMostRecentWindow(windowType)?.document;
        for (const { key, extensionId } of doc ? enabledKeys(doc) : []) {
          if (extensionId != this.extension.uuid && shortcutsOf(key).includes(shortcut)) {
            labels.push(extensionId ? extensionName(extensionId) : await keyLabel(doc, key));
          }
        }
      }
      labels.push(...managedShortcuts().filter(s => s.shortcut == shortcut).map(s => s.label));
      if (SYSTEM_SHORTCUTS.includes(shortcut)) {
        labels.push("");
      }
      return labels.map(label => label ?? "");
    }

    PERSISTENT_EVENTS = {
      onCommand({ fire }) {
        const listener = async (event, name, tab) => {
          if (fire.wakeup) {
            await fire.wakeup();
          }
          fire.async(name, tab);
        };
        this.emitter.on("command", listener);
        return {
          unregister: () => this.emitter.off("command", listener),
          convert(newFire) {
            fire = newFire;
          },
        };
      },
    };

    getAPI(context) {
      return {
        extendedCommands: {
          setAll: async commands => {
            this.commands = commands;
            for (const win of this.windows) {
              this.buildKeyset(win);
            }
          },
          lookup: shortcut => this.lookup(shortcut),
          onCommand: new ExtensionCommon.EventManager({
            context,
            module: "extendedCommands",
            event: "onCommand",
            inputHandling: true,
            extensionApi: this,
          }).api(),
        },
      };
    }
  };
})();
