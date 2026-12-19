// Chrome-context: adds a second local ("none") account named arguments[0] with subfolders arguments[1].
const [name, folders] = arguments;
const server = MailServices.accounts.createIncomingServer("nobody", name, "none");
server.prettyName = name;
const account = MailServices.accounts.createAccount();
account.incomingServer = server;
const uris = {};
for (const path of folders) {
  let parent = server.rootFolder;
  for (const part of path.split("/")) {
    let child = parent.getChildNamed(part);
    if (!child) {
      parent.createSubfolder(part, null);
      child = parent.getChildNamed(part);
    }
    parent = child;
  }
  uris[path] = parent.URI;
}
return { key: account.key, root: server.rootFolder.URI, uris };
