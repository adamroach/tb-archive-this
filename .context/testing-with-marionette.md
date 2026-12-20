# Testing / debugging against Thunderbird with Marionette

Verified 2026-12-19 on Thunderbird 153.9.0esr and 162.0 (macOS). Tools live in [marionette/](marionette/); they need
only `python3` (no pip packages) and `nc`.

**Never use the user's real profile.** Always use a throwaway one (`start-tb.sh` creates it).
Put it in the session scratchpad (set `TMPDIR`) or under `/tmp`.

## Quick start
```sh
cd .context/marionette
TMPDIR=<scratch dir> ./start-tb.sh 2829          # port, [profile dir]; prints pid/profile/log, waits for port
python3 -I mn.py --port 2829 js 'return Services.appinfo.version'
python3 -I mn.py --port 2829 jsfile seed-mail.js '{"folders":["Archive","Lists/tb-dev"],"messages":[{"folder":"Inbox","raw":"From: A <a@x.com>\nTo: me@x.com\nSubject: hi\nList-Id: <tb-dev.x.com>\nMessage-ID: <1@x.com>\nDate: Mon, 1 Jan 2024 00:00:00 +0000\n\nbody\n"}]}'
python3 -I mn.py --port 2829 install /abs/path/to/addon-dir   # temporary add-on (dir or .xpi); prints id
python3 -I mn.py --port 2829 jsfile bg-eval.js '"<addon-id>"' '"return (await messenger.mailTabs.getSelectedMessages()).messages.map(m => m.subject)"'
python3 -I mn.py --port 2829 screenshot /abs/out.png         # then Read the PNG to see the UI
python3 -I mn.py --port 2829 quit
```
`-headless` also works (add it to the launch line in start-tb.sh) when no visible window is needed (screenshots in headless mode not yet verified).
Pick a port other than 2828 if another agent or session may already be running Thunderbird.
Each `mn.py` call opens a new connection and session; that's fine.

## What each piece does
- **start-tb.sh**: also used inside the Linux container (Thunderbird path from `$TB`). Writes `user.js` into the
  profile, then launches
  `thunderbird -profile <dir> -no-remote -marionette -remote-allow-system-access`.
  - `-remote-allow-system-access` is **required** on current versions. Without it, switching to chrome context fails
    with "System access is required". 153+ also needs `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` in the environment.
  - `MOZ_CRASHREPORTER_DISABLE=1`: no crash dialogs on the user's screen.
  - Prefs it sets:
    - `marionette.port`
    - console to stdout (`devtools.console.stdout.chrome/content`, `browser.dom.window.dump.enabled`), so add-on
      `console.log` output and errors land in the log file `<profile>/../tb-<port>.log`. Grep it.
    - `extensions.webextensions.remote=false`: extension pages run in the parent process so `bg-eval.js` can reach
      the background page. Set `TB_EXT_REMOTE=true` for realistic out-of-process behavior; `bg-eval.js` then
      won't work.
    - first-run, update and telemetry suppression; `xpinstall.signatures.required=false`.
  - Thunderbird starts with no accounts; the 3-pane window still opens.
- **mn.py**: minimal Marionette protocol client (length-prefixed JSON over TCP;
  `[0,id,cmd,params]` → `[1,id,error,result]`).
  - It always switches to **chrome context** and wraps scripts in an async function, so `await` works.
    `arguments[i]` are the JSON args. Use `return`.
  - Library use: `from mn import Marionette` (`.js()`, `.install()`, `.screenshot()`, `.send(cmd, params)` for any
    other Marionette command).
- **seed-mail.js**: creates "Local Folders" (account key `account1` in a fresh profile), creates nested folders, and
  appends raw RFC 822 messages via `nsIMsgLocalMailFolder.addMessage`. Pass messages **without** an mbox `From -` line:
  `addMessage` writes it, and a second one corrupts the message so moves silently fail. The script strips one. Returns folder URIs and counts. WebExtension
  folder ids look like `account1://Inbox`, `account1://Lists/tb-dev`.
- **bg-eval.js**: runs an async function body inside an add-on's **background page** with its `messenger`/`browser`
  APIs and globals.
  - It goes through `ExtensionParent.GlobalManager.getExtension(id).views` → background `xulBrowser.contentWindow`,
    then evaluates in a `Cu.Sandbox` that uses the page as prototype. The page CSP blocks `Function`/`eval`, which
    the sandbox avoids.
  - `arg` holds the third CLI argument. The result is JSON round-tripped.
  - An MV3 background (event page) may be suspended when idle. If it says "no background view", trigger an event or
    re-run `install`.
