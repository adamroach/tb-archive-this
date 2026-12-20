"""Minimal POP3 and SMTP servers on localhost, for filter actions that talk to a server."""
import socketserver, threading


def _serve(handler):
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]


class Pop3:
    """Serves `messages` (uidl → CRLF text); `deleted` collects the uidls removed with DELE."""

    def __init__(self, messages):
        self.messages, self.deleted = dict(messages), []
        box = self

        class Handler(socketserver.StreamRequestHandler):
            def say(self, text):
                self.wfile.write((text + "\r\n").encode())

            def handle(self):
                mails = list(box.messages.items())
                self.say("+OK ready")
                for raw in self.rfile:
                    cmd, *args = raw.decode().split() or [""]
                    cmd = cmd.upper()
                    if cmd == "CAPA":
                        self.say("+OK\r\nUIDL\r\nTOP\r\nUSER\r\n.")
                    elif cmd == "STAT":
                        self.say(f"+OK {len(mails)} {sum(len(t) for _, t in mails)}")
                    elif cmd == "LIST":
                        self.say("\r\n".join(["+OK", *(f"{i} {len(t)}" for i, (_, t) in enumerate(mails, 1)), "."]))
                    elif cmd == "UIDL":
                        self.say("\r\n".join(["+OK", *(f"{i} {u}" for i, (u, _) in enumerate(mails, 1)), "."]))
                    elif cmd == "TOP":
                        self.say("+OK\r\n" + mails[int(args[0]) - 1][1].split("\r\n\r\n")[0] + "\r\n\r\n.")
                    elif cmd == "RETR":
                        self.say("+OK\r\n" + mails[int(args[0]) - 1][1] + "\r\n.")
                    elif cmd == "DELE":
                        uidl = mails[int(args[0]) - 1][0]
                        box.deleted.append(uidl)
                        box.messages.pop(uidl, None)
                        self.say("+OK")
                    elif cmd in ("USER", "PASS", "NOOP", "RSET", "QUIT"):
                        self.say("+OK")
                        if cmd == "QUIT":
                            return
                    else:
                        self.say("-ERR unknown")

        self.port = _serve(Handler)


class Smtp:
    """`sent` collects (recipients, message text)."""

    def __init__(self):
        self.sent = []
        box = self

        class Handler(socketserver.StreamRequestHandler):
            def say(self, text):
                self.wfile.write((text + "\r\n").encode())

            def handle(self):
                self.say("220 test")
                recipients = []
                while raw := self.rfile.readline():
                    line = raw.decode().strip()
                    cmd = line.split(" ")[0].upper()
                    if cmd == "DATA":
                        self.say("354 go on")
                        data = []
                        while (part := self.rfile.readline()) != b".\r\n":
                            data.append(part.decode())
                        box.sent.append((recipients, "".join(data)))
                        recipients = []
                        self.say("250 ok")
                    elif cmd == "QUIT":
                        self.say("221 bye")
                        return
                    else:
                        if cmd == "RCPT":
                            recipients.append(line[line.index("<") + 1:line.index(">")])
                        self.say("250 ok")

        self.port = _serve(Handler)
