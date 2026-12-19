import { test } from "node:test";
import assert from "node:assert/strict";
import { trimToAngleBrackets, pickCondition, folderGuess, guessFolder, suggestFilter } from "../../addon/background/rule-suggest.js";

const folders = [
  { id: "x", accountId: "a2", path: "/Archive/dev-announce", name: "dev-announce" },
  { id: "y", accountId: "a1", path: "/Lists/Dev_Announce", name: "Dev_Announce" },
  { id: "z", accountId: "a1", path: "/Lists/bob", name: "bob" },
];

test("trim and pick", () => {
  assert.equal(trimToAngleBrackets("Dev list <dev.lists.example.org>"), "dev.lists.example.org");
  assert.equal(trimToAngleBrackets(" plain "), "plain");
  assert.deepEqual(pickCondition({ "x-list": ["X <x.example>"], "list-id": [" "] }, "a"), { field: "X-List", value: "x.example" });
  assert.deepEqual(pickCondition({}, "Bob <bob@example.com>"), { field: "from", value: "bob@example.com" });
});

test("folder guess", () => {
  assert.equal(folderGuess("bob@example.com"), "bob");
  assert.equal(folderGuess("dev-announce.lists.example.org"), "dev-announce");
  assert.equal(folderGuess("plain"), "plain");
  assert.equal(guessFolder(folders, "dev-announce.lists.example.org", "a1").id, "y");
  assert.equal(guessFolder(folders, "dev-announce.lists.example.org", "a3").id, "x");
  assert.equal(guessFolder(folders, "nobody@example.com", "a1"), null);
});

test("suggestFilter", () => {
  const s = suggestFilter({
    headers: { "list-id": ["<bob.example.com>"] },
    author: "x",
    accountId: "a1",
    folders,
    nameFor: (f, v, n) => `${f}:${v}:${n}`,
  });
  assert.deepEqual(s, {
    name: "List-Id:bob.example.com:bob",
    matchAll: true,
    conditions: [{ field: "List-Id", value: "bob.example.com", operator: "contains" }],
    actions: [{ type: "move", folderId: "z" }],
    triggers: ["manual"],
  });
});
