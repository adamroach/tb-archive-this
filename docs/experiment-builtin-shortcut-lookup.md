# Experiment proposal: `appShortcuts` — enumerate Thunderbird's built-in keyboard shortcuts and look up conflicts

- **Status:** upstream proposal. The add-on ships a smaller version: `extendedCommands.lookup()`
- **Examined:** Thunderbird 148.0.1 (installed build `20260305172141`, sources read from its `omni.ja`), plus current `main` of
  [thunderbird/thunderbird-desktop](https://github.com/thunderbird/thunderbird-desktop) and
  [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox) (December 2026). API docs: release 161 / ESR 153.
- **Verified by testing:** yes. A temporary MV3 add-on was installed through Marionette into a throwaway profile on TB 148 (macOS). Trusted key events were sent with `nsITextInputProcessor`. `ShortcutUtils.isSystem()` was evaluated against the live `mail:3pane` window.
- Line numbers refer to TB 148 unless marked *main*.
- Companion proposal: [`experiment-extended-shortcuts.md`](experiment-extended-shortcuts.md).

---

## Summary for the Thunderbird team

**Problem.** An extension that lets users pick keyboard shortcuts cannot find out whether a combination is already used by Thunderbird, or what that shortcut does. `commands.getAll()` returns only the calling extension's commands. `commands.update()` and manifest `suggested_key` perform **no** conflict check at all. When a conflict exists, the result at runtime depends on Gecko internals the add-on cannot see:

- Sometimes Thunderbird wins silently: `Ctrl+Alt+M` on macOS is "Move to folder again" (Thunderbird wins); `MacCtrl+1` is "Open the Mail space" (Thunderbird wins).
- Sometimes the extension wins silently: `Ctrl+1` (⌘1 on macOS) overrides Thunderbird's "select tab 1".

about:addons → Manage Extension Shortcuts (`commands.openShortcutSettings()`) checks for conflicts only when the *user types* a new shortcut there. That check is unreliable in Thunderbird: it misses both conflicts above that Thunderbird wins, and every built-in shortcut defined with `modifiers="accel, shift"` (with a space) or handled in JavaScript. It also never names the Thunderbird function involved.

**Proposal.** A read-only namespace with two calls:

- `appShortcuts.getAll(filter)`: lists the application's own shortcuts (key combination, human-readable localized action name, window type, and how the shortcut is handled).
- `appShortcuts.lookup(shortcut, filter)`: returns what the given combination is already bound to in Thunderbird, and optionally in other extensions.

**Who needs this.**
- Any add-on with user-configurable shortcuts: triage and filing tools (Archive This, Quick Folder Move), Gmail-style keyboard add-ons, tag and label add-ons. They need to warn "Conflict: Move to folder again" *before* the user saves a shortcut that will never fire.
- Shortcut-customization and remapping add-ons, which must list the existing bindings.
- Accessibility add-ons and help/cheat-sheet add-ons that display the complete keyboard map. There is no in-app list; SUMO maintains one by hand.
- Support tooling: bug-report features that dump the effective key map. Archive This's legacy version did exactly this.

**Why existing APIs do not suffice.**

- `commands.getAll()` is scoped to the caller's own commands.
- No API exposes chrome `<key>` elements, Thunderbird's `ShortcutsManager`, or hard-coded handlers.
- `commands.openShortcutSettings()` delegates to a page whose check is partial (detailed below), gives the extension no result, and cannot be used to validate defaults or programmatic `commands.update()` calls.

A small read-only API closes the gap and does not let extensions change Thunderbird's behavior.

---

## Evidence that no existing API serves the purpose

### 1. No API enumerates or tests built-in shortcuts

- `commands.getAll()`: `ExtensionShortcuts.allCommands()` (`toolkit/components/extensions/ExtensionShortcuts.sys.mjs` L157-166) maps over `this.commands`, which holds only the calling extension's manifest and stored commands. Thunderbird's `ext-commands.js` L80 calls exactly that.
- `commands.update()`: `ExtensionShortcuts.updateCommand()` (L168-215) normalizes the shortcut, stores it, and calls `registerKeys()`. It never calls `ShortcutUtils.isSystem()` and never checks other extensions. Schema validation (`commands.json` `manifestShortcutKeyOrEmpty`) checks only the syntax.
- No schema in `mail/components/extensions/schemas/` or the toolkit schemas has a function returning application key bindings. `ExtensionShortcutKeyMap` (`ExtensionShortcuts.sys.mjs` L28-122), the only conflict map in the code, holds extension commands only and is used only by about:addons.

### 2. What Thunderbird's "Manage Extension Shortcuts" page checks

Thunderbird ships the toolkit view unchanged: `chrome://mozapps/content/extensions/shortcuts.js`; on *main* it is `toolkit/mozapps/extensions/content/components/addon-shortcuts.mjs`. No Thunderbird override exists. `MailExtensionShortcuts.openShortcutSettings()` (`mail/components/extensions/MailExtensionShortcuts.sys.mjs` L93-102) just opens `addons://shortcuts/<id>` via `openAddonsMgr`.

`onShortcutChange()` (L371-444; *main* ~L480-520) runs only on a keydown *in the page's input field*:

1. `ShortcutUtils.getSystemActionForEvent(e)`: a hard-coded list (Ctrl+Tab, Ctrl+[Shift+]PageUp/PageDown, F7, ⌘⌥arrows and ⌘{ } on macOS, Ctrl+F4 elsewhere) gives "Can't override a Thunderbird shortcut".
2. `ShortcutUtils.validate()`: syntax.
3. `ShortcutUtils.isSystem(window.windowRoot.ownerGlobal, shortcut)` (`toolkit/modules/ShortcutUtils.sys.mjs` L344-363; *main* L367). In Thunderbird, about:addons is a non-remote browser in a `mail:3pane` tab; verified: `isRemoteBrowser === false`, root window type `mail:3pane`. `isSystem` runs `document.querySelector('key[modifiers="<sorted,comma-joined>"][key=K], …[key=k], …[keycode=VK_K]')` **on the 3-pane document only**. A match outside an `ext-keyset-id*` keyset gives the error "Can't override a Thunderbird shortcut". The error does not name the function.
4. `shortcutKeyMap.has()` gives "Already in use by <add-on name>", for other extensions only. Duplicate warning bars (`setDuplicateWarnings()`) and `renderAddons()` (L500, `shortcutKeyMap.get(command.shortcut)`) also cover extension–extension duplicates only.

What the page misses:

- **Exact-string attribute match.** `getModifiersAttribute()` returns e.g. `"accel,shift"`, but Thunderbird writes `modifiers="accel, shift"` (7 keys) and `"alt, accel"` (`messenger.xhtml` L724-776; *main* `mail/base/content/mainKeySet.inc.xhtml` L101-107, L135). Those keys are invisible to `isSystem`.
- **JavaScript-handled shortcuts.** Thunderbird's `ShortcutsManager.shortcuts` (`mail/modules/ShortcutsManager.sys.mjs` L46-232) are handled by a `window` `keydown` listener (`mail/base/content/shortcutsOverlay.js` `setupEventListener()`; *main* `mail/base/content/modules/ShortcutsOverlay.mjs` L95-111). They cover the Spaces shortcuts (Ctrl+1–5 on macOS/Linux, Alt+1–5 on Windows) and "Search messages". No `<key>` elements exist for them, so `isSystem` cannot see them. Per-widget handlers are also invisible: tree navigation in `tree-view.mjs`, `about3Pane.js` thread-tree `keypress`, `mailWindow.js`.
- **Other window types.** The keys of `messageWindow.xhtml` and `messengercompose.xhtml` are never checked.
- **Existing shortcuts.** Shortcuts that come from the manifest or `commands.update()` are never checked, and no static warning is shown for them.

### 3. Empirical results (TB 148, macOS)

For each case, the extension command was set through the manifest, `isSystem()` was evaluated on the live 3-pane window, and a trusted key press was sent with focus in `about:3pane` `#folderTree`.

| Extension shortcut | Built-in binding | `isSystem` (about:addons check) | What actually fired |
|---|---|---|---|
| `Ctrl+1` (⌘1) | `key_mail` ⌘1 → `focusOnMail(0)` (`key="1"`, keypress) | **true** (would be refused in UI) | **extension** |
| `MacCtrl+1` (⌃1) | `ShortcutsManager` "space-mail" (JS keydown) | **false** | **Thunderbird** (`openSpace("mail")`) |
| `Alt+1` | none on macOS (Windows: Spaces Alt+1) | false | extension |
| `Ctrl+Shift+G` (⌘⇧G) | `key_findPrev` (`modifiers="accel, shift"`) | **false** | **Thunderbird** (`cmd_findPrevious`) |
| `Ctrl+Alt+M` (⌘⌥M) | `key_moveToFolderAgain` (`modifiers="alt, accel"`) | **false** | **Thunderbird** (`cmd_moveToFolderAgain`) |
| `Ctrl+K` (⌘K) | `key_quickSearchFocus` | true | Thunderbird (`QuickSearchFocus`) |
| `Ctrl+Alt+Y` | none | false | extension |

### 4. Runtime precedence explained (source)

- Each `<keyset>` gets its own listener on the document, registered in system-group bubbling order (`XULKeySetGlobalKeyListener::AttachKeyHandler()`, `dom/events/GlobalKeyListener.cpp` L536-566). Thunderbird's keysets are parsed with the document. The extension keyset is appended later (`ExtensionShortcuts.registerKeysToDocument()` L431), so Thunderbird's listeners run first.
- A matching `<key>` calls `PreventDefault()` (`KeyEventHandler::DispatchXULKeyCommand()`, `dom/events/KeyEventHandler.cpp` ~L326-335). Later listeners bail out in `GlobalKeyListener::WalkHandlers()` (L93-96, `if (aKeyEvent->DefaultPrevented()) return;`). **For the same event type, Thunderbird wins.**
- Extension keys with a `keycode` attribute (digits, F-keys, named keys) get `event="keydown"` (`ExtensionShortcuts.buildKeyFromShortcut()` L512-516; `ShortcutUtils.getKeyAttribute()` L190-196 uses `key=` only for `A`–`Z`). Thunderbird's letter and digit keys use `key=` and fire on `keypress`. A `preventDefault()`ed `keydown` suppresses `keypress`, so **the extension wins** (`Ctrl+1` above).
- JavaScript `keydown` listeners in the default group (`ShortcutsOverlay`) run before any system-group `<key>` handler. They call `preventDefault()`, so **Thunderbird wins** (`MacCtrl+1` above).
- Net result: the outcome of a conflict is neither "built-in always wins" nor "extension always wins". It cannot be predicted from any API, which makes conflict lookup necessary for any add-on with configurable shortcuts.

---

## API definition

Namespace `appShortcuts`. Read-only.

### schema.json

```json
[
  {
    "namespace": "appShortcuts",
    "description": "Read-only access to Thunderbird's own keyboard shortcuts, to detect conflicts before assigning extension shortcuts.",
    "types": [
      {
        "id": "WindowType",
        "type": "string",
        "enum": ["normal", "messageDisplay", "messageCompose"],
        "description": "Same values as windows.WindowType: 3-pane window, standalone message window, compose window."
      },
      {
        "id": "ShortcutSource",
        "type": "string",
        "enum": ["application", "extension"]
      },
      {
        "id": "HandlerKind",
        "type": "string",
        "enum": ["keyset", "script", "system"],
        "description": "keyset: a XUL <key> element. script: handled by Thunderbird JavaScript (e.g. the Spaces shortcuts). system: hard-coded toolkit handling (e.g. Ctrl+Tab)."
      },
      {
        "id": "ShortcutInfo",
        "type": "object",
        "properties": {
          "shortcut": {"type": "string", "description": "Canonical form: modifiers in the order Ctrl, MacCtrl, Alt, Shift, Meta, then the key, using commands/extendedCommands key names (e.g. 'Ctrl+Shift+G', 'A', 'Delete')."},
          "anyShift": {"type": "boolean", "description": "True if the binding ignores the Shift state (XUL modifiers 'shift any' or 'any')."},
          "label": {"type": "string", "optional": true, "description": "Localized, human-readable name of the action, e.g. 'Move to folder again'."},
          "id": {"type": "string", "optional": true, "description": "Internal identifier (key element id, ShortcutsManager id or command id). Not stable across versions; for diagnostics only."},
          "source": {"$ref": "ShortcutSource"},
          "handler": {"$ref": "HandlerKind"},
          "windowTypes": {"type": "array", "items": {"$ref": "WindowType"}},
          "disabled": {"type": "boolean", "description": "True if the binding currently exists but is disabled."},
          "extensionId": {"type": "string", "optional": true, "description": "For source 'extension': the other extension's id. Only present if the caller has the 'management' permission."},
          "commandName": {"type": "string", "optional": true, "description": "For source 'extension': the command name. Only present if the caller has the 'management' permission."}
        }
      },
      {
        "id": "Filter",
        "type": "object",
        "properties": {
          "windowTypes": {"type": "array", "items": {"$ref": "WindowType"}, "optional": true, "description": "Defaults to all supported window types."},
          "includeExtensions": {"type": "boolean", "optional": true, "default": false, "description": "Also report shortcuts registered by other extensions (commands API and extendedCommands experiment). The caller's own commands are never reported."}
        }
      }
    ],
    "functions": [
      {
        "name": "getAll",
        "type": "function",
        "async": true,
        "description": "Returns the shortcuts known to Thunderbird for the given window types.",
        "parameters": [
          {"name": "filter", "$ref": "Filter", "optional": true}
        ]
      },
      {
        "name": "lookup",
        "type": "function",
        "async": true,
        "description": "Returns every known binding that a key press of the given shortcut would trigger (empty array if the combination is free). Accepts both the commands grammar and the extendedCommands grammar.",
        "parameters": [
          {"name": "shortcut", "type": "string"},
          {"name": "filter", "$ref": "Filter", "optional": true}
        ]
      }
    ]
  }
]
```

### Semantics

- **Matching.** Matching follows Gecko's key matching, not string equality:
  - `accel` resolves per platform (⌘ on macOS, Ctrl elsewhere); `access` resolves likewise.
  - `any` / `shift any` are honored.
  - `key=` matches case-insensitively.
  - Digits also match `NumpadN`.
  - `Ctrl`/`Command` normalization follows `commands` (both mean accel), so on macOS `lookup("Ctrl+K")` and `lookup("Command+K")` give the same answer.
- **Labels.** Derived the way Archive This's legacy code did: the `<menuitem>`/`<toolbarbutton>` whose `key` attribute references the `<key>` id, then the `<command>` it references, then its `label` (after Fluent translation). `ShortcutsManager` entries use `getShortcutStrings()`/Fluent once localized; they currently have only the English `name`. Entries without a findable label omit `label`.
- **Scope.** The result reflects the currently loaded locale and platform. `internal="true"` keys (Cut/Copy/Paste/Undo, display-only) **are** reported: they still exist as handlers in editors and are useful for conflict detection.
- **Hard-coded handlers.** Toolkit and widget handlers are reported as `handler: "system"`. The list comes from `ShortcutUtils.getSystemActionForEvent` plus a static list in the implementation for the tree and listbox navigation keys (arrows, Home/End, PageUp/PageDown, Space, Enter, Delete). These matter for bare-key shortcuts.
- **Errors.** `lookup` rejects with an `ExtensionError` if the shortcut cannot be parsed.

### Permissions

No new permission for application shortcuts: these are public, documented key bindings. Identities of *other extensions'* bindings are gated by `"management"`, consistent with `management.getAll()`. Without that permission, extension conflicts are reported as `source: "extension"` with no id or command name.

### Security and abuse considerations

- The API is read-only and changes no bindings or behavior.
- **Fingerprinting:** the result depends on locale and platform, which `i18n.getUILanguage()` and `runtime.getPlatformInfo()` already expose. Other extensions' bindings could reveal installed add-ons, so they are gated by `management`.
- No key events are observed, so there is no keylogging surface.

### Behavior per window type

| `windowTypes` value | Source of bindings |
|---|---|
| `normal` | `<key>` elements in `messenger.xhtml` (`browserKeys`, `mailKeys`, `viewZoomKeys`, `tasksKeys`, `calendar-keys`, …) + `ShortcutsManager.shortcuts` (Spaces, Search) + system list |
| `messageDisplay` | `<key>` elements in `messageWindow.xhtml` (its own `mailKeys` copy, `key_mail`…`key_selectLastTab`) + `ShortcutsManager` (the overlay is loaded there too) + system list |
| `messageCompose` | `<key>` elements in `messengercompose.xhtml` + `composeShortcuts.mjs` (*main*) + editor keys + system list |

If no window of a requested type is open, the implementation loads that document's keysets once in a windowless browser and caches the result per locale. Alternatively, it returns the cached result from the last time such a window was open (see Open questions).

---

## Implementation sketch (parent, `ext-appShortcuts.js`)

1. **Window snapshot.** For each window type, find an open window (`Services.wm.getMostRecentWindow("mail:3pane" | "mail:messageWindow" | "msgcompose")`). Collect `doc.querySelectorAll("keyset key")` and skip keysets whose id starts with `ext-keyset-id` (extension keys). Keep `id`, `key`/`keycode`/`charcode`, `modifiers` (split on `/[,\s]+/`, which fixes the `"accel, shift"` problem), `disabled`, `internal`, `command`/`oncommand`.
2. **Labels.** `doc.querySelector(`[key="${keyEl.id}"]`)` → `label`/`data-l10n-id` (await `doc.l10n.translateElements` if needed). Fall back to `doc.getElementById(keyEl.getAttribute("command"))?.getAttribute("label")`.
3. **Script-handled shortcuts.** Import `resource:///modules/ShortcutsManager.sys.mjs` and map `shortcuts[]` (with `modifiers[AppConstants.platform]`) to `ShortcutInfo` with `handler: "script"`.
4. **System list.** A static table mirroring `ShortcutUtils.getSystemActionForEvent()` plus tree navigation keys, with `handler: "system"`.
5. **Extensions** (if `includeExtensions`):
   - for every active `WebExtensionPolicy` with `extension.shortcuts`, call `allCommands()` (the same data `ExtensionShortcutKeyMap.buildForAddonIds()` uses);
   - add the `extendedCommands` registry if that experiment is present;
   - exclude the caller.
6. **Normalization and matching.**
   - Convert XUL modifiers to the canonical string: `accel` becomes `Ctrl`; `control` becomes `MacCtrl` on macOS and `Ctrl` elsewhere; `meta` becomes `Command` on macOS and `Meta` elsewhere.
   - Convert keys via the inverse of `ShortcutUtils.getKeycodeAttribute()`.
   - `lookup` parses the query the same way and compares modifier *sets*, honoring `any`.
7. **Caching.** Cache per window type and invalidate on `intl:app-locales-changed`. A lazy re-scan when a new window of that type opens keeps it current (`ExtensionSupport.registerWindowListener`).

Estimated size: about 250 lines of parent code, no child code.

---

## How Archive This would use it

- **Options page.** For each of the 13 shortcuts, call `appShortcuts.lookup(shortcut, {windowTypes: ["normal", "messageDisplay"], includeExtensions: true})`. If it returns entries, show "Conflict: <label>" in red, as the legacy UI did. Disable the preset folder picker for a preset whose key conflicts, as legacy `prefs.js` did.
- **Defaults on first run.** Check the platform defaults (MacCtrl+1–9 on macOS, Alt+1–9 elsewhere, Ctrl+Alt+M/C/G):
  - MacCtrl+1–5 on macOS and Alt+1–5 on Windows collide with Thunderbird's Spaces shortcuts.
  - Ctrl+Alt+M on macOS collides with "Move to folder again".
  - Any default that conflicts is left unassigned, and the user is told why.
- **Bug-report feature.** It includes `appShortcuts.getAll({includeExtensions: true})`, replacing the legacy dump of all built-in key bindings.
- **Assignment path.** Works for shortcuts assigned through the standard `commands.update()` and through the `extendedCommands` experiment alike.

---

## Open questions

1. When no message or compose window is open: load the XHTML in a windowless browser (accurate but heavier), or return a cached snapshot (cheap, possibly stale)?
2. Should `lookup` also report *partial* overlaps, for example `any`-modifier bindings or bindings that differ only by the numpad?
3. Thunderbird is moving shortcuts into `ShortcutsManager` and customizable shortcuts (`mail/components/customizableshortcuts/`). Once that registry is complete, `getAll` could be a thin wrapper over it. Should the API wait for, or drive, that work?
4. An `onChanged` event, for when the user customizes a built-in shortcut, once Thunderbird supports that.
5. Upstream path: should the toolkit `ShortcutUtils.isSystem()` be fixed (modifier-set comparison, all window types, `ShortcutsManager`) and `commands.update()` gain a conflict result? That would also fix about:addons for Thunderbird users, independent of this API.
