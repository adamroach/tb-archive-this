#!/usr/bin/env python3
"""E2E: one section per bug found in the December 2026 submission review.
Usage: test_regressions.py [port]
"""
import sys, time
from lib import ADDON_ID, start, script, bg, commands, wait_for, xpi, check, press

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 2845
m, profile = start(PORT, "regressions")


def msg(n, frm, subject, extra=""):
    return {"folder": "Inbox", "raw": f"From: {frm}\r\nTo: me@example.com\r\nSubject: {subject}\r\n{extra}"
            f"Message-ID: <{n}@example.com>\r\nDate: Mon, 1 Jan 2024 00:0{n}:00 +0000\r\n\r\nbody {n}\r\n"}


local = script(m, "seed-mail.js", {
    "folders": ["Archive", "Parent/Child", "Other/Child", "Doomed"],
    "messages": [msg(1, "A <a@example.org>", "one"), msg(2, "B <b@example.org>", "two"),
                 msg(3, "C <c@example.org>", "three")],
})["folders"]
m.install(xpi())
wait_for(lambda: bg(m, "return (await browser.storage.local.get('migration')).migration;"), what="first-run setup")


def folder_target(path):
    return {"folder": {"id": f"account1:/{path}", "accountId": "account1", "path": path}}


def set_bindings(*bindings):
    bg(m, "await browser.storage.local.set({bindings: arg}); return 1;", list(bindings))


def get_bindings():
    return {b["id"]: b for b in bg(m, "return (await browser.storage.local.get('bindings')).bindings;")}


def move_to(id, shortcut, path="/Archive"):
    return {"id": id, "shortcut": shortcut, "action": "moveTo", "target": folder_target(path)}


def notifications():
    return [n["message"] for n in bg(m, "return Object.values(await browser.notifications.getAll());")]


def clear_notifications():
    """Also needed before pressing keys on Wayland, where Thunderbird's own alert window takes the focus."""
    bg(m, """for (const id of Object.keys(await browser.notifications.getAll())) {
  await browser.notifications.clear(id);
}
return 1;""")
    time.sleep(0.5)


def select(subjects):
    return bg(m, """
const tab = (await browser.mailTabs.query({active: true, currentWindow: true}))[0];
await browser.mailTabs.update(tab.id, {displayedFolderId: 'account1://Inbox'});
const ids = (await browser.messages.list('account1://Inbox')).messages.filter(x => arg.includes(x.subject)).map(x => x.id);
await browser.mailTabs.setSelectedMessages(tab.id, ids);
await new Promise(r => setTimeout(r, 500));
return ids.length;""", subjects)


def subjects(folder):
    return sorted(bg(m, "return (await browser.messages.list(arg)).messages.map(x => x.subject);", folder))


# --- Disable and re-enable: shortcuts come back ---
set_bindings(move_to("a", "Alt+Shift+A"))
wait_for(lambda: commands(m) == ["a"], what="binding registered")
m.js("""const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const addon = await AddonManager.getAddonByID(arguments[0]);
await addon.disable();
await addon.enable();""", [ADDON_ID])
wait_for(lambda: commands(m) == ["a"], what="shortcuts after disable and enable")
select(["one"])
press(m, "Alt+Shift+A")
wait_for(lambda: subjects("account1://Archive") == ["one"], what="binding after disable and enable")
check(True, "shortcuts work after disabling and enabling the add-on")

# --- Swapping two shortcuts ---
set_bindings(move_to("a", "Alt+Shift+1"), move_to("b", "Alt+Shift+2"))
wait_for(lambda: commands(m) == ["a", "b"], what="two bindings")
set_bindings(move_to("a", "Alt+Shift+2"), move_to("b", "Alt+Shift+2"))
wait_for(lambda: commands(m) == ["a"], what="first of two duplicates")
set_bindings(move_to("a", "Alt+Shift+2"), move_to("b", "Alt+Shift+1"))
wait_for(lambda: commands(m) == ["a", "b"], what="swapped bindings")
check(True, "two bindings can swap shortcuts")

# --- Keys without modifiers don't swallow what is typed into a text field ---
set_bindings(move_to("slash", "Slash"), move_to("zero", "0"), move_to("q", "Q"),
             move_to("shift-a", "Shift+A"))
