# Third review of the pinned-read options: the hardening's second pass (DX-RD6)

Reviewer's page, branch `exp/DX-RD6-pinned-read-review`. Head under review: `origin/exp/DX-RD7-pinned-read-hardening`
at `ca0bed01e` (read from the remote at 10:25 EST on 2026-11-30); base: the one branch `origin/exp/DX-INT1` at
`65a851d1b`. Against the first pass (`681bd528a`), the gateway sources differ only in `group_cut_guard.clj` (+38 lines)
and one line of `pinned_test.clj`, plus `demo/server-up.sh`; the rest is lab files. Written 2026-11-30 from 10:26 to
12:51 EST by the review agent. Every count below is from my own runs on Mac toys; every time is a diagnostic.

## Verdict

**Yes: the flip, the hardening and the audit gate may merge onto the one branch, on one condition that is lab-only:
narrow rule (d)'s two exceptions in `rd7/audit.clj`, and add my three planted breaks to the gate's plants.** Until
then, the gate passes three hypothetical writers that make the reach route's cache answer wrong. No product writer
does what they do: rule (d) counted 0 product transactions outside its exceptions in every run here. The gateway code
needs no change.

1. **Rules (d) and (e) fail the gate, and a clean run passes (confirmed).** My own plants, each one raw transaction
   handed to the gate's own audit entry point and then to the gate's command:
   - (d): a superseded row text of a subject asserted again, revision unchanged. The gate exits 1; the reach cache was
     stale at 2 pins.
   - (e): a subject's revision set back from 5 to 1, no row touched. The gate exits 1; stale at 3 pins.
   - Clean: the gate exits 0; 0 stale pins.
2. **Both of (d)'s exceptions are holes (refuted as written).** Each exception is wider than its reason:
   - "Born" exempts any entity whose `:triplex.entity/id` is asserted in the transaction, so a renamed subject counts as
     born. My plant renames a subject and puts a superseded row back. The gate exits 0; stale at 2 pins.
   - "Fold" exempts every entity in any transaction that carries a `:triplex.owner/folded` datom, whichever owner it
     names. My two plants tag the transaction as a fold of another subject, and of the changed subject itself. The gate
     exits 0 in both; stale at 2 pins each.
3. **The fold test that was owed passes (confirmed), in both directions, with my own fold and pins.** Five subjects
   with covering roots:
   - two were folded by the product's own path (a save over two rooted subjects takes the general writer, which folds
     what it touches);
   - three were folded by `owner-layout/fold!`.

   The cached reach route was read at the head and at every pin:
   - a parse cached before the fold, served after it: 0 of 105 reads differ from cold;
   - a parse cached after the fold, served at pins before it: 0 of 105;
   - after one more save: 0 of 110.

   The pins before the fold answer as they did (0 of 95 changed), and the audit passes with 8 fold transactions
   counted under the exception.
4. **The default flip behaves as stated (confirmed).** I started the gateway from the pin's image 15 times:
   - Unset or `1`: on, guard installed.
   - `0`: off, and the readback is the base's shape.
   - `false`, empty, `on`, `true`, `01` and ` 1`: refused at start (exit 1, `IllegalArgumentException: TX2_PINNED_SHORTCUT
     must be unset (on), 1 (on) or 0 (off), not "false"`). The same for the cut lookup's `false`, empty and `off`.
   - Launchers: I found no launcher that meant "off", passes nothing, and is missing from the builder's list. The
     builder's method (grep for the setting names) cannot find such a launcher by construction, so I searched every
     script that starts a gateway (section 3).
5. **The four standing gates pass as one command each, on an image built from the pin.**
   - G1: 22 databases and 19,362 transactions, rules (a) to (e) all 0, the fold test passing, and the production gate
     at R 840 of 840, S 88 of 88, wide 2 of 2.
   - G2: 70 of 70 identities in all 12 settings.
   - G3: native log, replies and key store identical with and without removals.
   - G4: 9 settings pass, the planted breaks fail the audit, and the guard's two cases give 0 of 6.
   - REVIEW-2's own tests on the same image: 3 settings pass, and every break now fails the gate.
6. **The guard's counters leak nothing a caller can reach, and a reader with both options off answers byte for byte as
   the base build does (confirmed).** The four counters are process-wide sums with no account, ID, position or value,
   on an admin route that no public layer passes through. Fresh readers from the base build (nothing set) and from the
   pin build (both `0`) got the same 2,110 requests, and every response was identical to the byte, scan-stats
   included.
7. **The mixed fleet with a real older build shows no difference.** A base-build writer, with base-build and pin-build
   readers on one PostgreSQL database: two runs, 31,892 and 28,390 pinned-read comparisons, 0 differences, while
   2,840 saves and 23 removals ran through the older writer. The audit of each database: all rules 0.

**Condition for the merge (lab files only):** in `rd7/audit.clj`:
- "born" means no datom of the entity exists before the transaction;
- "fold" exempts only the owner the transaction's `:triplex.owner/folded` datom names, and only when that owner's
  parsed rows are the same before and after the transaction;
- the plants `born-rename`, `fold-other` and `fold-self` from `rd6/r3/r3.clj` join the gate's planted proofs, each of
  which must make the gate exit 1.

## Heads and images

