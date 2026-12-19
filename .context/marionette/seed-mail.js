// Chrome-context script: ensure "Local Folders" exists, create folders, add messages.
// arguments[0] = { folders: ["Archive", "Lists/tb-dev"], messages: [{folder: "Inbox", raw: "From: ...\r\n..."}] }
// Folder paths are relative to the Local Folders root; "Inbox" is created if missing.
// Returns {accountKey, folders: {path: URI}, counts: {path: n}}.
const spec = arguments[0] || {};
const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
let server;
try { server = MailServices.accounts.localFoldersServer; } catch (e) {}
if (!server) { MailServices.accounts.createLocalMailAccount(); server = MailServices.accounts.localFoldersServer; }
const root = server.rootFolder.QueryInterface(Ci.nsIMsgLocalMailFolder);
function ensure(path) {
  let f = root;
  for (const name of path.split("/")) {
    let child = f.subFolders.find(s => s.name == name);
    if (!child) { f.QueryInterface(Ci.nsIMsgLocalMailFolder); child = f.createLocalSubfolder(name); }
    f = child;
  }
  return f.QueryInterface(Ci.nsIMsgLocalMailFolder);
}
const out = { accountKey: MailServices.accounts.findAccountForServer(server).key, folders: {}, counts: {} };
for (const p of ["Inbox", ...(spec.folders || [])]) out.folders[p] = ensure(p).URI;
for (const m of spec.messages || []) {
  const f = ensure(m.folder || "Inbox");
  let raw = m.raw.replace(/\r?\n/g, "\r\n");
  // addMessage() writes the mbox "From -" separator itself (TB 148); a separator in `raw` would end up
  // inside the message as a bogus ">From -" first line.
  raw = raw.replace(/^From [^\r\n]*\r\n/, "");
  if (!raw.endsWith("\r\n")) raw += "\r\n";
  f.addMessage(raw);
}
for (const p of Object.keys(out.folders)) out.counts[p] = ensure(p).getTotalMessages(false);
return out;