wait_for(lambda: commands(m) == ["q", "shift-a", "slash", "zero"], what="bare keys")
KEYS = {"a": ("KeyA", 65), "q": ("KeyQ", 81), "/": ("Slash", 191), "0": ("Digit0", 48), "7": ("Digit7", 55), "A": ("KeyA", 65)}
select(["two"])
script(m, "press-key.js", {"focus": "searchInput", "presses": [
    {"key": k, "code": KEYS[k][0], "keyCode": KEYS[k][1], "mods": ["Shift"] if k == "A" else []} for k in "aq/07A"]})
typed = m.js("""const win = Services.wm.getMostRecentWindow("mail:3pane");
const input = Services.focus.focusedElement;
const value = input.value;
input.value = "";
return value;""")
check(typed == "aq/07A", f"typing in the search field keeps every character: {typed!r}")
check(subjects("account1://Archive") == ["one"], "typing runs no binding")
press(m, "0")
wait_for(lambda: subjects("account1://Archive") == ["one", "two"], what="bare key in the message list")
check(True, "a bare digit works in the message list")

# --- Folder changes are followed ---
RENAME = """const root = MailServices.folderLookup.getFolderForURL(arguments[0]);
for (const [path, name] of arguments[1]) {
  let folder = root;
  for (const part of path.split("/")) folder = folder.getChildNamed(part);
  folder.rename(name, null);
}"""
ROOT_URI = "mailbox://nobody@Local%20Folders"
set_bindings(move_to("p", "Alt+Shift+1", "/Archive"), move_to("d", "Alt+Shift+2", "/Doomed"))
wait_for(lambda: commands(m) == ["d", "p"], what="folder bindings")
m.js(RENAME, [ROOT_URI, [["Archive", "Archive2"], ["Doomed", "Doomed2"]]])
wait_for(lambda: {k: b["target"]["folder"]["path"] for k, b in get_bindings().items()} == {"p": "/Archive2", "d": "/Doomed2"},
         what="both renames followed")
check(True, "two renames in a row are both followed")
set_bindings(move_to("c", "Alt+Shift+1", "/Parent/Child"))
wait_for(lambda: commands(m) == ["c"], what="subfolder binding")
m.js(RENAME, [ROOT_URI, [["Parent", "Parent2"]]])
wait_for(lambda: get_bindings()["c"]["target"] == folder_target("/Parent2/Child"), what="parent rename followed")
select(["three"])
press(m, "Alt+Shift+1")
wait_for(lambda: subjects("account1://Parent2/Child") == ["three"], what="move to the subfolder")
check(True, "renaming a folder keeps the bindings of its subfolders")

# --- A deleted folder isn't followed into the trash ---
set_bindings(move_to("d", "Alt+Shift+1", "/Doomed2"), move_to("c", "Alt+Shift+2", "/Other/Child"))
wait_for(lambda: commands(m) == ["c", "d"], what="binding to the folder to delete")
m.js("""const root = MailServices.folderLookup.getFolderForURL(arguments[0]);
const trash = root.getFolderWithFlags(Ci.nsMsgFolderFlags.Trash);
MailServices.copy.copyFolder(root.getChildNamed("Doomed2"), trash, true, null, null);""", [ROOT_URI])
wait_for(lambda: bg(m, "return (await browser.folders.query({path: '/Trash/Doomed2'})).length;"), what="folder in the trash")
time.sleep(1)
check(get_bindings()["d"]["target"] == folder_target("/Doomed2"), "a binding doesn't follow its folder into the trash")

# --- A message opened from a file has no folder ---
PICKERS = """return [...Services.wm.getEnumerator(null)].filter(w =>
    w.document.querySelector("browser")?.currentURI?.spec.includes("/ui/picker/picker.html")).length;"""
