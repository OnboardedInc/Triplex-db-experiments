#!/usr/bin/env bash
# [DX-SRV4] Format and mount the rented machine's second NVMe drive (the one that does not hold /) at MOUNT, for
# WAL_ROOT. SRV3's drivers did this by hand on both machines before `stage` could run. Called by `session.sh stage`
# when the settings say WAL_DEVICE=auto; safe to run again:
#   - MOUNT already mounted: prints it and does nothing;
#   - refuses a drive that holds /, has a mounted partition, or when there is not exactly one other NVMe drive.
#   sudo bash lab/experiments/EXP-DX1/srv2/wal-disk.sh /mnt/wal
set -euo pipefail
mount=${1:?usage: wal-disk.sh MOUNT}
[[ $mount == /mnt/* && $mount != */ ]] || { echo "wal-disk.sh: MOUNT is a folder under /mnt" >&2; exit 2; }
[[ $(uname -s) == Linux && $EUID == 0 ]] || { echo "wal-disk.sh: run with sudo on the rented Linux machine" >&2; exit 2; }
if mountpoint -q "$mount"; then echo "[wal-disk] $mount already mounted"; findmnt "$mount"; exit 0; fi
rootsrc=$(findmnt -no SOURCE /)
rootdisk=$(lsblk -no PKNAME "$rootsrc" 2>/dev/null | head -1)
[[ -n $rootdisk ]] || rootdisk=$(basename "$rootsrc" | sed -E 's/p?[0-9]+$//')
others=()
for d in $(lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1}' | grep '^nvme' || true); do
  [[ $d == "$rootdisk" ]] || others+=("$d")
done
((${#others[@]} == 1)) || { echo "wal-disk.sh: expected one NVMe drive besides / (on $rootdisk), found: ${others[*]:-none}" >&2; exit 2; }
dev=/dev/${others[0]}
if lsblk -no MOUNTPOINT "$dev" | grep -q .; then echo "wal-disk.sh: $dev has a mounted partition; refusing" >&2; lsblk "$dev" >&2; exit 2; fi
echo "[wal-disk] / is on $rootdisk; formatting $dev for $mount"
wipefs -a "$dev"
mkfs.ext4 -q -F -L walnvme "$dev"
mkdir -p "$mount"
mount -o noatime "$dev" "$mount"
findmnt "$mount"; df -h / "$mount"
