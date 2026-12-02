#!/usr/bin/env bash
# [DX-SRV6] Why: survive a dropped login while retaining departure status in the log and run record.
# Rejected: tying a paid step to the interactive shell.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
[[ $# == 4 && $3 == --settings && $2 =~ ^[a-z0-9][a-z0-9-]{0,63}$ && $4 == /* ]] ||
  { echo 'usage: run.sh STEP TAG --settings FILE' >&2; exit 2; }
[[ $(uname -s) == Linux && $EUID == 0 ]] || exit 2
logs=/var/tmp/srv6-logs
umask 077
mkdir -p "$logs"
log=$logs/$2.log
(set -o noclobber; : > "$log")
nohup setsid node "$here/session.mjs" "$@" >> "$log" 2>&1 < /dev/null &
echo "[srv6] detached $1; log $log"
