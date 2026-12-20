# Testing on Linux (Colima container)

Verified 2026-12-19: Thunderbird 153.9.0esr and 162.0 linux-x86_64 under Rosetta, on X11 (Xvfb + openbox) and native
Wayland (headless sway, no XWayland). test_migration.py and test_actions.py pass on both.
- test_regressions.py passes on X11. On Wayland it is flaky: with the focus fix in `lib.press()`, 153 passed 4 of 4 runs
  and 162 passed 2 of 4 (timeouts after a key press). Suspected, not confirmed: keyboard focus in headless sway.
- test_filter_actions.py can't run here: its fake servers listen on the host's localhost.

## Setup (once)
```sh
brew install colima docker
colima start --vm-type vz --vz-rosetta --cpu 4 --memory 8 --disk 40   # `colima stop` when done
docker build --platform linux/amd64 -t archive-this-tb:162 test/linux
```
Mozilla ships no linux-aarch64 Thunderbird release builds, hence amd64 under Rosetta.
- After a reboot: `colima start` (it remembers the settings above); the image is kept.
- Other Thunderbird version: `docker build --build-arg TB_VERSION=<x.y.z> -t archive-this-tb:<x> test/linux`, then
  `E2E_IMAGE=archive-this-tb:<x>`.
- `test/linux/entrypoint.sh <profile name> [x11|wayland]` starts the display, dbus, the socat relay and
  `.context/marionette/start-tb.sh` (TB log: `/tmp/at-e2e/tb-2828.log` in the container).

## Running
```sh
E2E_LINUX=x11 python3 test/e2e/test_migration.py 2851        # or E2E_LINUX=wayland
E2E_LINUX=x11 python3 test/e2e/test_actions.py 2852 [shot dir]
E2E_LINUX=x11 python3 tools/screenshots.py 2855             # → submission/screenshots/linux/
```
- `lib.start()` runs a fresh container `at-<name>-<port>` and removes it at exit (`E2E_KEEP=1` keeps it).
- The repo is mounted read-only at `/repo` and at its host path, so host paths (the xpi, scripts) work unchanged.
- Marionette only listens on 127.0.0.1 inside the container; socat relays container port 2900 to it, published
  on host `127.0.0.1:<port>`.
- `lib.press(m, "Ctrl+Alt+F")` sends **real** key events through the display server: `xdotool` on X11, `wtype` on
  Wayland. This covers GTK/Wayland key handling, which press-key.js (used on macOS) bypasses. Meta is Super.
- `lib.in_container(cmd)` runs a command with the display environment (`/tmp/display.env`).
- Check the protocol: `nsIGfxInfo.windowProtocol` → "x11" | "wayland".
- Tests are platform-aware (`lib.is_mac`): legacy "control" migrates to `MacCtrl` on macOS, `Ctrl` on Linux.
- Debugging a failure: rerun with `E2E_KEEP=1`, then `docker exec -it at-<name>-<port> bash` (`. /tmp/display.env`
  first for xdotool/wtype). `docker rm -f` it afterwards.

## Findings
- Default bindings (Ctrl+Alt+F/V/C/G) are free in Thunderbird on Linux. `extendedCommands.lookup` can't see desktop-environment
  shortcuts (GNOME/KDE), so a desktop may still take a combination before Thunderbird sees it. Untested: needs a
  full desktop VM (Lima + GNOME).
- Fixed: Meta was labeled "Win" on Linux; it now shows "Super" (`metaName(os)` in shared/shortcut.js).
- Container build: the legacy builder leaves a container behind after a failed step (`docker ps -a`).
