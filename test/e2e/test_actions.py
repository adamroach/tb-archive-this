#!/usr/bin/env python3
"""E2E: fresh install defaults, Run filters (keyboard), a moveTo binding, the folder picker, the filter suggestion.
Usage: test_actions.py [port] [screenshot dir]
"""
import json, os, sys, time
from lib import start, script, bg, commands, wait_for, xpi, check, window_shot, press as lib_press

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 2844
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
m, profile = start(PORT, "actions")


def msg(n, frm, subject, extra=""):
    return {"folder": "Inbox", "raw": f"From: {frm}\r\nTo: me@example.com\r\nSubject: {subject}\r\n{extra}"
            f"Message-ID: <{n}@example.com>\r\nDate: Mon, 1 Jan 2024 00:0{n}:00 +0000\r\n\r\nbody {n}\r\n"}


local = script(m, "seed-mail.js", {
    "folders": ["Lists/tb-dev", "Archive", "Work"],
    "messages": [
        msg(1, "Dev <dev@example.org>", "list mail", "List-Id: TB dev <tb-dev.example.org>\r\n"),
        msg(2, "Boss <boss@example.com>", "boss mail"),
        msg(3, "Nobody <nobody@example.net>", "unmatched"),
        msg(4, "Other <x@lists.example.org>", "suggest me", "List-Id: Work list <work.lists.example.org>\r\n"),
        msg(5, "Pick <pick@example.net>", "picker mail"),
    ],
})["folders"]
script(m, "make-filter.js", {"server": "Local Folders", "name": "dev list",
                             "terms": [{"header": "List-Id", "op": "contains", "value": "tb-dev.example.org"}],
                             "target": local["Lists/tb-dev"]})
script(m, "make-filter.js", {"server": "Local Folders", "name": "boss",
                             "terms": [{"header": "from", "op": "contains", "value": "boss@example.com"}],
                             "target": local["Work"]})

m.install(xpi())
data = wait_for(lambda: (lambda d: d if d.get("migration") else None)(bg(m, "return await browser.storage.local.get(null);")),
                what="first-run setup")
defaults = {(b["action"], b.get("mode")): b["shortcut"] for b in data["bindings"]}
print("defaults:", defaults)
check(data["migration"]["from"] is None and len(data["bindings"]) == 4, "first run: 4 default bindings")
for shortcut in defaults.values():
    users = bg(m, "return await browser.extendedCommands.lookup(arg);", shortcut)
    check(shortcut and not users, f"default {shortcut} is free")

lookup = {s: bg(m, "return await browser.extendedCommands.lookup(arg);", s)
          for s in ("Ctrl+Shift+K", "Ctrl+N", "Delete", "Space", "Shift+Home", "J", "Ctrl+Equal", "Ctrl+Alt+9")}
print("lookup:", lookup)
check(all(lookup[s] for s in ("Ctrl+Shift+K", "Ctrl+N", "Delete", "Space", "Shift+Home", "J")), "lookup finds shortcuts")
check(lookup["Ctrl+Alt+9"] == [], "lookup finds nothing for a free shortcut")


def press(shortcut, focus="threadTree"):
    lib_press(m, shortcut, focus)


def inbox():
    return bg(m, "return (await browser.messages.list('account1://Inbox')).messages.map(x => ({id: x.id, subject: x.subject}));")


def select(subjects):
    return bg(m, """
const tab = (await browser.mailTabs.query({active: true, currentWindow: true}))[0];
await browser.mailTabs.update(tab.id, {displayedFolderId: 'account1://Inbox'});
const ids = (await browser.messages.list('account1://Inbox')).messages.filter(x => arg.includes(x.subject)).map(x => x.id);
await browser.mailTabs.setSelectedMessages(tab.id, ids);
return ids.length;""", subjects)


def selected():
    return bg(m, "return (await browser.mailTabs.getSelectedMessages()).messages.map(x => x.subject);")


def count(folder):
    return bg(m, "return (await browser.messages.list(arg)).messages.length;", folder)


# --- Run filters from the keyboard ---
select(["list mail", "boss mail", "unmatched"])
time.sleep(0.5)
press(defaults[("runFilters", None)])
wait_for(lambda: count("account1://Lists/tb-dev") == 1 and count("account1://Work") == 1, what="filters moved mail")
check(True, "run filters: List-Id and From rules moved their messages")
check({x["subject"] for x in inbox()} == {"unmatched", "suggest me", "picker mail"}, "unmatched messages stay in Inbox")
check(wait_for(lambda: selected() == ["unmatched"], what="reselect") , "unmatched message reselected")