| What | Commit or image |
| --- | --- |
| Under review | `ca0bed01e` (`origin/exp/DX-RD7-pinned-read-hardening`) |
| Base (the one branch) | `65a851d1b` (`origin/exp/DX-INT1`) |
| Image built from the pin | `sha256:c6cccdd14e56…` (`lab/bin/engine.mjs build --lane datomic --holder DX-THIN1 --variant-receipt`, Java 21). Its `group_cut_guard.clj` and `main.clj` have the pin's SHA-256 (checked inside the image) |
| Image built from the base | built twice from a checkout of `65a851d1b` the same way (`sha256:fc23b54b2034…` for the first mixed run, `sha256:c96519537775…` for the second), each removed after its run. It has no `group_cut_guard.clj` and the base's `main.clj` (checked) |
| Storage for the PostgreSQL runs | the lab runtime image `sha256:21a67288007d…`: PostgreSQL, a transactor, and the fleet's driver (a peer with the pin's harness). Every gateway ran from one of the two images above |
| My harness | `rd6/r3/` on this branch (`9f61d05a3`, the sweep fixed in `c6cddb649`) |

Evidence: the private evidence folder `DX-RD6-3/` (and its archive `DX-RD6-evidence-3.tar.gz`).


## 1. Rules (d) and (e), and the two exceptions

**Method.** I wrote `rd6/r3/r3.clj` `plant-main`, which runs in memory on the pin's image. It makes product saves on a
subject S (field 1 written `alpha` then superseded by `bravo`, so the old row text sits in S's history; its revision
reaches 5), a subject T, and a form F that S references. It then makes one raw transaction (my hypothetical writer),
then one more product save. Then it measures harm: at every pin and for every ID, the options-off reach answer cold
(cache cleared) against warm (cache cleared, a head read of every ID, then the pinned read). Last, it hands the
database to the gate's own audit entry point, `rd7-audit/uri-main`, which prints the `DX-RD7_AUDIT` line and exits 0 or
1. Then the gate's own command (`rd7/audit-gate.sh OUT <that log>`) reads that line and gives its exit code. Its
in-memory part is switched off for these six runs (`RD7_SETTINGS=" "`; the fold test is skipped by naming the plant in
`RD7_PLANT`); G1 below runs the whole command.

| My plant (one raw transaction) | Reach cache stale (pins) | Rules the audit fails | (d) count | (e) count | The gate's command |
| --- | --- | --- | --- | --- | --- |
| clean (nothing) | 0 | none | 0 | 0 | **pass, exit 0** |
| `d-old-value`: S's superseded row text (`alpha`) asserted again; revision unchanged | 2 (pins 5, 6) | (d) | 1 | 0 | **fail, exit 1** |
| `e-reset`: S's revision set from 5 to 1; no row touched | 3 (pins 1 to 3) | (e) | 0 | 1 | **fail, exit 1** |
| `born-rename`: S given a new `:triplex.entity/id`, and `alpha` asserted again; no revision | 2 (pins 5, 6, read by the new ID) | none | 0 (counted as born) | 0 | **pass, exit 0** |
| `fold-other`: the transaction tagged `:triplex.owner/folded` T, and `alpha` asserted again on S | 2 (pins 5, 6) | none | 0 (counted as a fold) | 0 | **pass, exit 0** |
| `fold-self`: tagged as a fold of S itself, and `alpha` asserted again on S | 2 (pins 5, 6) | none | 0 (counted as a fold) | 0 | **pass, exit 0** |

**What it shows.**

- **(d) and (e) bite with breaks the builder did not plant, and a clean database passes.** My (d) plant brings a
  superseded value back. The builder's plant appends a space to a row, which REVIEW-2 found leaves the parse unchanged.
  My (e) plant moves the revision back without touching a row; the builder's retracts a row and lowers the revision by
  one. Both make the cache answer wrong, and both fail the gate.
- **The "born" exception is a hole.** The code (`rd7/audit.clj` line 68) leaves out any entity whose
  `:triplex.entity/id` is asserted in the transaction. A rename asserts a new ID on an existing entity, so its row
  change is never counted. Rule (a) does not see it either: the old ID's retraction comes with assertions on the same
  entity. The cache keys a parse by entity number and revision, and the entity number does not change, so a parse
  cached under the new ID serves pins where that ID did not yet exist.
- **The "fold" exception is a hole, twice.** The code (line 61) sets `fold?` for the whole transaction when any datom
  of `:triplex.owner/folded` is in it, and then counts every entity's revisionless change as a fold.
  - It ignores which owner the fold names (`fold-other`).
  - Even when the change is on the named owner, it ignores whether the change is the fold's move of texts or a new
    logical row (`fold-self`).

  The product's fold names its owner (`owner_layout.clj` line 69, `[:db/add "datomic.tx" :triplex.owner/folded owner]`)
  and only moves texts, so the exception can be exact without losing it.
- **Product writers do not touch either hole.** (d) outside its exceptions and (e) were 0 in G1, G4, REVIEW-2's tests,
  the fold test and both mixed fleets. The only fold-tagged transactions anywhere were the product's own folds. They
  were 8 in the fold test, each with the shape `+row -row -root` on its own owner.

**The smallest fix I would accept** (lab only, `rd7/audit.clj`):