PICKER_DOC = """const win = [...Services.wm.getEnumerator(null)].find(w =>
    w.document.querySelector("browser")?.currentURI?.spec.includes("/ui/picker/picker.html"));
const doc = win?.document.querySelector("browser").contentDocument;
"""
set_bindings({"id": "pick", "shortcut": "Alt+Shift+3", "action": "picker", "mode": "move"})
wait_for(lambda: commands(m) == ["pick"], what="picker binding")
bg(m, """const file = new File([arg], "x.eml", {type: "message/rfc822"});
await browser.messageDisplay.open({file, location: "tab", active: true}); return 1;""", msg(9, "F <f@x.org>", "file")["raw"])
time.sleep(1)
press(m, "Alt+Shift+3", focus=None)
time.sleep(1.5)
check(m.js(PICKERS) == 0, "no picker for a message opened from a file")
bg(m, "const [tab] = await browser.tabs.query({active: true, currentWindow: true}); await browser.tabs.remove(tab.id); return 1;")

# --- The picker closes even if the action fails ---
def open_picker():
    press(m, "Alt+Shift+3")
    wait_for(lambda: m.js(PICKER_DOC + "return doc?.querySelectorAll('.fp-list li').length;"), what="picker window")


def pick(text):
    m.js(PICKER_DOC + """const input = doc.querySelector(".fp-search");
input.value = arguments[0];
input.dispatchEvent(new doc.defaultView.Event("input"));
doc.getElementById("ok").click();""", [text])


script(m, "seed-mail.js", {"folders": [], "messages": [msg(4, "D <d@example.org>", "four")]})
select(["four"])
open_picker()
m.js("""const inbox = MailServices.folderLookup.getFolderForURL(arguments[0]).getChildNamed("Inbox");
const hdr = [...inbox.msgDatabase.enumerateMessages()].find(h => h.mime2DecodedSubject == "four");
inbox.deleteMessages([hdr], null, true, false, null, false);""", [ROOT_URI])
pick("Archive2")
wait_for(lambda: m.js(PICKERS) == 0, what="picker closing")
check(len(wait_for(notifications, what="notification")) == 1, "the picker closes when the move fails, and the user is told")
clear_notifications()

# --- Search folders are offered for "go", not as a destination ---
m.js("""const { VirtualFolderHelper } = ChromeUtils.importESModule("resource:///modules/VirtualFolderWrapper.sys.mjs");
const root = MailServices.folderLookup.getFolderForURL(arguments[0]);
VirtualFolderHelper.createNewVirtualFolder("Saved", root, [root.getChildNamed("Inbox")], "ALL", false);""", [ROOT_URI])
LABELS = PICKER_DOC + "return [...doc.querySelectorAll('.fp-list li')].map(li => li.textContent);"
script(m, "seed-mail.js", {"folders": [], "messages": [msg(5, "E <e@example.org>", "five")]})
set_bindings({"id": "pick", "shortcut": "Alt+Shift+3", "action": "picker", "mode": "go"})
wait_for(lambda: get_bindings()["pick"]["mode"] == "go", what="go binding")
time.sleep(1)
select(["five"])
open_picker()
check("Local Folders/Saved" in m.js(LABELS), "go-to picker offers a search folder")
m.js(PICKER_DOC + "doc.getElementById('cancel').click();")
wait_for(lambda: m.js(PICKERS) == 0, what="picker closing")
set_bindings({"id": "pick", "shortcut": "Alt+Shift+3", "action": "picker", "mode": "move"})
time.sleep(1)
open_picker()
labels = m.js(LABELS)
check("Local Folders/Archive2" in labels and "Local Folders/Saved" not in labels, "move picker leaves the search folder out")
m.js(PICKER_DOC + "doc.getElementById('cancel').click();")
wait_for(lambda: m.js(PICKERS) == 0, what="picker closing")

# --- Failures are shown ---
clear_notifications()
set_bindings(move_to("gone", "Alt+Shift+4", "/Nowhere"))
wait_for(lambda: commands(m) == ["gone"], what="binding to a missing folder")
select(["five"])
press(m, "Alt+Shift+4")
wait_for(lambda: notifications() == ["INVALID FOLDER: /Nowhere"], what="notification")
clear_notifications()
check("five" in subjects("account1://Inbox"), "a binding to a missing folder moves nothing and says so")
clear_notifications()
script(m, "make-filter.js", {"server": "Local Folders", "name": "lost", "target": ROOT_URI + "/Nowhere",
                             "terms": [{"header": "subject", "op": "contains", "value": "five"}]})
