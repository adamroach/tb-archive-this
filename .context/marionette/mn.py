#!/usr/bin/env python3
"""Minimal Marionette client for driving Thunderbird (no dependencies).

Library use:
    from mn import Marionette
    m = Marionette(port=2829); m.chrome()
    print(m.js("return Services.appinfo.version"))

CLI use:
    mn.py [--port N] js '<chrome-context JS; use `return`>'   # args available as arguments[0..]
    mn.py [--port N] jsfile path/to/script.js [json-args...]
    mn.py [--port N] install /abs/path/to/addon-dir-or-xpi   # temporary add-on, prints id
    mn.py [--port N] screenshot out.png                      # current chrome window
    mn.py [--port N] quit
"""
import base64, json, socket, sys

class MarionetteError(Exception):
    pass

class Marionette:
    def __init__(self, host="127.0.0.1", port=2828, timeout=60):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.msg_id = 0
        self._recv()  # server hello: {"applicationType":"gecko","marionetteProtocol":3}
        self.send("WebDriver:NewSession", {"capabilities": {}})

    def _recv(self):
        buf = b""
        while b":" not in buf:
            chunk = self.sock.recv(1)
            if not chunk:
                raise MarionetteError("connection closed")
            buf += chunk
        length = int(buf[:-1])
        data = b""
        while len(data) < length:
            chunk = self.sock.recv(length - len(data))
            if not chunk:
                raise MarionetteError("connection closed")
            data += chunk
        return json.loads(data)

    def send(self, command, params=None):
        self.msg_id += 1
        payload = json.dumps([0, self.msg_id, command, params or {}]).encode()
        self.sock.sendall(str(len(payload)).encode() + b":" + payload)
        while True:
            msg = self._recv()
            if msg[0] == 1 and msg[1] == self.msg_id:
                if msg[2]:
                    raise MarionetteError(json.dumps(msg[2], indent=1))
                return msg[3]

    def chrome(self):
        self.send("Marionette:SetContext", {"value": "chrome"})

    def js(self, script, args=None, sandbox=None, timeout_ms=30000):
        """Run JS in the current context. The script body is wrapped in an async arrow
        function, so top-level `await` works; `arguments[i]` are the args; use `return`."""
        self.send("WebDriver:SetTimeouts", {"script": timeout_ms})
        wrapped = "return (async () => {\n" + script + "\n})();"
        p = {"script": wrapped, "args": args or []}
        if sandbox:
            p["sandbox"] = sandbox
        r = self.send("WebDriver:ExecuteScript", p)
        return r.get("value") if isinstance(r, dict) else r

    def install(self, path, temporary=True):
        return self.send("Addon:Install", {"path": path, "temporary": temporary})["value"]

    def screenshot(self, out):
        r = self.send("WebDriver:TakeScreenshot", {"full": False})
        open(out, "wb").write(base64.b64decode(r["value"]))

    def quit(self):
        try:
            self.send("Marionette:Quit", {"flags": ["eForceQuit"]})
        except Exception:
            pass

def main(argv):
    port = 2828
    if argv[:1] == ["--port"]:
        port, argv = int(argv[1]), argv[2:]
    m = Marionette(port=port)
    m.chrome()
    cmd, rest = argv[0], argv[1:]
    if cmd == "js":
        out = m.js(rest[0], [json.loads(a) for a in rest[1:]])
    elif cmd == "jsfile":
        out = m.js(open(rest[0]).read(), [json.loads(a) for a in rest[1:]])
    elif cmd == "install":
        out = m.install(rest[0])
    elif cmd == "screenshot":
        m.screenshot(rest[0]); out = rest[0]
    elif cmd == "quit":
        m.quit(); out = "quit"
    else:
        sys.exit(__doc__)
    print(json.dumps(out, indent=1) if not isinstance(out, str) else out)

if __name__ == "__main__":
    main(sys.argv[1:])
