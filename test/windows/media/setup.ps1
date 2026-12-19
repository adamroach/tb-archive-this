# First-logon setup of the Archive This Windows test VM (throwaway; runs once, elevated, as "tester").
# Installs: UTM guest tools (network/display drivers), OpenSSH server (key auth with the test key on this media),
# Thunderbird, a Marionette port relay (0.0.0.0:2900 -> 127.0.0.1:2828), and the "ATJob" scheduled task that runs
# C:\at\job.ps1 in the interactive desktop session (SSH sessions have no desktop). Log: C:\at\setup.log
param([string]$Media = "D:")
$ErrorActionPreference = "Continue"
$TbVersion = "148.0.1"
New-Item -ItemType Directory -Force C:\at | Out-Null
Start-Transcript -Path C:\at\setup.log -Append

Copy-Item "$Media\job-runner.ps1", "$Media\start-tb.ps1", "$Media\send-keys.ps1" C:\at\ -Force

# Keep the session awake and unlocked; no update reboots in the middle of a test run.
powercfg /change standby-timeout-ac 0; powercfg /change monitor-timeout-ac 0; powercfg /change hibernate-timeout-ac 0
reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\Personalization" /v NoLockScreen /t REG_DWORD /d 1 /f
reg add "HKCU\Control Panel\Desktop" /v ScreenSaveActive /t REG_SZ /d 0 /f
reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoUpdate /t REG_DWORD /d 1 /f
reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoRebootWithLoggedOnUsers /t REG_DWORD /d 1 /f
# Permanent auto-logon (the answer file's AutoLogon has a count).
$wl = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon"
Set-ItemProperty $wl AutoAdminLogon "1"; Set-ItemProperty $wl DefaultUserName "tester"; Set-ItemProperty $wl DefaultPassword "archive-this"
Remove-ItemProperty $wl AutoLogonCount -ErrorAction SilentlyContinue

# Guest tools (NetKVM network driver, display driver, SPICE agent). Fallback: install the drivers directly.
$tools = Get-ChildItem "$Media\guest-tools\utm-guest-tools-*.exe" | Select-Object -First 1
if ($tools) { Start-Process $tools.FullName -ArgumentList "/S" -Wait }
Get-ChildItem "$Media\guest-tools\Drivers" -Recurse -Filter *.inf | Where-Object { $_.FullName -match "ARM64" -and $_.FullName -match "w11" } |
  ForEach-Object { pnputil /add-driver $_.FullName /install }

# Wait for the network.
for ($i = 0; $i -lt 60; $i++) { if (Test-NetConnection ftp.mozilla.org -Port 443 -InformationLevel Quiet) { break }; Start-Sleep 5 }

# OpenSSH server, PowerShell as its shell, key auth for administrators.
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service sshd -StartupType Automatic; Start-Service sshd
New-ItemProperty "HKLM:\SOFTWARE\OpenSSH" -Name DefaultShell -Value "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -PropertyType String -Force
Copy-Item "$Media\authorized_key.pub" C:\ProgramData\ssh\administrators_authorized_keys -Force
icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
if (-not (Get-NetFirewallRule -Name sshd -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -Name sshd -DisplayName "OpenSSH Server" -Protocol TCP -LocalPort 22 -Action Allow -Direction Inbound
}

# Thunderbird (official win64 build; runs under x64 emulation on Arm).
$setup = "C:\at\tb-setup.exe"
Invoke-WebRequest "https://ftp.mozilla.org/pub/thunderbird/releases/$TbVersion/win64/en-US/Thunderbird%20Setup%20$TbVersion.exe" -OutFile $setup
Start-Process $setup -ArgumentList "/S" -Wait

# Marionette listens on 127.0.0.1 only: relay it for the host.
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=2900 connectaddress=127.0.0.1 connectport=2828
New-NetFirewallRule -Name marionette-relay -DisplayName "Marionette relay (test VM)" -Protocol TCP -LocalPort 2900 -Action Allow -Direction Inbound

# Jobs that need the desktop session (launching Thunderbird, sending keys) run through this task.
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\at\job-runner.ps1"
$principal = New-ScheduledTaskPrincipal -UserId "tester" -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances Parallel
Register-ScheduledTask -TaskName ATJob -Action $action -Principal $principal -Settings $settings -Force

"ready $(Get-Date -Format o)" | Set-Content C:\at\ready.txt
Stop-Transcript
