# Feature inventory and MailExtension API mapping

Legacy source: `v1/archive-this@roach.at/` (v1.5.0.0, XUL overlay add-on for TB 68).
Target: Manifest V3 MailExtension. API references are to the release-channel MV3 docs
(<https://webextension-api.thunderbird.net/en/mv3/>, generated for TB 161; ESR 153 docs agree for
everything used here). "TB n" = the version in which the API was added.

**Minimum version: TB 147.** That is the highest requirement below, from `messages.getHeaders()`.
The add-on can run on TB 137–146 if it falls back to `messages.getFull()` for headers.

## 1. Features in the legacy add-on

> **Done in 2.0:** F1–F5 moved to Thunderbird's built-in Message Filters. Gaps and options are in
> [builtin-filters.md](builtin-filters.md). The F1–F5 rows below describe the legacy engine.

Ref = legacy file. ✅ = keep, ➖ = drop (obsolete or was already disabled), ⚠️ = needs an Experiment (see §3).

| # | Feature | Legacy behavior | Ref | Keep? |
|---|---|---|---|---|
| F1 | **Filter rules** | Ordered list of rules: `header` + comparator (`is` / `contains` / `begins with`, case-insensitive, locale-lowercase) + value → destination folder. First match wins. Headers: `From`, `To`, `Cc`, `Subject`, `Message-ID`, pseudo-headers `To or Cc`, `To/From`, `To/Cc/From/Bcc`, plus any raw header by name (List-Id, Reply-To, Sender, X-List…, Resent-*, Return-Path, Received…). | rule.js, main.js `findFolderUri` | ✅ |
| F2 | **Run filters on selection** | For each selected message, find the first matching rule, group messages by destination, and move each group. Messages with no match stay selected afterwards. | main.js `newFilter` | ✅ |
| F3 | **Run filters + create rule if no match** (keyboard path only; 2.0: opens TB's Filter Editor prefilled) | If exactly one message is selected and no rule matches, open the "Edit Filter" dialog prefilled from that message (F5). | main.js `filter(true)` | ✅ |
| F4 | **Rule management UI** | Add / Edit / Clone / Remove / Move Up / Move Down. List shows `header: value`, with a tooltip of the full rule sentence. Rules whose folder no longer exists are shown in red as "INVALID FOLDER". | prefs.js | ✅ |
| F5 | **Create rule from message** | Picks the first header present from List-Id, MailingList, Mailing-List, X-ML-Name, X-List, X-List-Name, X-MailingList, X-ReviewGroup; falls back to From. Trims the value to the `<…>` part. **Folder guess**: takes the local part of an address, or the first dot-label of a list id, and picks the first folder whose path ends in `/<guess>` (case-insensitive). Changing the header updates the value and the guess. Validates that a value and a folder are present. | filter.js | ✅ |
| F6 | **Preset folders 1–9** | Nine folder slots. Each slot is either a concrete folder or a per-account special folder (`special:Inbox` / `Trash` / `Sent` / `Drafts` / `Templates`, resolved against *each message's own* account). | main.js `folder`, `moveToSpecialFolder`; prefs.js `initPicker` | ✅ |
| F7 | **Context menu** on the message list / message | "Archive This" submenu containing: Run Filters · Create Filter from Message · Move to *\<preset name\>* ×9 (hidden when the slot is empty, labeled `"path" on Account`) · Move to Folder… · Copy to Folder… · Go to Folder… · Open Preferences. | context.xul/js | ✅ |
| F8 | **Move / Copy / Go to folder quick-picker** | Dialog showing the selection's Subject/From/To/Account (or "<several>"; hidden in Go mode). Text box with incremental substring search over `Account/path/to/folder`. Folders in the current account sort first. In Go mode, unified ("smart") folders are listed first. Arrow keys, PgUp/PgDn and Enter work. The matched substring is highlighted in the candidate. | move-copy.xul/js | ✅ |
| F9 | **Learned folder ranking** for F8 | SQLite `stringmap(fragment, fraglen, folder, priority, timestamp)`. Each typed fragment remembers up to 5 folders ranked by a promote-to-2nd / swap-to-1st scheme. Matches are re-ordered with history first. Initial candidate = most recently chosen folder. | move-copy.js `updateStringmap`, `selectMostRecentFolder` | ✅ |
| F10 | **Keyboard shortcuts** (13 actions: run filters, preset 1–9, move, copy, go) | User-chosen modifier set, which can be *no modifier* or up to 4 modifiers, plus a key. Defaults: presets `Ctrl+1..9` (macOS Control) / `Alt+1..9` elsewhere; move/copy/go `Ctrl+Alt+M/C/G`. | main.js `bindKeys`, prefs.js `initKeyValues` | ✅ ⚠️ |
| F11 | **Built-in shortcut conflict warning** | Options UI shows "Conflict: \<TB function name\>" in red next to any shortcut that collides with a built-in Thunderbird key, and disables the clashing preset picker. | keyutils.js, prefs.js `validateKeyBindings` | ✅ ⚠️ |
| F12 | Override built-in shortcuts | Checkbox was `hidden="true"` and the `key-override` pref was never read. | prefs.xul, keyutils.js `disableKey` | ➖ |
| F13 | **Options page** | Tabs: Filters, Presets, Keys, Advanced (debug logging, bug report, translate, credits). Changes apply live through a pref observer. | prefs.xul/js | ✅ |
| F14 | **Debug logging** toggle | Console logging when enabled. | all | ✅ |
| F15 | **File bug report** | Opens a compose window to the support address, prefilled with the config (keys, presets, filters), app version/build, platform, locale, add-on version, other add-ons, and the built-in keybinding list. | prefs.js `fileBugReport` | ✅ |
| F16 | Submit translation by e-mail | Mails the locale files to the author. | prefs.js `submitTranslation` | ➖ (use a translation platform / PRs) |
| F17 | Credits dialog | Lists translators. | credits.xul | ✅ (static section of the options page) |
| F18 | Localization | ~55 locales (DTD and .properties), 11 enabled. | chrome/locale | ✅ (`_locales/*/messages.json`) |
| F19 | Header-size cap (`max-header-size`) | Workaround for streaming raw headers. | main.js `mdn_extended_createHeadersFromURI` | ➖ (the API parses headers) |
| F20 | Toolbar button | Already commented out. | main.xul | ➖ (optional `action` button later) |
| F21 | Folder autocomplete XPCOM component | Dead code, never registered. | components/folder-autocomplete.js | ➖ |

Not in the legacy add-on, but implied by a rewrite: **settings import/export** (JSON). Legacy settings live in
`prefs.js` (`archive-this.filters` / `presets` / `keys` / `debug`) plus `archive_this.sqlite` in the profile. No
standard API can read either. The existing shared LegacyPrefs Experiment (webext-support) could read the prefs, but
it would add the "full, unrestricted access" prompt for a one-off migration. **Recommendation:** skip automatic
migration. The legacy add-on has not loaded since TB 78.

## 2. API mapping

Permissions (MV3 `permissions`): `accountsRead`, `messagesRead`, `messagesMove`, `menus`, `storage`, `compose`
(bug report), `management` (optional, for listing add-ons in the bug report). Manifest keys: `commands`,
`options_ui`, `background`, `default_locale`.

| Feature | API(s) | Notes |
|---|---|---|
| Get the selection | `mailTabs.getSelectedMessages(tabId)` (TB 66) → `MessageList` (page with `messages.continueList`). In a message tab or window: `messageDisplay.getDisplayedMessages(tabId)` (TB 81). From a menu: `OnClickData.selectedMessages` (TB 88, `message_list` context). From a shortcut: `commands.onCommand(command, tab)` (`tab` arg TB 106). | `OnClickData.selectedMessages` is the set the context action affects, which is correct for F7. |
| F1 standard headers | `MessageHeader.author`, `recipients`, `ccList`, `bccList`, `subject`, `headerMessageId` (TB 89) | Already RFC 2047-decoded. Arrays: join with `", "` to reproduce the legacy string semantics. |
| F1 arbitrary headers | `messages.getHeaders(id, {decodeHeaders:true})` (TB 147) → `HeadersDictionary` (lower-case name → `string[]`) | Fallback for TB < 147: `messages.getFull(id, {decodeContent:false})` (`.headers`). Multi-valued headers (`Received`): join or match any. `messengerUtilities.parseMailboxString` (TB 137) when an address is needed. |
| F2 move | `messages.move(ids, folderId, {isUserAction:true})` (TB 66; option TB 137 → undo support and "recent destination" tracking) | Group by destination as before. |
| F2 reselect unmatched | `mailTabs.setSelectedMessages(tabId, ids)` (TB 106) | Throws if the ids span folders (cross-folder or unified views), so catch the error and skip. |
| F3/F5 dialog | `windows.create({type:"popup", url})` (non-modal) + `runtime.sendMessage` | No modal dialogs in WebExtensions. The popup returns its result by message. |
| F5 candidate headers | `messages.getHeaders` (above) | |
| F5 folder guess | `folders.query({path:{regexp:"/"+guess+"$", flags:"i"}})` (TB 121) | Escape regex metacharacters in `guess`. |
| F6 concrete folder | Store `{accountId, path}` plus the `MailFolderId`. Resolve with `folders.get(id)` / `folders.query({accountId, path})` (TB 121). | See "folder identity" below. |
| F6 special folders | `folders.query({accountId: msg.folder.accountId, specialUse:["inbox"]})` (TB 121). Uses: `inbox`, `trash`, `sent`, `drafts`, `templates` (also available: `archives`, `junk`). | Group by account, then `messages.move`. |
| F7 menu | `menus.create({id, parentId, title, contexts:["message_list","page"]})`. Dynamic labels/visibility: `menus.onShown` → `menus.update` → `menus.refresh()` (TB 66). | In a message tab, `page` context + `messageDisplay.getDisplayedMessages(tab.id)` gives the message. Labels via `i18n.getMessage`. |
| F7/F8 folder display name | `folders.getParentFolders(id)` (TB 91) + `accounts.get(accountId)` (`name`) | Or build all labels once from `folders.query({})` paths + `accounts.list()`. |
| F8 folder list | `folders.query({canAddMessages:true})` for Move/Copy; `folders.query({})` + `folders.query({isUnified:true})` (TB 127) for Go | Unified and tag folders are excluded unless requested. |
| F8 copy | `messages.copy(ids, folderId, {isUserAction:true})` (TB 66/137) | |
| F8 go to folder | `mailTabs.update(tabId, {displayedFolderId})` (TB 127) | Works with unified folder ids (`unified://…`). |
| F8 dialog UI | `windows.create({type:"popup"})` for keyboard-invoked use, or `action.openPopup()` (TB 105) if an action button is added | Plain HTML/JS; no native folder-picker API exists, and none is needed. |
| F8 header summary | `MessageHeader.subject/author/recipients`, `folder.accountId` → `accounts.get().name` | |
| F9 history | `storage.local` (or IndexedDB in the extension origin) | Optional seed or tie-break: `folders.query({sort:"lastUsedAsDestination", limit})` (TB 137) as a built-in "recent destinations" source. |
| F10 shortcuts | Manifest `commands` (13 named commands, with `suggested_key` `default`/`mac` variants), `commands.onCommand`, `commands.update/reset` (TB 66), `commands.onChanged` (TB 115), `commands.openShortcutSettings()` (TB 137) | Defaults are expressible (`MacCtrl+1`, `Alt+1`, `Ctrl+Alt+M`). **Gap:** bare-key, Shift-only, ≥3-modifier, `Meta` and punctuation shortcuts are rejected (§3). The legacy defaults clash with built-ins (§3). |
| F11 conflict warning | `commands.getAll()` returns only this add-on's commands | **Gap:** built-in Thunderbird shortcuts cannot be enumerated (§3). |
| F13 options | `options_ui` (page in the Add-ons Manager), `runtime.openOptionsPage()` (menu item) | Live updates via `storage.onChanged`. |
| F14 debug | `console.*` gated on a `storage.local` flag | |
| F15 bug report | `compose.beginNew(undefined, {to, subject, plainTextBody, isPlainText:true})` (TB 67/75); `runtime.getBrowserInfo()`, `runtime.getPlatformInfo()`, `runtime.getManifest()`, `i18n.getUILanguage()`, `management.getAll()` (optional `management` permission), `commands.getAll()` | Built-in keybinding dump: same gap as F11. |
| F17/F18 | `_locales/<lang>/messages.json` + `i18n.getMessage` | Port existing translations, converting `%1$S` to `$1`. |

### Folder identity (persisting rules and presets)

The docs describe `MailFolderId` as "unique … throughout a session. Renaming or moving a folder will invalidate its
id." In practice the id is built as `` `${accountKey}:/${path}` `` (and `unified:/…`, `tag:/…`):
`mail/components/extensions/ExtensionAccounts.sys.mjs`, folder-to-id conversion around L500, id parsing around
L709–754 (thunderbird-desktop `main`). The account key (`account1`…) is stable across restarts, so stored ids survive
restarts but not renames or moves.

Plan:
- Store `{accountId, path, id}`.
- Keep stored references up to date with `folders.onRenamed`, `folders.onMoved` and `folders.onDeleted` (TB 91), and
  `accounts.onDeleted`. The background script is woken for these events.
- At use, resolve through `folders.get`, and flag a missing folder as invalid, as legacy F4 did.

**No Experiment is needed.** Legacy folder URIs had the same rename-invalidation behavior.

### Behavior changes forced by the platform (acceptable)
- Dialogs become non-modal popup windows.
- The folder picker becomes an HTML list of folder paths (search plus history makes this better than the TB 68 workaround).
- Shortcuts are limited to the commands-API grammar (unless the Experiment in §3 is adopted).
- Shortcut editing can be delegated to Thunderbird's own extension-shortcut page (`commands.openShortcutSettings()`) or done in-page with `commands.update`.

## 3. Gaps that need Experiments

Both gaps were confirmed by reading the source (TB 148 `omni.ja`, thunderbird-desktop/firefox `main`) and by
testing on TB 148. There is one proposal per gap:

| Gap | Feature | Evidence (short) | Proposal |
|---|---|---|---|
| Shortcuts with no modifier, Shift only, ≥3 modifiers, `Meta`, or punctuation keys | F10 | The manifest `commands` key and `commands.update` both validate through toolkit `ShortcutUtils.validate()`. TB adds no validation of its own (`MailExtensionShortcuts.sys.mjs`). No other API sees keys in the mail UI. | [experiment-extended-shortcuts.md](../docs/experiment-extended-shortcuts.md) (`extendedCommands`) |
| Enumerate / test Thunderbird's built-in shortcuts (conflict warning, bug-report dump) | F11, F15 | `commands.getAll` returns only the caller's commands. `commands.update` does no conflict check. The Manage Extension Shortcuts page checks only `<key>` elements in the 3-pane, by exact string match, so it misses `"accel, shift"`-style keys, JS-handled shortcuts (Spaces, search) and other window types. | [experiment-builtin-shortcut-lookup.md](../docs/experiment-builtin-shortcut-lookup.md) (`appShortcuts`) |

Using either Experiment changes the install prompt to "full, unrestricted access". Recommended plan:
1. Ship v2.0 on standard APIs only, using the `commands` grammar with conflict-free defaults (below) and
   `commands.openShortcutSettings()`.
2. Propose both APIs upstream (discuss.thunderbird.net + bugzilla, per the "Proposing APIs" process).
3. Adopt the Experiments only if bare-key shortcuts are judged essential before the APIs land.

### Legacy default shortcuts clash with Thunderbird (tested, TB 148)
When a built-in shortcut and an extension shortcut collide, which one fires depends on the key, and the shortcut
page doesn't catch most of these clashes:

- **macOS:**
  - `MacCtrl+1`–`5` fire Thunderbird's Spaces.
  - `Ctrl+Alt+M` (⌘⌥M) fires *Move to Folder Again*.
  - `Ctrl+1` (⌘1) fires the extension but replaces tab selection.
- **Windows:** `Alt+1`–`5` are the Spaces shortcuts.
- **Free in the tests:** `Alt+1` on macOS and `Ctrl+Alt+Y`.

Choose new defaults that are free on every platform before shipping (for example `Alt+Shift+<digit>` or
`Ctrl+Alt+<digit>`, then verify them with the Marionette harness). See
[experiment-builtin-shortcut-lookup.md](../docs/experiment-builtin-shortcut-lookup.md) §3–4 for the precedence rules.
