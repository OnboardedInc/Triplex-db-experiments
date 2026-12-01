# DX-ERA6: the per-account removal on the save line

Branch `exp/DX-ERA6-removal-on-save-line`. It merges two lines:
- **the removal branch's seventh pass** (`exp/DX-ERA2-removal-per-account`; its page is
  `era2/REMOVAL-PER-ACCOUNT.md`, section 20);
- **the save line's head `cdfc70e02`** (`exp/DX-S6-save-line-fixes`; its page is `s6/SAVE-LINE-FIXES.md`).

`origin/exp/DX-INT1` did not contain `cdfc70e02` when this branch was made (`git merge-base --is-ancestor` said no),
so the save line's head is merged directly. Every option defaults off. Mac, toy sizes; every time is diagnostic.

## 0. The state with every option off (read this first: the merge is judged on it)

The owner's rule of 2026-11-30: a line merges as soon as its state with every option off equals the one branch;
option-on faults are fixed afterwards. This section is that state, complete. Sections 1 to 9 are the options and
their history; none of them holds the merge.

**The head:** this branch with the one branch's `b75d15488` merged (the load race fix; sections 10 and 11), every option
off: no `TX2_REMOVAL_*`, `TX2_PROTECTION_*` or `TX2_SUBJECT_*` setting, no database moved per account, no replay rule
turned on.

**What a caller sees that differs from the one branch, with every option off: every difference, from the diff of every
gateway and SDK file** (9.8 B). The data each request stores is identical: the paired native log, below. Each is a
correction, and the independent reviewer rules on each as part of the options-off verdict:

| # | Request | One branch | This branch |
| --- | --- | --- | --- |
| 1 | ~~A request whose failure has an SQL exception in its cause chain~~ **withdrawn** (the ninth review): with every option off it is answered as on the one branch | a save 503 `OutcomeUnknown` (before and after its commit), a read 400 | the same (`authority-fault?` holds only with the per-account option) |
| 2 | ~~The same on a route outside a database~~ **withdrawn** with row 1 | as above | the same |
| 3 | A delivery (`erasureSourceDatabase`) naming a source database that does not exist, or one that cannot be opened, on the PostgreSQL authority (on the file authority the lock on the source's directory fails first, and both branches answer 503 `OutcomeUnknown`: the ninth review's `SRC` case) | 503 `OutcomeUnknown` (the connect failure) | 409 `ErasureFrontierChanged`, as a stale ticket; nothing submitted (the source is checked before the transaction) |
| 4 | A removal published on the file authority by a writer whose lock did not hold | the head on disk overwritten | 503 `ErasureFrontierUnavailable`, nothing written |
| 5 | A typed `ErasureReplayDeclined` thrown without a message | the exception's text | a fixed text |

**Rows 1 and 2, withdrawn (the ninth review's condition, Medium).** Until `8a7d74402` an SQLException anywhere in a
failure's cause chain was answered 503 `ErasureFrontierUnavailable` ("the removal authority failed mid-way"), whatever
the options. My claims for it were wrong:
- **The claim "the one branch's 400 made the adapter skip the lookup":** wrong for saves. On the one branch a save that
  fails on an SQL exception already answers 503 `OutcomeUnknown`, before and after its commit; only a read answers 400.
- **The claim "a claimed command throws the 503 as it threw the 400":** the one branch's `transactCommand` looks a
  committed save up when it is answered `OutcomeUnknown` and returns its receipt. Answered `ErasureFrontierUnavailable`
  it throws with no lookup, so a committed save was reported failed (the reviewer's `era3/row1.test.ts`, now
  `packages/datomic/test/row1.test.ts`, unchanged: 1 claim lookup and the receipt, against 0 lookups and a throw).
- **The classifier is too broad:** any SQLException counts, so Datomic's own PostgreSQL storage failing on an
  unprotected database's read or save was answered "the removal authority failed mid-way" and logged at `authority`.
- **The fix:** `authority-fault?` holds only with the per-account option. With every option off every such failure is
  answered as on the one branch: `era6/row1-storage.sh` runs an unprotected database whose storage driver fails (an
  SQLException in the cause chain) on a read, a save and a fence, on `b75d15488`'s gateway and this one; the answers
  are identical. The ninth review's FAULT cases on the PostgreSQL authority, where it found the 503 on `a690a86db`, are
  now identical on both sources too (11.4).
- **What my case "answer 1-2" did not cover:** it drove the storage adapter only, which looks up every 5xx, so it
  passed on both SDKs while the fault existed. It never drove `transactCommand`. A sixth case now does: a committed
  save answered 503 `OutcomeUnknown` is looked up by its claim and its receipt returned (transact, claim).
- **Open, option on:** per account the typed 503 stays, with the classifier's breadth and the claimed-command path's
  throw. To fix later: tag only the authority's own calls, keep `OutcomeUnknown` on write routes.

**How a caller of the one branch's SDK handles each remaining new answer** (`packages/datomic/test/options-off-answers.test.ts`,
6 cases; they use only calls the one branch's SDK has, and pass on this SDK and on the one branch's SDK source;
section 11):
- **Row 3:** a decided refusal. No lookup, no fence, no resend (case "answer 3": one request, transact). On the one
  branch the 503 made the adapter look up and fence an operation that never reached Datomic, and answer
  `DatomicOperationNotApplied`; the outcome is the same (not stored), reached in one request instead of three.
- **Row 4:** `erase` resends the 503 under the same command, and the gateway answers a resend with the original
  receipt (case "answer 4": erase, erase).
- **Row 5:** the SDK reads the code and the status, never the text. Two texts give the same outcome and the same
  requests (case "answer 5").

**Row 4 is a correctness fix on its own** (the B2 review's F3, `b2r/REVIEW.md`).
- **The fault on the one branch:** the file authority's `publish!` writes the removal's record, then `head.json`, then
  deletes `pending.json`, without comparing the head on disk with the head it read.
- **When it bites:** the file lock is an operating-system lock, so this needs a lock that did not hold, for example
  two gateways on shared storage that ignores it.
- **What is overwritten:** another writer's publication of a later removal. The head is moved back, so that published
  and acknowledged removal is no longer in the head; its record file stays.
  - **Why that matters:** the cut, the key-shred worker and the start check all read the head. That removal's
    identities are then not counted as removed, and its keys are never deleted.
  - **Over a restored copy:** the head written does not verify, and every cut refuses the database.
  - **Seen in the review's fuzzer:** 10 heads moved back and 2 logs that do not verify, in 20,000 file schedules.
- **The fix here:** compare the head on disk with the head read before writing; refuse 503 and write nothing when it
  moved.
- **The PostgreSQL authority cannot do this, on the one branch too:** its publication updates the head only `WHERE
  payload=?` the head it read, in one transaction, and refuses otherwise (`authority_sql.clj` `publish!`). The
  review's fuzzer found 0 on PostgreSQL.

**The SDK sends the one branch's requests, every one, with every option off.** The request differential compares
every request recorded (method, path, body; the random client, operation and attempt IDs masked) between this SDK and
`060ad0fdd`'s SDK source, three runs each. It covers:
- an optimistic commit;
- a replay after 409 `CasConflict`;
- `declareProtection` with `sealed` left out, stated true and stated false.

`declareProtection`'s sealed default (the SDK side of switch (iii), made in the ninth pass) has left the head. It goes
in the commit that flips (iii), on a local branch (`local/DX-ERA6-flip-iii`), with its four tests: the owner's
decision 3 of 2026-11-25 turns on with its switch, not before.
- **Every caller of `declareProtection` on this branch states `sealed`** (true or false), so no gate of this branch
  changes from sealed to unsealed with the default back.
- **The ninth pass stated `false` in 8 places:** `erase1/regression.ts` 512, 812, 916, 1047 and 1109; `erase1/run.ts`
  1043; `s6/sdk-stack.ts` 293; `examples/demo-mcp/src/proof.ts` 161. Each had relied on the old default (unsealed)
  and still gets it.
- **None relied on the new one:** `git grep "declareProtection("` finds no call without `sealed`.
  `era2/sdk-e2e.ts` declares through the route with `"sealed": true`.

**Every other request with every option off is the one branch's, request for request:**
- **No added routes.** The routes this branch adds are absent: the per-account, commit-boundary, removal-log and
  policy-copy routes need the per-account option; `removal-replay-rule` and `removal-stamp-required` need their
  permissions.
- **No added fields.** No answer carries `x-triplex-removal-stamp`, no frontier carries `removalStamp`, and `/health`
  gains no field.
- **The SDK's saves.** They send the one branch's requests: byte-identical in the request differential (9.8.2), on the
  merged head too.
- **Reads added per request, from the reviewer's differential's call counts** (`era3/sdkdiff.sh`, `compare.txt`, head
  minus the one branch, on `cc50b7fca`). Answers are unchanged; these are reads only:
  - **An unprotected database:** none on reads, `basis`, the frontier, fences, `begin` or Reach (the differential's
    phase with no declaration adds no call). A save reads the replay rule's attribute once (one `d/entid`), because the
    save line's checks ask for the rule on every save.
  - **A protected database:** every request reads the rule's attribute once (one `d/entid`; absent with every option
    off, so nothing more). The rule is the database's (9.2), so a gateway without the permission still reads it:
    another gateway may have turned it on.
  - **A declaration or a removal:** one read of the scope entity's removal sequence, so a gateway without the option
    refuses a database guarded per account (-1 or -2) before it writes anything. On the file authority, the removal
    also reads `head.json` once before publishing (row 4).
  - **A refused save** (`ErasureReplayDeclined`): the declined command's key lookup (`declined-keys`, one database
    value; S1, 9.1).
  - **Lazy since `89e0569a2`** (its stack overflow fixed in `cc50b7fca`, 11.3): a request reads the rule only when it
    needs it. Before, every database request read it, which the gateway's `feed-test` `http-route` saw through its fake
    peer (9.9); the gateway's suites now end exactly as the one branch's.
