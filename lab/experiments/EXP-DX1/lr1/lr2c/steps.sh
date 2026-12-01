#!/usr/bin/env bash
# [DX-LR2C] Multi-JVM steps on one image, one ordinary heavy token each:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR2C-<step> -- \
#     bash lab/experiments/EXP-DX1/lr1/lr2c/steps.sh STEP OUT_DIR IMAGE_ID COMMIT [ARGS]
# COMMIT is the commit the image was built from (its engine.mjs gives the dedicated reader's body).
# STEP entries [BROKEN...]  entry-points.clj, each entry point in its own JVM; the cases named after COMMIT must show
#                           an unbound symbol at run-jetty (LR2C_EXPECT=broken), the others none.
#      fleet EXPECT [ROUNDS] fleet-restart.clj (the review's race loop, the entry point restarted each round) with
#                           HA1_FLEET_HTTP=1; EXPECT fixed or broken.
#      review-fleet         the review's own review1/fleet.clj, unchanged (HA1_FLEET_HTTP=1), as a diagnostic.
#      hook2 | throws | inventory | served [N]   the review's hook2.clj, reply-throws.clj, inventory.clj, served.clj.
set -uo pipefail
step=${1:?step}; out=${2:?out}; image=${3:?image}; commit=${4:?commit}; shift 4
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../.." && pwd)
mkdir -p "$out"
git -C "$repo" show "$commit:lab/bin/engine.mjs" > "$out/engine.mjs"
python3 -I - "$out/engine.mjs" "$out/reader.clj" <<'PY' || exit 2
import re, sys
body = re.search(r"const body = `(.*?)`;", open(sys.argv[1]).read(), re.S).group(1)
assert "${" not in body and "\\" not in body
open(sys.argv[2], "w").write(body)
PY
run() { bash "$here/run.sh" "$out" "$image" "$@"; }
status=0
case $step in
  entries)
    broken=" $* "
    for e in main observer fleet shared reader erase1 seed-smoke; do
      expect=fixed; [[ $broken == *" $e "* ]] && expect=broken
      envs=(-e "LR2C_ENTRY=$e" -e "LR2C_EXPECT=$expect")
      [[ $e == fleet ]] && envs+=(-e HA1_FLEET_HTTP=1)
      [[ $e == shared ]] && envs+=(-e 'HA1_SHARED_SCOPE=["triplex-scope-v1","test","lr2c","shared",0]' -e HA1_ADMIN_TOKEN=lr2c-test-token)
      run "entry-$e" '(load-file "/lr2c/entry-points.clj")' "${envs[@]}"
      grep -h "^LR2C_ENTRY" "$out/entry-$e.log" | cut -c1-400
      grep -q '^LR2C_ENTRY.*:ok true' "$out/entry-$e.log" || { echo "LR2C entry $e did not hold"; status=1; }
    done ;;
  fleet)
    expect=${1:?fixed or broken}; rounds=${2:-300}
    run "fleet-$expect" '(load-file "/lr2c/fleet-restart.clj")' -e HA1_FLEET_HTTP=1 -e "LR2C_EXPECT=$expect" -e "LR1R_ROUNDS=$rounds"
    grep -h "^LR2C_FLEET_SUMMARY" "$out/fleet-$expect.log" | cut -c1-900
    grep -q '^LR2C_FLEET_SUMMARY.*:ok true' "$out/fleet-$expect.log" || status=1 ;;
  review-fleet)
    run review-fleet '(load-file "/review/fleet.clj")' -e HA1_FLEET_HTTP=1
    grep -h "^LR1R_FLEET_SUMMARY\|^LR1R_NOT_BOUND_AT" "$out/review-fleet.log" | cut -c1-600 ;;
  hook2) run hook2 '(load-file "/review/hook2.clj")'; grep -h "^LR1R_HOOK2" "$out/hook2.log" ;;
  throws) run throws '(load-file "/review/reply-throws.clj")'; grep -h "^LR1R_THROWS" "$out/throws.log" | cut -c1-400 ;;
  inventory) run inventory '(load-file "/review/inventory.clj")'; grep -h "^LR1R_NOT_BOUND_AFTER_HOOK\|^LR1R_SUMMARY\|^LR1R_HOOK_LOADED\|^LR1R_THREADS_BY_HOOK" "$out/inventory.log" ;;
  served)
    for i in $(seq 1 "${1:-4}"); do run "served-$i" '(load-file "/review/served.clj")'; grep -h "^LR1R_SERVED_SUMMARY" "$out/served-$i.log" | cut -c1-400; done ;;
  *) echo "steps.sh: unknown step $step" >&2; exit 2 ;;
esac
exit $status
