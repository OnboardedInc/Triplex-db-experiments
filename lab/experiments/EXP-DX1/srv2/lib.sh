#!/usr/bin/env bash
# [DX-SRV2] Functions shared by srv2/session.sh and its Mac checks (sourced; no side effects). Spend from elapsed machine
# minutes, and the scratch copy procedure of the scorecard parts. Uses: PRICE_PER_HOUR, SPEND_BEFORE, MACHINE_A_STARTED,
# MACHINE_A_ENDED, MACHINE_B_STARTED, MACHINE_B_ENDED (epoch seconds), SCRATCH, AGED_PGDATA_SOURCE.
require_srv4_timer() {
  # [DX-SRV5] Why: bootstrap needs the same successful install that armed the local clock.
  # Rejected: treating the presence of a unit file as proof of an active timer and a working key.
  [[ $(cat /run/srv4-self-delete/verified 2>/dev/null) == 'HTTP 200' ]] &&
    systemctl is-active --quiet srv4-self-delete.timer || {
      echo '[srv2] REFUSED: the self-delete timer must be active and checked with HTTP 200' >&2
      return 2
    }
}
step_high_minutes() {  # the plan's high estimate per step (SRV4: srv5/SESSION-PLAN-3.md), cleanup excluded
  case $1 in frame) echo 75;; declaration) echo 135;;
    k1) echo 80;; k2) echo 70;; q1) echo 100;; q2) echo 130;; q3) echo 170;; q4) echo 60;; p1) echo 100;; p2) echo 190;; p3) echo 150;; p4) echo 60;;
    r1) echo 120;; carddry) echo 20;; stage) echo 40;; a1) echo 39;; a2) echo 60;; a2b) echo 20;; a9) echo 60;; a4) echo 160;; b1) echo 96;; b2) echo 57;;
    b3) echo 49;; b4) echo 240;; b5) echo 116;; b6) echo 42;; b7) echo 60;; a5) echo 80;; a6) echo 180;; a7) echo 85;; a8) echo 90;;
    b8) echo 200;; finish) echo 30;; *) echo 0;; esac
}
spend_now() {  # prints: spend_usd running_machines
  local now; now=$(date +%s)
  awk -v now="$now" -v p="$PRICE_PER_HOUR" -v before="$SPEND_BEFORE" \
    -v as="${MACHINE_A_STARTED:-}" -v ae="${MACHINE_A_ENDED:-}" -v bs="${MACHINE_B_STARTED:-}" -v be="${MACHINE_B_ENDED:-}" 'BEGIN{
      s=before; r=0
      if (as!="") { e=(ae!=""?ae:now); s+=(e-as)/3600*p; if (ae=="") r++ }
      if (bs!="") { e=(be!=""?be:now); s+=(e-bs)/3600*p; if (be=="") r++ }
      printf "%.2f %d\n", s, r }'
}
# make_copy and remove_copy: the copy procedure the scorecard parts used (owner, modes and the internal pg_wal kept;
# the source stays stopped; a private byte copy with no hard links). The pages named them without a script.
make_copy() {
  local copy=$1 src=${2:-$AGED_PGDATA_SOURCE}
  [[ $copy == "$SCRATCH"/* && ! -e $copy ]] || { echo "make_copy: $copy must be new and under SCRATCH" >&2; return 2; }
  [[ $(cat "$src/PG_VERSION") == 17 && -d $src/pg_wal && ! -L $src/pg_wal ]] || { echo "make_copy: $src is not a stopped PostgreSQL 17 cluster" >&2; return 2; }
  local m; for m in postmaster.pid backup_label standby.signal recovery.signal; do [[ ! -e $src/$m ]] || { echo "make_copy: $src has $m" >&2; return 2; }; done
  local need_kb have_kb; need_kb=$(du -sk "$src" | cut -f1); have_kb=$(df -Pk "$SCRATCH" | awk 'NR==2{print $4}')
  ((have_kb > need_kb + 20 * 1024 * 1024)) || { echo "make_copy: under the copy's size plus 20 GiB free in $SCRATCH" >&2; return 2; }
  local t=$SECONDS
  mkdir -p "$copy"; cp -a "$src/." "$copy/"
  cmp "$src/global/pg_control" "$copy/global/pg_control"
  [[ -z $(find "$copy" -xdev -type f -links +1 -print -quit) ]] || { echo "make_copy: hard links in the copy" >&2; return 2; }
  # [DX-SRV4] The copy must equal its source in file bytes and entries (SRV3's machine-B wrapper did this by hand for
  # the backfilled database); a source that was used (xq1 or a card claimed it) carries ".triplex-v01-used", which the
  # copy must not inherit or every program refuses it as used (COMMIT-INDEX.md S-2).
  local want got; want=$(copy_shape "$src"); got=$(copy_shape "$copy")
  [[ $want == "$got" ]] || { echo "make_copy: the copy ($got) differs from its source ($want)" >&2; return 2; }
  [[ ! -e $copy/.triplex-v01-used ]] || { rm -f "$copy/.triplex-v01-used"; echo "[srv2] the source's used marker removed from the copy"; }
  echo "[srv2] copy $copy in $((SECONDS - t)) s: $got"
}
copy_shape() {  # "<file bytes> bytes, <entries> entries" of a tree (GNU find on the server, BSD stat on the Mac)
  local bytes entries
  if find "$1" -maxdepth 0 -printf '' 2>/dev/null; then bytes=$(find "$1" -xdev -type f -printf '%s\n' | awk '{s+=$1} END{printf "%.0f", s}')
  else bytes=$(find "$1" -xdev -type f -exec stat -f %z {} + | awk '{s+=$1} END{printf "%.0f", s}'); fi
  entries=$(find "$1" -xdev | wc -l | tr -d ' ')
  echo "$bytes bytes, $entries entries"
}
remove_copy() {
  local copy=$1
  [[ $copy == "$SCRATCH"/* && -f $copy/PG_VERSION ]] || { echo "remove_copy: $copy is not a copy under SCRATCH" >&2; return 2; }
  rm -rf --one-file-system "$copy"
}