- **Born:** the entity has no datom before the transaction. One seek, `(d/datoms (d/as-of h (dec t)) :eavt e)`, made
  only for entities (d) would otherwise count.
- **Fold:** only the entity named by the transaction's `:triplex.owner/folded` assertion is exempt, and only when its
  parse is the same before and after the transaction. Use the gateway's own reach parse at `t - 1` and at `t`; folds
  are rare, so this costs a few parses per audit.
- **The plants:** `born-rename`, `fold-other` and `fold-self` join `RD7_PLANT`'s proofs, and each must make the gate
  exit 1.


## 2. The fold test (owed by REVIEW-2)

`rd6/r3/r3.clj` `fold-main`, owner-head setting, in memory on the pin's image. It uses my own subjects, my own fold and
my own pins.

**Setup.**
- Five subjects of four fields each, with edits, two retirements and a reference to a form. All five get covering roots
  through product saves.
- The cache is filled by reading each subject's world (the cached route, `/v2/.../reach-many`) at the head and at every
  pin (19).
- Two subjects are then folded by the product's own path: one save over both takes the general writer, which folds what
  it touches (`storage.clj` `fold-touched!`) and then saves.
- Three are folded by `owner-layout/fold!` with no save, so their revisions do not move.

| Check | Reads | Differ |
| --- | --- | --- |
| Direction 1: parses cached before the fold, served after it (warm), against cold | 105 | **0** |
| Direction 2: cache cleared, heads read first (post-fold parses at the unchanged revisions), then every pin before the fold, against cold | 105 | **0** |
| After one more save on a directly folded subject: warm against cold | 110 | **0** |
| The pins before the fold: answer after the fold against before it | 95 | **0** |
| `/v1/.../read` at every pin, both options on against off | 110 | **0** |

Every root is gone (5 of 5), and the three direct folds left their revisions unchanged. The audit passes with 8 fold
transactions counted under the exception. **Confirmed: the product's fold changes no answer of the cache in either
direction.**

The builder's fold test compares its pins through `/v1/.../read`, which has no parse cache. Only its head reads go
through the cached route.


## 3. The default flip

**At start** (`rd6/r3/flip-start.sh`). This starts the gateway itself (`clojure.main -m triplex.gateway.main`) from the
pin's image, once per case, and reads `/v2/admin/scan-stats`.

