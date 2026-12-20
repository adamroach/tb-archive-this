// Chrome-context: adds a POP3 account with an SMTP server, both on localhost, and downloads its mail.
// arguments[0] = {name, popPort, smtpPort, email}. Returns the URIs of its root folder and Inbox.
const { name, popPort, smtpPort, email } = arguments[0];
const server = MailServices.accounts.createIncomingServer("me", "localhost", "pop3");
server.prettyName = name;
server.port = popPort;
server.socketType = Ci.nsMsgSocketType.plain;
server.authMethod = Ci.nsMsgAuthMethod.passwordCleartext;
server.password = "x";
server.setBoolValue("leave_on_server", true);
server.setBoolValue("delete_mail_left_on_server", false);
const manager = MailServices.outgoingServer;
const smtp = manager.createServer("smtp");
smtp.QueryInterface(Ci.nsISmtpServer);
smtp.hostname = "localhost";
smtp.port = smtpPort;
smtp.socketType = Ci.nsMsgSocketType.plain;
smtp.authMethod = Ci.nsMsgAuthMethod.none;
manager.defaultServer = smtp;
const identity = MailServices.accounts.createIdentity();
identity.email = email;
identity.fullName = "Me";
identity.valid = true;
identity.smtpServerKey = smtp.key;
identity.doFcc = false;
const account = MailServices.accounts.createAccount();
account.incomingServer = server;
account.addIdentity(identity);
MailServices.accounts.defaultAccount = account;
const inbox = server.rootFolder.getFolderWithFlags(Ci.nsMsgFolderFlags.Inbox);
await new Promise((resolve, reject) => {
  MailServices.pop3.GetNewMail(null, {
    OnStartRunningUrl() {},
    OnStopRunningUrl(url, status) { Components.isSuccessCode(status) ? resolve() : reject(new Error("GetNewMail " + status)); },
  }, inbox, server);
});
return { root: server.rootFolder.URI, inbox: inbox.URI, key: account.key, count: inbox.getTotalMessages(false) };
