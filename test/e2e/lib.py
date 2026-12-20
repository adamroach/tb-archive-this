"""Helpers for the end-to-end scenarios: start a throwaway Thunderbird, run chrome scripts, eval in the background.

Never point these at a real profile: profiles are created fresh under $E2E_DIR (default: $TMPDIR/at-e2e).
"""
import json, os, shutil, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MN_DIR = os.path.join(ROOT, ".context", "marionette")
sys.path.insert(0, MN_DIR)
from mn import Marionette  # noqa: E402

ADDON_ID = "archive-this@roach.at"
E2E_DIR = os.environ.get("E2E_DIR") or os.path.join(os.environ.get("TMPDIR", "/tmp"), "at-e2e")


LINUX = os.environ.get("E2E_LINUX")  # "x11" | "wayland": run Thunderbird in the test/linux container
IMAGE = os.environ.get("E2E_IMAGE", "archive-this-tb:162")
CONTAINER = None


def _connect(port, timeout=90):
    end = time.time() + timeout
    while True:
        try:
            m = Marionette(port=port)
            m.chrome()
            return m
        except Exception:
            if time.time() > end:
                raise
            time.sleep(1)


def start(port, name, fresh=True):
    import atexit, socket
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", port)) == 0:
            raise SystemExit(f"port {port} is already in use (a Thunderbird left running?)")
    if LINUX:
        global CONTAINER
        CONTAINER = f"at-{name}-{port}"
        subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True)
        # The repo is mounted at its host path too, so host paths (xpi, scripts) are valid inside the container.
        subprocess.run(["docker", "run", "-d", "--name", CONTAINER, "--platform", "linux/amd64", "--shm-size", "1g",
                        "-p", f"127.0.0.1:{port}:2900", "-v", f"{ROOT}:/repo:ro", "-v", f"{ROOT}:{ROOT}:ro",
                        IMAGE, name, LINUX], check=True, stdout=subprocess.DEVNULL)
        if not os.environ.get("E2E_KEEP"):
            atexit.register(lambda: subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True))
        print(f"container={CONTAINER} display={LINUX} port={port}")
        return _connect(port), f"{CONTAINER}:/tmp/at-e2e/{name}"
    profile = os.path.join(E2E_DIR, name)
    if fresh and os.path.exists(profile):
        shutil.rmtree(profile)
    os.makedirs(E2E_DIR, exist_ok=True)
    subprocess.run([os.path.join(MN_DIR, "start-tb.sh"), str(port), profile], check=True)
    return _connect(port), profile


def in_container(cmd):
    """Runs a shell command in the test container with its display environment."""
    return subprocess.run(["docker", "exec", CONTAINER, "bash", "-c", ". /tmp/display.env; " + cmd],
                          capture_output=True, text=True, check=True).stdout


def is_mac(m):
    return m.js("return Services.appinfo.OS") == "Darwin"


XDO_KEYS = {"Backspace": "BackSpace", "Enter": "Return", "Delete": "Delete", "Up": "Up", "Down": "Down",
            "Left": "Left", "Right": "Right", "Comma": "comma", "Period": "period", "Slash": "slash",
            "Quote": "apostrophe", "Space": "space", "Minus": "minus", "Equal": "equal"}


def press(m, shortcut, focus="threadTree"):
    """Presses a shortcut (extendedCommands grammar) in the 3-pane window.

    In the Linux container: real key events through the display server (xdotool on X11, wtype on Wayland), which
    exercises the platform keyboard path. Locally: trusted synthetic events (press-key.js).
    """
    *mods, key = shortcut.split("+")
    script(m, "press-key.js", {"presses": [], "focus": focus})  # raise the window and focus the thread pane
    if LINUX:
        names = {"Ctrl": "ctrl", "Alt": "alt", "Shift": "shift", "Meta": "super"}
        k = XDO_KEYS.get(key, key.lower() if len(key) == 1 else key)
        if LINUX == "wayland":
            args = " ".join(f"-M {names[x]}" for x in mods) + f" -k {k} " + " ".join(f"-m {names[x]}" for x in reversed(mods))
            # Sway doesn't let a window raise itself, so give the 3-pane window the keyboard focus first.
            in_container("""SWAYSOCK=$(ls $XDG_RUNTIME_DIR/sway-ipc.*) swaymsg '[title="Mozilla Thunderbird$"] focus'""")
            time.sleep(0.3)
            in_container(f"wtype {args}")
        else:
            in_container("xdotool search --onlyvisible --class thunderbird windowactivate --sync %1 2>/dev/null; "
                         f"xdotool key --clearmodifiers {'+'.join([names[x] for x in mods] + [k])}")
        time.sleep(0.3)
        return
    mac = is_mac(m)
    table = {"Ctrl": "Meta" if mac else "Control", "MacCtrl": "Control", "Alt": "Alt", "Shift": "Shift", "Meta": "Meta"}
    if len(key) == 1 and key.isalpha():
        p = {"key": key.lower(), "code": "Key" + key, "keyCode": ord(key)}
    elif key.isdigit():
        p = {"key": key, "code": "Digit" + key, "keyCode": ord(key)}
    else:
        p = {"key": key, "code": key, "keyCode": {"F9": 120, "Backspace": 8}.get(key, 0)}
    p["mods"] = [table[x] for x in mods]
    script(m, "press-key.js", {"presses": [p], "focus": focus})


def script(m, name, *args):
    """Runs a chrome-context script from test/e2e or .context/marionette."""
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), name)
    with open(here if os.path.exists(here) else os.path.join(MN_DIR, name)) as f:
        return m.js(f.read(), list(args), timeout_ms=60000)


def bg(m, body, arg=None):
    """Runs an async function body in the add-on background (retrying while it starts)."""
    last = None
    for _ in range(20):
        try:
            return script(m, "bg-eval.js", ADDON_ID, body, arg)
        except Exception as e:  # background not up yet
            last = e
            time.sleep(0.5)
    raise last


def commands(m):
    """Names of the add-on's commands that have an active <key> in the 3-pane window."""
    return m.js("""const win = Services.wm.getMostRecentWindow("mail:3pane");
        const keys = win.document.querySelectorAll('keyset[id^="ext-keyset-id-"][id$="-xc"] > key');
        return [...new Set([...keys].map(k => k.dataset.command))].sort();""")


def wait_for(fn, timeout=15, step=0.5, what="condition"):
    end = time.time() + timeout
    while time.time() < end:
        r = fn()
        if r:
            return r
        time.sleep(step)
    raise AssertionError("timed out waiting for " + what)


def xpi():
    subprocess.run(["node", os.path.join(ROOT, "tools", "build.mjs")], check=True, stdout=subprocess.DEVNULL)
    with open(os.path.join(ROOT, "addon", "manifest.json")) as f:
        version = json.load(f)["version"]
    return os.path.join(ROOT, "dist", f"archive_this-{version}-tb.xpi")


def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        check.failed = True


check.failed = False


def window_shot(m, needle, out):
    """Saves a PNG of the window whose URL (or content URL) contains needle."""
    import base64
    data = script(m, "window-shot.js", needle)
    with open(out, "wb") as f:
        f.write(base64.b64decode(data.split(",", 1)[1]))
