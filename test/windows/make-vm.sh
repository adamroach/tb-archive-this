#!/bin/bash
# Creates and installs the Windows 11 (Arm) test VM in UTM, unattended. See .context/testing-on-windows.md.
# Usage: make-vm.sh /path/to/Windows11_Client_arm64_*.iso
# Needs: UTM (Automation permission for this terminal), the UTM guest tools ISO (UTM downloads it once).
set -euo pipefail
ISO=${1:?usage: make-vm.sh <Windows 11 arm64 ISO>}
VM_NAME=${VM_NAME:-"Archive This Win11"}
HERE=$(cd "$(dirname "$0")" && pwd)
CACHE=${XDG_CACHE_HOME:-$HOME/.cache}/archive-this-wintest
KEY=$HOME/.ssh/archive_this_wintest
GT="$HOME/Library/Containers/com.utmapp.UTM/Data/Library/Application Support/GuestSupportTools/utm-guest-tools-latest.iso"
mkdir -p "$CACHE"

[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "archive-this windows test VM" -f "$KEY"

# Media ISO: answer file + scripts + public key + guest tools (minus their own Autounattend.xml).
STAGE="$CACHE/media"
rm -rf "$STAGE" && mkdir -p "$STAGE/guest-tools"
cp "$HERE"/media/* "$STAGE/"
cp "$KEY.pub" "$STAGE/authorized_key.pub"
MP=$(hdiutil attach -readonly -nobrowse "$GT" | awk -F'\t' 'END{print $NF}')
cp "$MP"/utm-guest-tools-*.exe "$STAGE/guest-tools/"
cp -R "$MP/Drivers" "$STAGE/guest-tools/"
hdiutil detach "$MP" >/dev/null
rm -f "$CACHE/media.iso"
hdiutil makehybrid -quiet -iso -joliet -default-volume-name ATSETUP -o "$CACHE/media.iso" "$STAGE"

osascript - "$ISO" "$CACHE/media.iso" "$VM_NAME" <<'APPLESCRIPT'
on run argv
  set isoFile to POSIX file (item 1 of argv)
  set mediaFile to POSIX file (item 2 of argv)
  set vmName to item 3 of argv
  tell application "UTM"
    set vm to make new virtual machine with properties {backend:qemu, configuration:{name:vmName, architecture:"aarch64", memory:8192, cpu cores:4, hypervisor:true, uefi:true, drives:{{removable:true, interface:USB, source:isoFile}, {removable:true, interface:USB, source:mediaFile}, {interface:NVMe, guest size:65536}}, network interfaces:{{hardware:"virtio-net-pci", mode:shared}}, displays:{{hardware:"virtio-ramfb", dynamic resolution:false}}}}
    start vm
    -- Windows media asks "Press any key to boot from CD or DVD..." for a few seconds.
    repeat 20 times
      delay 1
      input keystroke vm text " "
    end repeat
  end tell
end run
APPLESCRIPT
echo "VM \"$VM_NAME\" created and installing. Setup is done when C:\\at\\ready.txt exists (check with vm.py status)."
