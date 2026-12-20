# Experiment proposal: `extendedCommands` — single-key, Shift-only and multi-modifier keyboard shortcuts for mail views

- **Status:** upstream proposal. The add-on ships a smaller version: `addon/experiments/extendedCommands/`
- **Examined:** Thunderbird 148.0.1 (installed build `20260305172141`, sources read from its `omni.ja`), plus current `main` of
  [thunderbird/thunderbird-desktop](https://github.com/thunderbird/thunderbird-desktop) and
  [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox) (December 2026). API docs: release 161 / ESR 153 (`commands.rst`).
- **Verified by testing:** yes. A temporary MV3 add-on was installed through Marionette into a throwaway profile on TB 148 (macOS). Trusted key events were sent with `nsITextInputProcessor`. See [Evidence](#evidence-that-no-existing-api-serves-the-purpose).
- Line numbers refer to TB 148 unless marked *main*. Function names are the same on `main`.

---

## Summary for the Thunderbird team

**Problem.** Thunderbird is driven by single keys. `A` archives, `J` marks junk, `M` toggles read, `F`/`B` go to next/previous, `R` marks all read and `1`–`9` set tags. All of these are `<key>` elements in the main window's `mailKeys` keyset. Add-ons that extend the same triage workflow cannot do the same thing. The only keyboard API for MailExtensions is `commands`, which uses the toolkit validator `ShortcutUtils.validate()`. That validator rejects:

- shortcuts with no modifier (`M`, `1`): only F1–F12 (F1–F19 in about:addons) may be bare;
- Shift as the only modifier (`Shift+M`);
- three or more modifiers (`Ctrl+Alt+Shift+M`);
- the Windows/Super key (`Meta+…`: unknown modifier);
- most punctuation and editing keys (`/`, `[`, `-`, `=`, `;`, Backspace, Enter, Escape, Tab).

These rules make sense for Firefox, where a global extension shortcut must not steal keys from web pages. Thunderbird's own mail views use bare keys everywhere, and Gecko's `<key>` machinery already makes bare keys safe in text fields (see below). The restriction therefore blocks a whole class of mail add-ons and gives Thunderbird users no safety benefit.

**Who needs this.**
- *Gmail/Vim-style navigation add-ons*: `j`/`k`, `e` (archive), `#` (delete), `g` then `i` style keys. These are the most-requested keyboard features for mail clients.
- *Keyboard-centric triage and filing add-ons* (Archive This, Quick Folder Move, Nostalgy-style tools): "press `1`–`9` to file into a preset folder" or "press `Shift+V` to move to a folder".
- *Accessibility add-ons*: users with motor impairments often cannot press two- or three-key chords and need single-key equivalents. Other users need three-modifier chords to avoid the collisions the two-modifier space produces.
- *Shortcut-customization add-ons* (remapping built-in actions, as keyconfig did before Thunderbird 68). These need the full key space that Thunderbird itself uses.
- *Tagging and labeling add-ons* that mirror the built-in `1`–`9` tag keys for their own categories.

**What the existing APIs cannot do.** No MailExtension API delivers key presses that happen in the folder pane, the thread pane or the message header area:

- `commands` is limited as described above.
- Content scripts, `messageDisplayScripts` and `scripting.messageDisplay` run only inside the message *body* document.
- Extension pages (popups, tabs, `options_ui`) receive keys only while they have focus.
- `menus` reports held modifiers only for clicks.
- No schema in `mail/components/extensions/schemas/` or `toolkit/components/extensions/schemas/` defines a keyboard-event API.

**Proposal.** A small `commands`-shaped namespace with the same names and conventions (`getAll`, `update`, `reset`/`unregister`, `onCommand(name, tab)`), with two differences:

1. A relaxed shortcut grammar: 0–4 modifiers including `Meta`, plus punctuation and editing keys.
2. A required `contexts` list of tab types where the shortcut is active (`mail`, `messageDisplay`, …).

Shortcuts are implemented as ordinary XUL `<key>` elements in an extension keyset, exactly as `commands` does today. They therefore inherit the Gecko behavior that a key consumed by an editor (text inputs, the compose editor) never reaches a `<key>` handler. Thunderbird's own `A`-for-archive relies on the same behavior. Built-in shortcuts keep precedence. Bare and Shift-only shortcuts are refused in `messageCompose`. Upstreaming could happen as an extra `contexts` property on `commands` that unlocks the relaxed grammar only when every context is a non-text mail view.

---

## Evidence that no existing API serves the purpose

### 1. `commands` validation rejects bare, Shift-only and 3+ modifier shortcuts (manifest and `commands.update`)

| Step | Code | What it does |
|---|---|---|
| Manifest schema | `mail/components/extensions/schemas/commands.json` L9-12: type `KeyName` has `"format": "manifestShortcutKey"`. `commands.update` `detail.shortcut` (~L207-210) has `"format": "manifestShortcutKeyOrEmpty"`. | Thunderbird's own copy of the schema. Both paths go through toolkit formats. |
| Format functions | `toolkit/components/extensions/Schemas.sys.mjs` `FORMATS.manifestShortcutKey` (L1321-1347) and `manifestShortcutKeyOrEmpty` (L1349-1356) | Both call `ShortcutUtils.validate(string, {extensionManifest})` and throw `Value "…" must consist of either a combination of one or two modifiers, including a mandatory primary modifier and a key…` for anything that is not `IS_VALID`. |
| Validator | `toolkit/modules/ShortcutUtils.sys.mjs` `validate()` L269-334 (*main* L292) | `switch (modifiers.length)`: **case 0** gives `MODIFIER_REQUIRED` unless the key is a function key. **case 1** with `shift` gives `MODIFIER_REQUIRED` unless it is a function key. **case 2** rejects only duplicate modifiers. **default** (3 or more) gives `INVALID_COMBINATION`. `BASIC_KEYS = /^([A-Z0-9]|Comma|Period|Home|End|PageUp|PageDown|Space|Insert|Delete|Up|Down|Left|Right)$/`. |
| Modifier map | same file, `chromeModifierKeyMap` L225-231 | Only `Alt, Command, Ctrl, MacCtrl, Shift`. `Ctrl` and `Command` both map to `accel` (on macOS, `Ctrl` means ⌘). `Meta` is unknown, so it fails with `INVALID_MODIFIER`. |
| TB implementation | `mail/components/extensions/parent/ext-commands.js` L62-100 → `MailExtensionShortcuts` (`mail/components/extensions/MailExtensionShortcuts.sys.mjs`) `extends ExtensionShortcuts` (`toolkit/components/extensions/ExtensionShortcuts.sys.mjs`) | Thunderbird overrides only `buildKey()` (action routing) and `openShortcutSettings()`. It adds no separate validation path and no way around the validator. |
| about:addons | `toolkit/mozapps/extensions/content/shortcuts.js` `onShortcutChange()` L371-444 (*main*: `components/addon-shortcuts.mjs` ~L486-503) | Uses the same `ShortcutUtils.validate()`. Users get "Include Ctrl or Alt" / "Include Ctrl, Alt, or ⌘" (`aboutAddons.ftl` L256-257). |

**Empirical (TB 148, macOS), `commands.update({name, shortcut})` from an MV3 background:**

| Input | Result |
|---|---|
| `1`, `M`, `Shift+M`, `Shift+1` | rejected ("must consist of…") |
| `Ctrl+Alt+Shift+M`, `MacCtrl+Alt+Shift+M` | rejected |
| `Meta+M` | rejected |
| `Ctrl+/`, `Ctrl+Slash`, `Ctrl+Backspace`, `Ctrl+Escape`, `Ctrl+Enter`, `Ctrl+Tab` | rejected |
| `Alt+Shift+M`, `Ctrl+MacCtrl+M`, `Command+MacCtrl+M`, `Ctrl+Comma`, `Ctrl+Space`, `F5`, `Shift+F5`, `F15` | accepted |

A manifest containing `"suggested_key": {"default": "M"}` fails to install ("Extension is invalid"). `ExtensionData.loadManifest()` reports `Reading manifest: Error processing commands.bare.suggested_key.default: Error: Value "M" must consist of…`.

### 2. Where `commands` keys live and fire

- `ExtensionShortcuts.registerKeys()` L309-313 iterates `windowTracker.browserWindows()`. In Thunderbird, `WindowTracker.isBrowserWindow()` (`ext-mail.js` L331-334, using `getWebExtensionWindowType()` L276-293) accepts `mail:3pane`, `mail:messageWindow`, `msgcompose` and `mail:extensionPopup`.
- `registerKeysToDocument()` L393-436 appends `<keyset id="ext-keyset-id-…">` to `document.documentElement` of each of those windows. Key events from the inner `about:3pane` / `about:message` documents bubble to that chrome document, so extension keys fire in the 3-pane, message tabs, the standalone message window, compose windows and extension popup windows. They fire *regardless of tab type*: commands has no context scoping.
- Empirical: the extension keyset exists in the `mail:3pane` document, and `Ctrl+Alt+Y` fired `onCommand` with focus in `about:3pane`'s `#folderTree`.

### 3. No other standard API can observe keys in the mail UI

- Content scripts, `messageDisplayScripts` and `scripting.messageDisplay`: these register for message *content* only (`scripting.messageDisplay` docs: "register and unregister scripts for the message display window"). A message display script can listen to `keydown` only while the message body itself has focus. The folder pane, thread pane, header pane and quick filter bar are privileged chrome documents (`about:3pane`, `about:message`) where no extension script runs.
- Extension pages (popup, tab, sidebar-like `spacesToolbar` pages, options) see keys only for their own focused document.
- No schema in TB 148's `chrome/messenger/content/messenger/schemas/*.json` or toolkit schemas defines keyboard events. The only key-related members are `commands` and `OnClickData.modifiers` in `menus`/`browserAction`/`composeAction`/`messageDisplayAction`, which report modifiers held during a click.
- Thunderbird's own `ShortcutsManager` (`mail/modules/ShortcutsManager.sys.mjs`) and the "customizable shortcuts" UI (`mail/components/customizableshortcuts/`) are internal and not exposed to extensions.

**Conclusion:** bare-key, Shift-only, three- or four-modifier, Meta and punctuation shortcuts cannot be implemented with built-in MailExtension APIs. An Experiment is required.

### 4. Why bare keys are safe with the `<key>` mechanism (design basis)

- `dom/events/GlobalKeyListener.cpp` `InstallKeyboardEventListenersTo()` (L113-146) handles keys in the system-group bubbling phase. `WalkHandlers()` (L93-111) returns early if `DefaultPrevented()` or `!IsTrusted()`. Editors (inputs, textareas, contenteditable, the compose editor) consume printable keys before this point. Untrusted events from content or message display scripts are ignored.
- Empirical: Thunderbird's own bare `A` (`key_archive`) fired `cmd_archive` with focus in the folder tree. With focus in a search `<input>`, it did **not** fire, and the input received `"a"`.
- `XULKeySetGlobalKeyListener::CanHandle()` (L714-) skips `<key disabled>`. Disabled keys therefore do not swallow events, which allows cheap context switching.

---

## API definition

Namespace `extendedCommands`, designed to look like `commands`.

### Shortcut grammar

`Modifier*Key`, joined with `+`, with 0–4 distinct modifiers.

- **Modifiers:**
  - `Alt`
  - `Ctrl`: accel, meaning ⌘ on macOS, as in `commands`
  - `Command`: alias of `Ctrl`, as in `commands`
  - `MacCtrl`: the physical Control key on macOS; equal to `Ctrl` elsewhere, as in `commands`
  - `Shift`
  - `Meta`: Windows/Super key; invalid on macOS, where `Command` is used
- **Keys:**
  - `A`–`Z` and `0`–`9`
  - `F1`–`F24`
  - `Comma`, `Period`, `Slash`, `Backslash`, `Semicolon`, `Quote`, `BracketLeft`, `BracketRight`, `Minus`, `Equal`, `Backquote`
  - `Space`, `Enter`, `Backspace`, `Delete`, `Insert`, `Home`, `End`, `PageUp`, `PageDown`, `Up`, `Down`, `Left`, `Right`
- **Never allowed:** `Tab` and `Escape`, because they are focus and accessibility escape hatches.
- **Not allowed without a non-Shift modifier:** `Space`, `Enter`, `Up`, `Down`, `Left`, `Right`, `Home`, `End`, `PageUp`, `PageDown`. These are list and tree navigation keys.
- **Key names** follow `KeyboardEvent.code` names for punctuation, so the shortcut is layout-independent in the same way as `commands`' `Comma`/`Period`.

### Contexts

`TabType` reuses the values of `tabs.Tab.type`: `"mail"` (3-pane tab), `"messageDisplay"` (message tab and standalone message window), `"addressBook"`, `"calendar"`, `"tasks"`, `"chat"`, `"content"`, `"messageCompose"`. A shortcut is live only while the focused window's active tab is one of its contexts. Shortcuts without a non-Shift modifier (bare or Shift-only) may not list `messageCompose`, `content` or `chat`.

### schema.json

```json
[
  {
    "namespace": "extendedCommands",
    "description": "Keyboard shortcuts for Thunderbird views, with a wider key space than the commands API (no-modifier, Shift-only and up to four modifiers), scoped to tab types.",
    "types": [
      {
        "id": "Shortcut",
        "type": "string",
        "pattern": "^$|^((Alt|Ctrl|Command|MacCtrl|Shift|Meta)\\+){0,4}([A-Z0-9]|F[1-9]|F1[0-9]|F2[0-4]|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Minus|Equal|Backquote|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$",
        "description": "Modifiers (0-4, each at most once) followed by a key, joined with '+'. An empty string means no shortcut is assigned. Additional semantic checks (duplicate modifiers, Meta on macOS, navigation keys without a non-Shift modifier) are applied by the implementation."
      },
      {
        "id": "TabType",
        "type": "string",
        "enum": ["mail", "messageDisplay", "messageCompose", "addressBook", "calendar", "tasks", "chat", "content"]
      },
      {
        "id": "CommandDefinition",
        "type": "object",
        "properties": {
          "name": {"type": "string", "pattern": "^[A-Za-z0-9_-]{1,64}$", "description": "Unique (per extension) command name, passed to onCommand."},
          "description": {"type": "string", "optional": true, "description": "Human-readable description, shown wherever shortcuts are listed."},
          "shortcut": {"$ref": "Shortcut"},
          "contexts": {
            "type": "array",
            "items": {"$ref": "TabType"},
            "minItems": 1,
            "description": "Tab types in which the shortcut is active."
          }
        }
      },
      {
        "id": "Command",
        "type": "object",
        "properties": {
          "name": {"type": "string"},
          "description": {"type": "string", "optional": true},
          "shortcut": {"$ref": "Shortcut"},
          "contexts": {"type": "array", "items": {"$ref": "TabType"}}
        }
      }
    ],
    "functions": [
      {
        "name": "register",
        "type": "function",
        "async": true,
        "description": "Registers or replaces (by name) one or more commands. Fails as a whole if any definition is invalid or two definitions of this extension use the same shortcut in an overlapping context.",
        "parameters": [
          {"name": "commands", "type": "array", "items": {"$ref": "CommandDefinition"}}
        ]
      },
      {
        "name": "update",
        "type": "function",
        "async": true,
        "description": "Changes the shortcut, description and/or contexts of a registered command. Fires onChanged if the shortcut changes.",
        "parameters": [
          {
            "name": "detail",
            "type": "object",
            "properties": {
              "name": {"type": "string"},
              "description": {"type": "string", "optional": true},
              "shortcut": {"$ref": "Shortcut", "optional": true},
              "contexts": {"type": "array", "items": {"$ref": "TabType"}, "minItems": 1, "optional": true}
            }
          }
        ]
      },
      {
        "name": "unregister",
        "type": "function",
        "async": true,
        "description": "Removes the named commands, or all commands of this extension if names is omitted.",
        "parameters": [
          {"name": "names", "type": "array", "items": {"type": "string"}, "optional": true}
        ]
      },
      {
        "name": "getAll",
        "type": "function",
        "async": true,
        "description": "Returns all commands registered by this extension.",
        "parameters": []
      }
    ],
    "events": [
      {
        "name": "onCommand",
        "type": "function",
        "description": "Fired when a registered shortcut is pressed in one of its contexts. Counts as a user action (allows opening popups, grants activeTab).",
        "parameters": [
          {"name": "name", "type": "string"},
          {"name": "tab", "$ref": "tabs.Tab", "description": "The active tab of the window in which the shortcut was pressed."}
        ]
      },
      {
        "name": "onChanged",
        "type": "function",
        "parameters": [
          {
            "name": "changeInfo",
            "type": "object",
            "properties": {
              "name": {"type": "string"},
              "oldShortcut": {"type": "string", "optional": true},
              "newShortcut": {"type": "string", "optional": true}
            }
          }
        ]
      }
    ]
  }
]
```

### Semantics

- **Lifetime.** Registrations belong to the extension, not to the background context. They survive background suspension (MV3) and are removed on disable, uninstall and shutdown. They are **not** persisted across application restarts: the add-on re-registers from `runtime.onStartup`/`onInstalled` using its own stored settings. Storing them is the add-on's job, which keeps the experiment stateless.
- **`onCommand`** is a primed persistent event (`ExtensionAPIPersistent`, as in `ext-commands.js`), so a suspended background is woken. It runs with `inputHandling: true` and calls `tabManager.addActiveTabPermission()`, like `MailExtensionShortcuts.buildKey()` L80.
- **Precedence: built-in shortcuts always win.** A key combination that Thunderbird already handles in the same window either never reaches the extension's handler or is ignored. Examples are a `<key>` in an earlier keyset, a JS `keydown` handler such as `ShortcutsOverlay`, and a widget handler such as tree navigation. Overriding is out of scope. Conflict *detection* is the separate proposal [`experiment-builtin-shortcut-lookup.md`](experiment-builtin-shortcut-lookup.md).
- **Errors.** `register`/`update` reject with an `ExtensionError` when:
  - the shortcut fails the pattern or the semantic checks;
  - a bare or Shift-only shortcut lists a text-heavy context (`messageCompose`, `content`, `chat`);
  - the extension already uses the same shortcut in an overlapping context.

### Behavior per window and tab type

| Window / tab | Active contexts | Notes |
|---|---|---|
| `mail:3pane`, 3-pane tab (folder pane, thread pane, message pane, header) | `mail` | Keys from `about:3pane`/`about:message` bubble to the top chrome document. Quick filter bar and search inputs are text fields, so the editor consumes printable keys. |
| `mail:3pane`, message tab | `messageDisplay` | |
| `mail:messageWindow` | `messageDisplay` | Separate keyset in that window. |
| `mail:3pane`, address book / calendar / tasks / chat / content tabs | the matching type | `content` and `chat` accept modifier shortcuts only. |
| `msgcompose` | `messageCompose` | Modifier shortcuts only. |
| `mail:extensionPopup`, dialogs, about:addons, preferences | none | |
| Focus in any editable element (input, textarea, contenteditable, editor) | none in effect | The editor consumes the key first, so the `<key>` never fires. Verified with Thunderbird's own bare `A`. |
| Remote message body content | per tab type | Content has first chance at the event. Synthetic (untrusted) events are ignored (`GlobalKeyListener::WalkHandlers`). |

### Permissions

The experiment runs with full privileges. For upstreaming, `extendedCommands` should require no install-time permission, like `commands`, which has no warning. Because bare-key shortcuts can make Thunderbird behave in surprising ways, an upstream version could require them to be **user-assigned** (set from an options page via `update` with a user gesture) rather than `register`ed silently at install. Alternatively, it could show them in about:addons → Manage Extension Shortcuts.

### Security and abuse considerations

- **No keylogging.** The API reports only that one of the extension's own declared combinations was pressed. It never reports other keys, text or focus targets.
- **No swallowing of typing.** Keys are handled in the system-group bubbling phase after editors (`GlobalKeyListener.cpp`). Events already consumed (`defaultPrevented`) are skipped. Bare and Shift-only shortcuts are refused in compose, content and chat tabs.
- **No global capture.**
  - `Tab` and `Escape` are never accepted.
  - Navigation keys need a non-Shift modifier.
  - Keys are `disabled` outside their contexts. Disabled `<key>`s are skipped by `CanHandle()` and do not `preventDefault`.
  - Nothing is registered in dialogs, about:addons or preferences.
- **No overriding** of built-in shortcuts (see Precedence).
- **Untrusted events** dispatched by content or message display scripts never trigger commands, because `WalkHandlers` checks `IsTrusted()`.

---

## Implementation sketch (parent, `ext-extendedCommands.js`)

1. **State.** `class extends ExtensionAPIPersistent`, holding a per-extension `Map<name, {shortcut, contexts, description}>`.
2. **Windows.** Use `ExtensionSupport.registerWindowListener("ext-extendedCommands-" + extension.id, { chromeURLs: ["chrome://messenger/content/messenger.xhtml", "chrome://messenger/content/messageWindow.xhtml", "chrome://messenger/content/messengercompose/messengercompose.xhtml"], onLoadWindow: buildKeyset })`.
   - `buildKeyset(win)` creates `<keyset id="ext-keyset-id-<widgetId>-xc">` and appends it to `win.document.documentElement`.
   - The `ext-keyset-id` prefix makes `ShortcutUtils.isSystem()` treat these keys as extension keys, so about:addons does not report them as Thunderbird shortcuts.
   - The keyset is appended after Thunderbird's keysets, so Thunderbird's keys run first for the same event type.
   - On `register`/`update`/`unregister`, rebuild the keysets in all open windows. On `onShutdown`, call `ExtensionSupport.unregisterWindowListener()` and remove every keyset.
3. **Key elements.** Reuse `ShortcutUtils.getModifiersAttribute()`, extended with `Meta → "meta"`, and `ShortcutUtils.getKeyAttribute()`/`getKeycodeAttribute()`, extended with a punctuation table, for example `Slash → keycode VK_SLASH`.
   - **Do not** set `event="keydown"` the way `ExtensionShortcuts.buildKeyFromShortcut()` L514-516 does for keycode keys. That makes an extension key preempt Thunderbird's `keypress` keys: verified with `Ctrl+1` overriding Thunderbird's `focusOnMail`. Keep the default (`keypress`) so built-ins win consistently.
   - Use `keycode="VK_n"` for digits combined with Shift, so the shortcut does not depend on the layout's shifted character.
   - Add `NumpadN` twins for digits, as `registerKeysToDocument()` does.
   - Add `reserved="false"`.
4. **Contexts.** On `TabSelect` (tabmail) and window load, set or remove `disabled` on each `<key>` by comparing `contexts` with the active tab type. Compute the type with the existing `tabTracker`/`tabManager.convert(nativeTab).type`; the message window always counts as `messageDisplay`. Disabled keys do not consume events.
5. **Command handler.** The `command` listener on each `<key>` does:
   - `extension.tabManager.addActiveTabPermission()`;
   - a defensive editable-focus check (`Services.focus.focusedElement` is editable: return);
   - `this.emit("command", name)`. `onCommand` converts `tabTracker.activeTab` exactly as `ext-commands.js` L19-28 does.
6. **Validation.** Pattern from the schema, plus a JS check that rejects:
   - duplicate modifiers after `Ctrl`/`Command`/`MacCtrl` normalization per platform;
   - `Meta` on macOS;
   - navigation keys without a non-Shift modifier;
   - bare or Shift-only shortcuts in `messageCompose`, `content` or `chat`.

Estimated size: about 250 lines of parent code, no child code.

---

## How Archive This would use it

- **Commands.** The 13 legacy commands (`runFilters`, `preset1`…`preset9`, `moveTo`, `copyTo`, `goTo`) are `register`ed at `runtime.onStartup`/`onInstalled` with `contexts: ["mail", "messageDisplay"]`. The shortcuts come from `storage.local`.
- **Migration.** Legacy prefs (`"control alt shift meta"` + key) map to strings such as `MacCtrl+Alt+Shift+Command+M` on macOS and `Ctrl+Alt+Shift+Meta+M` elsewhere. `""` (no modifier) becomes a bare key.
- **Options page.** The page writes the user's choice with `extendedCommands.update()`. A rejection reason is shown inline.
- **Dispatch.** `onCommand(name, tab)` resolves the selection with `mailTabs.getSelectedMessages(tab.id)` or `messageDisplay.getDisplayedMessages(tab.id)` and calls `messages.move/copy` or `mailTabs.update({displayedFolder})`.
- **Fallback.** If the experiment is unavailable (API breakage), the add-on falls back to the standard `commands` API for combinations that `ShortcutUtils.validate()` accepts (for example `Ctrl+Alt+C`, `Alt+1`) and tells the user which ones could not be bound.

---

## Open questions

1. Should registrations be visible and editable in about:addons → Manage Extension Shortcuts? That would need a Thunderbird-side shortcuts view or a toolkit hook.
2. Should `contexts` be finer-grained (`folderPane`, `threadPane`, `messagePane`)? Some add-ons may want `j`/`k` only in the thread pane.
3. Layout independence: should `A`–`Z` match by character (XUL `key=` behavior, follows the layout) or by physical position (`KeyboardEvent.code`)? `commands` uses the character for letters. This proposal keeps that.
4. Multi-key sequences (Gmail `g i`) are out of scope here. They could be a later `sequence` extension or be built by add-ons from two bare-key commands plus a timeout.
5. Should Thunderbird's future customizable-shortcuts system (`ShortcutsManager`, `mail/components/customizableshortcuts/`) be the upstream home for this instead of a new namespace?

## Implementation notes (addon/experiments/extendedCommands, verified TB 148)
- Letters use `key=` (keypress). Digits, punctuation and named keys use `keycode=` with `event="keydown"`:
  keypress has no keyCode for printable keys, and their character changes with modifiers.
- A shortcut that a built-in `<key>` in the same document already binds is skipped, so built-ins win. Bare and
  Shift+digits belong to Thunderbird (`key_tag0-9` are `"shift any"`), as do M, Delete, etc.
- Errors are rethrown as `ExtensionError`, so callers see the message rather than "An unexpected error occurred".
