#!/usr/bin/env bash
# [DX-LR2] The engine invokes each step under its own lab reservation.
set -euo pipefail
step=${1:?step}; out=${2:?out}; image=${3:?image}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../.." && pwd)
run() { bash "$here/run.sh" "$out" "$image" "$@"; }
case $step in
  fleet|fleet-diagnostic)
    diagnostic=0
    [[ $step == fleet-diagnostic ]] && diagnostic=1
    run "$step" '(load-file "/review/fleet.clj")' -e HA1_FLEET_HTTP=1 -e "LR1R_LIVE_UNLOAD=$diagnostic" ;;
  mutation|lock-mutation)
    # [DX-LR2] Why: retain an exact counterfactual beside the unmodified image.
    # Rejected: editing the live worktree during another gate's launch.
    mkdir "$out"
    python3 - "$repo" "$out" "$step" <<'PY'
from pathlib import Path
from sys import argv
repo, out = map(Path, argv[1:3])
source = repo / "packages/datomic/gateway/src/triplex/gateway/main.clj"
before = source.read_text()
if argv[3] == "mutation":
    needle, replacement = "  (load-answer-path!)\n  (envelope/start!)", "  (envelope/start!)"
else:
    needle = "  (locking clojure.lang.RT/REQUIRE_LOCK\n    (doseq [n answer-path-namespaces] (require n))))"
    replacement = "  (doseq [n answer-path-namespaces] (require n)))"
assert before.count(needle) == 1
(out / "main.clj").write_text(before.replace(needle, replacement))
PY
    case_name=served
    [[ $step == lock-mutation ]] && case_name=hook2
    run "$step" "(load-file \"/review/$case_name.clj\")" -v "$out/main.clj:/opt/gateway/src/triplex/gateway/main.clj:ro" ;;
  *) echo "steps.sh: unknown step $step" >&2; exit 2 ;;
esac
