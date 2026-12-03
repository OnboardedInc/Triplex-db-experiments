#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 && $1 == /* && $2 =~ ^[AB]$ ]] ||
  { echo 'usage: finish.sh ABSOLUTE_OUT_ROOT A|B' >&2; exit 2; }
cd "$1"
umask 077
archive=srv2-$2-evidence.tar.gz
# [DX-SRV9] Why: invalidate old readiness before repacking and publish only after the new bytes are hashed.
# Rejected: leaving a stale deletion marker visible while the archive is replaced.
rm -f deletion-ready.json deletion-ready.json.partial "$archive" SHA256SUMS
tar --exclude="./$archive.partial" -czf "$archive.partial" .
if command -v sha256sum >/dev/null; then sha256sum "$archive.partial" > SHA256SUMS
else shasum -a 256 "$archive.partial" > SHA256SUMS; fi
read -r digest _ < SHA256SUMS
[[ $digest =~ ^[a-f0-9]{64}$ ]] || { echo 'finish: invalid archive digest' >&2; exit 1; }
printf '%s  %s\n' "$digest" "$archive" > SHA256SUMS
mv "$archive.partial" "$archive"
node - "$2" "$archive" "$digest" "$(date -u +%FT%TZ)" <<'JS'
const fs = require("node:fs");
const [machine, archive, sha256, at] = process.argv.slice(2);
const record = { machine, at, archive, sha256, next: [
  "copy the archive and SHA256SUMS to the Mac and check the digest there",
  "delete this machine through the provider (the driver; no script can)",
  "confirm the provider answers 404 for it", "write its ledger row",
] };
fs.writeFileSync("deletion-ready.json.partial", JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
fs.renameSync("deletion-ready.json.partial", "deletion-ready.json");
JS
cat SHA256SUMS
echo '[srv2] deletion-ready.json written; this script cannot delete the machine: the driver deletes it and confirms 404'
