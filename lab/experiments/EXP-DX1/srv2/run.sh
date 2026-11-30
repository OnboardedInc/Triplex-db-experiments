#!/usr/bin/env bash
# [DX-SRV4] One session step detached from the login shell, logged, so a dropped SSH connection never stops a step (the
# drivers' private run.sh, run2.sh and runw.sh of SRV3, in one form). Prints the log path and returns at once.
#   sudo bash lab/experiments/EXP-DX1/srv2/run.sh STEP TAG [--settings FILE] [more session.sh arguments]
# Log: /var/tmp/srv2-logs/TAG.log, with a start line, the step's output and an exit line. Settings: /root/srv2.settings
# unless given. The self-delete timer (srv4/self-delete) counts a running session.sh as activity.
set -euo pipefail
step=${1:?usage: run.sh STEP TAG [--settings FILE] [args]} tag=${2:?usage: run.sh STEP TAG [--settings FILE] [args]}; shift 2
[[ $tag =~ ^[A-Za-z0-9._-]+$ ]] || { echo "run.sh: TAG is letters, digits, dot, dash, underscore" >&2; exit 2; }
settings=/root/srv2.settings
if [[ ${1:-} == --settings ]]; then settings=${2:?}; shift 2; fi
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p /var/tmp/srv2-logs
log=/var/tmp/srv2-logs/$tag.log
[[ ! -e $log ]] || { echo "run.sh: $log exists; give a new TAG" >&2; exit 2; }
nohup setsid bash -c '
  echo "[run] start $(date -u +%FT%TZ) step $1 settings $2 code $(git -C "$3" rev-parse HEAD)"
  bash "$3/lab/experiments/EXP-DX1/srv2/session.sh" "$1" --settings "$2" "${@:4}"
  echo "[run] exit $? $(date -u +%FT%TZ)"' run "$step" "$settings" "$(cd "$here/../../../.." && pwd)" "$@" >> "$log" 2>&1 < /dev/null &
echo "[run] step $step detached (pid $!); log $log"
