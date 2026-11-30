#!/usr/bin/env bash
# [DX-SRV4] srv2/wal-disk.sh against stand-in disk tools (findmnt, lsblk, mountpoint, wipefs, mkfs.ext4, mount, df) in a
# Linux container; nothing is formatted. Cases: root on nvme0n1 and an empty nvme1n1 (formats nvme1n1 and mounts it);
# the mount already there (does nothing); a mounted partition on the other drive (refuses); two other drives (refuses).
#   DOCKER_HOST=unix://$HOME/.colima/triplex2/docker.sock bash lab/experiments/EXP-DX1/srv4/wal-disk-test.sh
set -uo pipefail
if [[ ${1:-} != --inside ]]; then
  repo=$(cd "$(dirname "$0")/../../../.." && pwd)
  exec docker run --rm --network none --label tx2.holder=DX-SRV4 --name "tx2-dxsrv4-wal-disk-$$" -v "$repo:/src:ro" \
    --entrypoint /bin/bash node:22.23.2-bookworm-slim /src/lab/experiments/EXP-DX1/srv4/wal-disk-test.sh --inside
fi
fail=0; ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }
bin=/stubs; mkdir -p $bin; export PATH=$bin:$PATH CALLS=/calls
mk() { printf '#!/usr/bin/env bash\n%s\n' "$2" > $bin/$1; chmod +x $bin/$1; }
mk findmnt 'if [[ $1 == -no ]]; then echo /dev/nvme0n1p2; else echo "TARGET $*"; fi'
mk mountpoint '[[ -e /state/mounted ]]'
mk lsblk 'case "$*" in "-no PKNAME /dev/nvme0n1p2") echo nvme0n1;; "-dno NAME,TYPE") cat /state/disks;; "-no MOUNTPOINT "*) cat /state/partmount 2>/dev/null;; *) echo lsblk;; esac'
for t in wipefs mkfs.ext4 mount; do mk $t "echo \"$t \$*\" >> \$CALLS"; done
mk df 'echo df'
run() { : > $CALLS; bash /src/lab/experiments/EXP-DX1/srv2/wal-disk.sh /mnt/wal > /out.log 2>&1; }
mkdir -p /state
printf 'nvme0n1 disk\nnvme1n1 disk\nloop0 loop\n' > /state/disks
run; rc=$?
ok "formats and mounts the other NVMe drive" '[[ $rc == 0 ]] && grep -q "wipefs -a /dev/nvme1n1" $CALLS && grep -q "mkfs.ext4 -q -F -L walnvme /dev/nvme1n1" $CALLS && grep -q "mount -o noatime /dev/nvme1n1 /mnt/wal" $CALLS && ! grep -q nvme0n1 $CALLS'
touch /state/mounted; run; rc=$?
ok "already mounted: does nothing" '[[ $rc == 0 && ! -s $CALLS ]] && grep -q "already mounted" /out.log'
rm /state/mounted; echo /data > /state/partmount; run; rc=$?
ok "a mounted partition on the other drive: refused, nothing formatted" '[[ $rc == 2 && ! -s $CALLS ]]'
rm /state/partmount; printf 'nvme0n1 disk\nnvme1n1 disk\nnvme2n1 disk\n' > /state/disks; run; rc=$?
ok "two other NVMe drives: refused" '[[ $rc == 2 && ! -s $CALLS ]] && grep -q "expected one NVMe drive" /out.log'
bash /src/lab/experiments/EXP-DX1/srv2/wal-disk.sh /var/tmp/x > /dev/null 2>&1; rc=$?
ok "a mount point outside /mnt: refused" '[[ $rc == 2 ]]'
echo "wal-disk tests: $([[ $fail == 0 ]] && echo all passed || echo FAILED)"; exit $fail