# --- Single unmatched message → Filter Editor prefilled ---
select(["suggest me"])
time.sleep(0.5)
press(defaults[("runFilters", None)])
editor = wait_for(lambda: m.js("""
const w = Services.wm.getMostRecentWindow("mailnews:filtereditor");
if (!w || w.document.readyState != "complete") return null;
const d = w.document;
return {name: d.getElementById("filterName").value,
        rows: [...d.querySelectorAll(".search-value-textbox, search-value input")].map(e => e.value).filter(Boolean)};"""),
    what="filter editor")
print("editor:", editor)
check("work.lists.example.org" in json.dumps(editor), "editor prefilled with the List-Id value")
if SHOTS:
    time.sleep(1)
    window_shot(m, "FilterEditor.xhtml", os.path.join(SHOTS, "filter-editor.png"))
m.js("Services.wm.getMostRecentWindow('mailnews:filtereditor').close()")

# --- moveTo binding added through settings ---
bg(m, """const {bindings} = await browser.storage.local.get('bindings');
bindings.push({id: 'archive', shortcut: 'Alt+Shift+A', action: 'moveTo',
               target: {folder: {id: 'account1://Archive', accountId: 'account1', path: '/Archive'}}});
await browser.storage.local.set({bindings}); return 1;""")
wait_for(lambda: "archive" in commands(m),
         what="binding registered")
select(["unmatched"])
time.sleep(0.5)
press("Alt+Shift+A")
wait_for(lambda: count("account1://Archive") == 1, what="moveTo binding")
check(True, "moveTo binding moved the message to Archive")

# --- Folder picker ---
select(["picker mail"])
time.sleep(0.5)
press(defaults[("picker", "move")])
PICKER = """
for (const w of Services.wm.getEnumerator(null)) {
  const b = w.document.querySelector("browser");
  const doc = b?.contentDocument;
  if (doc?.location.href.includes("/ui/picker/picker.html")) return {title: doc.title, ready: !!doc.querySelector(".fp-list li")};
}
return null;"""
info = wait_for(lambda: (lambda r: r if r and r["ready"] else None)(m.js(PICKER)), what="picker window")
check(info["title"] == "Move Message", "picker opened in move mode")
m.js("""
for (const w of Services.wm.getEnumerator(null)) {
  const doc = w.document.querySelector("browser")?.contentDocument;
  if (!doc?.location.href.includes("/ui/picker/picker.html")) continue;
  const input = doc.querySelector(".fp-search");
  input.value = "wor";
  input.dispatchEvent(new doc.defaultView.Event("input"));
  return [...doc.querySelectorAll(".fp-list li")].map(li => li.textContent);
}""")
if SHOTS:
    time.sleep(0.5)
    window_shot(m, "picker.html", os.path.join(SHOTS, "picker.png"))
m.js("""
for (const w of Services.wm.getEnumerator(null)) {
  const doc = w.document.querySelector("browser")?.contentDocument;
  if (!doc?.location.href.includes("/ui/picker/picker.html")) continue;
  doc.querySelector(".fp-search").dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
}""")
wait_for(lambda: count("account1://Work") == 2, what="picker move")
check(True, "picker moved the message to Work")
hist = bg(m, "return (await browser.storage.local.get('history')).history;")
check("wor" in (hist or {}), "picker choice recorded in history")

# --- Options sheet ---
# Inline options (about:addons) and content tabs get no APIs when extensions.webextensions.remote=false (harness
# setting), so open the page in a popup window.
bg(m, "browser.windows.create({type: 'popup', url: '/ui/options/options.html', width: 900, height: 900}); return 1;")
OPTIONS = """for (const w of Services.wm.getEnumerator(null)) { const b = w.document.querySelector("browser");
  if (b?.currentURI?.spec.includes("options.html")) return b.contentDocument; } return null;"""
rows = wait_for(lambda: m.js("const d = (() => {" + OPTIONS + "})(); return d?.querySelectorAll('.binding').length;"),
                what="options page")
check(rows == 5, "options page lists 5 bindings")
if SHOTS:
    time.sleep(1)
    m.js("(() => {" + OPTIONS + "})().getElementById('credits').open = true;")
    window_shot(m, "options.html", os.path.join(SHOTS, "options.png"))
m.quit()
sys.exit(1 if check.failed else 0)
