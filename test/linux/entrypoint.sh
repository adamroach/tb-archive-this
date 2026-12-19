#!/bin/bash
# Usage: entrypoint.sh <profile name> [x11|wayland]
# Starts a display, then Thunderbird with Marionette on 2828 (relayed to 2900), and stays up.
set -e
NAME=${1:-test}
MODE=${2:-x11}
export TB=/opt/thunderbird/thunderbird
export XDG_RUNTIME_DIR=/tmp/xdg && mkdir -p -m 700 "$XDG_RUNTIME_DIR"
if [ "$MODE" = wayland ]; then
  export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
  mkdir -p ~/.config/sway && printf 'output HEADLESS-1 resolution 1280x800\nfocus_follows_mouse no\n' > ~/.config/sway/config
  sway >/tmp/sway.log 2>&1 &
  for i in $(seq 1 50); do ls "$XDG_RUNTIME_DIR"/wayland-* >/dev/null 2>&1 && break; sleep 0.2; done
  export WAYLAND_DISPLAY=$(basename "$(ls "$XDG_RUNTIME_DIR"/wayland-? | head -1)") MOZ_ENABLE_WAYLAND=1
  unset DISPLAY
else
  Xvfb :99 -screen 0 1280x800x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
  export DISPLAY=:99
  for i in $(seq 1 50); do xdpyinfo >/dev/null 2>&1 && break; sleep 0.2; done
  openbox >/tmp/openbox.log 2>&1 &
  export MOZ_ENABLE_WAYLAND=0
fi
eval "$(dbus-launch --sh-syntax)"
socat TCP-LISTEN:2900,fork,reuseaddr TCP:127.0.0.1:2828 &
/repo/.context/marionette/start-tb.sh 2828 "/tmp/at-e2e/$NAME"
# Keep the display environment for `docker exec` helpers (xdotool, wtype).
env | grep -E '^(DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)=' | sed 's/^/export /' > /tmp/display.env
exec sleep infinity
