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

m.quit()
sys.exit(1 if check.failed else 0)
