# Notes to the reviewer

**What it does.** Archive This files mail with the keyboard. One key runs the user's own Thunderbird message filters on
the selected messages; others move them to a fixed folder, or open a folder picker to type into. Version 2.0 is a
rewrite of the XUL add-on Archive This 1.x and imports its settings.

**Source.** The package contains the original source: nothing is minified, generated or from third parties, except that
`_locales/` is converted from the translations of 1.x (`tools/convert-locales.mjs`). The build (`node tools/build.mjs`)
only zips the folder `addon/`. Repository: https://github.com/adamroach/tb-archive-this (its folder `v1/` is the old
version, and not in the package)

**Where to start reading.**
1. `background/main.js`: how events are connected to actions.
2. `background/actions.js`: what each key or menu item does.
3. `experiments/messageFilters/parent.js` (450 lines): runs and creates filters.
4. `experiments/extendedCommands/parent.js` (384 lines): keyboard shortcuts.
5. `experiments/archiveThisLegacy/parent.js` (95 lines): reads the settings of 1.x.

**Why three Experiments.**

`messageFilters`: no WebExtension API gives access to message filters. It has four functions: run the manual filters of
an account on given messages, add filters (for the import), open Thunderbird's filter editor with a filter filled in,
and open the Message Filters window. It runs the filters itself instead of calling Thunderbird's "Run Filters on
Message", because that command doesn't report which messages matched, and ignores conditions on headers such as List-Id
(bug 622307). The actions follow `nsMsgFilterAfterTheFact::ApplyFilter()` in Thunderbird's `nsMsgFilterService.cpp`.

Some of these actions also exist as WebExtension APIs: move, copy, delete, mark as read, unread, starred or junk, and tag.
The Experiment runs them too, because a filter is a list of actions that run in order, and can mix these with actions
that have no API, such as setting the priority, ignoring a thread or replying with a template. Splitting one filter
between the Experiment and the background would make its order and its error handling harder to get right, and to
review. Everything outside of filters uses the standard APIs: the keys and menu items that move or copy messages call
`messages.move()` and `messages.copy()`.

Other add-ons that file mail could use the user's filters in the same way, instead of each bringing its own rules. We
hope that Thunderbird adds an API for this too ([bug 1590025](https://bugzilla.mozilla.org/show_bug.cgi?id=1590025) asks
for one). Details and ideas: https://github.com/adamroach/tb-archive-this/blob/main/docs/messageFilters.md

`extendedCommands`: Thunderbird itself is fast to use because single keys do the work: A archives, J marks as junk, 1 to 9
set tags. Add-ons can't offer the same. The `commands` API has three limits:
- Except for function keys, it rejects shortcuts without Ctrl or Alt (or Command on macOS). That makes sense in a
  browser, where keys belong to web pages, but less so in a message list, where Thunderbird uses such keys throughout.
- Its commands are a fixed list in the manifest, so users can't add their own, such as one key per folder.
- It can't tell which shortcuts are already in use, so an add-on can't warn about conflicts.

None of this is specific to Archive This. Any add-on for sorting, tagging or navigating mail has the same need. It
matters most for accessibility: for people who find a mouse slow, painful or impossible to use, one key press can
replace dragging a message to a small target in a long folder list, or steering through nested menus, for every message.
That takes a key for each thing they do often, which `commands` can't offer.

We therefore kept this Experiment general: it knows nothing about folders or filters, only names, shortcuts and an
event, much like `commands`. We hope that Thunderbird adds a similar
API, for the benefit of many add-ons, and would gladly switch to it. Details, and ideas for such an API:
https://github.com/adamroach/tb-archive-this/blob/main/docs/extendedCommands.md

Like `commands`, the Experiment adds a `<keyset>` to the main and message windows. It never overrides a shortcut of
Thunderbird, and keys without modifiers are off while a text field has focus.

`archiveThisLegacy`: one function that reads the preferences `archive-this.*` and the file `archive_this.sqlite` in the
profile. It never changes or deletes them.

When the add-on is disabled, removed or updated, the Experiments remove the keysets and listeners, close filter editors
they opened and invalidate the startup cache.

**Changes to Thunderbird's data.**
- Importing 1.x settings adds one filter per rule to the account of its destination folder. They only run manually.
- Filters on a header such as List-Id need it in `mailnews.customHeaders`, the filter editor's list of headers. The
  add-on adds it there, and takes it back if the user cancels the filter editor.
- Nothing else is changed except by the user's filters and commands. Filters and headers stay after the add-on is
  removed, as they are the user's.

**Filters can send or delete mail.** If a filter of the user has the action "Reply with Template" or "Forward Message
to", running it sends mail, as in Thunderbird itself. The same goes for the two delete actions. The add-on never adds
such actions: the filters it creates only move messages. "Fetch Body from POP Server" is the one action not supported;
the user gets a notification if a message would need it.

**Privacy.** The add-on collects nothing and makes no network connections of its own. Settings and the folders chosen in
the picker are in `storage.local`. "File Bug Report" in the options opens a draft to the developer with the key bindings
(including folder names), the number of imported rules, account types, Thunderbird version, operating system and
language. Only the user can send it.

**Permissions.**

| Permission | Used for |
|---|---|
| accountsRead | listing accounts and folders in the picker and options |
| messagesRead | finding the selected messages; reading headers to fill in a new filter |
| messagesMove | moving and copying messages |
| menus | the submenu in the message list's context menu |
| notifications | telling the user when a filter or command failed |
| storage | settings, and the folders chosen in the picker |

**How to test.** Local Folders with a few messages in the Inbox and one other folder are enough.
1. Install the add-on. The default keys are Ctrl+Alt+F (run filters), V (move), C (copy) and G (go to folder), with
   Command instead of Ctrl on macOS. If one is taken, the options show another.
2. In Tools > Message Filters, create a filter for Local Folders that moves messages from one sender to the other
   folder. Under "Apply filter when", tick only "Manually Run".
3. Select several messages, one of them from that sender, and press Ctrl+Alt+F. It moves; the others stay selected.
4. Select a single message that doesn't match and press Ctrl+Alt+F. Thunderbird's filter editor opens, filled in. Cancel
   it: no filter is added.
5. Select a message and press Ctrl+Alt+V. Type part of a folder name and press Enter.
6. In the options, add a binding that moves messages to a folder, with the key 9 and no modifiers. Select a message and
   press 9: it moves. With the cursor in the Quick Filter box, 9 only types a 9.
7. Disable the add-on: the keys do nothing. Enable it: they work again.

**Tested with** Thunderbird 148.0.1, 153.9.0 ESR, 162.0 and 163.0 beta 4 on macOS, and 153.9.0 ESR and 162.0 on
Linux (X11 and Wayland), with local folders. The
actions for POP accounts and for sending mail were tested on macOS with local test servers. The import was
tested with a copy of a real profile that had 1.5.0.0 installed, and with 1.x settings written to a new profile. Not tested yet: Windows, and IMAP
accounts while connected to a server.
