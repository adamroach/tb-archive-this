# Experiment `extendedCommands`: keyboard shortcuts as flexible as Thunderbird's own

- **Code:** [parent.js](../addon/experiments/extendedCommands/parent.js),
  [schema.json](../addon/experiments/extendedCommands/schema.json)
- **Proposed for Thunderbird:** yes, as an API or as additions to `commands`
- **Evidence:** behavior tested on Thunderbird 148 (macOS); the source it depends on was checked again in 153.9 ESR and
  162. The Experiment itself is tested on 148, 153.9 ESR, 162 and 163 beta 4.

## The problem
Thunderbird is fast to use because single keys do the work: `A` archives, `J` marks as junk, `1` to `9` set tags.
Add-ons can't offer the same. The only keyboard API is `commands`, and it has three limits.

1. **It rejects most of the keys Thunderbird uses.** Not allowed are:
   - keys without a modifier, or with only Shift (`M`, `1`, `Shift+M`), except function keys;
   - three or more modifiers (`Ctrl+Alt+Shift+M`), and the Windows/Super key;
   - most punctuation and editing keys (`/`, `[`, `-`, Backspace, Enter).

   In a browser this protects web pages. In a mail window, Thunderbird itself uses such keys throughout.
2. **Commands are a fixed list in the manifest.** `commands.update()` can change the key of a command, but not add one.
   Users can't have one key per folder, tag or template.
3. **Nobody can tell whether a shortcut is free.** `commands.getAll()` lists only the add-on's own commands, and
   `commands.update()` doesn't check for conflicts. Which side wins a conflict depends on internals (see below), so a
   shortcut can silently do nothing, or silently replace a function of Thunderbird.

No other API sees key presses in the folder pane, message list or message header. Content and message display scripts
only run in the message body, and extension pages only see keys while they have the focus.

## Who needs this
- **Filing and triage:** "press 1 to 9 to file into a folder" (Archive This, and add-ons like Quick Folder Move).
- **Navigation** in the style of Gmail or Vim: `j`, `k`, `e`, `#`.
- **Tags and templates:** one key for each of the user's own.
- **Accessibility:** for people who find a mouse slow, painful or impossible to use, a key can replace the hardest
  parts of handling mail: dragging a message to a small target in a long folder list, or steering through nested menus.
  That is one key press instead of a series of precise movements, for every message. It only works if the user can have a
  key for each thing they do often, such as each folder they file to. Single keys help further: Sticky Keys makes
  combinations possible, but each modifier is still another key press.
- **Any add-on with configurable shortcuts** needs to warn about conflicts.

## The API
| Member | What it does |
|---|---|
| `setAll(commands)` | Replaces all shortcuts of the add-on. A command is `{name, shortcut}`. |
| `lookup(shortcut)` | Returns the labels of everything else the shortcut would trigger, such as `["As Spam"]` for `J`. A label can be empty. An empty array means that the shortcut is free. |
| `onCommand(name, tab)` | Fires when a shortcut is pressed, with the tab in which it was pressed. Wakes a suspended background. |

A shortcut is zero or more of the modifiers `Ctrl`, `MacCtrl`, `Alt`, `Shift` and `Meta`, and a key, joined with `+`.
As in `commands`, `Ctrl` is Command on macOS. `Tab` and `Escape` can't be used, as people need them to move the focus and
to close things.

## How it behaves
- **Thunderbird always wins.** A shortcut that Thunderbird uses in a window stays inactive there. So do the keys that
  move around in lists, such as the arrow keys and Space. If two commands have the same shortcut, the first gets it.
- **Only where mail is shown:** in folder and message tabs and in message windows. Not in compose windows, the calendar,
  the address book or the settings.
- **Typing is safe.** Shortcuts without Ctrl, Alt or Meta are off while a text field has the focus.
- **Nothing is stored.** Shortcuts last until the add-on stops. It passes them to `setAll()` whenever it starts.
- **Cleanup:** when the add-on stops, its keys and listeners are removed from all windows.

Like `commands`, the implementation adds a `<keyset>` with `<key>` elements to each window. Letters match on `keypress`,
as Thunderbird's own keys do. Other keys match on `keydown` by key code, because the character they type changes with
the modifiers and the keyboard layout.

`lookup()` finds `<key>` elements of Thunderbird and of other add-ons, the shortcuts in Thunderbird's `ShortcutsManager`
(such as those of the Spaces toolbar), and a short list of keys that are handled in code and registered nowhere.

## Privacy and abuse
- The add-on only learns that one of its own shortcuts was pressed, never about other keys or text. It can't log keys.
- It can't take a shortcut away from Thunderbird.
- `lookup()` can return the name of another add-on, so an add-on could use it to find out what is installed. A built-in
  API could leave the name out, or require the `management` permission for it. Archive This
  only uses it to show conflicts in its options.

## Evidence

### `commands` rejects these shortcuts
The manifest and `commands.update()` both use `ShortcutUtils.validate()`, which returns `MODIFIER_REQUIRED` for none or
only Shift, and `INVALID_COMBINATION` for three or more. Thunderbird adds no checks of its own, and no way around these.
Results of `commands.update()` on Thunderbird 148:

| Shortcut | Result |
|---|---|
| `1`, `M`, `Shift+M`, `Shift+1` | rejected |
| `Ctrl+Alt+Shift+M`, `Meta+M` | rejected |
| `Ctrl+Slash`, `Ctrl+Backspace`, `Ctrl+Enter` | rejected |
| `Alt+Shift+M`, `Ctrl+Comma`, `Ctrl+Space`, `F5`, `Shift+F5` | accepted |

### Conflicts are unpredictable and hard to detect
"Manage Extension Shortcuts" in the Add-ons Manager does check for conflicts, but only when the user types a shortcut
there, and it misses many. It looks for a `<key>` in the main window whose `modifiers` attribute is exactly the expected
string, so it doesn't find `"accel, shift"` (with a space), nor anything handled in JavaScript. Results on Thunderbird 148
(macOS), with shortcuts from the `commands` API:

| Shortcut | Used by Thunderbird for | Found by the Add-ons Manager | What ran |
|---|---|---|---|
| `Ctrl+1` | first tab | yes | the **add-on** |
| `MacCtrl+1` | Mail space | no | Thunderbird |
| `Ctrl+Shift+G` | find previous | no | Thunderbird |
| `Ctrl+Alt+M` | move to folder again | no | Thunderbird |
| `Ctrl+K` | search | yes | Thunderbird |

Thunderbird usually wins because its keysets come first in the document. The add-on won `Ctrl+1` because `commands`
handles digits on `keydown`, before Thunderbird's `keypress`. `extendedCommands` avoids this by leaving out shortcuts
that Thunderbird uses.

## What a built-in API could do differently
- Extend `commands` instead of adding a namespace: allow commands to be added at run time, and allow more keys for
  commands that are limited to mail views.
- Let add-ons choose where a shortcut is active, such as the message list only, or the calendar.
- List all shortcuts, not just look one up. Help pages and remapping add-ons need this.
- Say where a conflict comes from (Thunderbird or an add-on), not just its label.
- Show the shortcuts in "Manage Extension Shortcuts", and fix the conflict check there. This would help all add-ons.
- Build on `ShortcutsManager`, if Thunderbird's own shortcuts move there.
