# Ninth adversarial review: removal on request merged onto the one branch's 060ad0fdd (DX-ERA3, 2026-11-30)

**Under review:**
- **The merged head:** `origin/exp/DX-ERA6-removal-on-save-line` at `a690a86db`. It holds the ninth pass `a5e6fd842`
  merged with the one branch `origin/exp/DX-INT1` at `060ad0fdd` (merge commit `7d9fdeeff`), then `3111572e8` (the SDK's
  `declareProtection` back to the one branch's), `42db2381a`, `1017d15b8`, `d929312db` and the page.
- **Part A's SDK questions were first run on the ninth pass `a5e6fd842`,** against its base `65a851d1b`.
- **Not yet merged:** the load fix (`origin/exp/DX-LR2-answer-path-entry-points`). So question 6 waits for the next head.

**Reviewer branch `exp/DX-ERA3-removal-review`** (merges `a690a86db`). Tools added this pass, all in `era3/`:
- `sdkdiff.sh`, `sdkdiff.ts`, `sdkdiff_cmp.py`: the client's requests, request for request. Two gateways run, the one
  branch's and the head's, each counting every request's calls (`gwcount.clj`). Against each, the one branch's SDK
  source and the head's run one workload, plain and with save-wire.
- `idents9.sh`: the load review's served-start identity check, on any two sources.
- `arm3.sh`: the arm `switch-iii-override-gate-off` as first written, on the flipped and the unflipped source.
- `review9one.clj` (mode `r9one`): cases that run on the one branch's source and the head's alike (F3, FAULT, SRC, COST).
- `review9.clj` (mode `r9`): part B in process (W2, LK1, SRV4, the writers' audit).
- `gwdrive.sh`, `f4sdk.ts`, `fleet.ts`: one gateway over HTTP, started through `serve!` or through failover option B's
  fleet entry, and a driver.
- `row1.test.ts`: how `transactCommand` handles each 503 code.

No code under review was changed.

**Conditions:**
- Mac only, toy sizes, the lab's four heavy slots shared with other agents, at most two of mine at once.
- Every container ran image `sha256:21a67288007d...` with the reviewed source mounted.
- Every time on this page is a Mac diagnostic.
- Written 2026-11-30, 19:29 to 20:58 EST.

## Verdict

**With every option off, the merged head `a690a86db` equals the one branch `060ad0fdd` on every measure I ran, with one
exception: row 1 of the builder's section 0.** I ran each check myself:
- the stored native log;
- the replies;
- the key store;
- both identity checks;
- the client's requests and bodies, request for request;
- the SDK suite.

**Row 1 is the merge's one condition (V1, Medium).** It answers 503 `ErasureFrontierUnavailable` for any failure with an
SQL exception in its causes.
- **The reason the builder gives is wrong for saves.** The one branch already answers a save's SQL failure 503
  `OutcomeUnknown`, before and after the commit. Only reads were 400.
- **The new code changes what the one branch's SDK does with a committed save.** `transactCommand` looks up a committed
  save answered `OutcomeUnknown` and returns its receipt. Answered `ErasureFrontierUnavailable`, it throws.
- **The classifier is too broad.** A storage driver's SQL failure on an unprotected database is answered as a removal
  authority failure.
- **The smallest fix:** with every option off, keep the one branch's answers.

The rest of section 0 is accepted. Row 4 (a stale publication on the file authority) is a real correctness fix:
- **On the one branch, by my run:** a stale publication moved the head back. The database then refused every request,
  and the restore route could not repair it.

**Part B: rated, none holds the merge.**
- **F4 (Medium, for turning the rule on):** the counting half counts this SDK's own fresh clients. So the stamp
  requirement's turn-on condition (the count stays 0) is never met in a deployment that starts processes. Once on, the
  requirement refuses every fresh process's first protected save, removed subject or not.
- **Failover option B's fleet (Medium, open, not this line's):** a removal there is accepted and the value is masked.
  But the removed value's key is never deleted.
- **Rated as found elsewhere:**
  - LK1's first claim (V6, Medium): reproduced. Sealed saves on the unlocked path skip the protected-transport check.
    With this line's per-account option, every save takes that path.
  - LK1's second claim: a removal pending in one account refuses every account's requests with every option off, and
    none per account.
  - SRV4: answered by design (a new protected attribute and a migration; refuse meanwhile).
  - RT1R: this line adds one place, Low.
- **Case F (Low):** acceptable for turning the rule on, with the caller's contract stated.
- **Two workers racing on one pending removal:** safe in all 50 races with the removal pending (20 with every option
  off, 30 per account).

## Part A: the options-off verdict

### 1. Stored log, replies, key store and identities (on `a690a86db`)

| Check (my run) | Result |
| --- | --- |
| Paired native log, `era3/paired7.sh` (one = `060ad0fdd`; the head twice; `era2/paired.clj` from the head) | the one branch stable; both every-option-off arms identical every datom and every reply; the per-subject and commit-boundary arms identical, 0 decline datoms; the case with no frame source identical (409 `ErasureReplayDeclined` twice on both) |
| Key store, `b2-keys/gate.sh` paired against `060ad0fdd` (file authority) | native log, replies and the key store after a shred pass identical, with removals (651 and 696 datoms, 0 and 5 keys) and without (647 and 697, 0 and 10), unsealed and sealed |
| The 70-key check, `era3/idents7.sh` (11 writer settings) | 70 of 70 equal in every setting; 2 new keys, `removal-scope/fence-code` and `fence-ident` |
| The load fix's check after a served start, `era3/idents9.sh` (`lr1/review1/idents-served.clj` from `9627d0a8c`; 12 settings) | the one branch 75 variables, the head 81. The 75 common are equal in every setting: 0 moved, 0 missing. The functions installed in a lean and a legacy scope are equal in every setting, and so are the replies |

**The 6 new variables after a served start, named:**
- `removal-commit/commit-code` and `commit-ident`: its stored function, loaded at the first declaration's
  `requiring-resolve`, and installed by no request with every option off;
- `removal-commit/replay-rule-attr` and `stamp-required-attr`: two keywords, never installed with every option off;
- `removal-scope/fence-code` and `fence-ident`.

### 2. The SDK with every option off

**My differential (`era3/sdkdiff.sh`).** The workload is 152 requests and 102 steps, on four databases: unsealed,
sealed, `sealed` left out, and unprotected. On each it runs:
- declarations;
- optimistic saves;
- a stale read, then a save: a conflict, then the replay;
- a save whose answer the proxy cuts after the gateway answered, then the lookup;
- a save the proxy answers 503 `OutcomeUnknown` without reaching the gateway, then lookup, fence and replay;
- a derived write under the frontier's sequence, and one under the old sequence after a removal;
- a removal, and reads after it;
- after the removal, saves from a client that had read before it and from one that never read, two each;
- the declaration again with `sealed` left out.

How it was run:
- **Who and where:** the one branch's SDK source (`060ad0fdd`) and the head's, each against the one branch's gateway and
  the head's, plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`.
- **The stability control:** the one branch's SDK twice per gateway.
- **Masking:** the random client, operation and attempt IDs; ULIDs, also inside row-text headers; clocks; database names.

| Comparison | `a5e6fd842` against `65a851d1b` | `a690a86db` against `060ad0fdd` |
| --- | --- | --- |
| Stability (one branch's SDK twice), each gateway and variant | equal | equal |
| Requests: one branch's SDK against the head's, same gateway | 4 differences, all `declareProtection` with `sealed` left out: `true` sent for `false`, and one more request after 409 on the existing unsealed database | **equal** (method, path, body, content headers) |
| Answers and step outcomes, same gateway | differ only through those declarations (the `default` database sealed) | **equal** |
| What a caller sees: the one branch's SDK on its gateway against the head's SDK on the head's | the same 4 | **equal**, requests, answers and outcomes |
| Answers carrying `x-triplex-removal-stamp` | 0 | 0 of 1,824 |

- **The SDK suite on `a690a86db`:** 501 passed, 53 skipped, 0 failed. `tsc --noEmit` exits 0. On `a5e6fd842` it was 499,
  53 and 0.
- **A path where an options-off client still sends something the one branch's does not:** none found. The client
  learns a stamp only from `x-triplex-removal-stamp`, and no answer carried one with every option off. With no stamp
  held, a save sends `frameSourceK` and no `removalSeen` (the bodies are byte-equal).
- **The 8 call sites the ninth pass changed to state `false`:** none changes behaviour against the one branch. `false` is
  the one branch's default, and every caller on the head states `sealed` (`git grep "declareProtection("`). No harness
  moved from sealed to unsealed.

### 3. Reads per request with every option off

Every request's calls were counted on both gateways (`gwcount.clj`): every function of `datomic.api` and of the
privacy, erase, envelope, scope, removal and account namespaces. Only the serving thread was counted, so the key-shred
and sampler threads are left out. The one branch's SDK ran the same 148 database requests on both.

| Request | Calls the head makes that the one branch does not, per request |
| --- | --- |
| Every database request (read, reach, basis, begin, operation, fence, frontier, save) | one `d/entid` of `:triplex.scope/replay-rule` (the attribute is absent, so nil; nothing more is read); `replay-rule?`; `per-account?` 2 to 3 times (each returns false on the process option, reading nothing) |
| A save answered 409 (6 in the workload) | one `d/db` and a JSON parse of the refusal (`after-refusal`) |
| A removal | one authority read (`head.json`, the F3 comparison), one digest, 2 datom reads, one call of the acknowledgement journal (absent, so nothing written) |
| A declaration | 2 datom reads (`scope/entity`, `scope/value`) |
| Creating a database | none |

- **Totals over the workload:** `d/entid` 2,551 to 2,665; `d/db` 495 to 505; `d/datoms` 1,579 to 1,597.
- **Not read, per request:** no removal authority, no switch (each is read once, at load), no stamp.
- **The cost, as Mac diagnostics only (`review9one` COST, 1,000,000 calls on a real database):**
  - the replay-rule read costs 35 ns per request, of which `d/entid` of the absent ident is 20 ns;
  - a read route takes 131 µs (p50) on the head and 133 µs on the one branch.
- **`feed_test` `http-route` (3 failures here, 1 error on the one branch):** the builder's account holds. The test's fake
  peer answers every ident, so the read goes on to the scope entity and the fake refuses it. On a real peer the read
  stops at nil.

### 4. The merge with the save line

- **Every option off:** `storage/commit!` runs `account-claims/guard!` and then `declined-check!`, the one branch's
  order. With the setting absent, `guard!` refuses nothing. The R2-2 group of the save line (`s5/attack3_gate.clj`,
  `S5_ONLY=r22`, every writer) ran on the head:
  - server setting, rule off: 23 of 23 assertions pass. On every writer the replay across a removal is declined and
    nothing chosen before is stored (`storedAfter` null);
  - server setting, rule on: 22 of 23. The one failure is listed: the replay with a null frame source, which the rule
    declines;
  - general setting (`TX2_SUBJECT_SAVE=0`): the listed `race-general-writer` artefact only (lines 387 and 388, 5 each),
    and with the rule on also the null-frame case.
- **Rule on: `decline-check!` runs before `guard!`. Rated Low (V3).** A gateway that `guard!` would refuse records a
  declined command first, which is the same record a serving gateway would make. Smallest fix: call `guard!` before
  `decline-check!` in main's write path.

### 5. Checks the builder changed

- **The arm `switch-iii-override-gate-off` (`era3/arm3.sh`).** I ran the arm as first written: the whole database-wide
  gate, every option off, rule off.
  - On the unflipped source it fails 6 of 871 checks; on the flipped copy, 6 of 872. The 6 are the same checks.
  - So the 6 are the replay rule's own cases with the rule off, not switch (iii). `plain` is a fair reading of "every
    other option off".
  - I would rather the arm run the whole gate on both copies, with the 6 listed by name. That keeps 866 checks under
    (iii) instead of 280.
- **The stored-ID sites.** The two new lines in `removal_commit.clj` (`declined-lookup-keys`) only look commands up, by
  `d/entid`, in `declined-by` and in `storage/declined-check!`; they store nothing. **V4 (Low):** the inventory's
  pattern does not match `account-claims/stored-command`, so `declined-keys`, which does store, is outside the
  inventory. Fix: add `:triplex.removal/declined-command|account-claims/stored-command` to the pattern.
- **The corrected report:** the 6 failures by name agree with my run.
- **S1's seam property with predecessor lookup (`42db2381a`).** My run of the every-option-off arm (`plainonly`): 280
  of 280, 122 declines, the setting turned on in 36 of 40 schedules, the eighth pass's keys planted break it 8 times,
  and W1 counted once.
  - Before the setting, predecessor lookup is the arm's own (off).
  - After the setting, a request with lookup off is only refused, 409 `AccountIdsNeedPredecessorLookup`, and stores
    nothing. So the property loses no case it needs, and still exercises the seam.
- **The save line's gates copy (`d929312db`).** Its two nopred settings now carry `TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1`,
  the same as `s6/clj-run.sh` lines 49 and 50. So the 16 would not fail on the save line's own runner.

### The builder's options-off numbers on the merged head, matched or refuted

| The builder's number (page, section 10) | My run | |
| --- | --- | --- |
| Request differential against `060ad0fdd`'s SDK byte-identical, 3 runs (optimistic commit, replay, `declareProtection` left out, true, false) | equal over a wider workload: 152 requests, 4 databases, plain and save-wire, both gateways | matched |
| SDK suite 501 passed, 53 skipped, 0 failed | 501, 53, 0; `tsc` exit 0 | matched |
| Identities 70 of 70 in 11 settings, plus the 2 removal-fence keys | the same; and the load fix's served check: 75 of 75, plus 6 named | matched |
| Paired stored log identical on every arm | identical (`paired7.sh`) | matched |
| Key store paired identical | identical (`b2-keys` paired, file authority) | matched |
| The every-option-off arm: 280 checks; S1's property 122 declines, 0 violations, 8 planted, the setting on in 36 | 280 of 280; 122, 0, 8, 36 | matched |
| The save line's gates with the setting absent: exactly the 7 listed fail | not run whole. The R2-2 group failed exactly its listed assertions in each setting | partly |
| Gateway suites differ only in `feed_test` `http-route` | one branch: 76 tests, 71,174 passed, 1 error (`http-route`, `json.clj:82`); head (off, subject, commit): 71,174 passed, 3 failures, all `feed_test.clj` lines 88 to 90 (`http-route`) | matched |
| Section 0's five answers, each "a correction" | rows 2 to 5 accepted; row 1 refuted for saves (V1) | refuted, row 1 |

### 6. The load hook

Waits for the head with the load fix. The served-start identities above are the baseline. The hook's commit must keep
the 75 equal and bring in `removal-commit`, `removal-repair` and `removal-ack` per `lr1/REVIEW-1.md` question 8.

### The five changed answers (section 0)

I ran the cases on `060ad0fdd`'s source and on the head's (`review9one`, `r9one`; failures injected with a
`java.sql.SQLException` in the causes):

| Case | One branch | Head |
| --- | --- | --- |
| A save, the failure before Datomic | 503 `OutcomeUnknown` | 503 `ErasureFrontierUnavailable` |
| A save that committed, then failed | 503 `OutcomeUnknown`; stored; the lookup answers committed | 503 `ErasureFrontierUnavailable`; stored; the lookup answers committed |
| A read | 400 `GatewayError` | 503 `ErasureFrontierUnavailable` |
| A removal failing at its publication | 503 `OutcomeUnknown`; the resend 200 | 503 `ErasureFrontierUnavailable`; the resend 200 |
| An **unprotected** database, a read and a save | 400 `GatewayError`, 503 `OutcomeUnknown` | 503 `ErasureFrontierUnavailable` "The removal authority failed mid-way (its session was lost); this gateway completes what it left pending", logged at `authority` |

**V1 (Medium), row 1:**
- **The claim does not hold for saves.** The builder: "on the one branch the 400 made the adapter take a decided refusal
  without a lookup". But the one branch answers a save 503 `OutcomeUnknown`, and the adapter already looks it up.
- **What changes, from `era3/row1.test.ts`, on the SDK source both branches share:** `transactCommand` given a committed
  save answered 503:
  - `OutcomeUnknown`: one claim lookup, and the receipt is returned;
  - `ErasureFrontierUnavailable`: thrown, with no lookup.
- **Who depends on it:** the lab's correctness campaigns (`chk1`, `hasync1/v3/replacement.ts`, `load1`,
  `w1/group/workload.ts`). They rely on the receipt after an unknown outcome, and storage failures are what failover
  produces.
- **The classifier (`authority-fault?`)** matches any `SQLException` among the first 8 causes. On PostgreSQL storage
  that is also Datomic's own driver.
- **Smallest fix:** map authority faults only when `removal-scope/enabled` (every option off, the one branch's answers).
  Or tag the authority's own calls and keep `OutcomeUnknown` on write routes.
- **Row 2 goes with it.**

**Row 3 (accepted).**
- **Decided, right.** The refusal comes before the transaction, so nothing is stored. A decided answer is right, and the
  one branch's SDK takes it as decided, with no lookup.
- **On the file authority nothing changes.** Both branches answered my two cases 503 `OutcomeUnknown`: a missing source,
  and a source that cannot be opened. The lock on the source's directory fails first.
- **On the PostgreSQL authority** (`ERA3_PG=1`), the head answered both 409 `ErasureFrontierChanged`, as section 0 says.
  Nothing was stored. The one branch on PostgreSQL answered both 503 `OutcomeUnknown`, also storing nothing. The
  FAULT answers on PostgreSQL were the same as on the file authority, on both sources.
- **Low:** a source that cannot be opened for a passing reason is answered as a stale ticket.

**Row 4 (accepted, confirmed).** The case: three removals published; a writer holding the cut from before the second
publishes the second's entry again.

| | One branch | Head |
| --- | --- | --- |
| The stale publication | written: the head moved back from 3 to 2 (data at 3) | refused 503; the head stays at 3 |
| Reads of every subject | 503, both unsealed and sealed | 200, no removed value |
| A save; a new removal | 503; 400 `GatewayError` | 200; 200 |
| The restore route | 503; the head stays at 2, so the database is refused for good | 200; head 4 = data 4 |
| A removed value answered | no (the database refuses) | no |

- **PostgreSQL cannot do it.** Its publication updates the head only `WHERE ... payload=?` (the head it read) in one
  transaction, and throws otherwise (`authority_sql.clj` `publish!`, the same on `060ad0fdd`).
- **Seriousness on the one branch:** a lost file lock makes the database unavailable until an operator rewrites
  `head.json` by hand. By the builder's reading, which I did not run, the later removal's key is also never deleted,
  because the key pass reads the head.

**Row 5 (accepted):** a fixed text in place of an exception's. The SDK reads codes, not texts.

## Part B: options on (rated)

### 7. Case F with the rule on

- **What it does.** A client that never read the database is declined once on its first optimistic save of a removed
  subject's protected value, then stored. The builder's traces show it; with the stamp requirement on, my `f4sdk` run
  shows the same (refused once, then stored twice).
- **Acceptable for turning the rule on, and stricter than before.** A client that has read nothing has no evidence that
  its values were chosen after the removal. A queue message written before the removal and processed by a fresh worker
  is exactly that case. The ninth pass's stamp read made such a save stored at once.
- **What a caller must do,** in the SDK's documentation:
  1. Treat `ErasureReplayDeclined` as "the values may predate a removal of this subject's field".
  2. Never resend blindly. Derive the values again from a read made after the refusal, or drop the write when its source
     predates the removal (a queued message).
  3. A process that writes protected values should read the subject before its first save. Any answer of the database
     carries the stamp.
- **The limit, stated:** the stamp dates what the client has seen, not where its values came from.

### 8. The findings carried from the eighth review

| Finding | State on `a690a86db` |
| --- | --- |
| S1 (a command declined by one gateway stored by another) | **Closed.** One key function for both rules. My every-option-off run: 122 declines, 0 violations, the old keys planted break it 8 times |
| F4, the counting half | **Open, V2 (Medium, rule on).** `f4sdk`, rule on, requirement off, no removal anywhere: 5 fresh clients each saving a never-removed subject's protected value moved `removalStampMissing` from 0 to 5. The count cannot tell this SDK's fresh clients from an older SDK |
| F4, the refusing half | **Built, default off; not ready.** With it on, a fresh client's first save of a never-removed subject was refused 409 `RemovalStampRequired`, then stored; a client that read first was stored at once. Every fresh process pays one refused save. Smallest fix for both halves: count and refuse only saves that state neither `removalSeen` nor `frameSourceK`. Pre-save-line SDKs state neither; this SDK and the one branch's state `frameSourceK` on every optimistic first attempt and replay, which the merged rule judges at its earliest point |
| J1 (the fleet's journal) | **Closed in process** (`era3/j1.sh`: `gate.clj` `ack-journal` and `ack-journal-fleet` with `TX2_REMOVAL_ACK_JOURNAL_DIR`). Every option off 19 checks, per account 27, commit boundary 27, 0 failed. In each the directory held every gateway's file, and both the write gateway and a new gateway named both lost removals. Not rerun on a stack |
| L1 (the scan outside the lock) | Read: the two passes plus the log read under the lock cover every transaction up to the lock. Not run at scale |
| G1 | Closed. My R2-2 runs failed exactly the listed assertions (387 and 388, 5 each) |
| R2b | A deployment rule (the protection route behind the owning service), accepted as such |
| W1 | Listed, unchanged: closes when the rule is on everywhere |
| R4-3 (a decline check with the rule off) | Held on every writer (section 4) |

### 9. The three switches

- **(i), the replay rule** (now a value per database; the permission defaults off): **ready once two things hold.**
  1. This SDK is deployed to every caller. Older SDKs' replays with a fresh `sourceK` are stored by either rule (F4's
     gap).
  2. The caller contract of case F is published.

  V3 is Low and does not block. F4's requirement is not needed for (i).
- **(ii), the 30-second completion worker:** safe where it runs. Two workers and the client racing on one pending removal
  gave one outcome in 50 of 50 races, both modes (section 10). It has no effect where no worker runs (failover option
  B), so it is not ready as the whole answer to a client that went away.
- **(iii), sealed only:** **not ready.** SRV4 shows that protecting a field that already holds clear values breaks reads
  (the staging route accepts it), and (iii) pushes every new declaration to sealed. The route that protects an existing
  field must refuse first (section 11). The SDK default now waits on the local flip branch, which is right.

### 10. Workers by deployment shape

**One gateway, the same workload, two entry points** (`era3/gwdrive.sh` with `fleet.ts`): a sealed database, two
subjects' protected values, a removal of a1's, then 5 s past a 1 s grace. The two entry points are `serve!` and failover
option B's fleet entry (`ha-observer`, `HA1_FLEET_HTTP=1`), each given a file authority.

| | `serve!` | Fleet entry |
| --- | --- | --- |
| Declaration, save, the value before | 200, stored, answered | the same |
| The removal | 200, seq 1 | 200, seq 1 |
| a1 after: entity, Reach, history over HTTP | not answered on any | not answered on any |
| b1 | answered | answered |
| Key files after the grace | 1 (b1's); a1's deleted | **2: a1's key still there** |

**V5 (Medium, not this line's; option B predates it).** On a fleet gateway given an authority:
- a removal is accepted, completed by its own request, and masked on every route;
- but the removed value's key is never deleted. A sealed value stays recoverable from the key store and any backup of
  the data.

A removal left pending is completed only by its client's resend: no worker runs. With every option off, a pending
removal refuses every request of the database (section 11, LK1). The builder's recommendation holds: start the workers
and the start check in every entry point, and put the worker's last pass on `/health`.

**Not tested here:**
- the fleet as configured, with no authority at all;
- a promotion. By the code, a promotion changes no process, so nothing starts a worker.

**Two workers racing on one pending removal** (`review9` W2):
- **The setup:** the removal was left pending after its intent or after its native commit (its gateway stopped); a stop
  after its declaration did not leave it pending database-wide.
- **The race:** two completions and the client's resend, at once.
- **Every option off:** 30 schedules (unsealed and sealed, three stop points, 5 each), 20 of them with the removal
  pending when the race began. In every one: every answer 200, one log entry for the command, nothing pending after, no
  removed value answered, the resend 200.
- **Per account:** 30 races. Every stop point, including the one after the declaration, left the removal pending. The
  outcomes were the same: every answer 200, one log entry, nothing pending after, no removed value answered, the resend
  200.

### 11. Three findings of other work

**LK1 (`be54b1077`):**
- **Sealed saves on the unlocked path skip `ProtectedWriteRequired`: reproduced on this head, and wider with this
  line's per-account option (V6, Medium).** The setup: a sealed database, a shared key store and a required protected
  transport; a plain save.
  - **Every option off (the one branch's code):** through the subject writer, the unlocked path, 200 and stored. Through
    the general writer, 400 `ProtectedWriteRequired`.
  - **Per account (this line):** both 200 and stored. `main.clj` sends every managed write of a database guarded per
    account down the unlocked branch (`(or subject/enabled per-account)`). The transport check is only in the locked
    branch, so with the option on no save meets it.
  - Fix: check the transport before choosing the path.
- **The cost of a removal pending in account a, every option off:** account b's read, save, general-writer save and
  derived write were each answered 503 `ErasureFrontierUnavailable`. The removal stayed pending through all four. Per
  account: none of the four is refused (all 200). A removal left pending after its native commit is published by the
  first of them (a read publishes a committed pending removal first, M1); one left after its intent stays pending, and
  account b is not touched.
- **The claim that the database-wide lock can be dropped for saves of the same database: plausible, with three
  conditions.**
  - **Supporting:** the R2-2 race on every writer is decided by the fence. The save racing a removal is refused
    `CasConflict` with no lock on the subject path.
  - **The three conditions:**
    1. The transport check above must move out of the locked branch.
    2. A delivery from another database keeps the source's lock, as the study concedes.
    3. The 503 cost does not come from the lock. It comes from the cut refusing while `pending.json` exists
       (`privacy/cut`), so dropping the lock does not remove it. The per-account rule does.
  - Not tested by me: derived writes with the lock removed, racing a publication.

**SRV4 (`ac8243da9`).**
- **What happens today:**
  - the public route refuses a declaration on a database holding data: my run gives 409 `ProtectedScopeNeedsMigration`,
    sealed and unsealed;
  - the staging route accepts it, and reads then answer 503 (SRV4's run);
  - a value saved clear stays in the native data (2 copies: the row and its journal change record).
- **The smallest sound way to protect a field that already holds values is not to seal in place.** Datomic's history
  keeps every clear datom, and the journal's change records hold the clear value. A sealed token asserted over them
  leaves both, and reads at earlier pins would answer the clear value. So:
  1. **Declare a new protected attribute,** never written. Every value then goes in sealed from its first write.
  2. **Copy each subject's value into it** with ordinary sealed saves (the application's migration).
  3. **Remove the old attribute's values for every subject through removal on request.** They are then masked at every
     pin and in every journal answer. They are clear values, so no key protects them: their clear copies stay in history,
     in the journal change records and in backups.
  4. **Only Datomic excision of the old attribute, with a rewrite of its journal change records, removes them.** That is
     a separate decision for the owner, and the page must say so.
- **What must be refused meanwhile:** any declaration over an attribute that holds any datom, current or in history, on
  every route, the staging route included. The staging route must refuse with the public route's 409. Today it accepts
  silently and leaves reads 503 for good.

**RT1R (`74f8948ca`, R1-2 and R1-3).** This line adds one new place where client-supplied text is stored (V7, Low).
- **The place:** the acknowledgement journal (`removal_ack.clj`, an option) writes the removal's selectors as sent. Each
  selector's `entityId` or `attribute` is free text of up to 1,024 characters.
- **Why it matters:** the journal file lives outside every backup set and is never pruned. The same selectors are
  already in the authority's log on the one branch.
- **Nothing stored beside a checked row form:** the declined-command records hold command IDs, and the removal's
  journal rows hold identities, no values.
- **Fix:** journal the command, sequence, position and the matched identities, not the selectors as sent.

### 12. The pinned-read rules

**The writers' audit (`rd7/audit.clj` from `4efbf5e02`, copied as `era3/rd7-audit.clj`)**, run read-only on every
database my part B runs wrote (`review9`, inside each scope before it was deleted):

| Mode | Databases | Transactions | Removals | Failing |
| --- | --- | --- | --- | --- |
| Every option off | 36 | 348 | 31 | 0 |
| Per account | 36 | 583 | 31 | 0 |

No transaction retracted a subject's datom without asserting on that subject. No removal on request retracted a
subject's datom (rule c). Rule d (revision) and rule e (regression) were both 0.

**Removed values at every pin under every option set** (the eighth review's P cases, `review8.clj`, on the merged head,
with the batched read on as in the eighth review). The case: a removal left pending and completed; 10 pins before,
between and after; the 4 pinned routes (rows, rows with history, Reach many, batch); the 4 read-option sets (pinned
short-cut and cut lookup off and on); 160 reads a setting.

| Mode | Settings | Removed values answered | The control (a value saved after the removal, at the head) | The pinned-read review's log audit |
| --- | --- | --- | --- | --- |
| Every option off | log boundary, unsealed and sealed | 0 | answered on all 4 routes | 0 violations |
| Per account | log and commit boundary, unsealed and sealed | 0 | answered on all 4 routes | 0 violations |

My first P runs left out `TX2_READ_BATCH=1`. With the batch route absent (404), the control failed on 4 of 4 per-account
settings, so those runs are not counted. The reruns above are the counted ones.

## Findings

| ID | Severity | Holds the merge | Finding | Smallest fix |
| --- | --- | --- | --- | --- |
| V1 | Medium | **yes** | Row 1: any SQL failure answered 503 `ErasureFrontierUnavailable`. The one branch's SDK `transactCommand` then throws for a committed save it used to settle by lookup, and storage failures on unprotected databases are reported as the removal authority's | With every option off keep the one branch's answers (map authority faults only when `removal-scope/enabled`); or tag the authority's own calls and keep `OutcomeUnknown` on write routes |
| V2 | Medium | no (rule on) | F4's count and requirement cannot tell this SDK's fresh clients from older SDKs: the count never stays 0, and the requirement refuses every fresh process's first protected save | Count and refuse only saves stating neither `removalSeen` nor `frameSourceK` |
| V3 | Low | no | With the rule on, `decline-check!` records a decline before `guard!` | `guard!` first in main's write path |
| V4 | Low | no | The stored-ID inventory misses `stored-command`, so `declined-keys` is outside it | Widen the pattern |
| V5 | Medium | no (predates) | Option B's fleet gateways run no key-shred worker: a removed value's key is never deleted | Start the workers in every entry point (the builder's 9.8.4) |
| V6 | Medium | no (every option off, the one branch's; per account, this line makes it every save) | Sealed saves on the unlocked path skip `ProtectedWriteRequired`; per account no save meets the check | Check the transport before the path |
| V7 | Low | no | The acknowledgement journal stores selectors as sent | Journal identities, not selectors |

## What held

- Every equality of part A, two heads, my own tools.
- Row 4 is a fix, and PostgreSQL was already safe.
- The R2-2 replay across a removal on every writer, rule off and on.
- S1's property.
- Racing completions.
- Removed values masked on a fleet gateway.
- The arm of (iii).

## Not tested

- The load hook (question 6). Waits for the head with the load fix.
- Every run on the file authority except where named. The FAULT case injects the SQL failure in process; I ran no
  PostgreSQL authority this pass.
- The fleet with no authority, and a promotion (question 10).
- J1 on a stack (in process only), and L1 beyond reading.
- LK1's derived writes with the lock removed.

## Tests, evidence, cleanup

**Commands** (each under one ordinary heavy token, `DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label
DX-ERA3-<step> -- ...`; the chains that ran them are `chain9a.sh` to `chain9h.sh` in the evidence folder):
- `bash lab/experiments/EXP-DX1/era3/sdkdiff.sh OUT 060ad0fdd a690a86db <worktree>/packages/datomic/era3-sdk-one/src`
  (the one branch's `packages/datomic/src` placed beside the head's so its imports resolve; `ONE_GW_REF=65a851d1b` for the
  run on `a5e6fd842`);
- the SDK suite: `pnpm --filter @triplex-build/triplex-datomic build`, then `vitest run` and `tsc --noEmit` in
  `packages/datomic`;
- `era3/paired7.sh OUT 060ad0fdd a690a86db a690a86db a690a86db`; `B2_GATE_PHASES=paired b2-keys/gate.sh OUT 060ad0fdd`;
  `era3/idents7.sh OUT 060ad0fdd a690a86db`; `era3/idents9.sh OUT 060ad0fdd a690a86db origin/exp/DX-LR1R-answer-path-review`;
- `ERA2_GATE_PHASES=plainonly era2/gate.sh OUT 060ad0fdd`; `ERA2_GATE_PHASES=suites era2/gate.sh OUT 060ad0fdd`;
- `ERA3_MAIN=s5a3 ERA3_TESTS_REF=a690a86db ERA3_EXTRA_ENV="... S5_ONLY=r22 [TX2_REMOVAL_REPLAY_RULE=1]" era3/run.sh OUT off x`,
  server and general settings;
- `ERA3_MAIN=r9one ERA3_SOURCE_REF=<060ad0fdd|a690a86db> era3/run.sh OUT off "f3 fault src cost"` (and `ERA3_PG=1`);
- `ERA3_MAIN=r9 era3/run.sh OUT <off|on> "w2 lk1 srv4 audit"`; `ERA3_MAIN=r8 ERA3_EXTRA_ENV=ERA3_R8_ALL_READ_OPTIONS=1
  era3/run.sh OUT <off|on> p`;
- `era3/gwdrive.sh OUT a690a86db serve "TX2_REMOVAL_REPLAY_RULE=1 TX2_REMOVAL_STAMP_REQUIRED=1" era3/f4sdk.ts`;
  `era3/gwdrive.sh OUT a690a86db <serve|fleet> TRIPLEX_ERASURE_SHRED_GRACE_MS=1000 era3/fleet.ts 5000`;
- `era3/arm3.sh OUT` and `era3/j1.sh OUT`;
- `era3/row1.test.ts`, copied into `packages/datomic/test` for its run and removed after.

**Evidence:** `DX-ERA3-9.tar.gz` in the project's private evidence folder (every run's directory and log, the chains). The
key store's files never left their containers (`gwdrive.sh` lists their names only).

**Cleanup (the lab VM listed at 20:54 EST):** `docker ps -a`, `docker volume ls` and `docker network ls` filtered on
`tx2.holder=DX-ERA3` and on names holding `dxera3` all list nothing.
- **Removed by exact name:**
  - two `sdkdiff` containers, stopped after a diagnosis run;
  - the containers of two runs whose chains I stopped (their logs were kept);
  - one PostgreSQL network a stopped run left behind (`tx2-dxera3-pg-3202-net`).
- **No image was built this pass.** Every run used the runtime image by ID.
- **Left in the worktree, untracked and not committed, for the final head's rerun of the standing gate:**
  `packages/datomic/era3-sdk-one/` (the one branch's SDK source) and the build output of
  `pnpm install --store-dir <the lab store>`.
- **Free disk on the Mac:** 15 GiB.
