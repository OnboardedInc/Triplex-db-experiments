# SRV4 preparation on the integration baseline

**North star.** P1/P4 exact index questions at pinned cuts, P5/P2 Publish beside continuous saves, and P2 native
frame service and save delay. [Scope](../../../SCOPE.md) · [North star](../../../NORTH-STAR.md) · [Targets](../../../TARGETS.md)

## Changes from PREP-2

- Merged `756bea034` into the SRV4 preparation branch cleanly with Git's `ort` strategy (merge `e8c7fde89`).
  The later read-options merge remains a server-build prerequisite. The shared driver keeps the legacy steps for
  their legacy settings and admits the booked queue with `SESSION=srv4`. The prepared branch leaves product defaults alone.
- S0 now schedules provider deletion once, then installs a per-machine key issued after the machine exists. The
  installer requires HTTP 200 and an active unit. Bootstrap and server steps check for a verified active timer.
  The first eight minutes have the driver and only any usable deletion time the provider returned as guards.
- Q1 records the exact deep-6 entry count, zero differences and empty rebuild before returning success. Q2 requires
  the requested pinned-read guard and the expected routes in the SRV4 run. Q3 uses only part 2. P1 keeps all six
  options for the unpaused, account-guarded comparison. S1 restores the historical sealed bytes and uses the
  current build for subsequent writes. New writes use the product SDK's row-text and transport implementation.
- F1 is a matched, deliberately crossed SDK matrix. It reads serialized bytes from the SDK observer on successful
  requests, joins gateway ACKs to the native entry stamps, compares save queue delay against its paired control,
  and times retraction-heavy holdouts. This has a smaller scope than an end-to-end notices run.
- C1 measures one staged declaration refusal, with a fresh occupied attribute and a second absent attribute to
  force the entire history walk. The baseline cannot serve this case safely. The driver refuses it before making
  a copy until the product's staged scan arrives. The bound is passed only to the staged gateways. The additional
  per-account removal experiment and prior optional arms are deferred as recorded in the plan.
- The spend watcher applies the 125% ceiling and the USD 19 stop, the detached wrapper propagates the exit code,
  and final evidence includes nested traces. WAL preparation is inside step admission.

## Checks that produce a mark or receipt

| Check | Observed content, freshness and binding |
| --- | --- |
| S0 install marker and Linux bootstrap gate | Marker written only after the current install's check returns HTTP 200 and systemd reports an active timer. Root-only marker under the current boot's runtime state. Bootstrap and the active SRV4 command path recheck the unit. It proves the local precondition, while the ledger records provider-side authorization and final deletion. |
| Q1 backfill and Q2 route/load checks | Q1 writes its new output directory's backfill values from the sealed copy and the pinned declaration, checks the expected index count, sampled equality and empty rebuild, and exits nonzero on failure. The XQ1 source/build and scratch-copy witnesses are unchanged. Q2 checks the observed active cut guard on both readers, results for every requested part at the pinned head and the requested route, and nonempty windows with zero recorded request errors. XQ10 supplies the separate answer agreement check. |
| Session and detached run records | The start record replaces an earlier record so it cannot inherit an old exit. The end records the child's exit status. Mode, effective head, worktree state, option assignments, settings digest and build image list identify the execution. A zero runner exit is not a product qualification receipt. |
| F1 observations and model | New attempt/slot/directory tied to the source/build and handoff digest. Fresh position greater than the verified opening head, the SDK request operation ID and response position match the ACK, and native stamps match its native transaction and submission delta. Fresh planted and retracted rows are checked at their committed positions. A model fit and held-out residuals are recorded with per-cell coverage. This is a diagnostic, with no promotion verdict. |
| C1 refusal and scan | Same source/build and isolated slot binding. Fresh planted marker is read before and after the 409, with the head and unprotected frontier unchanged. One structured scan line from that slot must name the database and staged route, two requested fields, one found and no bound hit. A generic failure or an earlier log cannot satisfy it. |
| Mac plan and timer tests | The plan test binds the clean Git head/plan blob, uses fresh settings and named output paths, checks actual exits 98/99 and a new hard-stop marker, and recovers an independently specified synthetic frame price while exposing the held-out error. Timer cases use isolated configs and state and the fresh local stand-in. The complete conditions and quoted output are below. |

No contract file changed. The full-size evidence plan binds build, slot and inputs without modifying the acceptance
pins. The timer test exercises the script on the Mac. Linux systemd activation, machine outbound routing, address
restriction, provider scheduling/deletion, actual NVMe layout, seal checks, full question/Publish correctness and
performance, frame native overlap and declaration scan times await the server. The Mac plan dry run is a toy
orchestration and accounting reproduction with no Datomic stack. PREP-2's live runs remain historical evidence.

## Mac execution

- Plan dry run on `3eebe12ec8ec9f515e9ba3b60dcf121be3ab7945`, plan blob
  `69749c88662deae00e8e931eb4106ca69e1abb37`, ended 2026-12-01 11:29:50 EST. Exit 0.
  The log `agents/DX-SRV5/plan-dry-retry.log` prints `SRV5 PLAN DRY PASS` and
  `SRV5 FRAME FIXTURE PASS 20 cells, 70 us/KiB, held-out error 900 us`. It found 30 checked page scripts.
  The pushed history's equivalent source commit is `9e1fe4886`. Git gives both commits tree
  `f5270fc1469349f83f027bb8961b5fe5d2b906a8` after correcting the local merge trailer.
  It exercised new-step exit 98 and hard-stop exit 99. Per-case logs, toy settings and records are under
  `agents/DX-SRV5/plan-dry-retry/`. Log SHA-256
  `c61043547d1344224fbd405d61ca89a17f6872badf79b213b2db2fb3a5a96abb`.
- The first plan dry run exited 1 during Bash 3.2 arithmetic on digit separators. The original
  `agents/DX-SRV5/plan-dry.log` is preserved. The passing run used a fresh directory and portable decimal literals.
- Timer local stand-in, exit 0. `agents/DX-SRV5/timer-local.log` prints
  `PASS check: one GET, prints HTTP 200 only, exit 0`,
  `PASS check with a wrong key: HTTP 401, exit 1`,
  `PASS no key and no server ID in any output or log`, and
  `self-delete tests: 29 passed, 0 failed`. Case evidence is under `agents/DX-SRV5/timer-local/`.
  Log SHA-256 `ad55f54899a1433f043de8560e556a1402902f2d749e47418193e8d8cb10e255`.
  The tester, stand-in and script under test are byte-identical on the dry-run revision and the merge baseline.
- `git diff --check`, standalone Bash parsing of the touched shell scripts and Node 22 syntax checks of the
  changed TypeScript runners all exited 0. The plan run and timer used one ordinary heavy token each, sequentially.

No provider call, key issuance, rental, or engine start took place. The live toy gates from PREP-2 were not rerun.
They require the older private-stack launcher, which starts and stops Docker containers directly. Frame and
declaration diagnostics are wired for their bare-metal staging stack. The first live run should retain the
launcher output even if an early refusal prevents a timed cell. Preserve each failed step's evidence and
verify cleanup before reusing a canonical output or scratch name.
