# Archive This

A Thunderbird add-on for filing mail with the keyboard:

- **Run your filters on demand.** One key runs your Thunderbird message filters on the selected messages. Messages that
  match nothing stay selected. If a single message matches nothing, Thunderbird's filter editor opens, filled in from
  that message.
- **Pick folders by typing.** Press a key, type a few letters of a folder's name, and press Enter to move or copy the
  messages, or to go to the folder. The picker learns which folders you choose.
- **Bind any key to any folder.** Keys without modifiers work too, such as 9 for "move to Receipts".

![Folder picker](submission/screenshots/macos/1-folder-picker.png)

## Install
Requires Thunderbird 148 or later. The released version is on
[addons.thunderbird.net](https://addons.thunderbird.net/thunderbird/addon/archive-this/).
> [!NOTE]
> Version 2.0.0 has not been submitted for review yet -- I need to review it more carefully
> before it is ready. If you are feeling brave, you can install this version from the
> "releases" section on the right.

To build the add-on yourself you need Node.js 22.2 or later, and nothing else:

```sh
make build        # or: node tools/build.mjs; writes dist/archive_this-<version>-tb.xpi
```

In Thunderbird, open **Add-ons and Themes**, choose **Install Add-on From File…** from the gear menu, and pick the
`.xpi` file. Thunderbird will say that the add-on has full, unrestricted access. It says this about every add-on that
includes an [Experiment API](https://developer.thunderbird.net/add-ons/mailextensions/experiments). This one needs
them to run message filters, to support keys without modifiers, and to import settings from version 1.x.

Upgrading from 1.x? Your settings are imported automatically. The [release notes](RELEASE-NOTES.md) say what works
differently.

## Use

| Default key | Action |
|---|---|
| Ctrl+Alt+F | run the filters on the selected messages |
| Ctrl+Alt+V | move them to a folder you pick |
| Ctrl+Alt+C | copy them to a folder you pick |
| Ctrl+Alt+G | go to a folder you pick |

On macOS, use Command instead of Ctrl. If Thunderbird already uses one of these keys, the add-on chooses another. You
can change the keys and add more in the add-on's options. The actions are also in the message list's context menu.

Only filters with **Manually Run** ticked under "Apply filter when" (**Tools › Message Filters**) are run, and only
those of the account that the message is in. All filter actions work except "Fetch Body from POP Server". Filters that
reply to or forward messages send mail when you run them.

## Privacy
Archive This collects nothing and makes no network connections of its own. See the
[privacy policy](submission/privacy-policy.txt).

## Development
- `addon/` is the add-on: plain JavaScript, with no build step other than zipping.
  [submission/reviewer-notes.md](submission/reviewer-notes.md) says where to start reading, and why each Experiment is
  needed.
- `make test`: unit tests.
- `make e2e`: end-to-end tests in a real Thunderbird with a throwaway profile. They never touch your own. Add
  `MOZ_HEADLESS=1` to run them without windows, and `TB=<path>` to use another Thunderbird.
- `make` lists the other commands.
- [docs/](docs/) describes the three Experiments, and what similar APIs in Thunderbird could look like:
  [messageFilters](docs/messageFilters.md), [extendedCommands](docs/extendedCommands.md) and
  [archiveThisLegacy](docs/archiveThisLegacy.md).
- [.context/](.context/CONTEXT.md) has notes on the design, and on testing with
  [Marionette](.context/testing-with-marionette.md) and [on Linux](.context/testing-on-linux.md).

Tested with Thunderbird 153.9.0 ESR and 162.0 on macOS and Linux, and 148.0.1 and 163.0 beta 4 on macOS, with local folders. The
filter actions for POP accounts and for sending mail were only tested on macOS. Not tested yet: Windows, and IMAP accounts while connected to a server.

## Archive This 1.x
[v1/](v1/) has the old version, for Thunderbird 68, with its history. It is no longer maintained. `make` in that folder
builds it. The tag [v1.5.0.0](https://github.com/adamroach/tb-archive-this/tree/v1.5.0.0) is the last state of the
repository before version 2.0.

## License
[Mozilla Public License 2.0](LICENSE). Translators are credited on the options page.
