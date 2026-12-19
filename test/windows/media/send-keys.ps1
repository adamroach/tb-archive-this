# Sends one key combination through SendInput (real OS input) to the foreground window. Desktop session only.
# Usage: send-keys.ps1 -Keys "ctrl+alt+f"   (modifiers: ctrl alt shift win; keys: a-z 0-9 f1-f24 backspace enter ...)
param([string]$Keys)
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class K {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
$named = @{ ctrl = 0x11; alt = 0x12; shift = 0x10; win = 0x5B; backspace = 0x08; enter = 0x0D; delete = 0x2E; space = 0x20;
  up = 0x26; down = 0x28; left = 0x25; right = 0x27; home = 0x24; end = 0x23; pageup = 0x21; pagedown = 0x22;
  comma = 0xBC; period = 0xBE; slash = 0xBF; minus = 0xBD; equal = 0xBB; quote = 0xDE; semicolon = 0xBA }
$codes = foreach ($k in $Keys.ToLower().Split("+")) {
  if ($named.ContainsKey($k)) { $named[$k] }
  elseif ($k -match '^f(\d+)$') { 0x6F + [int]$Matches[1] }
  elseif ($k.Length -eq 1) { [int][char]$k.ToUpper() }
  else { throw "unknown key $k" }
}
foreach ($c in $codes) { [K]::keybd_event([byte]$c, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30 }
[array]::Reverse($codes)
foreach ($c in $codes) { [K]::keybd_event([byte]$c, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30 }
