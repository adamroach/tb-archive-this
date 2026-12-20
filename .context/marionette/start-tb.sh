#!/bin/bash
# Start Thunderbird with a throwaway profile and Marionette enabled.
# Usage: start-tb.sh [port] [profile-dir]
#   Defaults: port 2828, profile under $TMPDIR. Never point it at a real profile.
# Console output (incl. add-on console.log / errors) goes to <profile>/../tb-<port>.log
set -e
PORT=${1:-2828}
PROFILE=${2:-${TMPDIR:-/tmp}/tb-marionette-profile-$PORT}
TB=${TB:-/Applications/Thunderbird.app/Contents/MacOS/thunderbird}
mkdir -p "$PROFILE"
cat > "$PROFILE/user.js" <<PREFS
user_pref("marionette.port", $PORT);
user_pref("devtools.console.stdout.chrome", true);
user_pref("devtools.console.stdout.content", true);
user_pref("browser.dom.window.dump.enabled", true);
user_pref("extensions.logging.enabled", true);
user_pref("xpinstall.signatures.required", false);
// Run extension pages in the parent process so bg-eval.js can reach the background page.
user_pref("extensions.webextensions.remote", ${TB_EXT_REMOTE:-false});
// Notifications in Thunderbird windows: the test container has no notification service.
user_pref("alerts.useSystemBackend", false);
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
user_pref("mail.shell.checkDefaultClient", false);
user_pref("mail.provider.suppress_dialog_on_startup", true);
user_pref("mail.spotlight.firstRunDone", true);
user_pref("mail.winsearch.firstRunDone", true);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
PREFS
# Thunderbird 153+ ignores -remote-allow-system-access without this.
export MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1
# A crashing test instance must not open the crash reporter dialog on the desktop.
export MOZ_CRASHREPORTER_DISABLE=1
LOG="$(dirname "$PROFILE")/tb-$PORT.log"
"$TB" -profile "$PROFILE" -no-remote -marionette -remote-allow-system-access >"$LOG" 2>&1 &
echo "pid=$! profile=$PROFILE log=$LOG"
for i in $(seq 1 60); do
  nc -z 127.0.0.1 "$PORT" 2>/dev/null && { echo "marionette up on $PORT"; exit 0; }
  sleep 1
done
echo "marionette did not come up; see $LOG" >&2; exit 1
