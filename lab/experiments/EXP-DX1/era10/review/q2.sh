#!/usr/bin/env bash
# [DX-ERA10R, question 2] The removal gate's database-wide arm (era2/gate.sh `gate-off`: the per-account option off, the
# replay rule on) run alone, as gate.sh runs it, on chosen pairs of gateway source and gate test:
#   old-53f  the merged line's head 53f131393 with the gate as it was before 37d5fa510 (9aec768ca's, identical to 53f's)
#   new-53f  53f131393 with the gate of 37d5fa510 (the expectation change only, on fix 1's lab files)
#   new-head the head under review with its own gate
#   old-head the head with the old gate
# and the authority fault scenario alone with every option off (gate.sh's `off`, ERA2_ONLY), old gate, on 53f131393 and
# the head: what the one branch answers there. Pass mark: prints Q2_OK and exits 0 when old-53f and old-head fail
# exactly the three authority-fault answers, new-53f and new-head fail none, and both every-option-off runs answer 503
# OutcomeUnknown at the same steps. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA10R-q2 -- \
#     bash lab/experiments/EXP-DX1/era10/review/q2.sh NEW_ABSOLUTE_DIR HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; head=${2:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "q2.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA2_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "q2.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
for ref in 53f131393 "$head"; do
  d=$out/src-$(git -C "$repo" rev-parse --short=9 "$ref"); mkdir -p "$d"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$d"
done
for pair in old:9aec768ca new:37d5fa510 newhead:$head; do
  d=$out/lab-${pair%%:*}; mkdir -p "$d"
  git -C "$repo" show "${pair#*:}:lab/experiments/EXP-DX1/era2/gate.clj" > "$d/gate.clj"
  git -C "$repo" show "${pair#*:}:lab/experiments/EXP-DX1/wfix1/regression.clj" > "$d/regression.clj"
done
h=$(git -C "$repo" rev-parse --short=9 "$head")
{ echo "head $(git -C "$repo" rev-parse "$head")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; echo "image $image"; } > "$out/refs"
run() { # NAME SOURCE-SHORT LAB OPTION [ONLY]
  local name=$1 src=$2 lab=$3 option=$4 only=${5:-}
  env=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1
       -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era2-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}'
       -e DF01_RECORDED_PAGE=/tmp/recorded-page.json -e TX2_PROTECTION_UNSEALED_FOR_TESTS=1)
  [[ $option == offrule ]] && env+=(-e TX2_REMOVAL_REPLAY_RULE=1)
  [[ -n $only ]] && env+=(-e "ERA2_ONLY=$only")
  echo "== $name source $src gate $lab option $option ${only:+only $only} $(date '+%H:%M:%S')"
  docker run --rm --pull never --label tx2.holder=DX-ERA10R --name "tx2-dxera10r-q2-$$-$name" --memory 3g --cpus 2 \
    -v "$out/src-$src/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/src-$src/packages/datomic/src/codec-spec.json:/opt/spec/codec-spec.json:ro" \
    -v "$out/lab-$lab:/lab:ro" "${env[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main -e "(load-file \"/lab/regression.clj\") (load-file \"/lab/gate.clj\") (era2-gate/main)"' \
    > "$out/$name.log" 2>&1
  echo "exit $?"
  grep -E "^ERA2_GATE |^FAIL " "$out/$name.log" | cut -c1-300
}
run old-53f 53f131393 old offrule
run new-53f 53f131393 new offrule
run old-head "$h" old offrule
run new-head "$h" newhead offrule
run alloff-53f 53f131393 old off authority-fault-steps
run alloff-head "$h" old off authority-fault-steps
python3 -I - "$out" <<'EOF'
import re, sys, pathlib
out = pathlib.Path(sys.argv[1]); ok = True
def fails(n):
    t = (out / f"{n}.log").read_text(errors="replace")
    g = re.findall(r"^ERA2_GATE (\S+) \{:checks (\d+), :failed (\d+)\}", t, re.M)
    return [l for l in t.splitlines() if l.startswith("FAIL ")], g
want = ["authority-fault-steps/database-wide/intent", "authority-fault-steps/database-wide/committed", "authority-fault-steps/database-wide/published"]
for n, expect3 in [("old-53f", True), ("old-head", True), ("new-53f", False), ("new-head", False)]:
    f, g = fails(n)
    names = sorted(l.split(":")[0][5:] for l in f)
    good = (names == sorted(want) and all("OutcomeUnknown" in l for l in f)) if expect3 else names == []
    good = good and len(g) == 1 and g[0][1] == "864"
    print("Q2_ARM", n, g, names, "as expected" if good else "NOT AS EXPECTED"); ok = ok and good
for n in ["alloff-53f", "alloff-head"]:
    t = (out / f"{n}.log").read_text(errors="replace")
    answers = re.findall(r'ERA2_AUTHORITY_FAULT (\S+) \[(\S+) \{.*?:answer \[(\d+) "?([A-Za-z]*)"?\]', t)
    print("Q2_ALLOFF", n, answers)
a = [[l for l in (out / f"{n}.log").read_text(errors="replace").splitlines() if l.startswith("ERA2_AUTHORITY_FAULT ")] for n in ["alloff-53f", "alloff-head"]]
same = a[0] == a[1] and len(a[0]) == 3  # every step's whole observation equal, the three database-wide steps
print("Q2_ALLOFF_SAME", same); ok = ok and same
print("Q2_OK" if ok else "Q2_FAILED"); sys.exit(0 if ok else 1)
EOF
