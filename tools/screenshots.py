#!/usr/bin/env python3
"""Generates the addons.thunderbird.net listing screenshots (1280x800 PNG) into submission/screenshots/.

Starts a throwaway Thunderbird profile with sample data (never a real profile), in light mode.
Usage: tools/screenshots.py [port]   (E2E_DIR: where the throwaway profile goes; E2E_LINUX=x11: Linux container)
Output: submission/screenshots/macos/ or submission/screenshots/linux/
"""
import base64, os, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "test", "e2e"))
from lib import start, script, bg, wait_for, xpi, press, LINUX  # noqa: E402

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 2846
OUT = os.path.join(ROOT, "submission", "screenshots", "linux" if LINUX else "macos")
W, H = 1280, 800
os.makedirs(OUT, exist_ok=True)

m, profile = start(PORT, "screenshots")
m.js("""Services.prefs.setIntPref("ui.systemUsesDarkTheme", 0);
Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 1);
const w = Services.wm.getMostRecentWindow("mail:3pane"); w.resizeTo(1280, 800);""")


def msg(n, frm, subject, date, extra="", body="Hello,\r\n\r\nSee the notes below.\r\n"):
    return {"folder": "Inbox", "raw": f"From: {frm}\r\nTo: Sam Rivera <sam@example.com>\r\nSubject: {subject}\r\n{extra}"
            f"Message-ID: <shot{n}@example.com>\r\nDate: {date}\r\n\r\n{body}"}


local = script(m, "seed-mail.js", {
    "folders": ["Archive", "Receipts", "Family", "Travel", "Lists/thunderbird-dev", "Lists/addons-review",
                "Lists/photography-club"],
    "messages": [
        msg(1, "Dev list <tb-dev@lists.example.org>", "Re: Message filter API proposal", "Mon, 7 Dec 2026 09:12:00 +0000",
            "List-Id: Thunderbird development <thunderbird-dev.lists.example.org>\r\n"),
        msg(2, "Bookshop <orders@shop.example.com>", "Your order has shipped", "Mon, 7 Dec 2026 08:40:00 +0000"),
        msg(3, "Alex Chen <alex@example.net>", "Photos from the weekend", "Sun, 6 Dec 2026 19:03:00 +0000",
            "List-Id: Photography club <photography-club.lists.example.org>\r\n"),
        msg(4, "Airline <noreply@air.example.com>", "Your boarding pass", "Sun, 6 Dec 2026 15:22:00 +0000"),
        msg(5, "Jordan Lee <jordan@example.org>", "Dinner on Friday?", "Sat, 5 Dec 2026 18:45:00 +0000"),
        msg(6, "Review queue <review@lists.example.org>", "3 add-ons waiting for review", "Sat, 5 Dec 2026 07:30:00 +0000",
            "List-Id: Add-on reviewers <addons-review.lists.example.org>\r\n"),
    ],
})["folders"]
script(m, "second-account.js", "Work", ["Projects/Website redesign", "Projects/Annual report", "Clients", "Invoices"])
script(m, "make-filter.js", {"server": "Local Folders", "name": "Thunderbird development list",
                             "terms": [{"header": "List-Id", "op": "contains", "value": "thunderbird-dev.lists.example.org"}],
                             "target": local["Lists/thunderbird-dev"]})

m.install(xpi())
wait_for(lambda: bg(m, "return (await browser.storage.local.get('migration')).migration;"), what="first-run setup")
bg(m, """
const {bindings} = await browser.storage.local.get('bindings');
bindings.push(
  {id: 'receipts', shortcut: 'Alt+Shift+R', action: 'moveTo',
   target: {folder: {id: 'account1://Receipts', accountId: 'account1', path: '/Receipts'}}},
  {id: 'trash', shortcut: 'Alt+Shift+Backspace', action: 'moveTo', target: {special: 'trash'}});
const now = Date.now();
await browser.storage.local.set({bindings, history: {
  'rec': [{folder: 'account1://Receipts', time: now - 5000}],
  'pro': [{folder: 'account2://Projects/Website redesign', time: now - 4000}],
  'tra': [{folder: 'account1://Travel', time: now - 3000}]}});
const tab = (await browser.mailTabs.query({active: true, currentWindow: true}))[0];
// The message pane renders in a browser that window snapshots don't capture: hide it.
await browser.mailTabs.update(tab.id, {displayedFolderId: 'account1://Inbox', messagePaneVisible: false});
return 1;""")
time.sleep(1)


