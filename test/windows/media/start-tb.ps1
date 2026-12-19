# Windows counterpart of .context/marionette/start-tb.sh: fresh profile C:\at-e2e\<Name>, Marionette on 2828.
# Must run in the desktop session (job-runner.ps1). Console output: C:\at-e2e\tb.log
param([string]$Name = "test")
$tb = "C:\Program Files\Mozilla Thunderbird\thunderbird.exe"
Get-Process thunderbird -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
$profile = "C:\at-e2e\$Name"
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $profile | Out-Null
@'
user_pref("marionette.port", 2828);
user_pref("devtools.console.stdout.chrome", true);
user_pref("devtools.console.stdout.content", true);
user_pref("browser.dom.window.dump.enabled", true);
user_pref("extensions.logging.enabled", true);
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.webextensions.remote", false);
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
user_pref("mail.shell.checkDefaultClient", false);
user_pref("mail.provider.suppress_dialog_on_startup", true);
user_pref("mail.winsearch.firstRunDone", true);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
'@ | Set-Content -Encoding ascii "$profile\user.js"
Start-Process $tb -ArgumentList "-profile", "`"$profile`"", "-no-remote", "-marionette", "-remote-allow-system-access" `
  -RedirectStandardOutput C:\at-e2e\tb.log -RedirectStandardError C:\at-e2e\tb.err
for ($i = 0; $i -lt 90; $i++) {
  if ((Test-NetConnection 127.0.0.1 -Port 2828 -InformationLevel Quiet -WarningAction SilentlyContinue)) { "marionette up"; exit 0 }
  Start-Sleep 1
}
"marionette did not come up"; exit 1
