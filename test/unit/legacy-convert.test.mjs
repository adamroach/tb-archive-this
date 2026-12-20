import { test } from "node:test";
import assert from "node:assert/strict";
import { convertRules, convertBindings } from "../../addon/background/legacy-convert.js";

const folders = {
  "mailbox://nobody@Local%20Folders/Lists/foo": { id: "f1", accountId: "acc1", path: "/Lists/foo", name: "foo" },
  "imap://me@imap.example.com/INBOX/bar": { id: "f2", accountId: "acc2", path: "/INBOX/bar", name: "bar" },
  "mailbox://nobody@Local%20Folders/Gone": null,
};
const nameFor = (op, h, v, f) => `${h} ${op} ${v} → ${f}`;

test("rules → filter definitions", () => {
  const pref = [
    "List-Id|1|foo.example.com|mailbox://nobody@Local%20Folders/Lists/foo",
    "To/From|0|bob@example.com|imap://me@imap.example.com/INBOX/bar",
    "To/Cc/From/Bcc|2|alice|imap://me@imap.example.com/INBOX/bar",
    "Subject|1|x|mailbox://nobody@Local%20Folders/Gone",
    "Subject|9|x|imap://me@imap.example.com/INBOX/bar",
    "",
  ].join("||");
  const { definitions, skipped } = convertRules(pref, folders, nameFor);
  assert.deepEqual(definitions, [
    {
      name: "List-Id contains foo.example.com → foo",
      folderId: "f1",
      matchAll: true,
      conditions: [{ field: "List-Id", operator: "contains", value: "foo.example.com" }],
    },
    {
      name: "To/From is bob@example.com → bar",
      folderId: "f2",
      matchAll: false,
      conditions: [
        { field: "to", operator: "is", value: "bob@example.com" },
        { field: "from", operator: "is", value: "bob@example.com" },
      ],
    },
    {
      name: "To/Cc/From/Bcc beginsWith alice → bar",
      folderId: "f2",
      matchAll: true,
      conditions: [{ field: "allAddresses", operator: "beginsWith", value: "alice" }],
    },
  ]);
  assert.deepEqual(skipped.map(s => s.reason), ["invalidFolder", "invalid"]);
  assert.deepEqual(convertRules(null, folders, nameFor), { definitions: [], skipped: [] });
});

function options(isMac) {
  let n = 0;
  return { isMac, newId: () => `legacy-${n++}`, labelFor: (action, mode) => [action, mode].filter(Boolean).join(" ") };
}

test("presets + keys → bindings", () => {
  const presets = ["mailbox://nobody@Local%20Folders/Lists/foo", "special:Trash", "", "mailbox://nobody@Local%20Folders/Gone", "special:Bogus", "", "", "", ""].join("|");
  const keys = [
    "control alt", "f", // 0 run filters
    "control", "1", // 1 preset foo
    "", "", // 2 trash, no key
    "", "", "", "", "", "", "", "", "", "", "", "", "", "",
    "control alt", "m", // 10 move
    "", "", // 11 copy unbound
    "alt", "VK_F9", // 12 go
  ].join("|");
  const { bindings, skipped } = convertBindings(presets, keys, folders, options(true));
  assert.deepEqual(bindings, [
    { id: "legacy-0", shortcut: "MacCtrl+Alt+F", action: "runFilters" },
    { id: "legacy-1", shortcut: "MacCtrl+1", action: "moveTo", target: { folder: { id: "f1", accountId: "acc1", path: "/Lists/foo" } } },
    { id: "legacy-2", shortcut: "", action: "moveTo", target: { special: "trash" } },
    { id: "legacy-3", shortcut: "MacCtrl+Alt+M", action: "picker", mode: "move" },
    { id: "legacy-4", shortcut: "Alt+F9", action: "picker", mode: "go" },
  ]);
  assert.deepEqual(skipped.map(s => s.reason), ["invalidFolder", "invalid"]);
  assert.deepEqual(convertBindings(null, null, {}, options(false)), { bindings: [], skipped: [] });
});

test("address rules: Thunderbird compares name and address separately", () => {
  const uri = "imap://me@imap.example.com/INBOX/bar";
  const convert = (header, comparator, value) => {
    const { definitions, skipped } = convertRules(`${header}|${comparator}|${value}|${uri}`, folders, nameFor);
    return definitions[0]?.conditions[0].value ?? skipped[0].reason;
  };
  assert.equal(convert("From", 0, "N <n@example.net>"), "n@example.net");
  assert.equal(convert("From", 2, "N <n@example"), "n@example");
  assert.equal(convert("To", 2, "<n@example"), "n@example");
  assert.equal(convert("Cc", 2, "N <"), "N");
  assert.equal(convert("From", 0, "n@example.net"), "n@example.net");
  assert.equal(convert("To", 0, "A <a@example.net>, B <b@example.net>"), "invalid");
  assert.equal(convert("From", 1, "N <n@example.net>"), "N <n@example.net>");
  assert.equal(convert("Subject", 0, "a <b>"), "a <b>");
});

test("keys that can't be expressed are reported", () => {
  const presets = ["mailbox://nobody@Local%20Folders/Lists/foo"].join("|");
  const keys = ["alt", "§", "control shift", "é", ...Array(16).fill(""), "", "#"].join("|");
  const { bindings, skipped } = convertBindings(presets, keys, folders, options(false));
  assert.deepEqual(bindings.map(b => [b.action, b.shortcut]), [["moveTo", ""]]);
  assert.deepEqual(skipped, [
    { text: "runFilters: alt §", reason: "unsupportedKey" },
    { text: "foo: control shift é", reason: "unsupportedKey" },
    { text: "picker move: #", reason: "unsupportedKey" },
  ]);
});
