// Chrome-context script: sends trusted key presses to the 3-pane window via nsITextInputProcessor.
// arguments[0] = { presses: [{mods: ["Meta"|"Control"|"Alt"|"Shift"], key: "m", code: "KeyM", keyCode: 77}],
//                  focus: "threadTree" | "folderTree" | "searchInput" | null }
// macOS: Meta = Command (= "Ctrl" in shortcut strings), Control = MacCtrl.
const spec = arguments[0];
const win = Services.wm.getMostRecentWindow("mail:3pane");
win.focus();
const about3Pane = win.document.getElementById("tabmail").currentAbout3Pane;
if (spec.focus == "threadTree") about3Pane?.threadTree.focus();
else if (spec.focus == "folderTree") about3Pane?.folderTree.focus();
else if (spec.focus == "searchInput") win.document.querySelector("#unifiedToolbar global-search-bar")?.focus();
const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
tip.beginInputTransactionForTests(win);
const K = (key, code, keyCode) => new win.KeyboardEvent("", { key, code, keyCode });
const MODS = {
  Meta: K("Meta", "MetaLeft", 224), Control: K("Control", "ControlLeft", 17),
  Alt: K("Alt", "AltLeft", 18), Shift: K("Shift", "ShiftLeft", 16),
};
for (const p of spec.presses) {
  for (const m of p.mods ?? []) tip.keydown(MODS[m]);
  const ev = K(p.key, p.code, p.keyCode);
  tip.keydown(ev);
  tip.keyup(ev);
  for (const m of [...(p.mods ?? [])].reverse()) tip.keyup(MODS[m]);
  await new Promise(r => win.setTimeout(r, 200));
}
return { focused: String(Services.focus.focusedElement?.localName) + "#" + Services.focus.focusedElement?.id };
