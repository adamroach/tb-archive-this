#!/usr/bin/env python3
"""E2E: upgrade from Archive This 1.x settings in a profile with two accounts.

Checks: filters land in the account of their target folder (Manual only), bindings/history in storage.local,
the report flags an unresolvable folder, and a second run does not duplicate filters.
Usage: test_migration.py [port]
"""
import json, sys
from lib import start, script, bg, wait_for, xpi, check, is_mac

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 2843
m, profile = start(PORT, "migration")
local = script(m, "seed-mail.js", {"folders": ["Lists/tb-dev", "Archive"], "messages": []})["folders"]
second = script(m, "second-account.js", "Second", ["Work", "Lists/other"])["uris"]
gone = "mailbox://nobody@Local%20Folders/Deleted"

filters = "||".join([
    f"List-Id|1|tb-dev.example.org|{local['Lists/tb-dev']}",
    f"From|0|boss@example.com|{second['Work']}",
    f"To/From|1|other@example.org|{second['Lists/other']}",
    f"X-Custom|2|abc|{local['Archive']}",
    f"Subject|1|lost|{gone}",
])
presets = "|".join([local["Archive"], "special:Trash", second["Work"], gone, "", "", "", "", ""])
keys = "|".join([
    "control alt", "f",      # run filters
    "control", "1",          # preset 1
    "", "",                  # preset 2 (no key → menu-only binding)
    "alt shift", "w",        # preset 3
    "control", "4",          # preset 4 (folder gone)
    *[""] * 10,              # presets 5-9
    "control alt", "m",      # move picker
    "", "",                  # copy unbound
    "alt", "VK_F9",          # go picker
])
script(m, "seed-legacy.js", {
    "prefs": {"filters": filters, "presets": presets, "keys": keys, "debug": True},
    "stringmap": [
        {"fragment": "tb", "fraglen": 2, "folder": local["Lists/tb-dev"], "priority": 0, "timestamp": 100},
        {"fragment": "wo", "fraglen": 2, "folder": second["Work"], "priority": 0, "timestamp": 200},
        {"fragment": "de", "fraglen": 2, "folder": gone, "priority": 0, "timestamp": 300},
    ],
})

FILTER_DUMP = """
const out = {};
for (const server of MailServices.accounts.allServers) {
  const list = server.getFilterList(null);
  out[server.prettyName] = [];
  for (let i = 0; i < list.filterCount; i++) {
    const f = list.getFilterAt(i);
    out[server.prettyName].push({
      name: f.filterName, type: f.filterType, enabled: f.enabled,
      terms: f.searchTerms.map(t => [t.attrib, t.arbitraryHeader, t.op, t.value.str, t.booleanAnd]),
      actions: [...Array(f.actionCount).keys()].map(j => [f.getActionAt(j).type, f.getActionAt(j).targetFolderUri]),
    });
  }
}
return out;
"""

def storage():
    return bg(m, "return await browser.storage.local.get(null);")

addon = xpi()
print("installed", m.install(addon))
data = wait_for(lambda: (lambda d: d if d.get("migration") else None)(storage()), what="migration")
lists = m.js(FILTER_DUMP)

Manual = 16
lf, sec = lists.get("Local Folders", []), lists.get("Second", [])
check(len(lf) == 2 and len(sec) == 2, "2 filters per account")
check(all(f["type"] == Manual and f["enabled"] for f in lf + sec), "all filters Manual-only and enabled")
check(lf and lf[0]["actions"][0][1] == local["Lists/tb-dev"], "List-Id rule moves to Lists/tb-dev")
check(lf and lf[0]["terms"][0][1].lower() == "list-id", "List-Id is a custom-header term")
check(len(sec) > 1 and len(sec[1]["terms"]) == 2 and not sec[1]["terms"][1][4], "To/From → two OR-ed terms")
check("If List-Id contains tb-dev.example.org" in (lf[0]["name"] if lf else ""), "filter name from rule sentence")

report = data["migration"]["report"]
check(data["migration"]["from"] == "1.x" and report["filters"] == 4, "report: 4 filters created")
check([s["reason"] for s in report["skipped"]] == ["invalidFolder", "invalidFolder"], "report: 2 skipped (deleted folder)")
b = data["bindings"]
check([x["action"] for x in b] == ["runFilters", "moveTo", "moveTo", "moveTo", "picker", "picker"], "binding actions")
C = "MacCtrl" if is_mac(m) else "Ctrl"  # legacy "control" = the Control key on every platform
EXPECTED = [f"{C}+Alt+F", f"{C}+1", "", "Alt+Shift+W", f"{C}+Alt+M", "Alt+F9"]
check([x["shortcut"] for x in b] == EXPECTED, "binding shortcuts")
check(b[2]["target"] == {"special": "trash"}, "special preset")
check(b[3]["target"]["folder"]["id"] == "account2://Work", "folder preset in second account")
check(data["debug"] is True, "debug pref carried over")
check(set(data["history"]) == {"tb", "wo"}, "history migrated, deleted folder dropped")

cmds = bg(m, "return await browser.extendedCommands.getAll();")
check(sorted(c["shortcut"] for c in cmds) == sorted(x for x in EXPECTED if x),
      "shortcuts registered")

# Second run: clear the marker and run setup again → no duplicate filters.
bg(m, "await browser.storage.local.remove('migration'); return 1;")
m.install(addon)
wait_for(lambda: storage().get("migration"), what="second migration")
again = m.js(FILTER_DUMP)
check(len(again["Local Folders"]) == 2 and len(again["Second"]) == 2, "no duplicate filters on re-run")
check(storage()["migration"]["report"]["duplicates"] == 4, "re-run reports 4 duplicates")

m.quit()
sys.exit(1 if check.failed else 0)
