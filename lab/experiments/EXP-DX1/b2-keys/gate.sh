#!/usr/bin/env bash
# [DX-B2] The gate of the standalone B2 fix, in process, one ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-B2-gate -- \
#     bash lab/experiments/EXP-DX1/b2-keys/gate.sh NEW_ABSOLUTE_DIR [BASE_COMMIT]
# Phases (B2_GATE_PHASES, default "b2 paired suites"):
#   b2      b2-keys/b2.sh on this worktree, every option off (today's database-wide rule), the other removal held
#           pending B2_HOLD_MS past the grace (default 30000) at each hold point (at its publication, before its native
#           commit), on the file authority and on the PostgreSQL authority. Fails when a published removal's key
#           outlives its grace + the hold. The base (BASE_COMMIT, default 1ed2650bd) runs too, as the reference.
#   paired  b2-keys/paired.clj on the base and on this worktree, with removals and with every removal left out, unsealed
#           and sealed: one SHA-256 of the native log per run, every reply, and the key store after one shred pass.
#           Fails unless the native logs and replies are identical; the key stores are printed and compared.
#   suites  the gateway's Clojure suites, on the base and on this worktree.
#   scenarios  [review] b2r/scenarios.clj (S1, S2a, S2b, S3) on the file and the PostgreSQL authority: S3 forces a
#           failure at every new failure line and fails if a line prints key bytes (a hex run of 64 or more, or \x),
#           a protected value, a subject ID or a scope word.
#   fuzz    [review] b2r/fuzz.clj, B2R_SCHEDULES (default 20000) schedules on each authority, seed B2R_SEED.
#   lines   [review F5, F9] b2-keys/lines.clj on this worktree: a persistent failure prints one line, then one a minute
#           with the number not printed; a refused PostgreSQL batch prints its SQL state and the server's text, never
#           the driver's message (the statement with a wrapped key); other exceptions print their class only.
#           [DX-N1, N3] And n1-keys/replies.clj on the file and the PostgreSQL authority: the declaration's refused key
#           batch answers a typed 503 with no hex run, SQL text or key handle; every route, with an exception injected
#           where it reaches storage, a driver or Datomic, answers without the exception's message. [DX-N1R] And the
#           review's n1-keys/replies2.clj on both authorities (Errors, the ID-list and sweep routes, the question
#           reader's guard, a real Jetty: J1 an Error from a route, J2 an exception from the trace wrapper).
#   n1      [DX-N1] n1-keys/pool.clj (R0 to R3: the key pool after a restart, a save of more protected values than the
#           pool holds, a burst) on this worktree and on the base, file and PostgreSQL authority: this worktree must pass
#           every check (the base's result is printed as the reference); and b2-keys/paired.clj on the PostgreSQL
#           authority, base and this worktree, with removals and with every removal left out, unsealed and sealed,
#           compared as in the paired phase (which runs on the file authority).
#   lr1     [DX-LR1] the answer path's load race (lr1/race.clj), each case in a fresh JVM: on the base the lost race's
#           states must break the answer (lost-once: the typed 409 answered otherwise; lost-always: the exception leaves
#           the handler and a real Jetty answers its HTML page with the exception's text); on this worktree, with
#           main/load-answer-path! run first as serve! does, both must answer the typed 409, a battery of failing
#           requests must load no gateway namespace, and the two-thread first-use loop must answer only the typed 409.
#           Also checks the real serve! path, every gateway listener at accept, concurrent loader file counts and the
#           last fallback reply. Compares stored identities after a served start in eleven writer settings plus import.
# The paired native logs are compared after paired.clj's normalisation, not as raw bytes: :db/txInstant datoms are
# left out; every clock value (a number from 1e12 to 1e14, a 13-digit number, a float clock, a hex double clock)
# becomes CLOCK or HEXCLOCK; the database name becomes DB; the random removal transaction IDs, every UUID and every
# 64-character hash become placeholders; the scope key's value becomes SCOPE and a sealed body's ciphertext BODY.
# Entity IDs, t values, attributes and every other value are compared as they are.
set -uo pipefail
out=${1:?absolute new output directory}; base=${2:-1ed2650bd}
[[ $out == /* && ! -e $out ]] || { echo "gate.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
phases=${B2_GATE_PHASES:-b2 paired suites scenarios lines n1 lr1}
mkdir -p "$out/this" "$out/base" "$out/lab"
git -C "$repo" rev-parse HEAD > "$out/source"
git -C "$repo" status --porcelain -- packages/datomic/gateway lab/experiments/EXP-DX1/b2-keys lab/experiments/EXP-DX1/lr1 > "$out/dirty"
cp -R "$repo/packages/datomic/gateway/src" "$out/this/src"; cp "$repo/packages/datomic/src/codec-spec.json" "$out/this/codec-spec.json"
git -C "$repo" archive "$base" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/base"
mv "$out/base/packages/datomic/gateway/src" "$out/base/src"; cp "$out/base/packages/datomic/src/codec-spec.json" "$out/base/codec-spec.json"
git -C "$repo" rev-parse "$base" > "$out/base/commit"
cp "$x/wfix1/regression.clj" "$x/b2-keys/paired.clj" "$x/b2-keys/lines.clj" "$x/lr1/race.clj" "$x/lr1/idents-hook.clj" "$out/lab/"
image=${DX_B2_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "gate.sh: image $image not present" >&2; exit 2; }
echo "$image" > "$out/image"
status=0
memory=3g
heap=2g
label=()
if [[ -n ${DX_LR2_CONTAINER:-} ]]; then
  memory=2g; heap=1152m; label=(--label "tx2.lab-holder=${DX_LR2_HOLDER:?}")
fi
run() { # NAME SOURCE FORM [ENV...]
  local name=$1 source=$2 form=$3; shift 3
  printf '%s\n' "$form" > "$out/$name.clj"
  mkdir -p "$out/$name.out"
  local mounts=() rc=0
  # [DX-LR2] Why: the head arm uses the candidate image's files. Only the base
  # arm needs an exact git archive overlaid on the same pinned runtime.
  if [[ $source == base || -z ${DX_LR2_CONTAINER:-} ]]; then
    mounts=(-v "$out/$source/src:/opt/gateway/src:ro" -v "$out/$source/codec-spec.json:/opt/gateway/codec-spec.json:ro")
  fi
  docker run --rm --pull never --name "${DX_LR2_CONTAINER:-tx2-dxb2-gate-$$-$name}" ${label[@]+"${label[@]}"} --memory "$memory" --cpus 2 \
    -v "$out/$name.out:/out" ${mounts[@]+"${mounts[@]}"} -v "$out/lab:/lab:ro" -v "$out/$name.clj:/opt/run.clj:ro" \
    -v "$x/lr1/review1:/review:ro" -v "$x/erase1/erase1.clj:/entries/erase1/erase1.clj:ro" \
    -v "$x/w1/group/seed-smoke.clj:/entries/w1/group/seed-smoke.clj:ro" \
    -e TRIPLEX_ERASURE_DIRECTORY=/tmp/b2-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' -e "LR2_HEAP=$heap" \
    -e DF01_RECORDED_PAGE=/tmp/recorded-page.json "$@" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx"$LR2_HEAP" -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$name.log" 2>&1 || { rc=$?; status=1; }
  printf '%s %s %s %s\n' "$name" "$source" "$image" "$rc" >> "$out/images-ran"
  grep -E "B2_PAIRED |SUITES|FAIL in|ERROR in|Exception" "$out/$name.log" | cut -c1-600 | head -12
}
if [[ $phases == *b2* ]]; then
  for authority in file pg; do
    B2_AUTHORITY=$authority B2_HOLD_MS=${B2_HOLD_MS:-30000} bash "$x/b2-keys/b2.sh" "$out/b2-this-$authority" worktree off || status=1
    B2_AUTHORITY=$authority B2_HOLD_MS=${B2_HOLD_MS:-30000} bash "$x/b2-keys/b2.sh" "$out/b2-base-$authority" "$base" off > /dev/null 2>&1
    grep -h "ERA2_B2_SUMMARY" "$out/b2-this-$authority"/b2-off.log "$out/b2-base-$authority"/b2-off.log | sed "s/^/$authority /"
  done
fi
if [[ $phases == *paired* ]]; then
  paired='(load-file "/review/serve-first.clj") (load-file "/lab/regression.clj") (load-file "/lab/paired.clj") (b2-paired/main)'
  for source in base this; do
    run "paired-$source-removals" "$source" "$paired" -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0
    run "paired-$source-none" "$source" "$paired" -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0 -e PAIRED_NO_REMOVALS=1
  done
  python3 -I "$x/lr1/review1/compare.py" paired "$out" || status=1
fi
if [[ $phases == *suites* ]]; then
  suites=$(cd "$repo/packages/datomic/gateway/src" && ls triplex/gateway/*_test.clj | sed 's#/#.#g; s#_#-#g; s#\.clj$##' | tr '\n' ' ')
  suites="triplex.gateway.selftest $suites"
  # [DX-INT5] A suite that tests an option's code runs in its own JVM with that option set (as its builder's gate runs
  # it), so the standing count is the one known error (feed-test http-route) and a new error cannot hide among the
  # errors of suites run without their option. sweep-shapes-test (XQ9, via XQ10): TX2_SWEEP=1 TX2_SWEEP_SHAPES=all, as
  # xq10/suites.sh's routes arm. Each runs only where that source has the file.
  # One line per optioned suite: the namespace, then its docker -e arguments (bash 3.2 on the Mac: no associative arrays).
  optioned="triplex.gateway.sweep-shapes-test -e TX2_SWEEP=1 -e TX2_SWEEP_SHAPES=all"
  plain=$suites
  while read -r ns _; do plain=$(printf '%s\n' $plain | grep -vxF "$ns" | tr '\n' ' '); done <<< "$optioned"
  form() { echo "(require 'clojure.test) (def nss (quote [$1])) (apply require nss)
(let [r (apply clojure.test/run-tests nss)] (println \"B2_SUITES\" (pr-str (select-keys r [:test :pass :fail :error])))
  (shutdown-agents) (System/exit (if (zero? (+ (:fail r) (:error r))) 0 1)))"; }
  # the gate: this worktree's suites end exactly as the base's (the same tests, passes, failures and errors)
  kept=$status
  for source in base this; do
    run "suites-$source" "$source" "$(form "$plain")"
    while read -r ns args; do
      file=$(echo "${ns#triplex.gateway.}" | tr - _).clj
      [[ -f $out/$source/src/triplex/gateway/$file ]] || continue
      run "suites-$source-${ns#triplex.gateway.}" "$source" "$(form "$ns")" $args < /dev/null
    done <<< "$optioned"
  done
  status=$kept
  for source in base this; do
    plainline=$(grep -h "^B2_SUITES" "$out/suites-$source.log")
    echo "B2_SUITES $source $plainline"
    for f in "$out"/suites-$source-*.log; do [[ -f $f ]] && echo "B2_SUITES $source $(basename "$f" .log | sed "s/^suites-$source-//") $(grep -h '^B2_SUITES' "$f")"; done
  done
  b=$(cat "$out"/suites-base*.log | grep -h "^B2_SUITES" | sort); t=$(cat "$out"/suites-this*.log | grep -h "^B2_SUITES" | sort)
  [[ -n $t && $b == "$t" ]] || { echo "B2_SUITES differ from the base"; status=1; }
fi
if [[ $phases == *scenarios* ]]; then
  for authority in file pg; do
    bash "$x/b2r/run.sh" "$out/scenarios-$authority" worktree "$authority" scenarios.clj '(b2r-scenarios/main)' || status=1
    grep -hE "^B2R_SCEN_SUMMARY|^B2R_SCEN FAIL" "$out/scenarios-$authority/run.log" 2>/dev/null | cut -c1-300 | head -8
  done
fi
if [[ $phases == *fuzz* ]]; then
  for authority in file pg; do
    bash "$x/b2r/run.sh" "$out/fuzz-$authority" worktree "$authority" fuzz.clj '(b2r-fuzz/main)' \
      "B2R_SCHEDULES=${B2R_SCHEDULES:-20000}" "B2R_SEED=${B2R_SEED:-1000000}" || status=1
    grep -hE "^B2R_FUZZ_SUMMARY|^B2R_FUZZ_VIOLATION" "$out/fuzz-$authority/run.log" 2>/dev/null | cut -c1-600 | tail -6
  done
fi
if [[ $phases == *lines* ]]; then
  run lines-this this '(load-file "/lab/lines.clj") (b2-lines/main)'
  grep -hE "^B2_LINES" "$out/lines-this.log" | cut -c1-300
  grep -q "^B2_LINES_SUMMARY {:checks 10, :failed 0}" "$out/lines-this.log" || status=1
  # [DX-N1, N3] nothing an exception carries reaches a caller: n1-keys/replies.clj (the declaration's refused key batch,
  # PostgreSQL; every route with an injected exception, file and PostgreSQL)
  for authority in file pg; do
    bash "$x/n1-keys/run.sh" "$out/replies-this-$authority" worktree "$authority" n1-keys/replies.clj '(n1-replies/main)' > /dev/null || status=1
    grep -hE "^N1_REPLY_SUMMARY|^N1_REPLY FAIL" "$out/replies-this-$authority/run.log" | cut -c1-300 | head -8
    # [DX-N1R] the review's reply attacks (n1-keys/replies2.clj, from n1r/): Errors (E1-E3), the ID-list and sweep
    # routes (E4), the question reader's guard (E5), a real Jetty with an Error from a route (J1) and an exception from
    # the trace wrapper itself (J2, the review's F1)
    bash "$x/n1-keys/run.sh" "$out/replies2-this-$authority" worktree "$authority" n1-keys/replies2.clj '(n1r-replies2/main)' > /dev/null || status=1
    grep -hE "^N1R_REPLIES2_SUMMARY|^N1R_J|^N1_REPLY FAIL" "$out/replies2-this-$authority/run.log" | cut -c1-300 | head -12
  done
fi
if [[ $phases == *n1* ]]; then
  for authority in file pg; do
    bash "$x/n1-keys/run.sh" "$out/n1-this-$authority" worktree "$authority" n1-keys/pool.clj '(n1-pool/main)' > /dev/null || status=1
    bash "$x/n1-keys/run.sh" "$out/n1-base-$authority" "$base" "$authority" n1-keys/pool.clj '(n1-pool/main)' > /dev/null
    grep -h "^N1_SUMMARY" "$out/n1-this-$authority/run.log" "$out/n1-base-$authority/run.log" | sed "s/^/$authority /"
  done
  for source in base this; do
    for variant in removals none; do
      ref=$base; [[ $source == this ]] && ref=worktree
      extra=(TRIPLEX_ERASURE_SHRED_GRACE_MS=0); [[ $variant == none ]] && extra+=(PAIRED_NO_REMOVALS=1)
      bash "$x/n1-keys/run.sh" "$out/n1-paired-pg-$source-$variant" "$ref" pg b2-keys/paired.clj '(b2-paired/main)' "${extra[@]}" > /dev/null
    done
  done
  python3 - "$out" <<'PY2' || status=1
import sys, re, hashlib
out = sys.argv[1]
def rows(name):
    text = open(f"{out}/{name}/run.log").read()
    logs = [l for l in text.splitlines() if l.startswith("B2_PAIRED ")]
    replies = [l for l in text.splitlines() if l.startswith("B2_PAIRED_REPLIES")]
    field = lambda l, k: (re.search(r':' + k + r' ("[^"]*"|[0-9]+|true|false)', l) or [None, None])[1]
    return [{k: field(l, k) for k in ["sealed", "datoms", "sha256", "reads"]} for l in logs], hashlib.md5("\n".join(replies).encode()).hexdigest()
ok = True
for variant in ["removals", "none"]:
    b, t = rows(f"n1-paired-pg-base-{variant}"), rows(f"n1-paired-pg-this-{variant}")
    native = b[0] == t[0] and len(b[0]) == 2
    print("N1_PAIRED_PG", variant, "native log", "identical" if native else "DIFFERENT", "| replies", "identical" if b[1] == t[1] else "DIFFERENT")
    for side, r in [("base", b), ("this", t)]:
        for x in r[0]: print("  ", side, x)
    ok = ok and native and b[1] == t[1]
sys.exit(0 if ok else 1)
PY2
fi
if [[ $phases == *lr1* ]]; then
  python3 -I "$x/lr1/review1/entry-points.py" "$repo" || exit 1
  run lr1-this-served this '(load-file "/review/served.clj")'
  run lr1-this-hook2 this '(load-file "/review/hook2.clj")'
  run lr1-this-reply-throws this '(load-file "/review/reply-throws.clj")'
  for entry in main observer fleet shared reader erase-direct erase-served seed-smoke; do
    extra=()
    case "$entry" in
      fleet) extra=(-e HA1_FLEET_HTTP=1) ;;
      shared) extra=(-e 'HA1_SHARED_SCOPE=["triplex-scope-v1","test","lr1","shared",0]' -e HA1_ADMIN_TOKEN=lr2-fixture) ;;
      erase-served) extra=(-e 'DX_ERASE2_SCOPE=["triplex-scope-v1","test","test","erase",0]') ;;
    esac
    run "lr1-entry-$entry" this '(load-file "/review/entry-points.clj")' -e "LR1_ENTRY=$entry" ${extra[@]+"${extra[@]}"}
  done
  grep -hE '^(LR2_ENTRY|LR1R_.*SUMMARY|LR1R_HOOK2)' "$out"/lr1-*.log
  race='(load-file "/lab/race.clj") (lr1-race/main)'
  for c in inventory lost-once lost-always hooked; do
    run "lr1-base-$c" base "$race" -e "LR1_CASE=$c" -e LR1_EXPECT=broken
    run "lr1-this-$c" this "$race" -e "LR1_CASE=$c" -e LR1_EXPECT=fixed
  done
  run lr1-base-loop base "$race" -e LR1_CASE=loop -e LR1_EXPECT=broken -e "LR1_ROUNDS=${LR1_ROUNDS:-200}"
  run lr1-this-loop this "$race" -e LR1_CASE=loop -e LR1_EXPECT=fixed -e LR1_HOOK=1 -e "LR1_ROUNDS=${LR1_ROUNDS:-200}"
  grep -h "^LR1" "$out"/lr1-*.log | cut -c1-400
  for c in inventory lost-once lost-always hooked loop; do
    for source in base this; do grep -q '^LR1_SUMMARY.*:ok true' "$out/lr1-$source-$c.log" || { echo "LR1 $source $c did not hold"; status=1; }; done
  done
  server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
  settings=("base:TX2_SUBJECT_SAVE=0" "server:$server" "server-wide:$server TX2_SUBJECT_WIDE=1"
    "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
    "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
    "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1" "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
    "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
    "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1" "index:$server TX2_CROSS_INDEX=1"
    "accounts:$server TX2_SUBJECT_WIDE=1 TX2_ACCOUNT_CLAIMS=1"
    "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_READ_SET_BOUND=1")
  idents='(load-file "/review/idents-served.clj")'
  for entry in "${settings[@]}"; do
    sname=${entry%%:*} envs=()
    for kv in ${entry#*:}; do envs+=(-e "$kv"); done
    run "lr1-idents-base-$sname" base "$idents" "${envs[@]}" > /dev/null
    run "lr1-idents-this-$sname" this "$idents" "${envs[@]}" > /dev/null
  done
  python3 -I "$x/lr1/review1/compare.py" idents "$out" "${settings[@]%%:*}" || status=1
fi
exit "$status"