- **Reloading after a code change**: run `install` again with the same path. That replaces the temporary add-on
  (verified).

## Useful chrome-context snippets (TB 148)
```js
const win = Services.wm.getMostRecentWindow("mail:3pane");
const tabmail = win.document.getElementById("tabmail");
const about3Pane = tabmail.currentAbout3Pane;                  // folder pane + thread pane document
about3Pane.displayFolder(MailServices.folderLookup.getFolderForURL(uri));
about3Pane.threadTree.selectedIndex = 0;                       // select a row (wait ~500ms after displayFolder)
about3Pane.gDBView.getSelectedMsgHdrs().map(h => h.mime2DecodedSubject);
WebExtensionPolicy.getByID(id).mozExtensionHostname;           // moz-extension://<uuid>/ for the add-on
```
Message filters (TB 148, used for builtin-filters.md):
```js
const list = MailServices.accounts.localFoldersServer.getFilterList(null);
const f = list.createFilter("name"); f.enabled = true;
f.filterType = Ci.nsMsgFilterType.Manual | Ci.nsMsgFilterType.Archive;
const t = f.createTerm(); t.attrib = Ci.nsMsgSearchAttrib.OtherHeader + 1; t.arbitraryHeader = "List-Id"; // or t.attrib = Ci.nsMsgSearchAttrib.Sender
t.op = Ci.nsMsgSearchOp.Contains; const v = t.value; v.attrib = t.attrib; v.str = "tb-dev"; t.value = v; t.booleanAnd = true;
f.appendTerm(t);
const a = f.createAction(); a.type = Ci.nsMsgFilterAction.MoveToFolder; a.targetFolderUri = destUri; f.appendAction(a);
list.insertFilterAt(0, f); list.saveToDefaultFile();
list.loggingEnabled = true;                         // writes <server dir>/filterlog.html
about3Pane.goDoCommand("cmd_applyFiltersToSelection"); // after selecting rows; "cmd_applyFilters" = run on folder
f.MatchHdr(hdr, folder, folder.msgDatabase, "List-Id: <x>\0"); // dry-run match with raw headers
```
Check results through `folder.msgDatabase.enumerateMessages()` or the mbox files on disk.

Keyboard shortcuts: `press-key.js` (trusted key presses through nsITextInputProcessor; bypasses the OS keyboard
layer). In tests use `lib.press()`, which picks the right method per platform.

## Add-on E2E scenarios (test/e2e)
Platform-neutral: the same scripts run locally (macOS) or in the Linux container (`E2E_LINUX=x11|wayland`, see
[testing-on-linux.md](testing-on-linux.md)).
- `lib.py`:
  - `start(port, name)`: fresh profile under `$E2E_DIR` (or a fresh container when `E2E_LINUX` is set); refuses a
    busy port.
  - `script`, `bg` (bg-eval with retries), `wait_for`, `xpi` (builds), `window_shot`, `check`.
  - `press(m, "Ctrl+Alt+F")`: presses a shortcut in the extendedCommands grammar. Locally it uses press-key.js
    (on macOS Ctrl = ⌘); in the container it sends real key events (xdotool / wtype).
  - `is_mac(m)` for platform-specific expectations; `in_container(cmd)` (Linux only).
- `window-shot.js`: PNG of a specific window (popup or dialog) via `drawSnapshot`. `mn.py screenshot` only captures
  the current (main) window. `tools/compose-shot.js` composes several windows into one image (used by
  `tools/screenshots.py`).
- Run: `E2E_DIR=<scratch> python3 test/e2e/test_migration.py 2843`, `test_actions.py 2844 [shot dir]`,
  `test_regressions.py 2845` and `test_filter_actions.py 2846`.
  - Locally, on failure Thunderbird keeps running; quit it with `mn.py --port N quit`.
  - Containers are removed at exit unless `E2E_KEEP=1`.
- With `extensions.webextensions.remote=false`, extension pages in about:addons (inline options) and in content
  tabs get **no WebExtension APIs**; popup windows do. Open the options page with `windows.create({type:"popup"})`
  in tests, and don't `await` it through `bg`.
- `drawSnapshot` doesn't capture the message pane's content: hide it (`mailTabs.update(..., {messagePaneVisible:
  false})`) for screenshots.
- Custom-header filter terms come back with `arbitraryHeader` lowercased.
