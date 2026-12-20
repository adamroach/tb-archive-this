// Chrome-context: appends a filter to a server's list. arguments[0] =
//   {server: "Local Folders", name, type: 16, terms: [{header: "List-Id" | "from" | "subject", op: "contains", value}],
//    target: folderURI, actions: [{type: "Reply", value}]}   (target: short for a MoveToFolder action)
const spec = arguments[0];
const server = [...MailServices.accounts.allServers].find(s => s.prettyName == spec.server);
const list = server.getFilterList(null);
const f = list.createFilter(spec.name);
f.enabled = true;
f.filterType = spec.type ?? Ci.nsMsgFilterType.Manual;
const ATTR = { from: Ci.nsMsgSearchAttrib.Sender, subject: Ci.nsMsgSearchAttrib.Subject, to: Ci.nsMsgSearchAttrib.To };
const OPS = { contains: Ci.nsMsgSearchOp.Contains, is: Ci.nsMsgSearchOp.Is };
for (const term of spec.terms) {
  const t = f.createTerm();
  if (term.header in ATTR) {
    t.attrib = ATTR[term.header];
  } else {
    let custom = Services.prefs.getCharPref("mailnews.customHeaders", "").split(": ").filter(Boolean);
    if (!custom.includes(term.header)) {
      custom.push(term.header);
      Services.prefs.setCharPref("mailnews.customHeaders", custom.join(": "));
    }
    t.attrib = Ci.nsMsgSearchAttrib.OtherHeader + 1 + custom.indexOf(term.header);
    t.arbitraryHeader = term.header;
  }
  t.op = OPS[term.op];
  const v = t.value;
  v.attrib = t.attrib;
  v.str = term.value;
  t.value = v;
  t.booleanAnd = true;
  f.appendTerm(t);
}
for (const { type, value } of spec.actions ?? []) {
  const action = f.createAction();
  action.type = Ci.nsMsgFilterAction[type];
  if (value) {
    action.strValue = value;
  }
  f.appendAction(action);
}
if (spec.target) {
  const a = f.createAction();
  a.type = Ci.nsMsgFilterAction.MoveToFolder;
  a.targetFolderUri = spec.target;
  f.appendAction(a);
}
list.insertFilterAt(list.filterCount, f);
list.saveToDefaultFile();
return list.filterCount;
