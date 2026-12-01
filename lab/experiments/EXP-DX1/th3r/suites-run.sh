#!/usr/bin/env bash
# [DX-TH3 review] The four lab suites (subject-conflicts, subject-gate, wfix1-regression, wfix1-policy) in one JVM per
# arm, inside one container started from the lab runtime image by its ID, with TREE's gateway sources and lab files
# mounted read-only (TREE: an exported tree with packages/datomic/gateway/src, packages/datomic/src/codec-spec.json and
# lab/experiments/EXP-DX1/{wfix1,prep1,w2}). Arms: alloff (every option off), card (the scorecard's options, as the
# DX-RT1c run set them), group (only TX2_GROUP_COMMIT=1). Every failed `is` prints one TH3R_FAIL line with its place
# and clojure.data/diff of the two compared values, so each failure can be grouped by cause.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/suites-run.sh OUT TREE "alloff card group"
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?exported tree}; arms=${3:-alloff card}
[[ $out == /Users/* && ! -e $out ]] || { echo "suites-run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src && -d $tree/lab/experiments/EXP-DX1/wfix1 ]] || { echo "suites-run.sh: $tree is not an exported tree" >&2; exit 2; }
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "TH3R_SUITES image $image tree $(cat "$tree/COMMIT" 2>/dev/null) arms $arms" | tee "$out/image"
printf '%s\n' $arms > "$out/arms"
cat > "$out/inside.sh" <<'INSIDE'
set -u
cd /opt/datomic
mkdir -p /tmp/erasure
export TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure TRIPLEX_TRACE_LEVEL=off
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_PREFETCH=0 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
X=/repo/lab/experiments/EXP-DX1
cp=$(bin/classpath)
status=0
for arm in $(cat /out/arms); do
  case $arm in alloff) envs="" ;; card) envs=$card ;; group) envs="TX2_GROUP_COMMIT=1" ;; *) echo "arm $arm?"; exit 2 ;; esac
  env $envs java -Xmx1500m -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$cp" clojure.main \
    -i $X/wfix1/regression.clj -i $X/prep1/subject_gate.clj -i $X/prep1/subject_conflicts.clj -i $X/w2/wide_gate.clj -i $X/wfix1/policy_test.clj -e "
      (require 'clojure.data 'clojure.test)
      (let [plain clojure.test/report]
        (alter-var-root #'clojure.test/report
          (fn [_] (fn [m]
            (when (= :fail (:type m))
              (let [a (:actual m) parts (when (and (seq? a) (= 'not (first a)) (seq? (second a)) (= '= (first (second a))))
                                         (rest (second a)))
                    [x y] parts
                    [only-x only-y _] (when (= 2 (count parts)) (clojure.data/diff x y))]
                (println \"TH3R_FAIL\" (pr-str {:test (str (first clojure.test/*testing-vars*)) :file (:file m) :line (:line m)
                                                 :contexts (vec clojure.test/*testing-contexts*)
                                                 :only-expected only-x :only-actual only-y :compared (count parts)}))))
            (plain m)))))
      (let [r (clojure.test/run-tests 'subject-conflicts 'subject-gate 'wfix1-regression 'wfix1-policy)]
        (println \"TH3R_SUITES $arm\" (select-keys r [:test :pass :fail :error]))
        (shutdown-agents) (System/exit (if (zero? (+ (:fail r) (:error r))) 0 1)))" > /out/suites-$arm.log 2>&1
  s=$?; [ $s = 0 ] || status=1
  echo "TH3R_SUITES_EXIT $arm $s"; grep -h 'TH3R_SUITES ' /out/suites-$arm.log
done
exit $status
INSIDE
docker run --rm --name "tx2-dxth3r-suites-$$" --label dx-th3r=suites --pull never --memory 3g --entrypoint /bin/bash \
  -v "$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
  -v "$tree:/repo:ro" -v "$out:/out" "$image" /out/inside.sh > "$out/container.log" 2>&1
status=$?
cat "$out/container.log"
echo "TH3R_SUITES_RUN_EXIT $status"
exit $status