- **Stored functions:** the one branch's 70, equal in every writer setting, plus the 2 the removal fence adds (since
  the eighth pass); and after a served start (the load fix's check, 12 settings), every identity and every installed
  function equal (section 11).
- **The load hook:** the removal line's three namespaces load at every start, after every stored function's namespace
  (section 11).

**The gates of this state on the merged head:** section 11.

**Open with every option off:**
- **Option B's removal workers (9.8.4):** predates every branch, the one branch included. It is not a difference this
  branch makes.

**Open with an option on, from the ninth review (neither holds the merge):**
- **(a) Low, the replay rule on:** this line's decline check (`removal-commit/decline-check!`, in `main`) runs before
  the save line's `account-claims/guard!` (in the writers), so a gateway that `guard!` would refuse records the
  declined command first. The fix is to call `guard!` first. It is a line, but the rule-on gates would have to run
  again on exactly their listed failures; not done in this step.
- **(b) Low:** the save line's stored-ID inventory (`s6/stored_ids_gate.clj`) matches `account-claims/stored-ids` and
  `encode`, not `account-claims/stored-command`. So `declined-keys`, which stores a declined command in that form, is
  outside the list updated in 9.9. The save line's inventory is not changed here.
- **Rows 1 and 2 per account:** above.

## 1. The merged rule for a save framed before a removal

This follows the save line's third review (`s5/REVIEW-3.md`, section 2). Its comparison of the two rules:

| Case | Save line | Removal branch | Right |
| --- | --- | --- | --- |
| The SDK's replay across a removal (a fresh source) | declined (first source) | stored (own source) | save line |
| The same command sent again after the decline | stored | declined (recorded) | removal branch |
| A new value long after a removal, first attempt optimistic | declined (null first source) | stored with its stamp | removal branch |

**The rule on this branch, with the replay rule on** (`TX2_REMOVAL_PER_ACCOUNT=1` or `TX2_REMOVAL_REPLAY_RULE=1`):

1. **A save is framed at the earliest point it states.** The points are its first attempt's source (`frameSourceK`,
   which every replay carries), its own source (`sourceK`), and the removal stamp it holds (`removalSeen`; on a replay,
   the first attempt's).
2. **When it is declined.** A save is declined (409 `ErasureReplayDeclined`) when a removal that names a protected
   value it writes is later than any point it states:
   - against a source, the comparison is by the removal's published position;
   - against `removalSeen`, by the removal's sequence.
3. **When it counts as framed before every removal.** This applies to a save that states none of the points, and to
   a replay whose first attempt stated no source (`frameSourceK` null) and that carries no stamp. The SDK always
   states one: an optimistic commit carries `removalSeen` when its client holds a stamp, else `frameSourceK` (the
   newest position it saw; since the stamp fix, 9.8.2), and a replay carries the first attempt's.
4. **A declined command is recorded,** whatever the save stated, once per command. Every later save under it is
   declined. A new command is a new save.
5. **The writers do not judge `frameSourceK` again.** `removal-commit/decline-check!` runs before the save on both
   writers' paths, and `after-refusal` runs after a refusal at the serial point, including the save line's own
   `ErasureReplayDeclined` for a creation racing a removal. Both use the rule above. The writers then see the request
   without `frameSourceK`, so the save line's own check (`storage/replay-frame-check!`, first source only) does not
   decline a replay the merged rule lets through. That was the save line's R3-6.
6. **With the replay rule off (every option off),** the save line's own rule answers, as on the one branch. No stamp
   header or `removalStamp` is sent.
   - **Since its fourth pass** (`9f210018f`, merged here in `1be3efbab`): `frame-check!`, `declined-check!` and
     `record-declined!`. That is nearly the merged rule: the earliest stated position, or the stamp read, and a
     declined command recorded when the save stated its frame.
   - **Until then (the third pass):** a replay was judged by its first source only, a null first source counted as
     before every removal, and no command was recorded.

**The SDK** (`DatomicStorageAdapter.ts`):
- `wire()` carries `removalSeen`;
- a replay carries the first attempt's `removalSeen` beside `frameSourceK`;
- on `ErasureReplayDeclined` it reads the head once and throws `WriteError` (the save line's handler). It never sends
  the declined save again.

**Creations and import frames follow the merged rule (since the eighth pass, M1 of the seventh review).** Until
`c01f2f0c4` the creation option's `subject-create/removed-creation?` (`TX2_SUBJECT_CREATE=1`) judged a creation by its
own `sourceK` only, so a creation or import frame with no `sourceK` was declined whenever any removal had named its
family, even when its `frameSourceK` or `removalSeen` was later than the removal (3 of the review's 27 combinations).
With the replay rule on it now asks `removal-commit/creation-removal`: the same `frame-tests` over the save's
`sourceK`, `removalSeen` and the original request's `frameSourceK` (`*frame-input*`, bound by `main.clj` before the
writers strip it). With the rule off the old check answers, unchanged. Section 5 has the test.

## 2. What the merge kept

- **The save line's `write-status`** in both of `main.clj`'s catch handlers (an unrecognised failure of a write route
  is 503 `OutcomeUnknown` when undecided, never 400; F1 of the save line).
- **In front of it:** the removal branch's handling of an authority fault (a lost PostgreSQL session is a typed 503).
- **The N3 reply rule:** a typed refusal keeps its own message, and anything else answers a fixed text.
- **Load order.** The several-owners and creation namespaces load after every other stored-code namespace, and the
  removal scope loads after them (`storage` and `main` require it last).
- **The planners.** The one-owner, several-owners and creation planners fence on `removal-scope/fence-seq`.
- **The import's families** beside the per-account entry in `privacy/apply-entry`.
- **R3-2, route 2.** The removal route refuses a command ID that begins with the reserved account prefix (400
  `InvalidValue`, `account-claims/check-ids!`). A removal can no longer take an account's scoped command ID first.
  The check is in `main.clj`'s removal route, not in `erase!`, so a pending removal from before this build still
  completes.
- **E4 of DX-ERA4's gate (e), from the removal branch (`383db77d1`, its page section 20.8).** Another account's write
  was refused 503 `ErasureFrontierUnavailable` while a removal published: the replay rule read the log without a
  retry, and `privacy/cut` compared the head it read with a newer head this gateway had verified meanwhile. The merge
  takes both fixes (the cache read before the log; the rule's attributes from the stored policy) and the forced test
  `cut-read-race`. The save line's own cut read (`storage/removal-race-declined?`) runs on databases guarded
  database-wide only (`d224cb7d7`), where every request already waits for a pending removal.
- **A text for the race decline.** `reply/commit-message` gives the save line's mapping of a creation racing a removal
  (`ErasureReplayDeclined`) a fixed text instead of the generic one.

## 3. Stored-function identities

`s3/idents.clj` on this branch against the one branch's head `8a362ac38`, in all 8 writer settings (base, server,
server-wide, server-wide-hints, serial-retire, owner-head, several, create):
- **66 of 66 shared identities equal,** the several-owners and creation functions included;
- **two new keys,** the removal fence's.

This needed the removal branch's fix of section 20.3 of its page (`710f27d12`).

## 4. Gates

Every run below is on `ae82b8984` (this branch with the removal branch's `383db77d1` merged), from a frozen worktree of
that commit.

**The save line's gates** (`era6/save-line-gates.sh`; the source and the tests archived from the commit):

| Gate | Replay rule off (every option off but the save line's) | Replay rule on |
| --- | --- | --- |
| `attack2_gate` (the second review), 3 settings | 24, 64, 55 passed, 0 failed | the same |
| `outcome_gate`, 3 settings | 426 of 426 each | the same |
| Stored-form gate (`stored_ids_gate`), 4 settings | 109 of 109 each | (run with the rule off) |
| `attack3_gate` (the third review), 7 settings | the save line's own failures only (below) | the save line's own failures, minus R3-3 |
| `attack3_era` (the removal branch's rule), database-wide and per account | 5 passed, 3 failed each: the same 3 on the removal branch's own `03bb49cd3` (replays of the old protocol, with no first source) | (the rule is on in this gate) |

**What `attack3_gate` still fails, test by test**, against the save line's head `cdfc70e02` with the same tests:
- the same on both: R3-1 (`a-reopen-with-another-commit-hash-restores-the-old-ident`, 7 settings;
  `a-reopen-by-a-real-other-general-writer`, 2), R3-2 route 1 (`one-account-against-anothers-command-ids-with-the-setting-on`,
  7), R3-4 (`an-import-chain-across-the-transition`, 1), R3-6 (`r2-2-an-optimistic-replay-against-an-old-removal`, 7:
  the merged rule declines it, section 1 item 3), `r2-2-race-on-each-writer` (2, the general writer: the removal waits
  for the save, by design);
- **passing here, failing on `cdfc70e02`**: R3-2 route 2 (`a-removal-takes-an-accounts-scoped-command-id`, 7 settings,
  both rule settings), and with the rule on R3-3 (`r2-2-replays-across-a-removal`, 7).

**The removal branch's gate** (`era2/gate.sh`, all six removal reviews' tests and `cut-read-race`), 15:02 to 15:34:

| Phase | Result |
| --- | --- |
| Paired native log (reference: the one branch's `8a362ac38`, twice; this gateway off, per account, commit) | every option off: every datom identical to the one branch. Per account and commit: identical once the recorded decline is left out; the workload's import replay with no frame source is declined and its command recorded (section 1, item 4): 11 datoms per run, where the removal branch alone writes none. Replies identical on every arm (md5 `2caaf1e83af2`) |
| (a) the paired run with a save that says nothing about its frame, of a removed subject's protected value | every option off against the one branch: every datom identical, replies identical, the case answered 200 on both |
| Interleavings (`gate.clj`) | database-wide 572 checks, per account 2,472, subject 10,746, commit 10,720, the rule-off case 19: 0 failed |
| The six reviews' attacks and fuzzers (`era3`, `era3b` to `era3f`, every arm) | 0 violations; E9 2 of 2 (the derived-copies branch's, reported, not counted) |
| Reply texts, failure lines, the B2 review's scenarios, B2 | file 9 of 9 (off, on), PostgreSQL 15 of 15; 10 of 10; file 43 of 43, PostgreSQL 43 of 43; every mode 0 failed |
| Gateway suites (base off; this off, subject, commit) | 76 tests, 71,170 passed, 0 failed, 1 error on every arm, the base included |

The run's exit status was 1: the gate's paired condition was the removal branch's (no decline datom on any arm). The
condition is now this branch's (`era2/gate.sh`, `[DX-ERA6]`: 0 datoms with every option off, exactly 11 per run per
account, every other datom identical); applied to that run's own `paired.txt` it passes. The source is unchanged.

**The mixed fuzzer `fuzz8`** (`era3/attack8.clj`: saves of the save line's kinds, with and without a first source and
a stamp, sent and sent again, against removals at random points; the merged rule on), 40,000 schedules per boundary,
four chunks of 10,000 each (seeds differ; sealed and unsealed alternate), on the frozen worktree:

| Boundary | Chunks (oracles, violations) | Total |
| --- | --- | --- |
| The log's (per account, seeds 8101 to 8104) | 79,915; 80,043; 79,943; 80,065; 0 violations each | 40,000 schedules, 319,966 oracles, 0 violations |
| The commit (subject check, seeds 8201 to 8204) | 79,912; 80,088; 80,129; 79,943; 0 violations each | 40,000 schedules, 320,072 oracles, 0 violations |

**Stored-function identities** (`s3/idents.clj`, every option off, 8 writer settings) against the one branch's
`8a362ac38`: 66 of 66 shared identities equal in every setting; the two new keys are the removal fence's.

**R3-2 route 2, for the save line's builder:** the removal route now refuses a command ID with the reserved account
prefix (`main.clj`, `account-claims/check-ids!` on the erase route; section 2). It is on this branch, not on the save
line's.

## 5. The eighth pass: the seventh review's findings

The seventh review (`era3/REVIEW-7.md`, on `exp/DX-ERA3-removal-review` `7da3ca3b3`) tested this branch's
`674300b17` and the removal branch's `383db77d1`. Its tests are on this branch since `a33c88218` (`era3/review7.clj`,
`review7b.clj`, `idents7.sh`, `paired7.sh`, `stack6.sh restore-live`; `era3/run.sh` modes `r7`, `r7b`, `s5a3`,
`ERA3_PG=1`). This branch is now the reconciled branch: the removal branch's own page is
`era2/REMOVAL-PER-ACCOUNT.md`, here too (sections 19.1, 19.3 and 20.5 corrected in this pass).

| Finding | The fix | Commit | The test |
| --- | --- | --- | --- |
| **R5** (high): 4 of the 10 ways a removal is answered 200 printed no `triplex.removal-acknowledged.v1` line, so step 5 of the restore procedure could miss a lost removal | `removal-ack/acknowledged!` is called by every way a removal is answered 200 or published: its own request, its client's resend, the catch-up from the data (another removal, a read, the rebuild route), the rebuild route writing a missing log whole, and both database-wide sites. One line per removal per process. With `TX2_REMOVAL_ACK_JOURNAL=<file>` the removal is appended to that file and forced to disk (SYNC) before its client is answered 200, once per removal. The file lives on a volume outside the Datomic storage's and the authority's backup sets, so a restore of both cannot roll it back. A failed append answers 503 `RemovalAcknowledgementUnavailable`. The start check compares the file with each protected database's log and prints `RemovalAcknowledgedLost` naming the lost commands; a lost record is resolved once a removal of the same selectors acknowledged at or after it is in the log (step 5's resend under a new command) | `827edd4e4`, the resolution in the next commit | `review7.clj` `r5` (all 10 ways), `gate.clj` `ack-journal` (journal arms off, per account, commit: one record per removal whichever step published it, the start check names exactly the lost commands, each resend resolves its own) |
| **R2** (high): any caller could add a protected attribute holding numbers; every account's saves of it were then 400 `ProtectedTypeUnsupported` for good | `protect!` scans the live rows for each attribute it would add and refuses one holding a value other than a string (409 `ProtectedTypeUnsupported`, naming it), nothing written. Who may call the route is written down (removal page 19.1): the owning service and an operator only, enforced in front of the gateway | `827edd4e4` | `review7.clj` `r2` |
| **R3**: a name only the log's copy lists stopped every account's writes (503 `RemovalPolicyBehind`); the only way out, the restore route, protected the name for good | Only a save that writes such an attribute, and a removal, wait (503 `RemovalPolicyBehind` naming the attributes); every other save and every read is served. New operator route `POST /v2/db/{db}/removal-policy-copy-drop {"attributes": [...]}` drops a name from the copy when the stored policy lacks it and no removal in the data or the log removed its values; it prints `triplex.protection-policy-copy-dropped.v1`. The start-check line names the attributes (`copyOnly`, `storedOnly`) | `827edd4e4` | `review7.clj` `r3` (the drop before the restore route), `attack7.clj` P3 (adapted: the missing attribute's save 503, another attribute's save served) |
| **R6 = M4 = the save line's F1** (medium): a stored save sent again after a removal was 409 `ErasureReplayDeclined` while its operation read `committed` | `removal-commit/already-stored?` looks up the operation (`:triplex.tx/operation-id`) and each claim's command (account-scoped too) before `decline-check!` and `after-refusal` decline; a save already stored answers as with every option off (409 `OperationDuplicate`, which the SDK resolves by reading the receipt) | `c01f2f0c4` | `review7.clj` `r6`, `review7b.clj` `m4` |
| **M1-c, the creation rule**: creations and import frames with no `sourceK` were declined even when `frameSourceK` or `removalSeen` was fresh (3 of 27 combinations) | Section 1: with the replay rule on, `removed-creation?` asks `creation-removal` (the merged rule's `frame-tests`) | `c01f2f0c4` | `review7b.clj` `m1` (27 combinations on every writer, creation and import included) |
| **M3, the V4 reversal** (low, by design) | Written down: removal page 19.3's correction (what a declined save writes, the bound, the pre-emption and account-scoped IDs) | page | `review7b.clj` `m3`: reported, by design (2 per mode) |
| **The restore procedure** | Removal page 20.5: step 2 the journal; step 3 stop every gateway before the restore and start them after (a running gateway's Datomic peer keeps the pre-restore data, `restore-live`); step 4 reads `copyOnly` and may drop a name first; step 5 resends each lost removal under a new command | page | `stack6.sh` (D1, D3, D3b, D6) and `restore-live` |

**First results on `827edd4e4`** (`era3/run.sh`, frozen worktree, evidence `DX-ERA6/eighth/`):

| Run | Mode, phases | Oracles | Violations |
| --- | --- | --- | --- |
| `a-on` | per account, file, `r1` to `r6` | 50 | 1: R4 log-put-back's "the next read is served", which the review withdrew |
| `a-subject` | the subject check, file, `r1` to `r6` | 50 | the same 1 (withdrawn) |
| `a-pg-on` | per account, PostgreSQL, `r1 r4 r5 r6` | 34 | 0 |
| `b-rule`, `b-on`, `b-commit` | the rule on database-wide, per account, the commit boundary; `m1 m3 m4` | 22 each | 2 each, all M3 (by design) |

## 6. The merge of the one branch's head, and the gates on it

**The merge commit is `e50615a10`.** It merges `origin/exp/DX-INT1` at `efee27905` into this branch (first parent
`d500015e7`). At 18:24 EST none of the three merges still landing that day was on the one branch (`09730f887`,
`cc5656aa2`, `a6f89a409`; `git merge-base --is-ancestor`: no for each), so this merges the head found.

**What the merge carried:**
- the index hints' namespace (`index_hints.clj`, its 4 stored identities);
- everything else this branch lacked: the question reader, the cross index, `omit-protected`, `uncached`, the removal
  drops, `reach-late`, `batch`.

**The conflicts and how each was resolved:**

| File | Resolution |
| --- | --- |
| `main.clj` | the one branch's late namespaces in its order, the removal scope last; `route-handler-routed` keeps `query-string`; the question reader's guard runs inside N1's last-answer guard; the protection route refuses a declared attribute (`cross-find`) before either rule's declaration |
| `privacy.clj` | the one branch's drop hook first, then the E4 order (the verified head read before the log) |
| `storage.clj` | the union of the codes passed through |
| `subject_save.clj` | the one branch's `small-op` var; the removal fence left out of the check |
| `envelope.clj`, `failures.clj` | this branch's (X3, F1 of the B2 review) |
| `DatomicStorageAdapter.ts` | the same imports, in the one branch's order |
| `ha1/local.ts` | the one branch's two new holders |
| `b2r/REVIEW.md` | the one branch's section 7 |

**One change beyond the conflicts:** `removal_repair.clj`. The key pass's re-read advances the verified-head cache
outside `privacy/cut`, so it now calls the entity cache's drop hook, as `cut` does. Without this, a removal accepted
there would leave the parsed entities it names in the one branch's entity cache.

**Stored-function identities on `e50615a10`** (`era3/idents7.sh`, the tools from `efee27905`, 11 writer settings)
against the one branch's head `efee27905`:
- **70 of 70 equal in every setting:** 0 differ, 0 missing;
- **2 new keys:** the removal fence's.

The pre-merge head `d500015e7` (the switches included) has 66 of 70 equal in every setting, the index hints' 4
missing, the same 2 new keys. The switches moved no identity.

**The TypeScript** of `packages/datomic` type-checks on the merge (`tsc --noEmit`, no errors).

**The paired native log on `e50615a10`** (`era3/paired7.sh`, the tools from `e50615a10`), against the one branch's
`efee27905` run twice (stable):

| Arm | Native log | Replies |
| --- | --- | --- |
| every option off (`e50615a10`, and `d500015e7` before the merge) | identical datom for datom (unsealed 653, sealed 698) | identical (md5 `3d94b2f60622`) |
| per account with the subject check, and the commit boundary (both commits) | identical once the recorded decline is left out: 11 datoms per run (section 1, item 4) | identical |
| a save that says nothing about its frame, of a removed subject's protected value, every option off | identical datom for datom (673, 723) | identical (md5 `e028e3b04884`); the case answered 200 on all three |

### 6.1 Every check that fails, by name, and why

**A finding no review covers (reported first).** `s5/attack3_era.clj`'s `r2-2-replays-across-a-removal` fails on
this branch with the replay rule on (`era-server`, `era-per-account`).
- **The case:** a save refused for another reason (CasConflict), then a removal of its subject, then the replay. The
  replay carries the same command, a fresh source and no `frameSourceK`, which is the protocol of an SDK older than
  the save line.
- **What happens:** the replay is stored with the value chosen before the removal (`sdkReplay [200 nil]`,
  `storedAfter "value chosen before"`).
- **Why the rule cannot catch it:** the merged rule judges a replay by its first attempt's source only when the
  request carries it. A replay without it cannot be told from a new save after the removal.
- **Who is exposed:** the SDK on this branch always sends `frameSourceK` on a replay (`attack3_gate`'s
  `r2-2-replays-across-a-removal`, with it, passes with the rule on). With every option off, the one branch stores
  the same replay.
- **What would close it:** the gateway would have to refuse a replay that states no frame from a client that should
  send one, which needs a protocol version on the request. Not built.

**How a step now passes.** A step passes only when exactly the listed checks fail, each in the form its review
describes, and every other check passes. A different failure, or a listed check passing, fails the step.
- **The review cases and fuzzers** (`era3/run.sh`): `era3/expected-failures.json`, checked by `era3/expected.py`.
- **The save line's gates** (`era6/save-line-gates.sh`): `era6/expected-save-line.json`, checked by
  `era6/expected_save_line.py`.
- **The removal gate's E9 arm** (`era2/gate.sh`): `era3/expected-failures.json` too.

| Check (test name) | Where it fails | Kind | The review's words |
| --- | --- | --- | --- |
| R4 "the next read is served", case `R4 ... log-put-back meanwhile, log, file` | `r7` per account and subject check, file authority | withdrawn by the seventh review | REVIEW-7, notes on the table: "R4's third oracle is withdrawn, not counted as a break. On the log's boundary a log really put back during the held read is refused (503 `RemovalLogBehind`) for that read and for the next one, until the rebuild route." The detail shows both reads 503 `RemovalLogBehind` |
| M3 "a caller's save of its own subject is not declined because another caller used its command first", fast and general writers | `r7b`, every mode | by design (low) | REVIEW-7 Part B, 3: "M3, the V4 reversal (low, by design) ... A caller that sends a declined save under a command ID another caller will use makes that caller's save declined (409). With every option off the same pre-emption exists in another form ... 409 `OperationDuplicate`." Checked in the form for the rule's state: 409 `ErasureReplayDeclined` with the 13, 60 and 3 datoms when on, 409 `OperationDuplicate` when off |
| E9 "derived copy recorded before the removal", unsealed and sealed | `era3e9-on` | **open finding** (High against TARGETS 7.3), owned by the derived-copies work | REVIEW-2, E9 |
| `a-reopen-with-another-commit-hash-restores-the-old-ident` (7 settings), `a-reopen-by-a-real-other-general-writer` (2) | `attack3`, the account setting on | **open finding** R3-1 (High) | REVIEW-3, R3-1; "keep the setting off everywhere until R3-1, R3-2's removal route and R3-4 are fixed" |
| `one-account-against-anothers-command-ids-with-the-setting-on` (7) | `attack3`, the account setting on | **open finding** R3-2 route 1 (High); route 2 is fixed here | REVIEW-3, R3-2 |
| `an-import-chain-across-the-transition` (1) | `attack3-accounts-on-import` | **open finding** R3-4 (Medium) | REVIEW-3, R3-4 |
| `r2-2-replays-across-a-removal` (7) | `attack3` with the replay rule off only (passes with it on) | **open finding** R3-3 (Medium) with the rule off, as on the one branch; decision (i) closes it | REVIEW-3, R3-3 |
| `r2-2-an-optimistic-replay-against-an-old-removal` (7) | `attack3`, both rule settings | by design (low, admitted cost) | REVIEW-3, R3-6; REVIEW-7: "the one failure is R3-6, the merged rule's item 3 by design" |
| `r2-2-race-on-each-writer` (2, the general writer) | `attack3-accounts-on-general`, `-nopred` | test artefact the review explains | REVIEW-7: "the gate's `at-submit` hook calls the removal on the save's own thread ... A removal from any other thread waits on the monitor and then removes the value" |
| `attack3_era`'s `r2-2-an-optimistic-save-against-an-old-removal` (2) | `era` | behaviour the review rates right (the test asks for 200) | REVIEW-3, comparison row 3, the removal branch's column, rated right: "... then refused `CasConflict` by the writer, which the SDK replays (not chased)". The detail must show `withTheStamp [409 "CasConflict"]` |
| `attack3_era`'s `r2-2-replays-across-a-removal` (2) | `era` | **finding no review covers** (above) | none |

**One oracle corrected in this pass (the builder's own): fuzz7's P3, `fa71ac485`.** The eighth review is asked to
rule on it.

- **What P3 is for.** In each fuzz7 schedule a policy event can leave the stored policy without an attribute the
  log's copy lists. In that window a save of the missing attribute must wait: a typed 503, never stored, never a
  400.
- **The form before this pass** (`71b70ac26`):
  `(and (= 503 (first window-save)) (= 503 (first window-rm)))`. Any 503 for the window's save and removal. Then
  every save of the database waited (R3).
- **The stricter form** (this pass's first adaptation for R3, `827edd4e4` to `6bc0ca5d8`):
  `(and (= [503 "RemovalPolicyBehind"] behind-save) (= 503 (first window-rm)))`.
  - **It asserted:** a save that writes the missing attribute is answered exactly 503 `RemovalPolicyBehind`.
  - **Beside it, unchanged:** a save of another attribute is not held by the missing one (`(not= [503
    "RemovalPolicyBehind"] window-save)`).
- **The corrected form** (`fa71ac485`):
  - **The save:** 503, and its code is `RemovalPolicyBehind`. When the event put the log back behind the data
    (`:log-put-back`, `:both-put-back`), the code may also be `RemovalLogBehind`.
  - **The removal:** a typed 503.
- **Why the stricter form was wrong.**
  - **Two states at once.** `:authority-restore` puts the removal log back to the copy an earlier schedule saw, so
    the log is behind the data. In that state the gateway refuses every request on the database 503
    `RemovalLogBehind` until the rebuild route: the restore procedure's step 1 and step 4.
  - **Which check runs first.** That refusal comes from the request's cut, before the write path's per-attribute
    policy check. So the save of the missing attribute waits with `RemovalLogBehind`. The window's read and its other
    save get the same code. The removal route checks the policy first and answers `RemovalPolicyBehind`.
  - **Why it only showed now.** Since R3, `served` no longer marks every write of the database refused. The only
    thing that changed is which typed 503 the save gets. It still waits, nothing is stored, and the value is not
    answered.
  - **The rule.** The oracle has to accept the refusal the restore procedure prescribes for the state the event
    created.
- **Not weakened elsewhere.**
  - A `:data-restore` or `:add` event, which leaves the log as it is, must still answer exactly `RemovalPolicyBehind`.
  - P1, P2 and P4 are unchanged.
  - A 200 or an untyped answer still fails P3.

**Schedule 318, worked through.** It is the first of the 91: chunk 1 of the log's boundary, seed 7501, sealed, block 3,
whose attributes are named `:p3001` and up. The recorded detail, in order:

| Step | What happened |
| --- | --- |
| before the event | the block had added `:p3001` to `:p3005` (each answered 200); `:p3006` was in the log's copy and not in the stored policy |
| the event | `:authority-restore`: the log put back to the copy the previous schedule saw (`:log-put-back`); `behind` = `[":p3006"]` |
| the window's save of another attribute | 503 `RemovalLogBehind` (the log is behind the data) |
| the window's save of `:p3006` | 503 `RemovalLogBehind`. The stricter form wanted `RemovalPolicyBehind` here: **the violation** |
| the window's removal of a fresh subject | 503 `RemovalPolicyBehind` |
| the window's read | 503 `RemovalLogBehind` |
| the restore route | 503 `RemovalLogBehind` (step 4: rebuild first) |
| the rebuild route | 200 |
| the restore route again | 200; it adds `:p3006` to the stored policy from the copy |
| the window's removal sent again | 200, its value masked (P4 held) |
| after | stored policy and copy both `:v` and `:p3001` to `:p3006` (P1 and P2 held) |

**How `:p3006` reached the log's copy and not the stored policy.** A traced rerun of the same first 400 schedules
(`f7-trace318`, `ERA3_F7_TRACE=1`, seed 7501, sealed) reproduced schedule 318 exactly: `behind [":p3006"]` and the same
four window answers. Each schedule's event uses `earlier`: the stored policy and the log as they were at the start of
the previous schedule.

| Schedule | Event | The stored policy | The log's copy |
| --- | --- | --- | --- |
| 316 | `:add` `:p3006`, 200 | `:v`, `:p3001` to `:p3006` | the same |
| 317 | `:both`: the policy and the log set back to the start of 316 (before the addition), and the fuzzer's record of additions with them | `:p3006` gone | `:p3006` gone |
| 318 | `:authority-restore`: the log alone put back to the start of 317, when it still listed `:p3006` | without `:p3006` | **with `:p3006`** |

So at 318 the authority is restored to a later point than the data. Two things are true at once:
- **The log's copy is ahead of the stored policy in attributes:** `:p3006`, the R3 state.
- **The log is behind the data in removals:** the removals of schedules 317 and 318, which the restored log lacks.

This is the case the restore procedure orders. Step 4 says to rebuild first: the restore route answers 503
`RemovalLogBehind`, then the rebuild route answers 200. The restore route then adds the copy's `:p3006` back (200), as
step 4 says for a name added through the protection route and lost with a data restore. Until the rebuild, every
request waits with `RemovalLogBehind`, the save of `:p3006` included, which is what the corrected P3 accepts. The
stricter form expected that save to carry the attribute's own code, `RemovalPolicyBehind`.

**The rerun.** The 91 were all in chunk 1 of the log's boundary (all `:authority-restore`). That chunk was stopped
and fuzz7 rerun in full with the corrected form: chunk 1 again (seed 7501), 164,663 oracles, 0 violations.

### 6.2 The gates on the first merge commit `e50615a10`

Gateway source: that of `e50615a10`. Every run is from a frozen worktree (`e50615a10`, `6bc0ca5d8` or `fa71ac485`;
the last two change lab files only). At most two heavy jobs ran at a time. Evidence: `DX-ERA6/eighth/`.

| Gate | Result |
| --- | --- |
| Identities (`idents7.sh`, 11 settings) against `efee27905` | 70 of 70 equal in every setting, 2 new keys (the removal fence's) |
| Paired native log (`paired7.sh`) against `efee27905` | every option off identical datom for datom, replies identical; per account and commit boundary identical but the 11 recorded-decline datoms per run; the source-less case 200 as on the one branch then |
| `era2/gate.sh` (paired, interleavings, the six reviews' attacks, suites, lines, replies, B2, B2R, the journal arms, the switches) | exit 0. Interleavings 583, 2,484, 10,758 and 10,732 checks, 0 failed. Attack arms 46,165 oracles: the 2 E9 checks failed as listed (open), every other one passed. Suites 76 tests, 71,174 passed, 1 error on every arm and on the one branch (`http-route`). B2 and B2R 378 checks, 0 failed |
| The seventh review's cases (`r7`, `r7b`, file and PostgreSQL) | exactly the listed checks failed (R4's third oracle, M3), every other one passed |
| The save line's gates (rule off, rule on) | exactly the listed tests failed (the list of that commit) |
| Restore stacks: `stack6` × 4, `restore-live` × 2 | exit 0 each; no removed value answered on any live-restore read |
| SDK end to end, log and commit boundary | 13 of 13, 16 of 16 |
| fuzz7, 40,000 schedules per boundary | log 644,413 oracles, commit 644,597, move 644,967: 0 violations (P3 corrected first, 6.1) |
| fuzz8, 40,000 per boundary | log 320,046 oracles, commit 320,112: 0 violations |

### 6.3 The second and third merges: the one branch's 2ce636613 and 65a851d1b

The three merges still landing on 2026-11-25 (`09730f887` N1, `cc5656aa2` the ID allocator, `a6f89a409` the Publish
line), then the save line's fourth pass (`9f210018f`, the account setting off), reached `origin/exp/DX-INT1` after
`e50615a10`. They are merged in two commits:

- **`e98bd5bd8`, the one branch's `2ce636613`** (the three merges).
  - **The Publish line's merge conflicted with nothing here.** Its `writes.ts`, `ha1/local.ts` and join layer were
    already resolved on the one branch.
  - **The conflicts were N1's:**
    - `envelope.clj`: the one branch's `key-pool/take-key-refilled!` (the same fill on demand, a failed fill counted
      and logged); this branch's copy in `removal_repair.clj` removed;
    - `reply.clj`: this branch's version (N1's message with a `where` argument, and the decline text);
    - `main.clj`: this branch's two catch handlers (N1's fixed texts, the removal paths in front);
    - `storage.clj`: this branch's set of codes passed through, which holds the one branch's.
- **`1be3efbab`, the one branch's `65a851d1b`** (the save line's fourth pass merged there).
  - **The save line's three checks are kept on the replay rule's off path.** The fourth pass replaced
    `replay-frame-check!` with `frame-check!`, `declined-check!` and `record-declined!`. As the fourth save line review
    tested (REVIEW-4 R4-3, its corrected trial merge `9fe2e5f02`, compared here and not merged), all three run on the
    off path, each behind `(when (not replay-rule) …)`.
  - **With the rule on,** the merged rule's `decline-check!`, `after-refusal` and `decline!` judge and record, using
    the same attributes.
  - **Compared with `9fe2e5f02`:** `storage.clj`, `subject_create.clj` and `privacy.clj` are equal but for comments.
  - **The one conflict, `DatomicStorageAdapter.ts`:** this branch's lines, as `9fe2e5f02` takes them. A replay states
    its first attempt's `frameSourceK`, and every attempt states the removal stamp it held (`removalSeen`; an
    optimistic attempt reads it first).
  - **What is not taken:** the save line's `frameSourceK` for an optimistic first attempt. `removalSeen` already
    states that frame, and a position seen before the stamp was read could decline a save for a removal the stamp
    already covered.

Results on `1be3efbab`: 6.4.

### 6.4 The gates on the second merge commit `1be3efbab`

Gateway source: that of `1be3efbab`. Runs are from frozen worktrees at `4f553e63a` and `9d08319cd`, which change lab
files and the page only.

| Gate | Result |
| --- | --- |
| Identities (`idents7.sh`, 11 settings) against `65a851d1b` | 70 of 70 equal in every setting, 0 differ, 0 missing, 2 new keys |
| Paired native log against `65a851d1b` | every option off identical datom for datom, replies identical; per account and commit boundary identical but the 11 recorded-decline datoms; the source-less case now 409 `ErasureReplayDeclined` on this branch and on the one branch alike |
| The save line's gates, rule off (21 logs, the review's `r22` included) | exactly the 7 listed failures: the general writer's race (2), R4-9 in `r22-era6-rule-on` (1), `attack3_era` (4). `r22` in `era6-rule-off`: 23 of 23, as REVIEW-4 found on `9fe2e5f02` |
| The save line's gates, rule on (13 logs) | exactly the 9 listed failures: R4-9 in the 7 `attack3` settings, the general writer's race (2) |
| The seventh review's cases (9 runs) | exactly the listed checks failed. `b-off`'s step failed first because M3 now passes with every option off (the fourth pass records no declined save that states nothing). M3 is now listed with the rule on only (`8fb5f87c2`) |
| `era2/gate.sh`, full | exit 1, on 5 checks only (`gate-plain`, `switch-i-default`, `switch-i-optout`); every other arm as on `e50615a10`. The 5 checks held the save line's third-pass answers for every option off. Rewritten to the fourth pass (`9d08319cd`) and run again with every switch arm (`gate-ruleoff-9d08319cd`): every arm 0 failed |
| Restore stacks: `stack6` × 4, `restore-live` × 2 | exit 0 each |
| SDK end to end (the SDK of `9d08319cd`, `packages/` equal to `1be3efbab`'s; the core package rebuilt) | 13 of 13, 16 of 16 |
| fuzz7, one chunk (10,000 schedules, log boundary, seed 7801) | 164,920 oracles, 0 violations |
| fuzz8, one chunk per boundary (10,000 schedules each) | log 80,144 oracles, commit 79,901: 0 violations |

## 7. The owner's decisions of 2026-11-25: three switches, none turned on

Each decision is one commit behind its own switch. Each switch's default is one line in `removal_commit.clj`, `false`
in this pass. Turning a decision on means changing that line to `true` (the owner approved this once reviewed). Its
environment variable reads `1` (on) or `0` (off) whatever the line says. `era2/gate.sh` phase `switches` tests each flip on a
private copy of the source with only that line changed (`flip`, the changed line recorded in `flips`), and
`gate.clj` `owner-switches` fails an arm whose switch did not read what the arm expects.

| Decision | Commit | Default line | Variable | Tested by (`switches`, on `d500015e7`, all passed) |
| --- | --- | --- | --- | --- |
| (i) the replay rule on by default | `24677b8e6` | `(def replay-rule-default false)` | `TX2_REMOVAL_REPLAY_RULE` (now also `0`) | flip: unset on (database-wide 19 checks), `=0` off (20), per account with `=0` still on (23); this branch unset off (20); the paired native log with the flip |
| (ii) the 30-second completion worker under the database-wide rule | `113d7660f` | `(def worker-database-wide-default false)` | `TX2_REMOVAL_WORKER_DATABASE_WIDE` | flip: the age 30000, `=0` nil; this branch unset nil, `=1` 30000; B2 database-wide on the flip (20 checks: the worker completes the pending removal) and with `=0` (16: it does not) |
| (iii) protected attributes on an unsealed database refused outside tests | `d500015e7` | `(def protection-sealed-only-default false)` | `TX2_PROTECTION_SEALED_ONLY`; test-only `TX2_PROTECTION_UNSEALED_FOR_TESTS=1` | `gate.clj` `sealed-only` on the flip, database-wide (15) and per account (16); `=0` (12); the override (13); this branch unset (12); the whole per-account gate on the flip with the override (2,485 checks, 0 failed) |

### 7.1 What turning (i) on changes

**[Ninth pass]** The line is now the default of the permission to turn a database's rule on (9.2): with it flipped,
each process turns the rule on at a protected database's declaration and before its first protected save, once per
database, for good. Items 6 and 7 below change accordingly: the paired log with the flip equals this branch with
`TX2_REMOVAL_REPLAY_RULE=1` datom for datom, and the one branch's once the rule's value and the declined import's
record are left out (`era2/gate.sh` `ERA2_PAIRED_FLIP_I`, a digest that numbers transactions and entities by
appearance); `=0` withholds the permission and turns no database's rule off.

On every protected database guarded database-wide (per account the rule already runs):
1. **Which saves are declined changes little since the save line's fourth pass.** With the rule off, that pass's rule
   already declines a save framed before a removal and records its command (section 1, item 6). What differs with the
   rule on:
   - **R4-9:** a replay whose first source is null and which carries no stamp is declined; with the rule off it is
     judged by its own source.
   - **Declined commands are recorded per account;** with the rule off, command IDs are database-wide unless the
     account setting is on.
   - **The judging moves** to `removal-commit`: `decline-check!`, `after-refusal`, `already-stored?` and the creation
     rule.
   (Before `1be3efbab` the rule off stored a save that stated nothing; see 6.3.)
2. **Its command is recorded.** The record's schema is written once per database (9 datoms, 10 with the
   transaction's instant). Each newly declined command adds 3 datoms. On the paired workload: every datom equals the one
   branch's except 11 per run (`ERA2_PAIRED_FLIP_I`: identical, `[11, 11]`).
3. **Every answer on a protected database carries `x-triplex-removal-stamp`,** and the erasure frontier carries
   `removalStamp`. Today neither is sent.
4. **The writers see requests without `frameSourceK`.** The save line's own replay check (first source only) no longer
   judges; the merged rule does. Creations and import frames follow the merged rule.
5. **The SDK** reads the head once on `ErasureReplayDeclined` and throws `WriteError`; it never resends the declined
   save. A save already stored is answered 409 `OperationDuplicate`, as today.
6. **What the gates compare changes.** With the line flipped, "every option off" no longer equals the one branch:
   `era2/gate.sh`'s paired condition for `off` becomes `[11, 11]`, and the replies gain the stamp header. The flip
   commit must change those expectations in the same commit. Stored-function identities do not change: no
   installed function changes, and the record's schema is installed on the first decline.
7. **Opt-out:** `TX2_REMOVAL_REPLAY_RULE=0` (database-wide only).

### 7.2 What turning (ii) on changes

Under the database-wide rule:
1. **A removal left pending is completed by the key-shred worker 30 s after its intent.** That is a removal whose
   client went away after its intent, or a gateway that stopped mid-way. The worker completes it as the client's
   resend would. It prints `triplex.removal-worker-completion.v1`. The removal's key goes after its grace.
2. **What it replaces.** Today such a removal stays pending until its client sends it again or another removal
   completes it. Until then every read and every save of that database is answered 503
   `ErasureFrontierUnavailable`: B2 on the flip with `=0` shows the removal still pending after the wait, and both
   contacts are refused. With the flip, the worker completed it (B2 at-publish and before-native: the removal's key
   deleted by the worker, `:worker-ms 30000`).
3. **Unchanged:**
   - `TX2_REMOVAL_WORKER_COMPLETE_MS` still sets the age (`0` turns the completion off);
   - a database missing from Datomic's catalog is skipped and counted, never retired.
4. **Already true on this branch, whatever the line says:** `envelope/maintain-keys!` calls the completion pass once
   per pass. Every gateway now loads `removal-commit` at the worker's first pass; it returns at once when the age is
   unset. Before, it was called twice per pass with both variables set.
5. **Opt-out:** `TX2_REMOVAL_WORKER_DATABASE_WIDE=0`.

### 7.3 What turning (iii) on changes

1. **A new database cannot protect attributes unsealed.** Its declaration with `"sealed": false` (or none) is
   answered 409 `ProtectionNeedsSeal`, and nothing is written. A sealed declaration is answered as today.
2. **An existing database that already protects attributes unsealed keeps working.** The service declares its
   policy at every start, so:
   - **the same declaration again:** 200, as today, plus a `warning` field (`code` `UnsealedProtection`, and a message
     saying its values are stored in clear and a removal masks them with no key to delete) and one
     `triplex.protection-unsealed.v1` line;
   - **saves, reads and removals:** unchanged (the `sealed-only` case: a save 200, a removal 200, the removed value
     not answered);
   - **adding an attribute:** refused, 409 `ProtectionNeedsSeal`, nothing added (database-wide the policy was already
     immutable);
   - **at gateway start:** the start check prints one `triplex.protection-unsealed.v1` line (`atStart`) per such
     database. With this switch on, `main` runs the start check even with every other option off.
   Nothing breaks, and nothing converts the database: sealing an existing unsealed database is not built (its values
   would need re-encryption).
3. **Every caller that declares unsealed must change.** [Ninth pass: done for this branch's SDK and gates, 9.4.]
   - The SDK's `declareProtection(db, attributes, sealed = false)` defaults to unsealed, so a caller using the default
     gets 409. The flip commit should change that default to `true`.
   - Every test harness that declares unsealed databases must set `TX2_PROTECTION_UNSEALED_FOR_TESTS=1`: the era2 and
     era3 gates, b2, b2r, the replies suites, the stacks, and the lab gates that pass `false`.
   - With the override, every declaration is answered as today. One line per declaration is marked
     `"override": true`. The whole per-account gate passed that way.
4. **Opt-out:** `TX2_PROTECTION_SEALED_ONLY=0`. The override must never be set in a deployment.

## 8. The fourth save line review on this branch (s5/REVIEW-4.md, 9c0d7ea26)

**R4-3, the merge with the save line's fourth pass.**
- **What the review found:** the save line builder's proposed resolution (its page, section 13.5) dropped the save
  line's `frame-check!`, `declined-check!` and `record-declined!`, and with them the earlier `replay-frame-check!`. With
  this branch's replay rule off (the default), a save replayed across a removal was then stored.
- **This merge keeps all three on the rule's off path,** as the review's tested correction `9fe2e5f02` does (each
  behind `(when (not replay-rule) …)`). With the rule on, the merged rule judges instead, as before.
- **Tested:** the review's own R2-2 group, `s5/attack3_gate.clj` with `S5_ONLY=r22`, in its two settings for this
  branch (`era6-rule-off`, `era6-rule-on`). It is now the save-line gate's phase `r22`.

**R4-9 (Low), documented here.**
- **The case:** an optimistic replay of a new value long after a removal, stating neither `frameSourceK` nor
  `removalSeen`.
- **With the rule on** it is declined 409 `ErasureReplayDeclined`: a save that states no point counts as framed before
  every removal (section 1, item 3). **With the rule off** the save line's rule stores it.
- **Who meets it:** this branch's SDK states `removalSeen` on every attempt, and since the save line's fourth pass an
  optimistic attempt also states `frameSourceK`. Only a caller that states no frame at all meets it.
- **Which side it errs on:** the decline is on the exact side, so no value removed before the save is stored by
  mistake.
- **The gate lists it** as the one expected failure of `r22` with the rule on.

**R4-10 (Info): two stored functions outside `install-sites`.** This branch adds two:
- `:triplex.removal/commit-v1` (`removal_commit.clj`, `commit-ident`, installed by `install!`);
- `:triplex.removal/fence-v1` (`removal_scope.clj`, the removal fence).

Neither is a save writer the account setting's transition moves (`swappable?` does not match them), so neither opens
the admitted window today. A later pass that moves either must add it to `install-sites`.

**How this branch's finding (section 6.1) and R4-9 relate.** They are two sides of one case. A request that does not
state its first attempt's frame cannot be told from a new save.
- **When it states a fresh `sourceK` and no first frame,** the gateway takes it as a new save after the removal and
  stores it. That is section 6.1's finding: an SDK older than the save line, replaying across a removal, stores the
  value chosen before it.
- **When it states nothing at all,** the merged rule takes it as framed before every removal and declines it. That is
  R4-9: a caller with no frame, saving a new value long after a removal, is refused.

The gateway errs one way or the other depending on what the request states. The cure for both is the same: the client
states its first attempt's frame (`frameSourceK`, or `removalSeen`) on every attempt. This branch's SDK does. What
remains is a protocol version, so that the gateway could refuse a request from a client that should state a frame and
does not. It is not built.

### 8.1 Before the replay rule is turned on: (a) or (b)?

**(a) must be true: every caller that writes a protected database runs an SDK that states its first attempt's frame
on a replay.**
- **Which SDKs qualify:** this branch's SDK, and the one branch's SDK from the save line on (`frameSourceK` on every
  replay).
- **Why it matters:** an SDK without it replays a save across a removal and the value chosen before the removal is
  stored (section 6.1). That happens with the rule off as well as on.
- **What the flip does to the gap:** turning the rule on neither opens nor closes it.
- **How it is enforced today:** only by deployment. Every service is upgraded before the rule is turned on, and the
  rollout checks it. The gateway cannot tell an old SDK's replay from a new save.

**(b) is not needed for the rule itself. It is the only way the gateway could enforce (a), and it is stricter.**
- **The rule (b) would add:** with the rule on, a save that writes a protected value and carries no `removalStamp`
  (`removalSeen`) is refused.
- **Who it would turn away:** every SDK that sends no stamp, including the one branch's SDK before this merge, which
  states `frameSourceK` and so satisfies (a).
- **When it could be turned on:** only after every service runs this branch's SDK.
- **The SDK side is already in place:** with the rule on, every answer on a protected database carries
  `x-triplex-removal-stamp`. The SDK keeps the newest stamp per database and sends it as `removalSeen` on every save
  after its first request; an optimistic commit reads the stamp first (`ensureRemovalStamp`).

**(b) is a small change. Sketched here, not built in the eighth pass** [built in the ninth: 9.3]**:**
1. **The check:** in `removal-commit/decline-check!` (a late namespace, so no early file gains a name), with
   `replay-rule` on, after `already-stored?`. When `(seq (written-protected db input attrs))` and `removalSeen` is
   not an integer, refuse: `(privacy/failure! 409 "RemovalStampRequired" "A save of a protected value must state the
   removal stamp it read; read the erasure frontier and send it again")`.
2. **The same check on the creation rule** (`creation-removal`).
3. **Exempt** the writes that carry their accounts' tickets instead: settlement frames, deliveries, the import
   pipeline's server-side frames. They are fenced on the accounts they read (removal-scope), not on a client's frame.
   Which of these must be exempt is the one decision the sketch leaves open.
4. **Its own switch,** default off, flipped only after the SDK rollout.
5. **Tests:** a save without the stamp refused, with it stored; an old SDK's replay across a removal refused (the
   finding's case); R4-9's save that states nothing refused `RemovalStampRequired` instead of `ErasureReplayDeclined`;
   every exempt writer unchanged.

About 15 lines and one switch. The cost is the rollout order, not the code.

## 9. The ninth pass: the eighth review's findings (era3/REVIEW-8.md at 0734e8f65)

The review ruled `99359fa93` fit to merge with every option off. This pass works on top of it. Every option still
defaults off; no default line changed. Section 9.9 lists the gates.

### 9.1 S1: one key for a declined command, both rules

**The fault.** When a request named its account, the two rules keyed a declined command differently:
- the merged rule recorded and looked up the account's scoped form (`acct-id/v1/<n>/<account>/<command>`) whatever
  the database's account setting;
- the save line's rule used the form a save of the command is stored in (`account-claims/stored-command`): scoped
  only once the setting is on.

Each rule missed the other's record, judged the resend by its fresh points and stored the value chosen before the
removal (4 of 4 named-account cases).

**The fix: one key function in `removal_commit.clj`, used by both rules.**
- **`declined-keys`:** the form every declined command is recorded in, by both rules: the stored form
  (`stored-command`).
- **`declined-lookup-keys`:** the forms every save's commands are looked up in, by both rules: the recorded form and,
  when the request names its account, both the scoped form and the form as sent, as `account-claims/find-claim` looks
  up a claim. So a command declined before the setting turned on (recorded as sent) and one the eighth pass's merged
  rule recorded scoped with the setting off are both found.
- **A command recorded as sent refuses every account's save of it.** A declined save was never committed, so nothing
  tells whose it was. A plain claim of no one account refuses every account's save the same way.
- **`storage.clj`** (an early file) calls both through `requiring-resolve`; its own `declined-keys` stays defined and
  unused, so it adds and removes no generated name.

**What changes for a caller.**
- With every option off: nothing. The setting is off, so nothing is ever recorded scoped, and the lookup's extra forms
  find nothing.
- With the rule on: another account's save under the name of a command declined with the setting off is now refused
  409 `ErasureReplayDeclined`, as with the rule off (merged-rule case 7; until this pass it was stored).
- With the account setting on: a save naming account `a` under a command declined for a request naming no account is
  refused (it was judged by its points).

**The property, as a test: `era2/gate.clj` `declined-seam`.** A command declined by any gateway is never stored by any
other.
- **The schedules:** random, one database each:
  - saves of a removed subject's protected value (and of another subject) under three command IDs;
  - each save naming its account or not, stating nothing, an old or fresh source, a fresh or old removal stamp, or a
    replay's first source (old or null);
  - removals; the account setting turned on part-way; restarts (every in-process cache of both rules cleared).
- **The seam:** each request runs on a gateway whose rule is on, off, or the database's
  (`rc/replay-rule-seam`). That is a fleet that disagrees, a build older than this one, and a restart into the other
  default, in one process.
- **The oracle:** after a save of command c naming account x (or none) is declined, no later save of c is stored for x,
  nor for any account when the decline named none or the setting was off at the decline.
- **Sensitivity:** the same schedules with the eighth pass's keys planted must break the property.
- **Results:** section 9.9.

**W1 (Low): listed, not closed.** With the rule off, a declined save that stated no frame is not recorded, so its
command sent again with fresh points is stored; with the rule on it is declined. The review: "Accept, and list it with
S1 as a difference between the rules; it closes when the rule is on everywhere." Closing it with the rule off would
change the one branch's answers and native log with every option off (the save line's design records only a save that
stated its frame). `declined-seam` counts these cases separately (`w1-stored-after-decline`) and excludes only them.
With the rule a value in the database (9.2), "on everywhere" is one transaction per database.

### 9.2 Switch (i): the replay rule is a value in the database

**The rule a request runs is the database's** (`replay-rule?`):
- on when the database is guarded per account, or holds `:triplex.scope/replay-rule` = 1 on its scope entity;
- read once per request from the request's database value (`*replay-rule*`, bound by `main`), so every check of one
  request (the merged rule's, the save line's three, the creation rule, the stamp header, the frontier's
  `removalStamp`) runs the same rule, whatever another gateway turns on meanwhile.

**The process setting is only the permission to turn it on** (`replay-rule`, `TX2_REMOVAL_REPLAY_RULE`, default
`replay-rule-default`, still `false`):
- a permitted process turns it on, for good, at the database's declaration of protection, before its first protected
  save, and through `POST /v2/db/{db}/removal-replay-rule` (the route exists only on a permitted process);
- one line, `triplex.removal-replay-rule.v1`;
- `TX2_REMOVAL_REPLAY_RULE=0` withholds the permission; it cannot turn a database's rule off. Nothing turns it off.
- **The per-account option is no longer the permission.** A database moved per account runs the rule anyway and
  keeps the value if moved back (the move back writes it). A database it never moved keeps its own value, so the
  option alone changes nothing there. The paired log's per-account arms are now identical to the one branch every
  datom (until this pass they recorded the workload's declined import, 11 datoms per run).

**Why no fence at Datomic's serial point.** The rule changes how a save is judged, not what the data holds. A save
judged by either rule is judged against every removal committed before its check, and both rules key declined
commands alike (9.1). A save checked just before another gateway turned the rule on is judged as one checked a moment
earlier.

**What a fleet can still disagree on.** A build older than this one ignores the value and keeps its process setting.
With S1 fixed, the one branch's build with every option off finds this build's records (its lookup is the stored form).
The eighth pass's build with the rule on does not (its lookup is the scoped form), so a fleet must not mix that build,
rule on, with this one. W1 remains for a decline made by a rule-off gateway before the rule turned on.

**(ii) and (iii) need no value in the database.**
- **(ii), the completion worker:** completing a stale removal is its client's resend. Whichever gateway's worker
  completes it, the outcome is the same, and a gateway without the switch only waits. No answer depends on which
  gateway has it; the review: "one is enough".
- **(iii), sealed only:** it decides at a declaration, and its outcome (the database's seal) is already a value in the
  database that every gateway reads. A process without the switch can still create an unsealed database or add an
  attribute to one; a database value cannot refuse the declaration that creates the database. So (iii) is a rollout
  setting: deploy it on before any unsealed declaration can reach an older build.

### 9.3 F4: the gateway check in two halves

**The gap (the review's question 5):** a replay that states a fresh `sourceK` and nothing about its first attempt is
stored by either rule. Only `removalSeen` tells this branch's SDK from an older one.

**The counting half (on with the rule; refuses nothing):** `removal-commit/stamp-check!`, called by `decline-check!`
before the merged rule.
- **Counted:** a save that writes a protected value, states no `removalSeen`, is not already stored, and is not fenced
  by a ticket.
- **Where:** `removalStampMissing` on `/health` (present only once one is counted, so every option off answers as the
  one branch) and one `triplex.removal-stamp-missing.v1` line a minute per database, carrying the database's count.
- **Fenced, so exempt:** a settlement or derived-copy frame (`erasureSeq`, checked by `ensure-ticket!`), a delivery
  (`erasureSourceDatabase`, checked by `check-source!`). A stale ticket is refused before the check.
- **Not exempt:** an import by its label (`erasureReplay`, `writeClass`): it must state the stamp, or carry a ticket.
- **Not affected:** a save of no protected value.

**The refusing half (built, default off):** `:triplex.scope/stamp-required` on the database's scope entity, one-way.
- **Turned on by** `POST /v2/db/{db}/removal-stamp-required`, on a process with its own permission
  (`TX2_REMOVAL_STAMP_REQUIRED=1`; the route exists only there). Refused 409 `ReplayRuleOff` while the database's rule
  is off (no answer carries the stamp then).
- **Then:** every save counted above is refused 409 `RemovalStampRequired`, carrying `x-triplex-removal-stamp`; the
  same save framed again with that stamp is stored. Every gateway reads the value.
- **When to turn it on:** once `removalStampMissing` has stayed 0 on every gateway for a window. The route does not
  read the counts (they are per process).
- This is section 8.1's (b), built.

### 9.4 Switch (iii) made ready

- **The SDK:** `declareProtection(db, attributes, sealed?)` declares sealed unless `sealed` is `false`. A declaration
  that leaves `sealed` out, on a database already protected unsealed, is sent once more unsealed after 409
  `ProtectionPolicyMismatch`, so an existing unsealed database keeps working for a caller using the default (with
  the switch on the gateway answers it with the `UnsealedProtection` warning). An explicit seal is never changed.
  `packages/datomic/test/declare-protection.test.ts`, 4 tests.
- **Every caller that relied on the old default passes `false`:** `erase1/regression.ts` (5 calls), `erase1/run.ts`
  (1), `s6/sdk-stack.ts` (1), `examples/demo-mcp/src/proof.ts` (1).
- **The test override on every gate arm of this branch:** `era2/gate.sh` (every `run`, unless the arm names the
  override itself), `era2/b2.sh`, `era2/inproc-pg.sh`, `era6/save-line-gates.sh`, and this pass's `era6/stack9.sh`
  through the stack's gateway variables. It has no effect while the switch is off.
- **On the flipped copy:** the whole per-account gate with the override (as in the eighth pass), and now the
  database-wide gate with every other option off and with the rule on.
- **Harnesses of other lines** (outside this branch's gates) that start a gateway and declare an unsealed database
  still need the override, or `false` changed to `true`, in the commit that flips (iii). They are the files that
  match `git grep -l TRIPLEX_ERASURE_DIRECTORY -- lab/experiments/EXP-DX1` outside `era2`, `era3` and `era6`; none
  was changed here.

**Every answer a caller sees change when (iii) is turned on:**
| Caller | Today | With (iii) on |
| --- | --- | --- |
| A new database declared with `"sealed": false`, or none, over HTTP | 200, unsealed | 409 `ProtectionNeedsSeal`, nothing written |
| A new database declared through this SDK with the default | 200, sealed (this pass's SDK) | 200, sealed |
| A new database declared through the one branch's SDK with the default | 200, unsealed | 409 `ProtectionNeedsSeal` |
| An existing unsealed database, the same declaration again | 200 | 200 with `warning` `UnsealedProtection`, one line |
| An existing unsealed database, an attribute added | 200 per account (database-wide 409 `ProtectionPolicyMismatch`, the policy immutable) | 409 `ProtectionNeedsSeal` |
| An existing unsealed database's saves, reads, removals | unchanged | unchanged |
| Gateway start with such a database | nothing | one `triplex.protection-unsealed.v1` line (`atStart`) |
| A test harness with `TX2_PROTECTION_UNSEALED_FOR_TESTS=1` | as today | as today, one line per declaration marked `"override": true` |

And this pass's SDK change, whatever the switch: a caller of this SDK that leaves `sealed` out now creates a sealed
database (it created an unsealed one).

### 9.5 J1: the fleet's journal

- **`TX2_REMOVAL_ACK_JOURNAL_DIR=<directory>`:** each gateway appends only to its own file there
  (`<TX2_GATEWAY_NAME, else the host name>.jsonl`, the same SYNC rule as the file journal), and every start check reads
  every file there. A removal in any file is not appended again by another gateway (per process, from its first read).
- **The directory is shared by the fleet and outlives each gateway** (a volume of its own, never in either backup set).
  A gateway replaced or scaled down between a removal and a restore leaves its file behind, so every gateway's start
  check names every lost removal, whichever gateway took it.
- **`TX2_REMOVAL_ACK_JOURNAL` (one file) still works as before.** Each gateway then names only its own removals; that is
  J1's case, now a configuration this page tells against.
- **Shown in process:** `gate.clj` `ack-journal-fleet` (two gateways' files in one directory; the write gateway and a
  gateway that never served the database each name both lost removals).
- **Shown on the stack:** `era6/stack9.sh journal-fleet`, a copy of the review's `restore-journal` with one directory
  for both gateways (the stack's trace folder, which `stack/up.sh` mounts at `/trace` in both, on the host). The read
  gateway leaves the fleet after its removal; the write gateway, started alone after the restore, must name both.
- **Step 5 of the restore procedure** (era2/REMOVAL-PER-ACCOUNT.md 20.5): read the start lines of any one gateway; each
  names every lost removal.

### 9.6 L1: R2's scan outside the removal lock

- **Before:** `protect!` read every subject's live rows for each attribute being added (`non-string-value`) while
  holding the database's removal lock, so removals and every save that takes the lock waited for the whole scan.
- **Now:** the full scan runs before the lock, at a basis. A second pass, still before the lock, reads the subjects
  written during the first (`non-string-value-since`: the row datoms of the transactions after the basis, from the
  log). Under the lock only the subjects written during the second pass are read. A value is retracted, never
  changed, so a value live now that was written at or before a pass's basis was live there, where that pass saw it.
  The refusals come in the order they did (seal, the unsealed rule, then the type); a type found before the lock
  refuses even if the value was retracted meanwhile (a retry is accepted). An attribute whose policy was unknown
  before the lock is still scanned whole under it (the policy is first adopted there).
- **Why the log:** a filtered `d/since` view walks every row datom of the database to find the new ones (on the toy, 2.2
  ms for 20 late subjects of 2,000); the log reads only the transactions after the basis (0.54 to 0.82 ms for the
  same 20).
- **The toy run** (`gate.clj` `l1-price`, 2,000 subjects, one protected and one other value each, 20 subjects given a
  number after the basis; per-account arms; diagnostic Mac times, not a scale claim):
  - the full scan: 27.6 to 62.2 ms, so **14 to 31 µs per subject**;
  - the check of the late subjects: **27 to 41 µs per late subject**;
  - both find the number written after the basis; a whole scan agrees.
- **The price at 1,000,000 subjects, by arithmetic from those constants** (the constants are the Mac's and the toy
  has 2 rows a subject, not 160, so the real full scan is longer; only the shape of the result is claimed):
  - **Before:** the removal lock was held for the whole scan, at least 1,000,000 × 14 to 31 µs = **14 to 31 s per added
    attribute**, more with 160 rows a subject. Every removal and every save that takes the lock waited that long.
  - **After:** the lock is held for the subjects written during the second pass. At R subject saves a second and a
    first pass of T s, the second pass reads R × T subjects and lasts R × T × c, and the lock then covers R² × T × c²
    (c the cost of one late subject).
  - At R = 1,000 a second, T = 31 s, c = 41 µs: the second pass reads 31,000 subjects in 1.3 s, and the lock covers
    1,300 subjects, **about 52 ms**. At R = 100 a second: about 0.5 ms.
  - The full scan's cost is unchanged; only who waits for it changed.

### 9.7 G1 and R2b

- **G1:** `era6/expected-save-line.json` now gives every listed failure its assertions (`file:line` and how many times
  each fails, per setting) and the text its log must hold; `expected_save_line.py` compares the failing assertions, not
  the test names. The three entries without a detail now have one:
  - `race-general-writer`: `"removal":503,...,"storedAfter":"chosen before"` and the failure's lines; 387 and 388, 5
    times each;
  - both R4-9 entries: `"replayWithNullFrameSource":[409,"ErasureReplayDeclined"]`; line 359 once.
  - **Sensitivity:** the review's faulty-merge shape (the removal answered 200 and the value chosen before stored)
    planted into the eighth pass's general-setting log fails the check twice (`WRONG-DETAIL`, `WRONG-ASSERTIONS`).
- **R2b, the deployment rule:** the protection route (`POST /v2/db/{db}/protection`) is called only by the service that
  owns the database's policy and by an operator, enforced in front of the gateway. An attribute with no values yet can
  still be added, and its later numeric saves are refused 400 for every account; the owning service adds only
  attributes it writes as strings. Recording the attribute's type at the addition was not built: the type of a value is
  per save, so a recorded type would refuse the same saves.

### 9.8 Every answer a caller of the one branch sees change with every option off, since `23b7df344`

The readiness page (`v01/READINESS.md`) gives each merge's mechanism; this is what a caller sees. "Before" is the one
branch at `23b7df344`; "now" is this head with every option off (the one branch's `65a851d1b` plus this branch). The
scope is removal on request, saves of protected values, declined commands, client IDs and the reply codes the readiness
page lists as in force; the other lines' changes that are behind their own options (questions, the index, reporting,
Publish, imports) are not repeated here.

**A. From the one branch's own merges since `23b7df344`** (each row's source in the last column):

| Request | Before | Now | Source |
| --- | --- | --- | --- |
| A save of a protected value that states no frame (no integer `frameSourceK` or `sourceK`, no `removalSeen`), of a family any removal named | 200, the value stored | **409 `ErasureReplayDeclined`**, nothing stored | the save line's fourth pass (`07ee03fec`), `frame-check!` |
| A save framed before a removal of a value it writes (its earliest stated position before the removal's, or its `removalSeen` below the removal's sequence) | 200, the value chosen before the removal stored (R2-2) | **409 `ErasureReplayDeclined`** | the save-line fixes (`dc0bd5696`) and fourth pass |
| A replay that states its first attempt's source (`frameSourceK`) from before a removal, with a fresh own source | 200 (judged by its own source) | **409 `ErasureReplayDeclined`** (judged by the earliest point) | the same |
| A save under a command that was declined, the declined save having stated its frame | judged on its own points; stored when they are fresh | **409 `ErasureReplayDeclined`** whatever it states (the command recorded at the decline) | the same, `declined-check!` |
| Another account's save under the declined command's name (the account setting off, the default) | judged on its own points | **409 `ErasureReplayDeclined`** (command IDs are database-wide with the setting off) | the same |
| A client ID beginning with `acct-id/v1/` on a save, claim, begin, command, operation, fence or removal route | accepted | **400 `InvalidValue`** | the save-line fixes (S5 R2-3; the removal route R3-2) |
| A save whose outcome is unknown (the transaction handed to Datomic, then a failure no stored function or Datomic decided, the transactor stopping between apply and acknowledgement included) | 400 `TransactionRejected` | **503 `OutcomeUnknown`** with `cause`; the SDK looks the operation up and fences it when absent | the save-line fixes (F1, R1) |
| A save racing a removal | general writer 409 `ErasureFrontierChanged`, per-subject writers 409 `CasConflict` | **409 `CasConflict` on every writer**; `ErasureFrontierChanged` only when the request named the frontier (`erasureSeq`) | the save-line fixes (F3) |
| The SDK's command path when another account committed the operation first | settled on that transaction | does not take it as this save's outcome | the save-line fixes |
| A creation of a family a removal named before the entity existed, framed after the removal | refused | **200**, stored (a removal on a gateway without the creation option counts too) | S4 (F4, F11) |
| A protection declaration whose key fill the PostgreSQL authority refuses | 400 `GatewayError` carrying the driver's statement | **503 `EnvelopeKeyPoolEmpty`**, a fixed text | N1, N3 (`39d1087c0`) |
| A sealed save that finds the key pool empty and cannot fill it | 400 `TransactionRejected` | **503 `EnvelopeKeyPoolEmpty`** | the same |
| A route that throws an `Error` (`AssertionError`, `StackOverflowError`, `OutOfMemoryError`), or a fault in the trace wrapper | Jetty's HTML 500 page with the error's class and message | **JSON 500 `GatewayError`**, a fixed text | the same |
| Any untyped failure | the exception's message | the same code and status, **a fixed message** | the same |
| A Datomic refusal through the SDK adapter | "Datomic transaction was rejected" | "Datomic transaction was rejected (CODE, STATUS)" | the Publish line (`ee8ba6b11`) |
| A marker or event value over the store's 1 MiB | refused by the store, late | **refused before any write**, naming the sizes | ACT6 |

**B. From this branch, with every option off, against the one branch's `65a851d1b`** (read from the diff of every
gateway and SDK file; only paths that run with every option off; the paired log's workload answers identically):

| Request | One branch | This branch | Where |
| --- | --- | --- | --- |
| A request that fails on the PostgreSQL removal authority (an SQL exception in its cause chain) on a database route | 400 `GatewayError` or 503 `OutcomeUnknown` (the route's rule) | **503 `ErasureFrontierUnavailable`**, "send the request again" | `main.clj` `authority-refusal` |
| The same on another route | as above | **503 `ErasureFrontierUnavailable`**, "the removal authority is unavailable" | the same |
| A delivery (`erasureSourceDatabase`) naming a source database that does not exist | the connect failure, answered by the route's rule (503 `OutcomeUnknown`) | **409 `ErasureFrontierChanged`**, as a stale ticket (the answer does not tell whether the database exists) | `main.clj` (Z6) |
| A removal published on the file authority while another writer moved the head on disk (a lost lock) | the head overwritten | **503 `ErasureFrontierUnavailable`**, nothing written | `privacy.clj` (B2 review F3) |
| A refused save's message for a typed `ErasureReplayDeclined` thrown without a message | the exception's text | a fixed text | `reply.clj` |
| **The SDK:** `declareProtection` with `sealed` left out | an unsealed database | **a sealed database**; an existing unsealed one is declared unsealed again after 409 `ProtectionPolicyMismatch` | this pass (9.4) |

Nothing else a caller sends or receives changes with every option off: the routes this branch adds are absent
(`removal-per-account`, `removal-commit-boundary`, `removal-log-*`, `removal-policy-copy-drop` need the per-account
option; `removal-replay-rule` and `removal-stamp-required` their permissions), `/health` gains a field only once a
stamp-less save is counted under the rule, and no answer carries `x-triplex-removal-stamp`. The SDK sends the one
branch's requests, request for request (9.8.2); until the stamp fix it sent `removalSeen` after any answer's
`x-triplex-erasure-seq` and read the stamp before an optimistic commit.

### 9.8.1 The version 0.1 profile's SDK saves (found by the merge agent, fixed in `2df989216`)

- **The fault:** with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` (the version 0.1 profile, `v01/profile.ts`), every SDK save
  to a database running the replay rule was refused 400 `InvalidValue` ("Invalid compact row identities or
  retirements"). That is every database per account, and, database-wide, one whose rule is on. The merge agent's SDK
  end to end failed every save on both boundaries; without save-wire 13 of 13 and 16 of 16.
- **The cause:** `removal_commit.clj` `written-protected` (since `17e50baf3`) read the request's rows as sent, through
  `storage/input-rows`. The writers first normalize the compact wire forms (`storage/ordered-row-texts`,
  `expand-fresh`; `tx-data`). save-wire's ordered form (`rowOrder` `assertions-first-v1`, `rowTexts` a vector, no
  `newIds`) and the fresh-texts form fail `input-rows`' own checks unnormalized. Its callers: `decline-check!`
  (`stamp-check!`, `removal-after-source`), `after-refusal`, `check-writes!`.
- **Not on the one branch:** at `65a851d1b` only `tx-data` and the import path read a save's rows, both normalized.
  With every option off on this branch the rule is off, `decline-check!` returns first, and nothing changes.
- **A gap, not a rule:** a compact row carries everything the rule reads (entity, attribute, value type, identity). The
  fault refused valid saves; it stored nothing and let nothing through.
- **The fix:** `written-protected` reads `(storage/ordered-row-texts (storage/expand-fresh input lean))`, so the rule
  sees the rows the writers write. For a legacy frame both functions return their input unchanged, so nothing the rule
  decided before changes (no fuzzer sends a compact form: `git grep rowMode` in era2 and era3 finds none).
- **Tests:** `gate.clj` `compact-saves`, in every gate arm including every option off: the legacy, ordered and
  fresh-texts forms of the same frames answered alike. A frame from before the removal is declined, one after it is
  stored, another subject's is stored, and a replacement (a retirement in the ordered form) is stored. Also the SDK end
  to end on the stack with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, both boundaries. Results: 9.9.

### 9.8.2 The SDK's stamp only from answers (found by the merge agent, fixed in `d76b55e68`, merged here)

- **The fault:** with every option off this branch's SDK did not send the one branch's requests.
  - **An extra request.** Before every optimistic commit of a client holding no stamp, it read the stamp
    (`ensureRemovalStamp`, `GET /v2/db/{db}/erasure-frontier?stampOnly=1`; the sixth pass's V3).
  - **A failed read failed the save.** The read's failure (an older gateway without the parameter answering an error, a
    timeout) failed the save that needed no read.
  - **An extra field.** It learned a stamp from any answer's `x-triplex-erasure-seq` (sent by every protected database
    with every option off) and sent it as `removalSeen`.
- **The fix (`d76b55e68`, on `99359fa93`):**
  - the client learns a stamp only from `x-triplex-removal-stamp`, which a gateway sends only where the database's
    replay rule is on (here `main.clj`'s `rule`, the database's value);
  - an optimistic commit reads nothing first (the one branch's `Promise.resolve`);
  - holding no stamp, a save states its frame as the one branch's (`frameSourceK`, the newest position the client saw)
    and no `removalSeen`; holding one (rule on), it states `removalSeen` and no `frameSourceK`, and every replay
    carries both of the first attempt's.
  - `ensureRemovalStamp` is called by no save. For any other caller, a failed read sets nothing and throws nothing,
    and only a stated `removalStamp` is kept.
- **Tests:** `packages/datomic/test/removal-stamp.test.ts`, six cases over a local HTTP gateway (the client's own
  request path and headers):
  - **Options off:** an optimistic commit sends one transact (`frameSourceK` 0, no `removalSeen`); a replay after
    409 `CasConflict` carries the first attempt's frame.
  - **Rule on, stamp held:** the save is declined across a later removal, not resent, and nothing is read first.
  - **Rule on, fresh client:** declined once, then stored.
  - **Headers:** a stamp is learned only from `x-triplex-removal-stamp`.
  - **Older gateway:** one transact; the stamp read neither throws nor sets.
  - `predecessor.test.ts` passes unchanged.
- **The differential against the one branch's SDK.** The two options-off cases record every request (method, path,
  body; the random client, operation and attempt IDs masked) with `ERA6_STAMP_WIRE_OUT`.
  - **65a851d1b against the fix:** run on `65a851d1b`'s SDK source (`git archive`) and on the fix, they are
    byte-identical, three runs each.
  - **99359fa93:** the same cases fail. It sends `GET …/erasure-frontier?stampOnly=1`, and the fake's refusal of
    that read fails the save.
- **The SDK end to end on the fix's own head** (`era2/stack-steps.sh`, no `TX2_` option):
  - **Plain:** 14 of 14 on the log variant and 17 of 17 on the commit variant.
  - **With save-wire:** 400 `InvalidValue` on every save, 8 checks failing on each variant. That is 9.8.1's fault: `99359fa93`'s gateway lacks its fix, which this branch has.
  - **This branch's head:** both variants, plain and save-wire, are in 9.9.

**A behaviour change with the rule on, for the reviewer: a question, not a ruling.**
- **What changes:** a client that never read a database is declined once (409 `ErasureReplayDeclined`) on its first
  optimistic save of a removed subject's protected value, and its next save is stored.
- **Why:** with no read before the commit, it states only its newest seen position. That is 0, because the runtime's
  start (`POST /v1/db/create`) carries no stamp, and 0 precedes the removal. The refusal carries
  `x-triplex-removal-stamp`, so the next save states it.
- **Before:** the stamp read made the first save stored. With F4's refusing half on, the first save is refused
  `RemovalStampRequired` instead, carrying the stamp, and the next save is stored.
- **The alternatives, each with its cost:**
  - read the stamp only when the database answered the stamp header before (it never did, for this client);
  - read the stamp after the first refusal and send the save again (the SDK never resends a declined save: X5);
  - accept one refusal per fresh client per removed subject it writes before reading anything (this fix).
- **Case F before and after, as requests** (`era2/sdk-e2e.ts` records F's requests through a proxy, `f-requests.jsonl`):
  - **before:** `99359fa93`'s stack and SDK, the log variant, the ninth pass's `sdk-e2e.ts` copied in for its recorder;
  - **after:** this branch's head, every variant.
  - Both are in the evidence folder `evidence/DX-ERA6/stamp/` and `evidence/DX-ERA6/ninth/` (9.9).

### 9.8.3 A correction to my own gate: the arm `switch-iii-override-gate-off` (a question for the reviewer)

**A correction first.** An earlier status line of this pass (2026-11-26) said every switch arm passed in the gate on
`10ba62a80`. They did not: this arm failed 6 checks there. That gate was stopped before its own exit line, and the
line was read from the other arms' summaries.

**The arm's intent, as first written** (`era2/gate.sh`, the ninth pass, switch (iii) made ready): "and database-wide,
with every other option off and with the replay rule on". Two arms on the flipped copy (sealed only by default) with
the test override: the database-wide gate with every option off (`switch-iii-override-gate-off`), and with the rule on
(`switch-iii-override-gate-offrule`).

**What it ran:** the whole database-wide gate with the option `off`, which is every option off with the replay rule
off. The whole gate includes the rule's own cases. The main gate never runs them with the rule off: its database-wide
arm is `offrule`, and its every-option-off arm is `plain`, which runs only the cases written for the rule off.

**The 6 failures on `10ba62a80`, each the rule's own case with the rule off:**

| Check | Expected (rule on) | With the rule off | Why by design |
| --- | --- | --- | --- |
| `held: the same subject's save across its removal` | 409 `ErasureReplayDeclined` | 409 `CasConflict` | With the rule off, a save racing a removal is refused `CasConflict` by every writer (9.8 A); only the merged rule's `after-refusal` turns it into the terminal answer |
| `decline-stamp`: the refusal carries the current removal stamp | an integer equal to the frontier's `removalStamp` | `[nil nil]` | With the rule off no answer carries `x-triplex-removal-stamp`, and the frontier has no `removalStamp` (9.8 B) |
| `decline-stamp`: each writes one record, one transaction each | 100 more t | no transaction | With the rule off a declined save that stated no frame is not recorded (W1, 9.1) |
| `decline-stamp`: every declined command recorded once | 51 records | 0 | W1 again |
| `decline-stamp`: a new command with `removalSeen` = that stamp is stored (case 3) | 200 | 409 `ErasureReplayDeclined` | The stamp is `nil` (no header), so the save states no frame, and the save line's own check declines a frameless save of a removed family (9.8 A, first row) |
| `decline-stamp`: a stored save carries the stamp too | the header | only `x-triplex-erasure-seq` | No `x-triplex-removal-stamp` with the rule off |

**The change** (`era2/gate.sh`):
```
-    RUN_ENV="TX2_PROTECTION_UNSEALED_FOR_TESTS=1 ERA2_EXPECT_SEALED_ONLY=true" run switch-iii-override-gate-off flip-iii off "$gate"
+    RUN_ENV="TX2_PROTECTION_UNSEALED_FOR_TESTS=1 ERA2_EXPECT_SEALED_ONLY=true" run switch-iii-override-gate-off flip-iii plain "$gate"
```
plus a phase `arm3off` that runs this arm alone, for its rerun.

**The question for the reviewer:** is `plain` the right reading of "every other option off" for this arm? The
alternative is the whole gate with the rule off and these 6 listed as expected failures. That would test the
rule's cases with the rule off, which no other arm does.

**The rerun's counts:** section 9.9.

### 9.8.4 Which process runs the removal workers, by deployment shape (open for the owner)

Found by the load race review (`lr1`), outside this pass; read here from the code, nothing built or run for it.

**The workers are one thread.** `envelope/start!` starts `triplex-envelope-shred` when the process has a removal
authority (`TRIPLEX_ERASURE_DIRECTORY` or `TRIPLEX_ERASURE_JDBC`). Every 500 ms it does three things:
- **Deletes the keys** of every published removal older than the grace period (`shred-published!`, 300 s by
  default);
- **Completes every removal left pending longer than `worker-complete-ms`** (`complete-stale!`). That is 30 s per
  account, and database-wide only with switch (ii) or `TX2_REMOVAL_WORKER_COMPLETE_MS`.
- **Refills the PostgreSQL key pool.**

Only `main/serve!` calls `envelope/start!`. The start check (`removal-commit/start-check!`) is the same: it names a
restore's lost removals from the acknowledgement journal (9.5) and the unsealed databases under (iii).

| Shape | Entry point | Workers running | Two at once? |
| --- | --- | --- | --- |
| One gateway pair (`stack/up.sh`: write `w`, read `r`; `w2` to `w4` with more writers) | `triplex.gateway.main` → `serve!` | one in every gateway that has the authority, so two or more | yes, today |
| A separate read gateway (`DX_GATEWAY_ENV_READ`, `DX_GATEWAY_SRC_READ`) | the same | as the pair | yes |
| The question reader (`DX_QUESTION_READER=1`, role `q`) | the same | one more, when it is given the authority (`DX_XQ3_ERASURE_DIRECTORY` and `DX_ERASURE_SQL` give it to every role) | yes |
| Failover option B's fleet (`hasync1/v2/fleet.ts`), primary and standby | `triplex.gateway.ha-observer` with `HA1_FLEET_HTTP=1`: `jetty/run-jetty`, never `serve!` | **none, on either side** | no |
| Option B after a promotion | the same processes, unchanged | **none** | no |
| The `erase1` lab stack | `erase1` → `serve!` only with a server scope, else `run-jetty` | one, or none | as the pair |

**Two at once is the pair's normal state, and it is safe by construction:**
- **Key deletion is idempotent:** `deleteIfExists` on the file authority, and a delete by handle on PostgreSQL. Each
  process keeps its own progress.
- **A completion is the removal's own resend:** `complete-pending!` runs `erase!` under the database's removal lock,
  every native step guarded at Datomic's serial point. Two workers give the removal one outcome, and its client the
  same answer.
- **Tests:** every two-gateway stack runs both workers, and `worker-lockloss` has the read gateway's worker complete
  the write gateway's removal. A race of two workers on the same pending removal is not a named test.

**What happens to removals accepted while no worker runs** (option B today, if it were given an authority; the fleet
as tested is given none):
- **The keys of published removals are never deleted.** The removal is in force for every answer: reads refuse the
  removed values. But the key that decrypts a sealed value outlives its grace period, so the value stays recoverable
  from the key store and any backup of the data, until some process runs the worker.
- **A removal left pending is completed only at the next contact:** its client's resend, a derived write refused
  because of it, or another removal of the same database. Neither the 30-second completion per account nor switch
  (ii) has any effect.
- **The PostgreSQL key pool is not refilled ahead of saves.** A sealed save that finds it empty and cannot fill it is
  answered 503 `EnvelopeKeyPoolEmpty`.
- **No start check runs.** A restore's lost removals are not named at start (9.5's step 5 needs a gateway started
  through `serve!`), and neither are the unsealed databases.

**Open for the owner. My recommendation:**
- **Start the workers and the start check in every gateway process, whatever its entry point:** one function in
  `main`, called by `serve!` and by `ha-observer`'s fleet branch.
  - **Why every process:** two or more at once is already the normal state and is safe. In option B, whichever side
    survives a promotion then keeps running them, with no step at promotion and no single worker process to place,
    fail over and monitor.
  - **What it costs:** one more thread in the fleet gateways, and one authority connection each.
- **Also put the worker's last completed pass on `/health`,** so a deployment where none runs is visible.
- **The rejected alternative: a dedicated worker process.** It adds a process every deployment must place, restart and
  fail over. This is the failure this finding describes.
- **Next:** the independent reviewer is to test it. Nothing here changes the ninth pass's code.

**Owed for the load hook's second commit** (DX-LR1, when the removal merge is on the one branch), from the load race
review (`lr1/REVIEW-1.md` question 8 and `lr1/REVIEW-2.md`, `origin/exp/DX-LR1R-answer-path-review` at `b8be72fe0`):
- **The finding:** this line adds 57 lazily resolved sites in three namespaces (`removal-commit`, `removal-repair`,
  `removal-ack`). `removal-commit` holds a stored function and reads three environment settings when it loads.
- **The owed work:** meet the review's conditions for loading them in the hook. Not in this pass.

### 9.9 Gates on this pass

**The head the gates ran on:** `f98d7988c` (this pass, the stamp fix merged, case F's recorder), one frozen worktree,
2026-11-30 from 10:22 EST, the Mac shared with five other agents (load average 16 to 18), at most two heavy slots.
The final head differs from it only in `era2/gate.sh`'s arm (9.8.3, rerun alone) and this page.

**The SDK and the unit suites** (a standing step of every gate from 2026-11-26):
| Suite | `f98d7988c` | The one branch `65a851d1b` |
| --- | --- | --- |
| SDK (`vitest`, `packages/datomic`) | 499 passed, 53 skipped, 0 failed | 489, 53, 0 |
| Unit (the merge agent's `unit` list) | 87 of 87 | 87 of 87 |

The ten more SDK tests are this branch's: `removal-stamp.test.ts` (6) and `declare-protection.test.ts` (4).
`tsc --noEmit` on `packages/datomic`: exit 0.

**`era2/gate.sh` against `65a851d1b`** (66 minutes):
| Arm | Checks | Failed |
| --- | --- | --- |
| every option off (`plain`) | 280 | 0 |
| database-wide, rule on (`offrule`) | 864 | 0 |
| per account (`on`) | 2,936 | 0 |
| per subject, interleavings (`subject`) | 11,210 | 0 |
| commit boundary, interleavings (`commit`) | 11,184 | 0 |
| journal arms (file and directory, three modes) | 11, 17, 17, 19, 27, 27 | 0 |
| switch (i): on, opt-out, default, per account | 290, 299, 299, 457 | 0 |
| switch (ii): on, opt-out, default, by variable; B2 on the flipped copy (the worker completes) and with `=0` (it does not run) | 1 each; 20 and 16 | 0 |
| switch (iii): on, on per account, opt-out, override, default, the per-account gate, the database-wide gate with the rule on | 15, 16, 12, 13, 12, 2,937, 865 | 0 |
| switch (iii): `switch-iii-override-gate-off` as first written | 872 | **6, the rule's own cases with the rule off (9.8.3)** |
| the reviews' attacks and fuzzers, 21 runs | 46,165 oracles | 2 violations, both the listed E9 oracles (`EXPECTED_FAILURES OK`) |
| B2 and B2R (file and PostgreSQL), the key-pool replies, the lines | 16 to 43 each | 0 |

- **The paired native log, every option off:** every datom identical to the one branch on every arm (`base`, `base2`,
  `off`, `on`, `commit`); R2-2's records 0 on each; the source-less case identical to the one branch, datoms and
  replies.
- **The flip of (i):** the flipped copy equals `TX2_REMOVAL_REPLAY_RULE=1` every datom; against the one branch without
  the rule's value and the decline record, identical; decline datoms [11, 11], rule datoms [5, 5].
- **S1's property (`declined-seam`, 40 runs an arm):** 0 violations on every arm (122 to 133 declines); the eighth
  pass's keys planted break it 8 to 11 times an arm; W1's case counted apart (1 on each rule-off arm, 0 elsewhere).
- **This pass's cases:** `replay-rule-value`, `stamp-required-off`, `ack-journal-fleet`, `compact-saves` and `l1-price`
  pass on every arm that runs them.

**The suites inside the gate (`ERA2_SUITES`), a difference from the one branch, for the reviewer.**
- **The one branch:** 76 tests, 71,174 passed, 0 failed, 1 error.
- **This branch:** 76 tests, 71,174 passed, 3 failed, 0 errors, on each arm.
- **The test, the same on both:** `feed_test.clj` `http-route`, which fails on both.
  - **The one branch:** it errors reading the route's byte body as a string (`ClassCastException`, `json.clj:82`).
  - **Here:** the route answers 400 `GatewayError` before that, so lines 88 to 90 fail.
- **Why it answers 400 here:** the cause logged is "Unexpected fake-peer index read". The request reads the database's
  rule (`replay-rule-stored?`). The test's fake peer answers `d/entid` with its argument for every ident, so the read
  goes on to the scope entity, which the fake refuses.
- **On a real peer:** `:triplex.scope/replay-rule` is installed only when a database's rule is turned on, so with every
  option off `d/entid` answers `nil` and nothing more is read.
- **Not changed:** the fake (a test of the one branch's) and `main.clj`. Making the rule's read lazy would change the
  gateway on a gated head.
- **The gate script** reports the two suites as different (`status` 1), together with the arm of 9.8.3. Those are its
  only two non-zero causes.

**The review's paired log (`era3/paired7.sh`, against the one branch and `99359fa93`):** the one branch stable; every
option off (both workloads) every datom identical and the replies identical; per subject and on the commit boundary
identical without the decline records (0 and 0 on workload a; 11 and 11 on b); the source-less case identical, its
answer 409 `ErasureReplayDeclined` twice as on the one branch.

**The save line's gates, every option off (`era6/save-line-gates.sh`, 21 logs):** 11 failing test-settings against 7
listed. The 4 not listed were one check, the save line's static inventory of stored-ID sites
(`s6/stored_ids_gate.clj` `every-stored-id-site-is-listed`, in its four settings). S1 replaced `commands-of` with
`declined-keys` and `declined-lookup-keys`, so two listed lines went and two new ones came.
- **The new lines:** `declined-lookup-keys` looks a save's commands up in the account's scoped form and as sent (the
  forms `account-claims/find-claim` reads), and binds `encode`. They store nothing.
- **What was done:** reviewed and listed in `s6/stored-id-sites.txt` in place of the two old lines (`acb830f3e`). The
  phase rerun alone is below.
- **Not in the inventory:** the inventory's pattern does not match `account-claims/stored-command`, so `declined-keys`
  (which records the declined command in that form) is not in it. It is reviewed in 9.1.
- **The `ids` phase alone on `acb830f3e`:** `SAVE_LINE_EXPECTED OK`, 4 logs, 0 failing; the inventory found every
  listed site and no other (`added []`, `gone []`).

**The save line's gates with the rule on** (`RULE=1`, phases `attack3 attack2 outcome`): `SAVE_LINE_EXPECTED OK`, 13
logs, 9 failing test-settings, the 9 listed (the eighth pass's, by assertion since G1).

**The review's cases** (`era3/run.sh`; each passes only on exactly its listed failures, `EXPECTED_FAILURES OK` on every
one):
| Case | Runs | Result |
| --- | --- | --- |
| `r8` (the eighth review's) C and P cases, every mode, the file and PostgreSQL authorities | 7 | 0 failed, none listed |
| `r8` S1's cases: every option off, the account setting on, the rule on | 3 | 0 failed (8 oracles each) |
| `7plant` (the relaxed P3 planted) | 1 | 226 violations of P3, the listed planted fault; every other check passed |
| `r7` cases r1 to r6, every mode, both authorities | 5 | R4 (a read held at the head across a log put-back) on `on` and `subject`, as listed; 0 elsewhere |
| `r7b` M1, M3, M4 with the rule, per subject, on the commit boundary; M3, M4 off | 4 | M3's two listed checks on each rule-on arm; 0 off |

**The stacks** (`era3/stack6.sh`, `era6/stack9.sh`; one ordinary heavy token each): `all6` on both boundaries, sealed
and unsealed (4 runs), `restore-live` and `restore-journal` on both boundaries, and `journal-fleet` on both: every one
exit 0.
- **The fleet's journal, both boundaries:** before the restore, the directory holds both gateways' files. The write
  gateway alone after the restore names both lost removals, and so does the read gateway when back. After step 5 both
  values are gone (current 0, history 0), and the start check after a restart names none.

**The SDK end to end** (`era2/stack-steps.sh`, no `TX2_` option): 14 of 14 on the log variant and 17 of 17 on the
commit variant, both plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, so 9.8.1's fix holds through the SDK.
- **Case F's requests on every variant:** create 200, transact 409 `ErasureReplayDeclined` (`frameSourceK` 0, no
  `removalSeen`), basis 200, then two transacts 200 with `removalSeen` 1.
- **Before the fix** (`99359fa93`, log variant): create 200, `GET erasure-frontier?stampOnly=1` 200 (stamp 1), then
  three transacts 200 with `removalSeen` 1.

**Stored-function identities** (`era3/idents7.sh`, 11 writer settings, against `65a851d1b`): 70 of 70 equal in every
setting, 2 new keys (the removal fence's), as in every pass since the eighth.

**The arm of 9.8.3 rerun alone on `acb830f3e`** (phase `arm3off`; the head differs from `f98d7988c` only in
`era2/gate.sh`, `s6/stored-id-sites.txt` and this page): 280 checks, 0 failed. That is the same count as the main
gate's every-option-off arm on `f98d7988c`.

**The fuzz at the full 40,000 schedules per boundary** (`era3/run.sh`, four chunks of 10,000, sealed and unsealed
alternating, on `f98d7988c`; 10:22 to 19:27 EST, a chunk taking 9 to 58 minutes on the shared Mac):
| Fuzzer | Boundary, mode | Schedules | Oracles | Violations |
| --- | --- | --- | --- | --- |
| `fuzz8` | log, per account | 40,000 | 320,243 | 0 |
| `fuzz8` | commit, per subject | 40,000 | 320,301 | 0 |
| `fuzz7` | log, per account | 40,000 | 644,642 | 0 |
| `fuzz7` | commit, per subject | 40,000 | 644,630 | 0 |
| `fuzz7` | move, per account | 40,000 | 644,898 | 0 |

Builder checks 150 (`fuzz8`) and 300 (`fuzz7`) a chunk, 0 failed in every chunk.

**Not tested on this pass:**
- **The removal workers in failover option B (9.8.4):** read from the code only.
- **A race of two workers on the same pending removal:** no named test (9.8.4).
- **The flips of (i), (ii) and (iii) on a stack:** the gate's in-process flipped copies only.
- **L1 at 1,000,000 subjects:** priced by arithmetic and a 2,000-subject toy; no scale run (9.6).
- **The SDK's stamp read for any caller other than a save:** no save calls it. Its failure path is covered only by the
  unit test against an older gateway.
- **The merged head with the one branch's `060ad0fdd`:** the next step, with its own commits and gates.

## 10. The merge of the one branch's `060ad0fdd`, checked with every option off

**The merge** (`7d9fdeeff`; the one branch's head at 19:28 EST on 2026-11-30, the save line's sixth pass with the
account setting off). The load race fix (`origin/exp/DX-LR2-answer-path-entry-points`) was not on the one branch yet,
so the load hook's second commit is not part of this merge (owed, 9.8.4).
- **Two conflicts, each resolved by keeping both sides:**
  - `main.clj` `/health`: this line's `removalStampMissing` (present only once counted) and the one branch's
    `accountIdsNopredForTests`. Where a request opens its database: the one branch's `close-window!` on every POST,
    then this line's per-account read.
  - `storage.clj` `commit!`: the one branch's `account-claims/guard!` first (before any check that can refuse the save,
    its R4-1 and R4-4), then the save line's `declined-check!` on the replay rule's off path. That is the fourth save
    line review's R4-3: a decline check exists with the rule off. The frame check and the record of a declined command
    stay on the rule's off path too.
- **An option-on question for the reviewer:** with the replay rule on, `removal-commit/decline-check!` judges a save
  before the writers, so there a decline comes before `guard!`.
- **Auto-merged:** `account_claims.clj` (the one branch's only), `group_prepare.clj`, `subject_create.clj`,
  `subject_owners.clj`, `subject_save.clj` (`general-hash`), `s6/stored-id-sites.txt` and the save line's lab files.

**After the merge, on this branch:**
- **`3111572e8`:** `declareProtection` is the one branch's again (section 0). Two test files: the differential's
  declaration case, and the five cases of the changed answers.
- **`42db2381a`:** S1's seam property ran into the one branch's new rule (R4-4: under the account setting, a gateway
  with predecessor lookup off serves no save; 409 `AccountIdsNeedPredecessorLookup`). Its first turn of the setting
  stopped the scenario in the every-option-off arm (41 checks, 1 failed). Its fleet now runs predecessor lookup on from
  the step that turns the setting on.
- **`1017d15b8`:** the gate phases `plainonly` and `keysoff`.

**Gates with every option off.** Gateway gates on `1017d15b8`; its gateway source equals the final head's. SDK gates
and the every-option-off arm on `42db2381a`; the save line's gates on `d929312db`:
| Gate | Result |
| --- | --- |
| Request differential against `060ad0fdd`'s SDK source (optimistic commit, replay, `declareProtection` left out, true, false; three runs each) | byte-identical (`42db2381a`) |
| The changed answers (`options-off-answers.test.ts`) | 5 of 5 on this SDK and 5 of 5 on `060ad0fdd`'s SDK source |
| SDK suite | 501 passed, 53 skipped, 0 failed (the one branch: 489, 53, 0; the 12 more are `removal-stamp.test.ts` 7 and `options-off-answers.test.ts` 5); `tsc --noEmit` exit 0 |
| Unit suite | 87 of 87 |
| Stored-function identities (`era3/idents7.sh`, 11 writer settings) | 70 of 70 equal in every setting, the 2 known new keys (the removal fence's) |
| The removal gate's paired native log (`era2/gate.sh` paired) | every datom identical on every arm (`base`, `base2`, `off`, `on`, `commit`); R2-2 records 0; the source-less case identical, datoms and replies |
| The key store paired (`b2-keys/gate.sh` paired) | native log, replies and key store after a shred pass identical, with removals and with none, unsealed and sealed |
| The failure lines and replies | lines 10, 0 failed; replies 9 and 9 (file) and 15 (PostgreSQL), 0 failed |
| B2 with every option off (`keysoff`) | file and PostgreSQL, 0 failed |
| The every-option-off arm (`plainonly`, `42db2381a`) | 280 checks, 0 failed; S1's property 40 schedules, 122 declines, 0 violations (the eighth pass's keys planted: 8), the setting turned on in 36 |
| The gateway's suites | the `http-route` difference of 9.9 only (fake peer); every other test as on the one branch |
| The save line's gates with the setting absent (`era6/save-line-gates.sh`) | `SAVE_LINE_EXPECTED OK` on `d929312db`: 21 logs, 7 failing test-settings, the 7 listed (R4-9, the era CasConflict, race-general-writer, the replay without a frame source), every other test passed |

- **The save line's gates first failed on `1017d15b8`:** 16 checks not listed, all in the two nopred settings. The
  sixth pass refuses saves under the account setting on a gateway with predecessor lookup off unless
  `TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1`, which its own runner sets for those settings. This branch's copy of the
  settings now does too (`d929312db`), then the rerun above.
- **What section 0 needs from the reviewer:** the options-off verdict on this head. The open items are the five
  answers of section 0 and the `http-route` difference.

## 11. The merge of `b75d15488` (the load race fix) and the load hook's second commit

### 11.1 The merge (`eeeecd108`)

`origin/exp/DX-INT1` at `b75d15488` (read at 19:52 EST on 2026-11-30): a fast-forward from `060ad0fdd` with the load
race fix (`f260936bb`), which changes `main.clj`, `ha_observer.clj` and `ha_shared.clj`. Git merged every file
without a conflict.

**`main.clj`, changed by all three lines, as merged:**
- **The save line (sixth pass):** `close-window!` on every POST where a request opens its database; `guard!` first in
  the writers' `commit!`; `accountIdsNopredForTests` on `/health`; the predecessor-lookup warning at start.
- **The load fix:**
  - `last-answer`, the last guard's fixed reply, around `handler`;
  - `answer-path-namespaces` and `load-answer-path!`, called first in `serve!` and by every entry point that starts
    Jetty without it (`ha-observer`'s fleet mode, `ha-shared`, the engine's reader, `erase1`, the seed smoke).
- **This line:**
  - the removal routes, inside `route-handler-routed`;
  - the per-account read and the request's replay rule;
  - `removalStampMissing` on `/health`;
  - the start check in `serve!`, after the hook and `envelope/start!`.

**Every route of this line is served by `main/handler`, so it sits inside the last guard.** None has a wrapper of its
own, so the review's `throws` steps already cover them: `reply-throws.clj` (`main/handler`) and `observer-throws.clj`
(`ha-observer`'s wrapper around it). In option B, `ha-observer`'s wrapper passes every route except `/health` and
`/ha1/*` to `main/handler`.

### 11.2 The load hook's second commit (`30e95a13b`; `lr1/REVIEW-1.md` Q8, `lr1/REVIEW-2.md`)

**What resolves lazily** (`lr2c/inventory.py` on the merged source): the removal line adds 60 symbols at 185
requiring-resolve sites in all (the review counted 57 sites on `d76b55e68`).
- **The namespaces main does not load:** `removal-commit`, `removal-repair` and `removal-ack`.
- **Already loaded:** `removal-scope` and `main` (main loads them) and `account-claims/encode` (the hook loads
  `account-claims`).

**Per namespace: an ordinary require where it moves no identity, else the hook.**
| Namespace | Lazy callers | What was done |
| --- | --- | --- |
| `removal-commit` | early files (`erase`, `storage`, `envelope`, `subject-create`, `removal-scope`) and `main` (41 sites) | the hook, last. The early files must stay lazy (requiring it there would load it before the stored functions' namespaces and move generated names). `main`'s sites would need `main` to require it before `main`'s own body, which the hook does without touching `main`'s compiled code |
| `removal-repair` | `envelope` (early), `main`, `removal-commit` | the hook; `removal-commit`'s one site became an ordinary require (`removal-repair` needs only what `removal-commit` needs) |
| `removal-ack` | `main`, `erase` (early) | the hook; `removal-commit` already required it |
| `stats` | `removal-commit` (3 sites) | ordinary require (`main` loads `stats` first on every path) |
| `removal-scope`, `main` | early files, `removal-commit` | stay lazy, classified: both are loaded before any request (`removal-scope` by `storage`, `main` itself) |

So `answer-path-namespaces` gains `removal-ack`, `removal-repair` and `removal-commit`, after the six. The review's
list (`lr1/review1/common.clj` `lazy-syms`) gains the 60 symbols: 104 in all. `lr2c/inventory.py` OK, `plants.py` OK.

**Q8's six points:**
1. **The list:** the three namespaces in the hook. The other exceptions are named:
   - `layout-replay`: one thread, as before;
   - `removal-scope` and `main`: loaded by main.
2. **`review1/inventory.clj` on the merged head:** every lazily resolved symbol bound after the hook (gates, 11.4).
3. **Identities:**
   - after a served start, the load fix's check in its 12 writer settings;
   - with each removal option on (per account, the subject check, the worker's age): `era6/idents-removal.sh`;
   - `removal-commit`'s stored function at start against at the first removal (`era6/commit-fn-order.clj`):
     `commit-code` is a quoted literal with no generated names (no `#()`, no syntax quote), so its text and the
     stored function's are the same in either order.
   - Results in 11.4.
4. **No load-time effect besides reading settings:** no `defonce`, `alter-var-root`, thread, connection or future at
   load in the three namespaces (their threads are `future`s inside a request); atoms and lock objects only.
   - **Three numbers parsed at load:** `TX2_REMOVAL_WAIT_MS`, `TX2_REMOVAL_TEST_PAUSE_MS`,
     `TX2_REMOVAL_WORKER_COMPLETE_MS`. A bad value now stops the gateway at start instead of failing its first
     removal (or the key-shred worker's first pass).
   - **Other settings read once:** `TX2_REMOVAL_WORKER_DATABASE_WIDE`, `TX2_REMOVAL_REPLAY_RULE`,
     `TX2_REMOVAL_STAMP_REQUIRED` and `TX2_PROTECTION_SEALED_ONLY` are switches (`"1"`, `"0"`, else the default),
     never an error.
   - **The host name:** `removal-ack` reads it at load (`InetAddress/getLocalHost`, inside a try).
   - **The same value, parsed earlier:** each is read from the environment, which a running JVM cannot change, so
     parsing at start gives the value the first removal would have read.
   - **Values derived at load from another namespace's variable:** two, `worker-complete-ms` and `removal-ack/on`, both
     from `removal-scope/enabled`, itself an environment switch. A test that changed it after start would change it
     for both orders; none does (no `alter-var-root` or `with-redefs` of `removal-scope/enabled` in `lab/`). A test
     that redefines one of these namespaces' own variables does so after their load in either order.
5. **The paired native log after `serve!`** (the key gate's paired phase starts through `review1/serve-first.clj`),
   with removals and without: 11.4.
6. **The hook on the entry points of F1:** the load fix's `entries` step (7 entry points) checks none unbound at first
   accept, with the removal namespaces in the list: 11.4.

### 11.3 A request reads the replay rule only when it needs it (`89e0569a2`)

- **Before:** `main.clj` read the database's replay rule for every database request (`replay-rule?`: a `d/entid` of
  `:triplex.scope/replay-rule`, which with every option off is absent, so nothing more).
- **The difference it made:** the gateway's `feed-test` `http-route` runs a log request on a fake peer whose `d/entid`
  answers every ident. The read went on to the scope entity, the fake refused it, and the route answered 400 before
  the test's body read: 3 failures where the one branch has 1 error (9.9). The key gate's suites phase requires the
  two equal.
- **Now:** `rule` is a delay, forced by a save that states `frameSourceK`, by an answer of a protected database (the
  stamp header, the frontier's `removalStamp`), or by a check under the request's binding (`replay-rule?` derefs it,
  once). A request that needs none reads none, as on the one branch.
- **A fault in that commit, found by its own gates and fixed in `cc50b7fca`:** the delay was forced inside the binding
  that holds it, so `replay-rule?` found the delay bound and forced it again, a stack overflow on every request that
  asked for the rule (a protected save, a protected answer). The gates on `fcec7a51c` showed it: `row1-storage.sh`'s
  head side printed nothing (`StackOverflowError` at `main.clj:655`), the replies phases failed with the overflow, and
  the paired logs differed. The read now clears `*replay-rule*` for its own call. Those gates' logs stay in
  `merge2/` under `fcec7a51c` and are not counted; 11.4 is on `cc50b7fca`.

### 11.4 Gates on the final head

Every gate on `cc50b7fca`, every option off unless a row says otherwise; the one branch is `b75d15488`. Mac, toy
sizes; evidence in the lab's evidence folder `DX-ERA6/merge2/` (`q2.sh`, `p2.sh`, `race.sh`, `pg.sh` and their logs).

**Mine (the options-off set and the load fix's gate):**
| Gate | Result |
| --- | --- |
| Request differential against `b75d15488`'s SDK source (optimistic commit, replay, `declareProtection` left out, true, false; three runs each) | byte-identical, 9 requests each |
| The changed answers (`options-off-answers.test.ts`, 6 cases) | 6 of 6 on this SDK and 6 of 6 on `b75d15488`'s SDK source |
| SDK suite | 504 passed, 53 skipped, 0 failed (501 before, plus `row1.test.ts` 2 and the claimed-command case 1); `tsc --noEmit` exit 0 |
| Unit suite | 87 of 87 |
| The storage driver failing on an unprotected database (`era6/row1-storage.sh`: a read, a save, a fence) | identical to `b75d15488`: read 400 `GatewayError`, save 503 `OutcomeUnknown`, fence 503 `OutcomeUnknown` |
| The load fix's gate, one command, `B2_GATE_PHASES="paired suites lines lr1"` against `b75d15488` | **exit 1, for the base only** (below). paired: native log, replies and key store after a shred pass identical, with removals and with none. suites: equal (92 tests, 236,380 assertions, 1 error; `sweep-shapes` 89). lines 10, 0 failed; replies 9 and 17 (file), 15 and 17 (PostgreSQL), 0 failed. lr1: inventory OK (104 symbols), plants OK; after the hook only `layout-replay/run!` unbound; served: 0 unbound at first accept, 64 of 64 in 2 trials; entries: 7 of 7, 0 unbound at `run-jetty`; hook2: 0 loaded twice; throws: no exception text; idents: 75 of 75 equal in 12 settings, 0 moved, 6 new: 4 in `removal-commit` (`commit-code`, `commit-ident`, `replay-rule-attr`, `stamp-required-attr`) and 2 in `removal-scope` (`fence-code`, `fence-ident`) [corrected after the ninth review's V9: the gate's `compare.py` printed only the first four]; `account-claims` loaded first against loaded by the hook: equal (5 keys) |
| The race step against the one branch before the fix (`060ad0fdd`; `B2_GATE_PHASES=lr1 LR1_STEPS=race`) | **exit 0.** The base breaks as it must: `lost-once` planted, answered 500 `GatewayError`; `lost-always` lets the unbound call's exception reach Jetty (500); `hooked` loads `failures`, `outcome` and `reply` during requests. This head: every case the typed 409 `ProtectionPolicyMismatch`, nothing planted, no namespace loaded during requests, no exception text. `loop`: 0 wrong of 1,600 on this head; on the base 0 in this run, but the base's count varies by run (5 of 1,600 escaped in the reviewer's run, 1 in DX-ERA7's): it is a control that passes whether or not the race shows, as REVIEW-2 says [corrected after the ninth review's V9] |
| Identities with each removal option on (`era6/idents-removal.sh`: per account, the subject check, the worker) | 75 of 75 equal in each, 6 new; stored functions lean 5 of 5, legacy 3 of 3; `commit-code` at start and at the first removal identical |
| The removal gate (`era2/gate.sh` `paired suites lines plainonly keysoff`) | paired: every datom identical on every arm; the source-less case identical, datoms and replies; suites 76 tests, 71,174 assertions, 1 error on every arm; the every-option-off arm 280 checks, 0 failed; B2 with every option off 16 checks, 0 failed (4 runs); replies 9 (file, twice) and 15 (PostgreSQL), 0 failed |
| The save line's gates with the setting absent (`era6/save-line-gates.sh`) | `SAVE_LINE_EXPECTED OK`: 21 logs, 7 failing test-settings, the 7 listed |

**Why the one command exits 1 against `b75d15488`:** its race step requires the base to show the lost race
(`LR1_EXPECT=broken`: `lost-once` and `lost-always` plant a half-loaded `reply` and must break the answer). A base
that holds the fix loads `reply` before any request, so nothing is planted and the base side cannot break: `LR1 base
lost-once did not hold`, `LR1 base lost-always did not hold`, the only two failing lines. This side passes every case.
The merge agent's standing command takes as its base the one branch's head before the merge being checked
(`v01/READINESS.md` at `b75d15488`: `060ad0fdd`), so the race step ran once more against `060ad0fdd` alone (row above);
no other step was repeated.

**The reviewer's standing gate** (its tools at `0df2f6672`, the one branch's SDK placed beside the head's):
| Gate | Result |
| --- | --- |
| `sdkdiff.sh` against `b75d15488`'s SDK and gateway, plain and save-wire | requests, answers and step outcomes equal on both gateways and both variants (152 requests); what a caller sees: equal. The added calls per request are listed in section 0 |
| `paired7.sh` | every datom and every reply identical (`a-off`, `b-off`); without the decline datoms identical (subject, commit); the source-less case identical |
| `idents7.sh` | 70 of 70 equal in every setting, the 2 known new keys |
| `idents9.sh` | 12 settings: 75 of 75 equal, 0 moved, 0 missing, 6 new (4 in `removal-commit`, 2 in `removal-scope`, as above); installed functions equal |
| `run.sh s5a3 S5_ONLY=r22` | server rule off 23 of 23; rule on 22 of 23 (R4-9, listed); general rule off 13 of 23, rule on 12 of 23 (the listed `race-general-writer`: the removal runs on the save's own thread, `OverlappingFileLockException`; plus R4-9). Every failing case and every case answer the same as the reviewer's own runs on `a690a86db` (`DX-ERA3-9/r22-*`). The runner prints `EXPECTED_FAILURES MISMATCH: no ERA3_SUMMARY line` for this main (it prints `DX-S5R3_RESULT`) |
| `run.sh r9one` on both sources (file authority, `f3 fault src cost`) | 35 oracles, 0 violations on each. FAULT and SRC identical. F3 differs as row 4 says: on the one branch the stale publication moves the head back from 3 to 2 and every route then answers 503; on the head it is refused and the routes answer 200 |
| `run.sh r9one` on PostgreSQL (`ERA3_PG=1`), `fault src` as REVIEW-9 ran it | 9 oracles, 0 violations on each. **FAULT identical on both sources** (unsealed, sealed, unprotected: read 400 `GatewayError`, save 503 `OutcomeUnknown`, a committed save 503 `OutcomeUnknown` and stored). On `a690a86db` the head answered these 503 `ErasureFrontierUnavailable` (REVIEW-9's `r9one-pg-a690a86db`): row 1, now fixed. SRC: the one branch 503 `OutcomeUnknown`, the head 409 `ErasureFrontierChanged` (row 3), nothing stored on either. With `f3` included, both sources stop in F3 on the same error: the authority's `records` primary key refuses the stale publication (PostgreSQL was already safe, row 4) and the case does not catch it, as REVIEW-9's run on `060ad0fdd` stopped |

