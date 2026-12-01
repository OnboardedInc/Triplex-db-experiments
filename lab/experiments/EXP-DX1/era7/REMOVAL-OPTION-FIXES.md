# DX-ERA7: the ninth review's open findings on removal on request (V2, V3, V4, V5, V8, V10; V9; V7 for a ruling)

Branch `exp/DX-ERA7-removal-option-fixes`, from the one branch `origin/exp/DX-INT1` at `53f131393` (removal on request
merged, every option and switch off). The findings and their smallest fixes are the ninth review's
(`era3/REVIEW-9.md`). Mac, toy sizes, every time diagnostic.

| Commit | What |
| --- | --- |
| `4f418205b` | the gateway fixes V5, V3, V8, V2, V10; V4's inventory pattern and its three sites; V9's tool (`lr1/review1/compare.py` prints every new name) |
| `bc7d92836`, `98952487e` | the test of V2, V3 and V8 (`era7/options.clj`, `options.sh`, `options_cmp.py`); the era6 page corrected (V9) |
| `2db38e1d5`, `ec299737c` | a case-by-case `r9one` comparison, added, then moved to the private evidence folder (the coordinator's ruling: the merge agent's `era3/r9one_eq.py` takes its place once pushed) |
| the last commit | this page |

## 0. With every option and switch off (read this first)

**What changes with every option and switch off, all of it:**
1. **Failover option B's fleet gateways delete a removed value's key (V5).** A fleet gateway given a removal authority
   now starts the key-shred worker, as every gateway started through `serve!` already does. With every option off its
   start check does nothing (the check runs only with the per-account option, an acknowledgement journal or
   protection-sealed-only), and the worker's completion pass returns at once (`worker-complete-ms` unset). So the one
   change is the V5 fix itself: after the grace, the removed value's key is deleted on a fleet gateway too.
2. **An unprotected database's frontier makes one read fewer (V8):** it no longer looks the replay rule's attribute up.
   Its answer is unchanged.
3. **A bad number in one of three removal settings names the setting (V10).** `TX2_REMOVAL_WAIT_MS`,
   `TX2_REMOVAL_TEST_PAUSE_MS`, `TX2_REMOVAL_WORKER_COMPLETE_MS`: the gateway refused to start before and still does;
   the message now says which setting and what it held. A good value is read exactly as before.

**Nothing else changes with every option off:**
- V2 and V3 act only where the replay rule is on: V3's `guard!` call runs only when the request's rule is on (it was
  read anyway by the decline check that follows), and V2's count and refusal run only inside that check.
- V4 is a lab gate's pattern; V9 is a page and a printed list.
- The gates of section 2: the request differential, the paired runs, the identities, the load fix's two commands, the
  removal gate's suites and every-option-off arm, the save line's gates, the review's `r9one` cases on both
  authorities.

## 1. Each finding

### V5 (Medium): option B's fleet gateways ran no key-shred worker

- **The fault:** `ha-observer` with `HA1_FLEET_HTTP=1` starts Jetty without `serve!`, so neither the key-shred worker
  (`envelope/start!`) nor the start check ever started. A removal was accepted and masked on every route, but its keys
  were never deleted, and a removal left pending was completed only by its client's resend.
- **The fix:** `main/start-fleet-removal-work!`, called by the fleet entry after the answer path is loaded and before
  Jetty: `envelope/start!` (the worker; it also completes removals left pending where that is on) and the start check.
  A fleet gateway's URI cannot list every database (each has its own SQL account), so its start check reads the
  databases the removal authority holds (`envelope/authority-scopes`, the list the worker itself uses): every protected
  database has its log there. `serve!`'s start check is now the same function (`main/removal-start-check!`), over every
  database Datomic lists, as before.
