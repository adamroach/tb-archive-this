import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KEYS, parse, canonical, display, fromKeyboardEvent, fromLegacy } from "../../addon/shared/shortcut.js";

test("parse/canonical", () => {
  assert.equal(canonical("Shift+Ctrl+M"), "Ctrl+Shift+M");
  assert.equal(canonical("Command+Alt+1", { isMac: true }), "Ctrl+Alt+1");
  assert.equal(canonical("MacCtrl+Q"), "Ctrl+Q");
  assert.equal(canonical("MacCtrl+Q", { isMac: true }), "MacCtrl+Q");
  assert.equal(canonical("Q"), "Q");
  assert.equal(canonical("Ctrl+Ctrl+Q"), "");
  assert.equal(canonical("Meta+Q", { isMac: true }), "");
  assert.equal(canonical("Ctrl+q"), "");
  assert.equal(canonical("Hyper+Q"), "");
  assert.equal(parse(""), null);
});

test("display", () => {
  assert.equal(display("Ctrl+Alt+Shift+MacCtrl+M", { isMac: true }), "⌃⌥⇧⌘M");
  assert.equal(display("Ctrl+Meta+Slash"), "Ctrl+Win+/");
  assert.equal(display("Ctrl+Meta+Slash", { os: "win" }), "Ctrl+Win+/");
  assert.equal(display("Alt+Meta+Q", { os: "linux" }), "Alt+Super+Q");
  assert.equal(display("bogus"), "");
});

test("fromKeyboardEvent", () => {
  const ev = (key, code, m = {}) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...m });
  assert.equal(fromKeyboardEvent(ev("q", "KeyQ")), "Q");
  assert.equal(fromKeyboardEvent(ev("Q", "KeyQ", { shiftKey: true, ctrlKey: true })), "Ctrl+Shift+Q");
  assert.equal(fromKeyboardEvent(ev("q", "KeyQ", { metaKey: true, ctrlKey: true }), { isMac: true }), "Ctrl+MacCtrl+Q");
  assert.equal(fromKeyboardEvent(ev("ø", "KeyO", { altKey: true }), { isMac: true }), "Alt+O");
  assert.equal(fromKeyboardEvent(ev("@", "Digit2", { shiftKey: true })), "Shift+2");
  assert.equal(fromKeyboardEvent(ev("÷", "Slash", { altKey: true })), "Alt+Slash");
  assert.equal(fromKeyboardEvent(ev("F9", "F9")), "F9");
  assert.equal(fromKeyboardEvent(ev("ArrowUp", "ArrowUp", { altKey: true })), "Alt+Up");
  assert.equal(fromKeyboardEvent(ev("Shift", "ShiftLeft", { shiftKey: true })), null);
  assert.equal(fromKeyboardEvent(ev("Tab", "Tab")), null);
});

test("fromLegacy", () => {
  assert.equal(fromLegacy("control alt", "m"), "Ctrl+Alt+M");
  assert.equal(fromLegacy("control alt", "m", { isMac: true }), "MacCtrl+Alt+M");
  assert.equal(fromLegacy("meta", "1", { isMac: true }), "Ctrl+1");
  assert.equal(fromLegacy("meta", "1"), "Meta+1");
  assert.equal(fromLegacy("accel,shift", "VK_F5"), "Ctrl+Shift+F5");
  assert.equal(fromLegacy("", "VK_RETURN"), "Enter");
  assert.equal(fromLegacy("alt", "/"), "Alt+Slash");
  assert.equal(fromLegacy("alt", ""), "");
  assert.equal(fromLegacy("alt", "§"), "");
});

test("the extendedCommands Experiment accepts every key the options page offers", () => {
  const dir = new URL("../../addon/experiments/extendedCommands/", import.meta.url);
  const [{ types }] = JSON.parse(readFileSync(new URL("schema.json", dir), "utf8"));
  const pattern = new RegExp(types.find(type => type.id == "Shortcut").pattern);
  const script = readFileSync(new URL("parent.js", dir), "utf8");
  for (const key of KEYS) {
    assert.match(`Ctrl+Alt+${key}`, pattern);
    assert.ok(/^([A-Z0-9]|F\d+)$/.test(key) || script.includes(`    ${key}: "VK_`), `${key} has a key code`);
  }
});
