import { test } from "node:test";
import assert from "node:assert/strict";
import { FolderHistory, MAX_FRAGMENTS, MAX_PER_FRAGMENT } from "../../addon/shared/history.js";

const order = (h, f) => h.map.get(f).map(e => e.folder);

test("record follows the 1.x promotion rules", () => {
  const h = new FolderHistory();
  h.record("ab", "A", 1);
  assert.deepEqual(order(h, "ab"), ["A"]);
  h.record("ab", "B", 2); // new → 2nd
  assert.deepEqual(order(h, "ab"), ["A", "B"]);
  h.record("ab", "B", 3); // 2nd ↔ 1st
  assert.deepEqual(order(h, "ab"), ["B", "A"]);
  h.record("ab", "B", 4); // 1st stays
  assert.deepEqual(order(h, "ab"), ["B", "A"]);
  h.record("ab", "C", 5);
  h.record("ab", "D", 6);
  assert.deepEqual(order(h, "ab"), ["B", "D", "C", "A"]);
  h.record("ab", "A", 7); // 4th → 2nd
  assert.deepEqual(order(h, "ab"), ["B", "A", "D", "C"]);
  for (const x of "EFGH") h.record("ab", x, 8);
  assert.equal(h.map.get("ab").length, MAX_PER_FRAGMENT);
});

test("rank and mostRecent", () => {
  const h = new FolderHistory();
  h.record("abc", "X", 1);
  h.record("ab", "Y", 2);
  h.record("Ab", "Z", 3);
  assert.deepEqual(h.rank("AB"), ["Y", "Z", "X"]);
  assert.deepEqual(h.rank(""), []);
  assert.equal(h.mostRecent(), "Z");
  assert.equal(new FolderHistory().mostRecent(), null);
});

test("bounded, replace, remove, JSON round-trip", () => {
  const h = new FolderHistory();
  for (let i = 0; i <= MAX_FRAGMENTS; i++) h.record("f" + i, "A", i);
  assert.equal(h.map.size, MAX_FRAGMENTS);
  assert.ok(!h.map.has("f0"));
  h.replaceFolder("A", "B");
  assert.deepEqual(h.rank("f5"), ["B"]);
  h.removeFolder("B");
  assert.equal(h.map.size, 0);
  const g = new FolderHistory();
  g.record("x", "A", 1);
  assert.deepEqual(new FolderHistory(JSON.parse(JSON.stringify(g))).rank("x"), ["A"]);
});

test("fromLegacy", () => {
  const folders = { u1: { id: "a1://Lists/foo" }, u2: { id: "a1://Junk" }, gone: null };
  const h = FolderHistory.fromLegacy(
    [
      { fragment: "Fo", folder: "u2", priority: 1, timestamp: 5 },
      { fragment: "fo", folder: "u1", priority: 0, timestamp: 6 },
      { fragment: "fo", folder: "gone", priority: 2, timestamp: 7 },
      { fragment: "", folder: "u1", priority: 0, timestamp: 7 },
    ],
    folders
  );
  assert.deepEqual(h.toJSON(), { fo: [{ folder: "a1://Lists/foo", time: 6 }, { folder: "a1://Junk", time: 5 }] });
});

test("replacing and removing a folder includes its subfolders", () => {
  const h = new FolderHistory({ a: [{ folder: "account1://P/C", time: 1 }], b: [{ folder: "account1://P2", time: 2 }] });
  h.replaceFolder("account1://P", "account1://New");
  assert.deepEqual(h.rank("a"), ["account1://New/C"]);
  assert.deepEqual(h.rank("b"), ["account1://P2"]);
  h.removeFolder("account1://New");
  assert.deepEqual(Object.keys(h.toJSON()), ["b"]);
});
