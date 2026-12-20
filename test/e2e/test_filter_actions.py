#!/usr/bin/env python3
"""E2E: filter actions beyond moving, in a POP3 account with local POP3 and SMTP servers.
Usage: test_filter_actions.py [port]
"""
import sys, time
from lib import start, script, bg, wait_for, xpi, check
from mail_servers import Pop3, Smtp

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 2846


def mail(n, subject, extra=""):
    return (f"From: Sender {n} <s{n}@example.org>\r\nTo: me@example.com\r\nSubject: {subject}\r\n{extra}"
            f"Message-ID: <{n}@example.org>\r\nDate: Mon, 1 Jan 2024 00:0{n}:00 +0000\r\n\r\nbody {n}\r\n")


SUBJECTS = ["ignore", "subthread", "watch", "reply", "forward", "remove", "fetch", "keep"]
pop = Pop3({f"uid{n}": mail(n, s) for n, s in enumerate(SUBJECTS)})
smtp = Smtp()
m, profile = start(PORT, "filter-actions")
script(m, "seed-mail.js", {"folders": ["Templates"], "messages": [
    {"folder": "Templates", "raw": mail(9, "Automatic answer").replace("body 9", "I am away")}]})
pop_account = script(m, "pop-account.js", {"name": "Pop", "popPort": pop.port, "smtpPort": smtp.port,
                                           "email": "me@example.com"})
check(pop_account["count"] == len(SUBJECTS), "mail downloaded")
template = m.js("""const folder = MailServices.folderLookup.getFolderForURL("mailbox://nobody@Local%20Folders/Templates");
const [hdr] = folder.msgDatabase.enumerateMessages();
return `${folder.URI}?messageId=${hdr.messageId}&subject=${encodeURIComponent(hdr.mime2DecodedSubject)}`;""")

for subject, action in {
    "ignore": {"type": "KillThread"},
    "subthread": {"type": "KillSubthread"},
    "watch": {"type": "WatchThread"},
    "reply": {"type": "Reply", "value": template},
    "forward": {"type": "Forward", "value": "other@example.net"},
    "remove": {"type": "DeleteFromPop3Server"},
    "fetch": {"type": "FetchBodyFromPop3Server"},
}.items():
    script(m, "make-filter.js", {"server": "Pop", "name": subject, "actions": [action],
                                 "terms": [{"header": "subject", "op": "is", "value": subject}]})
m.install(xpi())
wait_for(lambda: bg(m, "return (await browser.storage.local.get('migration')).migration;"), what="first-run setup")

HDR = """const hdr = [...MailServices.folderLookup.getFolderForURL(arguments[0]).msgDatabase.enumerateMessages()]
    .find(h => h.mime2DecodedSubject == arguments[1]);"""


def run(subject):
    return bg(m, """const [inbox] = await browser.folders.query({accountId: arg.account, specialUse: ["inbox"]});
const {messages} = await browser.messages.list(inbox.id);
return (await browser.messageFilters.apply([messages.find(x => x.subject == arg.subject).id]))[0];""",
              {"account": pop_account["key"], "subject": subject})


def flags(subject):
    return m.js(HDR + "return hdr.folder.msgDatabase.getThreadContainingMsgHdr(hdr).flags | hdr.flags;",
                [pop_account["inbox"], subject])


results = {s: run(s) for s in SUBJECTS}
check(not any(r.get("error") for r in results.values()), f"no errors {[r for r in results.values() if r.get('error')]}")
check([s for s, r in results.items() if not r["matched"]] == ["keep"], "every filter matched its message")
IGNORED, WATCHED = 0x40000, 0x100
check(flags("ignore") & IGNORED, "Ignore Thread")
check(flags("subthread") & IGNORED, "Ignore Subthread")
check(flags("watch") & WATCHED, "Watch Thread")
check(not flags("keep") & (IGNORED | WATCHED), "other messages are left alone")

try:
    wait_for(lambda: len(smtp.sent) == 2, timeout=30, what="reply and forward")
except AssertionError:
    print("sent only", [to for to, _ in smtp.sent], m.js("return [...Services.wm.getEnumerator(null)].map(w => w.location.href + \" \" + w.document.title);"))
    raise
sent = {to[0]: text for to, text in smtp.sent}
check("I am away" in sent.get("s3@example.org", ""), "Reply with Template answers the sender")
check("body 4" in sent.get("other@example.net", ""), "Forward sends the message on")

GET_MAIL = """const inbox = MailServices.folderLookup.getFolderForURL(arguments[0]);
MailServices.pop3.GetNewMail(null, null, inbox, inbox.server);"""
m.js(GET_MAIL, [pop_account["inbox"]])
wait_for(lambda: pop.deleted, what="deletion on the POP server")
check(pop.deleted == ["uid5"], "Delete from POP Server deletes only the matching message")

m.js(HDR + "hdr.orFlags(Ci.nsMsgMessageFlags.Partial);", [pop_account["inbox"], "fetch"])
check(run("fetch").get("error") == "fetchBody", "Fetch Body reports that it can't be run")

m.quit()
sys.exit(1 if check.failed else 0)