- **The other entry points:** `serve!` (`main/-main`, and `ha-observer` without the fleet setting) already started
  both. The dedicated reader (`engine.mjs`) runs beside a gateway started through `serve!` in the same slot, which runs
  the worker; `ha-shared` serves legacy scopes, which cannot be protected. Neither is changed. Starting the worker in
  the reader too is a one-line change if it is wanted (a second worker in a slot is safe: the review's W2 races).
- **Shown** (the review's `era3/gwdrive.sh` with `fleet.ts`: a sealed database, two subjects' protected values, a
  removal of a1's, 5 s past a 1 s grace; key files left in the file authority):

| Entry | The one branch `53f131393` | This head |
| --- | --- | --- |
| fleet (`HA1_FLEET_HTTP=1`) | 2: a1's key still there | 1: b1's |
| `serve!` | 1 | 1 |
| fleet, per-account option on (its start check runs) | | 1; it started and served the workload |

### V3 (Low): with the rule on, the decline check recorded a decline before `guard!`

- **The fault:** `removal-commit/decline-check!` runs in `main`, before the writers; the save line's
  `account-claims/guard!` (S5 R4-1, R4-4: first, before any check that can refuse) ran only in the writers. So a
  gateway that `guard!` would refuse recorded the declined command first.
- **The fix:** on both of `main`'s write paths, `guard!` runs just before `decline-check!` when the request's rule is
  on. With the rule off the decline check does nothing and `guard!` stays first in the writers, as before.
- **Shown** (`era7/options.clj` V3: a save framed before a removal of its subject, with `guard!` replaced by a marker
  refusal):

| | Every option off, both sources | Rule on, the one branch | Rule on, this head |
| --- | --- | --- | --- |
| Answer | 409 `GuardMarker` | 409 `ErasureReplayDeclined` | 409 `GuardMarker` |
| Declined commands recorded | 0 | 1 | 0 |

### V2 (Medium, rule on): the stamp count and requirement caught this SDK's fresh clients

- **The fault:** with the rule on, every protected save stating no `removalSeen` was counted
  (`removalStampMissing`), and with the database's stamp requirement on it was refused 409 `RemovalStampRequired`. A
  fresh process of this SDK states `frameSourceK` but no stamp on its first optimistic save, so the count never stayed
  0 and every fresh process paid one refused save.
- **The fix (the review's):** count and refuse only saves stating neither `removalSeen` nor `frameSourceK` (an SDK
  older than the save line). A save stating `frameSourceK` is judged by the merged rule at its earliest point.
- **Shown** (`era7/options.clj` V2, the rule and the requirement on, a never-removed subject):

| Save | The one branch | This head |
| --- | --- | --- |
| stating `frameSourceK` only | 409 `RemovalStampRequired`, counted | 200, not counted |
| stating neither | 409 `RemovalStampRequired`, counted | the same |
| stating `removalSeen` | 200, not counted | the same |

### V8 (Low): an unprotected database's frontier read the rule

- **The fix (the review's):** `(and cut (or (:per-account cut) @rule))` in the frontier's `cond->`.
- **Shown** (`era7/options.clj` V8): rule lookups 1 on the one branch, 0 on this head; the same answer
  (`{"protected": false, "seq": 0, "erased": {}}`), every option off and with the rule's permission.

### V10 (Low): a bad number in a removal setting named no setting

- **The fix:** the three settings are parsed through one helper (`removal-commit/setting-ms`) whose error names the
  setting and its value.
- **Shown** (`gwdrive.sh ENTRY=main`, nothing preloaded):

| Start | The one branch | This head |
| --- | --- | --- |
| `TX2_REMOVAL_WAIT_MS=abc` | stops; `NumberFormatException`, `For input string: "abc"` | stops; `TX2_REMOVAL_WAIT_MS must be a whole number of milliseconds; it is "abc"` |
| `TX2_REMOVAL_TEST_PAUSE_MS=abc` | | stops; the same message naming it |
| `TX2_REMOVAL_WORKER_COMPLETE_MS=abc` | | stops; the same message naming it |

### V4 (Low): the stored-ID inventory missed `stored-command`

- **The fix:** `s6/stored_ids_gate.clj`'s pattern also matches `account-claims/stored-command`. It then finds three
  lines no other part of the pattern matched: `removal_commit.clj`'s and `storage.clj`'s resolution of it (the first
  is `declined-keys`, the review's case) and one docstring line naming it. All three are now listed in
  `s6/stored-id-sites.txt`; nothing listed went away. The save line's gates run the inventory (section 2).

### V9 (Low): two corrections to the era6 page

- **The 6 new variables** are 4 in `removal-commit` (`commit-code`, `commit-ident`, `replay-rule-attr`,
  `stamp-required-attr`) and 2 in `removal-scope` (`fence-code`, `fence-ident`); the page said all `removal-commit`,
  because the gate's `compare.py` printed only the first four. It now prints every new name.
- **The race step's base `loop`** is not "0 wrong on both": its count varies by run (5 of 1,600 escaped in the
  reviewer's run, 1 in DX-ERA7's branch 1 run). It is a control.

### V7 (Low): the acknowledgement journal stores selectors as sent: a design, not built (for the owner's ruling)

- **Today:** each journal record holds the database, sequence, command, position, time and the removal's selectors as
  the client sent them. A selector is `{"id"}`, `{"entityId"}` or `{"entityId", "attribute"}`, each text up to 1,024
  characters, up to 100 of them; a selector may match nothing. The file lives outside every backup set and is never
  pruned. The selectors are used twice: `removal-ack/lost` treats a lost record as resolved when a later kept record
  has the same selectors, and an operator reads them to send the lost removal again (step 5 of the restore procedure).
- **Proposed record** (`triplex.removal-acknowledged.v2`): the database, sequence, command, position and time as now,
  and in place of the selectors `"removed"`: the sorted distinct `[entity, attribute]` pairs of the removal's matched
  identities (its log entry's `identities`), so the journal holds only names the data held, never text that matched
  nothing.
  - **The resend** for step 5: one selector `{"entityId", "attribute"}` per pair (in commands of at most 100). It
    removes every protected value of those pairs the restored data holds, which covers what the lost removal removed.
  - **Resolution** in `lost`: a later kept record resolves a lost one when its pairs include every pair of the lost
    one (in place of selector equality).
  - **Records written before** (v1): read as today among v1 records. A v1 record whose selectors are all
    `{"entityId", "attribute"}` is also resolved by a later v2 record holding those pairs; one with `{"id"}` or
    `{"entityId"}` selectors stays reported until resolved by a v1 record or removed by the operator.
  - **Unchanged:** the standard-output line (no selectors), the start check's report (sequence, command, time), and
    the removal authority's own log, which holds the selectors as sent on the one branch too (outside this finding).
- **Questions for the owner:** (1) pairs only, or pairs and the assertion IDs (an exact resend with `{"id"}`
  selectors)? (2) the treatment of v1 records above; (3) whether the journal should be pruned (records older than the
  oldest backup kept can never be lost); not proposed here.

## 2. Gates on the head

On `2db38e1d5` (gateway source `4f418205b`'s), against the one branch `53f131393`, one heavy token per step, each step
after checking that no merge agent's heavy job was waiting (2026-12-01, 00:42 to 01:08 EST). Evidence in the lab's
private evidence folder `DX-ERA7/b2/`.

**The fixes:**
| Gate | Result |
| --- | --- |
| `era7/options.sh` (V2, V3, V8; every option off and with the rule's permissions) | `ERA7_OPT_CMP OK`: section 1's tables; every option off, V2 and V3 the same on both sources |
| `gwdrive.sh` fleet and `serve!` with `fleet.ts` (V5) | key files after the grace: fleet 2 on the one branch, 1 on the head; `serve!` 1 and 1; the head's fleet with the per-account option 1 |
| `gwdrive.sh ENTRY=main` with a bad number (V10) | every start stops; the head's message names the setting (three settings), the one branch's does not |
| The load fix's `entries` step (V5) | the fleet entry now starts the worker, 0 unbound at its start; 7 of 7 entry points `:ok` |
| The save line's gates (V4's inventory) | `SAVE_LINE_EXPECTED OK`: 21 logs, 7 failing test-settings, the 7 listed; the stored-ID inventory in all 4 of its settings: nothing added, nothing gone (run again at 01:10 after the coordinator's pause for the merge's pool room; the first run was ended after its first container and is not counted) |

**Every option off, unchanged:**
| Gate | Result |
| --- | --- |
| `era3/sdkdiff.sh` against `53f131393` | all 26 requests, answers and step outcomes lines EQUAL; calls per request differ only on the frontier: one `d/entid` (the rule lookup) fewer per unprotected database's frontier (V8) |
| `era3/sdk-suite.sh` | build 0; 509 passed, 53 skipped, 0 failed; `tsc` 0 |
| `era3/paired7.sh` | every datom and reply identical (`a-off`, `b-off`), without the decline datoms identical, the source-less case identical |
| The key gate's paired phase | native log, replies and key store after a shred pass identical, with removals and with none |
| `era3/idents7.sh` | 72 of 72 equal in all 11 settings, 0 new |
| `era3/idents9.sh` | 81 of 81 equal in all 12 settings, 0 moved, 0 missing, 0 new; installed functions equal |
| The load fix's race control (`060ad0fdd`) and its other steps (`53f131393`) | both exit 0; inventory 188 sites (the two `guard!` calls of V3), 104 symbols, none new; served 0 unbound at first accept, 64 of 64 twice |
| `r9one`, case by case against `53f131393` (the ruling's command 2) | file authority 6 of 6 cases the same, PostgreSQL 4 of 4; 0 violations on both sources |
| `r9one_cmp.py` from `f3d229a76` (the ruling's command 1) | `ERA3_R9ONE_CMP OK` on the file authority and on PostgreSQL |
| `era2/gate.sh` suites and the every-option-off arm | suites 76 tests, 71,174 assertions, 1 error on every arm (the one branch's); the arm 280 checks, 0 failed |
| The R2-2 group (`s5a3 S5_ONLY=r22`, server and general, rule off and on) | `EXPECTED_FAILURES OK` in all four: 23 of 23; 22 of 23 (R4-9); 13 of 23 (the general writer's race); 12 of 23 (both) |

## 3. The proposed standing gate

The reviewer's standing gate (`era3/REVIEW-9.md`, against the one branch's head `ONE`, the race control at `PRE`
`060ad0fdd`). Over a base that already holds removal on request its `r9one` step is two commands, both must pass (the
coordinator's ruling of 2026-12-01, confirmed by the reviewer):
1. `era3/r9one_cmp.py` unchanged, its one-branch side fixed at `f3d229a76` (the last one-branch head without the
   removal line) against the head: `ERA3_R9ONE_CMP OK` on the file authority and on PostgreSQL;
2. every `ERA3_R9` line the same on `ONE` and the head after the source's label, 0 violations on both
   (`era3/r9one_eq.py`, the merge agent's, once pushed).

And:

```
export DOCKER_HOST=unix://<the lab VM socket>
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label DX-ERA7-<step> --"
# V2, V3, V8 on both sources, every option off and with the rule's permissions
$heavy bash $x/era7/options.sh OUT $ONE $H
# V5: the fleet entry's key store after the grace, and serve!'s, on both sources
$heavy bash $x/era3/gwdrive.sh OUT $ONE fleet TRIPLEX_ERASURE_SHRED_GRACE_MS=1000 $x/era3/fleet.ts 5000
$heavy bash $x/era3/gwdrive.sh OUT $H fleet TRIPLEX_ERASURE_SHRED_GRACE_MS=1000 $x/era3/fleet.ts 5000
# V10: a start with a bad number names the setting
$heavy bash $x/era3/gwdrive.sh OUT $H main TX2_REMOVAL_WAIT_MS=abc $x/era3/fleet.ts 5000
# V4: the save line's gates (the stored-ID inventory with the widened pattern)
$heavy bash $x/era6/save-line-gates.sh OUT
```

**Pass mark:** `options.sh` prints `ERA7_OPT_CMP OK`; the fleet drives leave 2 key files on the one branch and 1 on
the head (`OUT/authority.txt`); the bad start's `gateway.log` names the setting; the save line's gates print
`SAVE_LINE_EXPECTED OK`; the reviewer's commands as its page says.
