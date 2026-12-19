import { test } from "node:test";
import assert from "node:assert/strict";
import { matchFolders } from "../../addon/shared/folder-match.js";
import { FolderHistory } from "../../addon/shared/history.js";

const folders = [
  { id: "1", accountId: "a1", label: "Work/Lists/dev" },
  { id: "2", accountId: "a2", label: "Home/Lists/devel" },
  { id: "3", accountId: "a2", label: "Home/Inbox" },
  { id: "u", accountId: null, label: "Unified/Inbox", isUnified: true },
];

test("substring match with highlight range, current account first", () => {
  const { items, candidate } = matchFolders(folders, "DEV", { currentAccountId: "a2" });
  assert.deepEqual(items.map(i => i.folder.id), ["2", "1"]);
  assert.deepEqual([items[0].start, items[0].end], [11, 14]);
  assert.equal(candidate.id, "2");
});

test("history first; unified first in go mode; empty query → most recent", () => {
  const history = new FolderHistory();
  history.record("dev", "1", 1);
  assert.deepEqual(matchFolders(folders, "de", { history, currentAccountId: "a2" }).items.map(i => i.folder.id), ["1", "2"]);
  assert.deepEqual(matchFolders(folders, "inbox", { unifiedFirst: true, currentAccountId: "a2" }).items.map(i => i.folder.id), ["u", "3"]);
  const r = matchFolders(folders, "", { history, currentAccountId: "a2" });
  assert.equal(r.items.length, 4);
  assert.equal(r.candidate.id, "1");
  assert.equal(matchFolders(folders, "zzz").candidate, null);
});