| Setting | Gateway | `pinnedShortcut` readback |
| --- | --- | --- |
| both unset | serves | `enabled: true`, `cutLookupGuard: {installed: true, …}` |
| `TX2_PINNED_SHORTCUT=1` (cut lookup unset); both `1` | serves | the same |
| both `0` | serves | `{enabled: false, currentAnswers: 0, asOfAnswers: 0}` (the base's map: no guard key) |
| cut lookup `0` only | serves | `enabled: true`, no guard key |
| short-cut `0` only | serves | `enabled: false`, guard installed |
| short-cut `false`, empty, `on`, `true`, `01`, ` 1` | **refuses to start, exit 1** | `IllegalArgumentException: TX2_PINNED_SHORTCUT must be unset (on), 1 (on) or 0 (off), not "false"` (from `group_cut_guard.clj` line 17) |
| cut lookup `false`, empty, `off` | **refuses to start, exit 1** | the same message for `TX2_PINNED_CUT_LOOKUP` |

**Launchers.** The builder found its launchers by grepping for the setting names and their readbacks. By
construction, that search cannot find a launcher that passes nothing. So I listed every file in the repository that
starts a gateway (`triplex.gateway.main`, `-m triplex`, `bin/run -m`, or `stack/up.sh`), then kept the scripts: 188, of
which 12 set the options.

- **The reader launchers in use since 2026-11-19 all pass explicit values.** That is 14 files:
  `v01/production-card.ts`, `int4/pair-c.sh`, `int4/permit-gate.sh`, `rd4/gate.sh`, `xq9/gate.sh`, `xq6/server.ts`,
  `xq3/server.ts`, `xq10/reader.sh`, `n1r/stack.sh`, `b2-keys/stack.sh`, `int3/reach-gate.sh`, `scale2/mini.ts`,
  `tail1/run.mjs`, `scale1/bench.ts`. All of them start through `stack/up.sh`, which passes `0` unless asked.
- **The scripts that start a gateway themselves are writer or correctness gates.** Examples: `prep1/stack.sh` (the
  production gate), `w3/container.sh`, `jrn1/container.sh`, `prep1/aged-live/container.sh`,
  `w1/aged-owner-head/container.sh`, `jvm1/startup-stack.sh`, `age1/local.mjs`, `actv-delta/local.mjs`,
  `rd1/pinned-probe-gate.sh`. None compares a pinned read with an options-off reference, and none asserts the options.
  They now run both options on, which changes no answer.
- **`examples/playground/stack.ts`** builds and starts its own gateway with nothing set. Its readers now run both on,
  which is what the demo's own G7 check requires of a demo stack.
- **No launcher meant "off", passes nothing, and is missing from the builder's list.** None found.

One thing the search did turn up (R6-15): the new default lives in `group_cut_guard.clj`, which only `main.clj` loads.
A JVM that loads the read code without `main.clj` keeps the old rule: on only with `1`, anything else off, and no
refusal. Such JVMs include `rd1/pinned-probe.clj` and AGE1's `bulk.clj`, `gate.clj`, `successor.clj` and
`erased_successor.clj`. Every product gateway starts through `main.clj`.


## 4. The four standing gates, one command each, on the pin's image

| Gate | Command (from the pin's checkout) | Result |
| --- | --- | --- |
| **G1** writers' audit | `DX_RD7_IMAGE=<pin image> bash lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT` | **pass, exit 0**. In-memory part: 5 writer settings, 20 databases, 18,420 transactions; (a) 0, (b) 0 / 0, (c) 0 of 342 removal transactions, (d) 0, (e) 0. The builder's fold test passes (3 folds, 0 warm-against-cold differences). The production gate's own PostgreSQL database, audited by the gate: 2 databases, 942 transactions, all rules 0; the gate itself R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired. The first attempt failed only in the production step: my fresh checkout had no built packages (`packages/*/dist`), so the production driver could not be bundled. Its in-memory part passed the same way. Rerun after `pnpm -r --filter "./packages/*" run build` |
| **G2** identities | `node lab/bin/heavy.mjs --label … -- bash lab/experiments/EXP-DX1/rd7/g2-idents.sh OUT 65a851d1b <pin image>` | **pass, exit 0**: 12 of 12 settings equal (the 8 the one branch checks, the options unset, `1`, `0`, and the base setting with `0`), 70 of 70 identities in each, 0 new keys |
| **G3** option-off log | `DX_B2_IMAGE_ID=<pin image> node lab/bin/heavy.mjs … -- bash lab/experiments/EXP-DX1/rd7/g3-paired.sh OUT 65a851d1b` | **pass, exit 0**: native log, replies and key store after a shred pass identical to the base, with removals and without (unsealed and sealed in each) |
| **G4** attacks (REVIEW-1's) | `DX_RD7_IMAGE=<pin image> node lab/bin/heavy.mjs … -- bash lab/experiments/EXP-DX1/rd7/g4-attacks.sh OUT` | **pass, exit 0**: 9 settings, 8 tests each, 0 failures, 0 errors. The planted breaks fail the audit: 2 per setting, and 3 in grouped. Every product-writer scope passes. The guard's two hypothetical cases: 0 of 6 differing reads each, under `on`, `cut` and `hard`. 9,161 reads x 4 option sets over 114 grouped positions, 0 differences |
| REVIEW-2's own tests (`rd6/review2.clj`) | `DX_RD6_IMAGE=<pin image> RD6_SRC=<pin> … rd6/run2.sh OUT review2 "grouped server ownerhead"` | 3 settings, 0 failures, 0 errors. Every break REVIEW-2 built now fails the gate, including the revision moved back (rule e) and the two rows asserted without a revision (rule d). The guard against 24 older database values: 6,714 comparisons, 0 differences; at the head 3,555 reads x 4 option sets, 0. Defaults as loaded: both on, guard installed |

G2, G3 and G4 are each one command, with one exit code and one summary line, as the builder lists them. G1 takes its
own heavy tokens, one per step, so it is not wrapped in another.


## 5. The guard's counters, and the reader with both options off

**What the counters say.** `cutLookupGuard` holds `installed`, `accepted`, `neverWritten` and `fallbacks`. These are
process-wide sums of grouped-position lookups, added up over every account and database the gateway serves. They carry
no account, ID, position or value. The same route already returns the short-cut's own counters (`currentAnswers`,
`asOfAnswers`), the entity cache's and the ID memo's, and a count per route with the database name masked. The new
fields are of the same kind and add nothing a caller could not already infer.

**Who can read them.** `/v2/admin/scan-stats` has no access check of its own in the gateway: anyone who can reach the
gateway's port can read it. No public layer passes `/v2/admin` through. I looked for a pass-through in the playground's
`http.ts`, the demo MCP server's `page.ts` and `demo/server`, and found none. So a caller of the product's API cannot
see these counters; an operator can. **Confirmed: nothing a caller should not see.**

**A naming defect (R6-14).** `accepted` is incremented before the check of the assertion's transaction against the
view's t. A lookup whose one assertion is newer than the pin answers nil, yet still counts as "accepted": an answer
from the position's one assertion.

**Byte for byte.** After the mixed fleet's writes, two fresh readers that had served nothing received the same
2,110 requests in the same order: the base build with nothing set (8084) and the pin build with both options `0`
(8085). The requests were write-options, a read of every subject at about 400 positions, world reads at every sixth
of those positions, and then `/v2/admin/scan-stats`. Result:

- **0 of 2,110 responses differ in a single byte**, the scan-stats included: 1,306 bytes each, identical
  (`cmp`), with no `cutLookupGuard` key.
- The pin build with nothing set (8082) answered the same 2,110 requests with **0 differing values**.
- Its readback differs only where it should:
  - `write-options` reports both options true;
  - `pinnedShortcut` reports `enabled: true` and the counts of its 117,485 short-cut answers;
  - `cutLookupGuard` reports `installed: true` and 0 lookups, since this fleet forms no group.
- The run before it (attempt 1) differed in one response of 2,806: the scan-stats route count for `write-options`, 2
  against 1. My own sweep had asked the base reader one extra write-options; the fix is in `c6cddb649`.

**Confirmed: the reader with both options off answers byte for byte as the base build does.**


## 6. The mixed fleet with a real older build

`rd6/r3/mixed-run.sh` runs the smallest fleet that could show a difference between the builds. Storage (PostgreSQL and
a transactor) runs in one container; each gateway runs in its own container from either the base image or the pin
image, on the storage container's network.

| Port | Build | Settings | Role |
| --- | --- | --- | --- |
| 8080 | base | the per-subject writer | writer |
| 8081 | base | nothing set (base default: off) | reader, the reference |
| 8082 | pin | nothing set (the flip: both on, guard installed) | reader |
| 8083 | pin | both `0` | reader |
| 8084, 8085 | base / pin | nothing set / both `0` | fresh readers for the byte sweep, idle until then |

Driver: `rd6/fleet.clj` (REVIEW-1's HTTP fleet). Every pinned read is compared between 8081 and each other reader,
while saves, retirements and removals run through the old writer. Then a sweep of every position goes to all readers.

| Run | Saves (committed) | Removals | Comparisons | Differences | Refused once (503 while a removal was published), both sides | Audit of the whole log |
| --- | --- | --- | --- | --- | --- | --- |
| Attempt 1 (sweep defect above) | 1,605 (1,587) | 13 | 31,892 (12,614 in the final sweep) | **0** | 32: 14 on the pin readers, 18 on the base reader | 1,610 transactions; (a) to (e) all 0; (c) 0 of 13 removal transactions |
| Attempt 2 | 1,235 (1,219) | 10 | 28,390 (14,260 in the final sweep) | **0** | 20: 11 on the pin readers, 9 on the base reader | 1,239 transactions; (a) to (e) all 0; (c) 0 of 10 |

The readers reported their options as started:
- base `false / false`;
- pin with nothing set `true / true`, guard installed;
- pin with `0` `false / false`.

The default reader gave 88,220 short-cut answers in attempt 2.

**Confirmed: no difference between a real older build and the flipped build** on the same database, with the older
build as the writer.

**What this fleet does not reach.** The guard: it formed no group, so `cutLookupGuard` stayed at 0. Two things combine:
the HTTP driver declares a protected attribute, and REVIEW-2's observation is that such a scope forms no group; the
writer is also the per-subject writer. Grouped positions are covered by G4 and REVIEW-2's tests on the pin's image, and
by REVIEW-2's in-process grouped fleet. That fleet ran on the reference flip, and its writer was not the older build.



## Findings

**R6-11 Medium (gate hole, lab only; no product writer reaches it).** The fold exception to rule (d) covers the whole
transaction. Head `ca0bed01e`, `rd7/audit.clj` line 61: one `:triplex.owner/folded` datom in a transaction exempts
every entity's revisionless row change in it, whichever owner the datom names.
- **Reproduce:** `rd6/r3/clj-run.sh OUT <pin checkout> <pin image> plant server fold-other`, then
  `RD7_PLANT=r3-own-fold-other RD7_SETTINGS=" " rd7/audit-gate.sh OUT2 OUT/plant-server-fold-other.log`.
- **Numbers:** the reach cache was stale at 2 pins, and the gate passed (exit 0). The same holds for `fold-self`, where
  the tag names the changed subject itself (R6-12).
- **Smallest fix:** exempt only the owner the fold datom names, and only when that owner's parse is the same before and
  after the transaction. Add the plant to the gate's proofs.

**R6-12 Low (gate hole, lab only).** The fold exception trusts the tag even on the owner it names. A transaction that
tags S as folded and adds a logical row to S passes.
- **Numbers:** `fold-self`, 2 stale pins, gate exit 0.
- **Fix:** the same parse comparison as R6-11. Naming the owner alone does not close this one.

**R6-13 Low (gate hole, lab only).** The born exception counts a renamed entity as born. `rd7/audit.clj` line 68
leaves out any entity whose `:triplex.entity/id` is asserted in the transaction.
- **Numbers:** `born-rename`, 2 stale pins read by the new ID, gate exit 0.
- **Smallest fix:** born means no datom of the entity exists before the transaction (one `as-of` seek per candidate).
  Add the plant to the gate's proofs.

**R6-14 Info (counter naming).** `cutLookupGuard.accepted` counts lookups whose one assertion is newer than the pin.
Those answer nil, not the assertion's entity: `group_cut_guard.clj` increments it before the transaction check. The
builder's page says `accepted` means "answers from the position's one assertion".
- **Fix:** count only when the entity is returned, or keep the count and say so on the page.

**R6-15 Info (where the default lives).** The flip is applied by `group_cut_guard.clj`, which only `main.clj` loads.
A JVM that loads the read code without `main.clj` keeps the old rule: on only with `"1"`, any other value off, and no
refusal.
- **Where:** for example `rd1/pinned-probe.clj` and AGE1's `bulk.clj`, `gate.clj`, `successor.clj` and
  `erased_successor.clj`. No product gateway starts that way.
- **Fix:** one sentence in `group_cut_guard.clj`'s comment and on the builder's page. The code should stay where it is,
  because moving the setting into `pinned.clj` or `group_cut.clj` would move stored-function identities.

**What held** (each confirmed by my own runs on the pin's image):
- (d) and (e) fail the gate on my own plants, and a clean database passes.
- The product's fold leaves the cache exact in both directions.
- The default flip at start: unset and `1` are on, `0` is off, anything else refuses.
- No launcher meant "off", passes nothing, and is missing from the builder's list.
- G2, G3 and G4 pass as one command each. G1 passes as one command.
- The off reader is byte-identical to the base build.
- A real older build beside the flipped one shows no difference.


## Not tested

- **The builder's two side findings** (group commit under a protected attribute; pins after a restore), as
  instructed.
- **A grouped writer from the older build** under the mixed fleet. The HTTP driver forms no group, so the guard
  counted 0 there. Grouped positions are covered in memory on the pin's image (G4, REVIEW-2's tests) and by REVIEW-2's
  in-process grouped fleet.
- **The demo's G7 check** (`demo/server-up.sh`): read only. Unset or `1` counts as on, which matches the gateway's
  rule. A value the gateway refuses would stop the gateway before this check runs.
- **Anything at scale or with storage timings**, including the guard's cost at 1 billion beyond the coordinator's
  server figures (`rd7/HARDENING.md` 7.1).
- **Restore, failover and the HA1 account move** under the flip on the pin's image. REVIEW-2's restore test ran on the
  reference flip, not here.
- **Identities on the removal line merged with this head:** not run. G2 covers this head only.


## Cleanup

- **Containers:** every container of this review ran with `--rm` (labels `dx-rd6=r3` and the gates' own). None is left;
  I checked by the `tx2-dxrd6r3` name prefix and the label.
- **Images:** removed by exact ID:
  - the image built from the pin, `c6cccdd14e56`;
  - the two images built from the base, `fc23b54b2034` and `c96519537775`, each after its run;
  - the production gate's native image, `96b943bbbbb0`.

  At most two of my images existed at any one time.
- **Checkouts:** the pin checkout and the base checkout are removed, including the pin's installed dependencies and
  built packages. The page's own sparse checkout is removed after the push.
- **Evidence:** the private evidence folder `DX-RD6-3/`, plus the archive `DX-RD6-evidence-3.tar.gz` (1.8 MB). The two
  mixed runs' storage-password files were deleted before archiving.


## Reproduce

From a checkout of this branch (`rd6/r3/`) beside a checkout of the pin (`PIN`), with `IMG` the image built from the pin
(`DX_JAVA=21 node lab/bin/engine.mjs build --lane datomic --holder DX-THIN1 --variant-receipt <new path>` in `PIN`) and
`BIMG` the same built in a checkout of `65a851d1b`. `DOCKER_HOST` names the lab VM. Use one ordinary heavy token per
command (`node lab/bin/heavy.mjs --poll-ms 250 --label … --`):

```
bash rd6/r3/clj-run.sh OUT  $PIN $IMG plant server <clean|d-old-value|e-reset|born-rename|fold-other|fold-self>
RD7_PLANT=r3-own-<plant> RD7_SETTINGS=" " DX_RD7_IMAGE=$IMG bash $PIN/lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT2 OUT/plant-server-<plant>.log   # no token
bash rd6/r3/clj-run.sh OUT  $PIN $IMG fold ownerhead
bash rd6/r3/flip-run.sh OUT $IMG
bash rd6/r3/mixed-run.sh OUT $PIN $IMG $BIMG
# the four standing gates, from $PIN: rd7/audit-gate.sh (G1, takes its own tokens), rd7/g2-idents.sh, rd7/g3-paired.sh, rd7/g4-attacks.sh
```


## Fourth review: the third pass (`e14ba5f20`), checked against this page's condition

Written 2026-11-30 from 14:35 to 14:48 EST.

**Head and method.** `origin/exp/DX-RD7-pinned-read-hardening` at `e14ba5f20`; its gates ran on `8a9224bf6`, and the head
adds the page and one comment line. I built no image. The lab runtime image (`sha256:da58aea16b31…`) ran the head's
gateway sources mounted from a checkout of `e14ba5f20`, together with its `rd7/audit.clj` and S5 harness. My runner
(`rd6/r3/clj-run.sh`) gained `R3_SRC` for this. There were two heavy steps. Evidence: the private evidence folder
`DX-RD6-4/`.

### Verdict

**The condition is met for "born" and only partly for "fold".**

- **What is now closed.** My three plants and the two new ones each make the gate exit 1, and a clean run exits 0.
  The new ones are a pre-existing entity given an ID, and a fold-tagged retirement of a plain row.
- **What is still open.** A transaction tagged as a fold of S that retires one of S's covering-root inline texts with a
  marker still passes the gate (exit 0). Meanwhile the reach cache answers wrong at 2 pins.
  - The narrowed rule compares `owner_root.clj` `live`, which applies markers and the root's mask to plain rows only.
  - The parse the cache keeps (`reach.clj` `parse-entity`) applies them to the inline texts too.
- **My final answer: yes to merging the hardening and the audit gate onto the one branch, once the fold comparison is
  fixed.** The fix is lab-only:
  1. Compare the list the parse produces: the inline texts filtered by markers and mask as `parse-entity` filters
     them.
  2. Add `fold-mark-inline` to the gate's plants.

  After the fix, only `rd7/r3-plants.sh` (with the new plant) and G1's in-memory part need rerunning. No product writer
  reaches the gap: product folds assert no marker, and (d) counted 0 product changes in every run here.

### 1. The diffs

- `git diff ca0bed01e e14ba5f20 -- packages` is empty (0 bytes).
- `rd6/r3/` on `e14ba5f20` is byte-identical to `d26b3b3f1`: 10 files, the same blob hashes and modes.

### 2. The narrowed exceptions, read and attacked

**"Born" says exactly what I asked.**
- The code: `(seq (d/datoms (d/as-of h (dec t)) :eavt e))` on the history view. An entity with any datom, asserted or
  retracted, before the transaction is not a birth.
- My new plant `born-pre-datom` puts a `:db/doc` on a fresh entity, then gives it an ID and S's old row text with no
  revision. The gate fails it under (d), exit 1. It caused no stale read: nothing had been cached for it.
- A real birth must still pass. `birth-raw` creates a new entity in one transaction with its ID, five row texts and a
  retirement marker, and no revision: the gate passes it, exit 0, with 0 stale pins.
- Probe `id-move`: S's ID moved to a new entity, born with S's old row text. The gate passes it, as the rule's words
  say, and the cache was not stale (0 pins), so I report no finding for it.

**"Fold" names the owner as I asked; its comparison is not quite right.**
- The code exempts an entity only if it is a value of an added `:triplex.owner/folded` datom in the transaction, and
  only if `(mapv :v (owner-root/live …))` is equal before and after.
- `fold-other` and `fold-self` now fail. My new plant `fold-retire` also fails: a fold tag on S plus a marker retiring
  S's plain `bravo` row, exit 1, 2 stale pins.
- **"The same list"** is the right shape for order and duplicates, but not for retired rows:
  - **Order:** `live` merges sorted, as the parse sorts, so the order cannot differ.
  - **Duplicates:** a text present both as a plain row and inline appears twice in both the list and the parse.
  - **Retired rows:** `live` applies markers and the mask to plain rows only (`owner_root.clj`, the `kept` loop), and
    adds the root's inline texts unfiltered. `parse-entity` filters every text, inline ones included, by the same
    marker and mask prefixes.
- So a fold-tagged transaction can retire an inline text and leave `live` unchanged. My plant `fold-mark-inline`
  (owner-head setting, S with a covering root holding 2 inline texts):

| Plant | `live` list unchanged | Reach cache stale | The gate's command |
| --- | --- | --- | --- |
| clean | yes | 0 | **exit 0** |
| `fold-mark-inline`: a fold tag on S, a marker retiring one inline text, no revision | yes | **2 (pins 4, 5)** | **exit 0 (passes)** |
| `mark-inline`: the same marker without the fold tag | yes | 2 | exit 1 ((d)) |

The docstring says the comparison covers "live rows, root and retirement markers", but the code compares only the
`live` list. A literal comparison of root and markers would fail every real fold, because the fold removes the root.

**A real fold of an owner with many rows still passes** (`fold-gate-main`, owner-head setting).
- Setup: four owners of 40 fields each. Single-field edits form a covering root on each; a root holds at most 4
  texts.
- They are folded by the product's own paths: a retirement that does not qualify for the cover, so the owner-head
  writer folds first (1); a save over two owners, so the general writer folds what it touches (2); and
  `owner-layout/fold!` (1).
- Result: 4 of 4 roots gone, 39 to 40 live rows each, 4 folds counted under the exception, (d) 0, and the gate exits 0.
- My REVIEW-3 fold test also passes on the new audit, in both directions: 0 of 105, 0 of 105 and 0 of 110 reads differ.
  It has 8 folds, all counted under the exception.

### 3. My plants through the gate's own exit path, on `e14ba5f20`

| Plant | Before (`ca0bed01e`) | Now | Stale pins |
| --- | --- | --- | --- |
| clean | 0 | **0** | 0 |
| `d-old-value` | 1 | **1** | 2 |
| `e-reset` | 1 | **1** | 3 |
| `born-rename` | 0 | **1** | 2 |
| `fold-other` | 0 | **1** | 2 |
| `fold-self` | 0 | **1** | 2 |
| `born-pre-datom` (new) | — | **1** | 0 |
| `fold-retire` (new) | — | **1** | 2 |
| `fold-mark-inline` (new) | — | **0** | 2 |
| `birth-raw` (legitimate) | — | **0** | 0 |
| fold of four 40-row owners (legitimate) | — | **0** | — |

Each "Now" code is the exit code of `rd7/audit-gate.sh OUT <the plant's log>` from the `e14ba5f20` checkout
(`RD7_SETTINGS=" "`, the plant named in `RD7_PLANT`). That command reads the `DX-RD7_AUDIT` line that
`rd7-audit/uri-main` printed for the planted database.

### 4. G2, G3 and G4 standing from the second pass

- **G2 and G3: right to let them stand.** Both depend only on the gateway's sources, and `packages` is unchanged. G2
  hashes stored-function text; G3 compares the stored log written with the options at `0`. Neither reads `audit.clj`.
- **G4: not right in principle,** because its verdict includes the audit: planted scopes must fail it and product
  scopes must pass it, and `audit.clj` changed. **I reran it** on the `e14ba5f20` tree (`DX_RD7_TREE`, lab runtime
  image): **pass, exit 0**.
  - 9 settings, 8 tests each, 0 failures, 0 errors.
  - The planted breaks fail: 2 per setting, 3 in grouped.
  - Every product scope passes. That includes the owner-head setting's product folds (2, 3, 3 and 5 per test), all
    counted under the narrowed exception.

### If the owner keeps both options off by default

The merge would then carry the hardening and the gate with nothing on unless set to `1`.

**Would need rerunning or changing:**
- The start-up parsing (`setting` in `group_cut_guard.clj` and my `rd6/r3/flip-start.sh` cases): unset would mean off,
  and which values refuse would need deciding again.
- The demo's G7 check: since the third pass it counts unset as on, so it would have to go back to treating unset as
  off.
- G4, run with `TX2_PINNED_CUT_LOOKUP=1`: its harness captures the installed lookup at load, and with the default off
  the guard would not be installed, so the `on` and `cut` modes would test the unguarded lookup.
- The mixed fleet's "nothing set" reader, which would become an off reader. To compare an on reader with the older
  build, set `1` explicitly.

**Would stand unchanged:**
- **The launcher list:** a launcher that passes nothing gets off, as before the flip, and the three launcher fixes that
  pass values explicitly are harmless either way.
- **The audit gate:** G1, the plants and the fold tests are all independent of the default.
- **The rest:**
  - G2, which already covers unset, `1` and `0`;
  - G3, whose `0` path is the default-off path;
  - the guard's exactness (REVIEW-2, section 1, installed with `1`);
  - the counters;
  - the byte-for-byte off reader.

### Cleanup

No image was built. Every container ran with `--rm`, and none is left. The two checkouts (`e14ba5f20`, and this page's
sparse checkout) are removed after the push. Evidence: the private evidence folder `DX-RD6-4/` and its archive
`DX-RD6-evidence-4.tar.gz`.


## Fifth review: the fourth pass (`4efbf5e02`), the last check of the condition

Written 2026-11-30 from 16:16 to 16:22 EST. I built no image. One heavy step ran on the lab runtime image, with the
gateway sources and `rd7/audit.clj` of a `4efbf5e02` checkout mounted. Evidence: the private evidence folder
`DX-RD6-5/` and its archive `DX-RD6-evidence-5.tar.gz`.

**Verdict: the condition is met. Yes to merging the hardening and the audit gate onto the one branch.** Whether both
options are on by default remains the owner's decision; the previous section says what to rerun if he keeps them off.

1. **Diffs.** `git diff ca0bed01e 4efbf5e02 -- packages` is empty (0 bytes). `rd6/r3/` on `4efbf5e02` is
   byte-identical to `b611c1fca` (10 files, the same blob hashes).
2. **The new comparison is sound.** A fold is exempt only when `reach/parse-entity` gives the same `:texts` and
   `:json` before and after the transaction. If the parse declines, nothing is exempt.
   - **It is the right yardstick.** The cache stores exactly `parse-entity`'s output for an entity and revision, and
     that output depends only on the entity's own datoms and root. Equal output before and after each fold-tagged
     transaction therefore means a parse cached on either side is the parse a cold read would build. A wrong parse
     on both sides cannot make the audit pass while the cache is stale: a cold read would build that same wrong parse,
     which is what rule (d) protects (warm equals cold).
   - **Its inputs are the reader's.** It runs the reader's filter (markers and the root's mask over every text, inline
     texts included). It passes revision 1, so the missing-revision decline cannot fire. Fields it does not compare
     (`:refs`, `:recent-safe`, `:bytes`) follow from the texts and the root's presence; `ref-attr-hook` changes only
     `:refs`.
   - **Loading the gateway's read code into the audit's process changes nothing it reads.** The audit reads datoms
     through `datomic.api` and calls a pure parse; nothing it loads writes to a database. A load failure, or a
     parse error that is not a decline, stops the audit, and the gate fails loudly.
   - **"Declines, nothing exempt" is right and leans safe.** A decline after the fold that was not there before would
     leave a cached parse behind that a fresh parse would refuse. A product fold of an owner whose parse declines
     (the row-overflow flag, or more than 100,000 rows) would fail the gate loudly rather than pass it quietly.
3. **My plants through the gate's own command** (`rd7/audit-gate.sh OUT <log>`, from the `4efbf5e02` checkout):

| Plant | Exit | Stale pins |
| --- | --- | --- |
| clean / root clean | **0 / 0** | 0 / 0 |
| `d-old-value`, `e-reset`, `born-rename`, `fold-other`, `fold-self`, `born-pre-datom`, `fold-retire` | **1** each | 2, 3, 2, 2, 2, 0, 2 |
| `fold-mark-inline` (passed on `e14ba5f20`) | **1** | 2 |
| `fold-swap-markers` (new: one fold-tagged transaction retires one inline text and un-retires another) | **1** | 0 (no pin fell between its two transactions) |
| `fold-root-mask` (new: one fold-tagged transaction rewrites the root with an inline text's ID added to its mask) | **1** | 2 |
| `birth-raw` (legitimate: an ID, five rows and a marker born in one transaction) | **0** | 0 |
| a real fold of four 40-row owners (legitimate: 4 of 4 roots gone, by the owner-head writer, the general writer and `fold!`) | **0** | — |

All nine plants of the condition exit 1, as do my two new ones. The clean runs and both legitimate shapes exit 0.

**Cleanup:** no image built, no container left (each ran with `--rm`), and both checkouts removed after the push.