def select(subject):
    bg(m, """const tab = (await browser.mailTabs.query({active: true, currentWindow: true}))[0];
const ids = (await browser.messages.list('account1://Inbox')).messages.filter(x => x.subject == arg).map(x => x.id);
await browser.mailTabs.setSelectedMessages(tab.id, ids); return 1;""", subject)
    time.sleep(1)


def shot(name, layers, background="#e8ebef"):
    # Hide Thunderbird's own notification bars (e.g. "Know your rights") so they don't distract.
    m.js("""const d = Services.wm.getMostRecentWindow("mail:3pane").document;
      for (const n of d.querySelectorAll("notification-message")) n.remove();""")
    data = script(m, os.path.join(ROOT, "tools", "compose-shot.js"),
                  {"width": W, "height": H, "background": background, "layers": layers})
    path = os.path.join(OUT, name)
    with open(path, "wb") as f:
        f.write(base64.b64decode(data.split(",", 1)[1]))
    print(path)


def page(needle):
    return f"""for (const w of Services.wm.getEnumerator(null)) {{ const b = w.document.querySelector("browser");
  if (b?.currentURI?.spec.includes("{needle}")) return b.contentDocument; }} return null;"""


def close_popups():
    m.js("""for (const w of [...Services.wm.getEnumerator(null)])
      if (w.location.href.includes("extensionPopup") || w.location.href.includes("FilterEditor")) w.close();""")
    time.sleep(0.5)


# 1. Folder picker over the main window: type a fragment, history-ranked results.
select("Your order has shipped")
press(m, "Ctrl+Alt+V")  # default "Move Message" binding
wait_for(lambda: m.js("const d = (() => {" + page("picker.html") + "})(); return !!d?.querySelector('.fp-list li');"),
         what="picker")
m.js("""const d = (() => {""" + page("picker.html") + """})();
const i = d.querySelector(".fp-search"); i.value = "rec"; i.dispatchEvent(new d.defaultView.Event("input"));""")
time.sleep(0.8)
shot("1-folder-picker.png", [
    {"needle": "messenger.xhtml", "x": 0, "y": 0, "w": W},
    {"needle": "picker.html", "x": 370, "y": 150, "w": 540, "shadow": True},
])

# 2. Browse view: the full folder tree, in the same picker.
m.js("""const d = (() => {""" + page("picker.html") + """})();
const i = d.querySelector(".fp-search"); i.value = "pro"; i.dispatchEvent(new d.defaultView.Event("input"));
d.querySelector(".fp-browse").click();""")
time.sleep(0.8)
shot("2-browse-folders.png", [
    {"needle": "messenger.xhtml", "x": 0, "y": 0, "w": W},
    {"needle": "picker.html", "x": 370, "y": 150, "w": 540, "shadow": True},
])
close_popups()

# 3. Options: key bindings, conflict check, per-account filter buttons.
bg(m, "browser.windows.create({type: 'popup', url: '/ui/options/options.html', width: 860, height: 770}); return 1;")
wait_for(lambda: m.js("const d = (() => {" + page("options.html") + "})(); return d?.querySelectorAll('.binding').length >= 6;"),
         what="options page")
m.js("(() => {" + page("options.html") + "})().getElementById('credits').open = true;")
time.sleep(1)
shot("3-options.png", [{"needle": "options.html", "x": 210, "y": "center", "w": 860, "shadow": True}])
close_popups()

# 4. Run Filters on an unmatched mailing-list message → Thunderbird's filter editor, prefilled.
select("Photos from the weekend")
press(m, "Ctrl+Alt+F")  # default "Run Filters" binding
wait_for(lambda: m.js("""const w = Services.wm.getMostRecentWindow("mailnews:filtereditor");
  return w?.document.readyState == "complete" && w.document.getElementById("filterName").value;"""), what="filter editor")
time.sleep(1.5)
shot("4-create-filter.png", [
    {"needle": "messenger.xhtml", "x": 0, "y": 0, "w": W},
    {"needle": "FilterEditor.xhtml", "x": 190, "y": 90, "w": 900, "shadow": True},
])
close_popups()

m.quit()