set_bindings({"id": "run", "shortcut": "Alt+Shift+5", "action": "runFilters"})
wait_for(lambda: commands(m) == ["run"], what="run filters binding")
select(["five"])
press(m, "Alt+Shift+5")
wait_for(lambda: notifications() == ['Filter "lost": INVALID FOLDER'], what="notification")
check(True, "a filter whose target folder is gone says so")
clear_notifications()

# --- Cancelling the prefilled filter editor changes nothing ---
HEADERS = "return Services.prefs.getCharPref('mailnews.customHeaders', '');"
EDITOR = "return Services.wm.getMostRecentWindow('mailnews:filtereditor')?.document.readyState == 'complete';"
script(m, "seed-mail.js", {"folders": [], "messages": [msg(6, "L <l@example.org>", "six", "X-List-Name: l1\r\n")]})
select(["six"])
press(m, "Alt+Shift+5")
wait_for(lambda: m.js(EDITOR), what="filter editor")
check(m.js(HEADERS) == "X-List-Name", "the filter editor offers the message's list header")
m.js("""const w = Services.wm.getMostRecentWindow("mailnews:filtereditor");
w.setTimeout(() => w.document.querySelector("dialog").getButton("cancel").click());""")
wait_for(lambda: not m.js(EDITOR), what="filter editor closing")
wait_for(lambda: m.js(HEADERS) == "", what="header list restored")
check(True, "cancelling the filter editor leaves the header list alone")

# --- The options page keeps keyboard focus ---
bg(m, "browser.windows.create({type: 'popup', url: '/ui/options/options.html', width: 900, height: 900}); return 1;")
OPTIONS_DOC = """const win = [...Services.wm.getEnumerator(null)].find(w =>
    w.document.querySelector("browser")?.currentURI?.spec.includes("options.html"));
const doc = win?.document.querySelector("browser").contentDocument;
"""
wait_for(lambda: m.js(OPTIONS_DOC + "return doc?.querySelectorAll('.binding').length;"), what="options page")
old = m.js(OPTIONS_DOC + """const box = doc.querySelector(".binding input[value=Alt]");
doc.defaultView.oldRow = box.closest(".binding");
box.focus();
box.click();""")
wait_for(lambda: m.js(OPTIONS_DOC + "return !doc.defaultView.oldRow.isConnected;"), what="row being replaced")
check(m.js(OPTIONS_DOC + "return doc.activeElement.value;") == "Alt", "changing a binding keeps keyboard focus")

# --- The bug report opens as a draft without private migration details ---
bg(m, """const {migration} = await browser.storage.local.get("migration");
migration.report = {filters: 1, duplicates: 0, bindings: 2,
                    skipped: [{text: "From: secret@example.org", reason: "invalidFolder"}]};
await browser.storage.local.set({migration}); return 1;""")
m.js(OPTIONS_DOC + "doc.getElementById('bug-report').click();")
BODY = """const win = Services.wm.getMostRecentWindow("msgcompose");
return win?.document.getElementById("messageEditor")?.contentDocument?.body?.innerText ?? "";"""
wait_for(lambda: "add-on:" in m.js(BODY), what="bug report draft")
body = m.js(BODY)
check("skipped: invalidFolder" in body and "secret@example.org" not in body, "bug report leaves out skipped rules")
m.js("Services.wm.getMostRecentWindow('msgcompose').close();")
m.js(OPTIONS_DOC + "win.close();")
set_bindings({"id": "run", "shortcut": "Alt+Shift+5", "action": "runFilters"})
wait_for(lambda: commands(m) == ["run"], what="run filters binding")
time.sleep(1)

# --- Disabling the add-on closes its filter editor ---
press(m, "Alt+Shift+5")
wait_for(lambda: m.js(EDITOR), what="filter editor")
m.js("""const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
await (await AddonManager.getAddonByID(arguments[0])).disable();""", [ADDON_ID])
wait_for(lambda: not m.js(EDITOR), what="filter editor closing")
check(commands(m) == [], "disabling the add-on closes the filter editor and removes the shortcuts")

m.quit()
sys.exit(1 if check.failed else 0)
