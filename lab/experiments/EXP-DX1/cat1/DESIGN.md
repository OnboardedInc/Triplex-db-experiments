# DX-CAT1 · Declaring protection on an existing database

**Decision.** Record the first use of each undeclared field in the same Datomic transaction that stores its row. A declaration can then answer a historical question with one membership lookup per new field. A field with clear history still gets a refusal. To protect future writes, declare a fresh field, move the values and retract the old ones. Retraction does not seal the old history.

**North star.** Exact declarations protect the correctness floor. P2 measures synchronous ten-fact commits with 256 readers, with p50 ≤ 10 ms and p99 ≤ 50 ms. The reported billion-record p99 is already 51.5–62.7 ms. Avoiding a regression and meeting the absolute bar are separate findings. This is a design with predictions, not a measurement. [Scope](../../../SCOPE.md) · [North star](../../../NORTH-STAR.md) · [Targets](../../../TARGETS.md)

## One membership fact

Use one private cardinality-many string attribute, proposed `:triplex.catalog/seen`, on a single catalogue entity for the active build generation in the shared Datomic database. The key is (generation entity, exact logical attribute name). Use the canonical field string the row encoder stores, including its namespace. The declaration policy covers the whole database. An occurrence in account B must prevent a declaration requested while serving account A. Neither account nor entity kind belongs in the key.

Membership means an assertion of this field entered retained row history before it was protected, even if later retired, replaced or retracted. Count every row ERA10 would inspect, including journal field names. Extract the outer field, never names mentioned inside journal values. For an already protected field the policy itself settles redeclarations. Skip it at save and backfill, and never use its catalogue absence to infer anything about its use. Policy additions are monotonic within a generation.

Store no type set, first position, subject, value, digest, count or last-seen time. An ever-seen type set cannot reproduce the old *live* non-string test after retraction. A position would also associate a field with a particular save. A Datomic datom necessarily has a transaction ID. For a live first clear use that ID identifies its committing transaction, while for old data it identifies the backfill batch. Neither is advertised as the first historical position. Already protected fields produce no such signal. Only the gateway's internal write planner and migration writer may emit these facts. Keep them outside the Triplex fact, journal, export and client-write surfaces. Attribute names themselves must be schema identifiers suitable for retention.

## Write path and cost

~~~text
decoded, validated save rows + existing policy cut
    -> visit new row assertions during the existing planning traversal
    -> skip declared fields and known positives
    -> add outstanding names to this save's own ops
    -> existing fenced synchronous commit of rows + names
    -> learn positives from committed facts
~~~

Put this in the option-on arm of storage/tx-data, alongside the existing construction of ops, before writer selection. Use the normalized logical field before envelope encoding, including row-text and packed forms. Match the field of each resulting asserted row, including any synthesized by a writer. Retirement alone adds no new name. Prove correspondence with actual stored rows for each encoding before enabling it.

Maintain a bounded, peer-local set of **confirmed positives only**. Bind it to the connection incarnation, build generation and a minimum confirmed basis per entry. Use it only on a planning cut from that lineage at or after that basis. An entry can come from a catalogue assertion in a successful transaction report or a point lookup at that cut. Never populate it from planned ops, timeout, duplicate acknowledgement or another group member's outcome. On a miss, check exact EAVT membership once per distinct name and submit an ordinary set addition if absent. A stale absence merely proposes a redundant addition. Concurrent saves of the same name assert the same entity/attribute/value, so Datomic stores one membership regardless of winner. Abort rolls rows and names back together. No background warming.

| Per save, above today's cost | Extra peer work | Extra persisted datoms and bytes |
| --- | --- | --- |
| Confirmed hot fields | One in-memory membership probe per candidate row, or per distinct name when already deduplicated. Zero catalogue database reads, ops or round trips. | 0 datoms, 0 bytes |
| Cache cold or evicted, all names previously seen | One exact index probe per distinct miss. Cold storage reads depend on segment residency. | 0 datoms, 0 bytes |
| k distinct genuinely new names | One index probe and one add op per name, in the existing transaction. A race loser may also submit the ops. | k assertion datoms total across winners. Logical string payload is the sum of UTF-8 name lengths, e.g. 21 bytes for one 21-byte name. |

Physical bytes for a first use also include entity, attribute, transaction, operation, encoding and index/storage overhead. Use native report counts and paired log/storage sizes over many first uses to estimate these separately. No fixed physical byte count follows from the string length. The builder's toy point-read cost on a different attribute was 0.35–0.55 µs per probe, or 56–88 µs for 160 cold-cache names with warm peer indexes. This is a comparator, not a measured cost for this key. High churn, fallback routing, cache misses and name extraction can affect p99 even with zero steady-state log bytes.

| Writer | Where membership travels |
| --- | --- |
| General and per-subject | Put additions inside the existing commit payload's ops, subject to the same acceptance and replay decision as its rows. For any nonempty addition force the existing general writer at planning time. Hot saves retain normal routing, including the one-owner writer. |
| Group, creation, several owners, prepared groups | Decide per logical save before packing. If an optimized path cannot preserve each save's ops and fence, route that save to general submission. Group rollback, split and retry rebuild each member. Never put names on a group-wide successful sibling. |
| Import, SPI, derived writes and commands | Use actual asserted rows on the destination, including multiple transactions per SDK save, unjournaled SPI and both compact wire forms. Empty commands and receipt-only replays contribute zero. |
| Publish and settlement | Apply the same rule to release creation, scheduling, activation, re-stamps, derived work and settlement frames whenever they persist rows. Journal-page reads contribute zero. Reconcile the Publish branch's entry points at merge. A direct writer must implement the same atomic ops or stop writing before activation. |

## Declaration at a serial cut

Keep ERA10's two policy compare-and-sets and existing policy counter. Change the work *between* them. Under the existing removal lock, require a ready generation, mark the requested additions pending and advance the counter. Read membership at the **db-after of that transaction**. The finish CAS must still match the policy and active ready generation. A generation transition fences old plans and prevents a finish from using an obsolete catalogue.

~~~text
request -> validate policy and readiness -> pending + counter increment
        -> exact lookups at db-after -> finish CAS -> policy copy and answer
~~~

| Observation | Decision |
| --- | --- |
| Same policy, no new fields or stale work | Existing idempotent answer. No scan or write. |
| Ready, every requested new name absent | Add all in the finish CAS. No row or type scan. |
| Ready, any requested new name present | Add none of this request. Clear its pending entries and return 409 ProtectedAttributeHoldsValues. Same result for historical string, number, mixed types or retracted-only data. |
| Missing, building, invalidated or unverifiable generation | Proposed 409 ProtectionCatalogueNotReady on additions. Do not mark them pending. No inference from a partially built set. |
| Save touches a pending field | Existing 409 ProtectedAttributePending. Replay-safe SDK callers need bounded retry respecting the supplied delay. Preserve lost-ACK resolution. |
| Staged declaration | Use membership only on a covered copy at its exact staged cut, retaining erase/declare-code's serial head-position check. For catalogue-on staging without coverage, return not-ready and build first. Option off retains today's bounded scan and ProtectionCheckTooLarge. |

For the option-on route remove both non-string-value and non-string-value-since, including the preliminary work before locking. The historical presence decision subsumes both for safety. This changes the old live-number diagnostic from ProtectedTypeUnsupported to ProtectedAttributeHoldsValues. The existing validation of new protected values still admits only supported string values. Sealing requirements, policy union and no-op behavior remain in force.

**Two orders.** A save plans clear x under counter n. If it commits first, its row and membership are in the pending CAS's db-after. The declaration refuses. If the pending CAS commits first, it advances n to n+1. The held save fails its serial fence with CasConflict, even if it saw no membership. A retry during pending receives ProtectedAttributePending. After a successful declaration a freshly planned save seals x. This holds on different peers and for group retries. A peer cache is never evidence of absence for a declaration.

Persist the requested batch identity and membership of each pending batch in the option-on policy record so recovery preserves all-or-none semantics. Have the existing stale-work pass finish it under the same lock with the same guarded lookup and CAS. On upgrade, drain legacy pending entries by ERA10 rules before activation. On invalidation pause completion until coverage is restored. A retry sees either the finished policy or the same pending batch. No periodic warming or log follower is needed.

## Building coverage once

1. At cut T establish a fresh generation and state BUILDING. Drain old writer versions and in-flight plans before admitting any catalogue-aware writer. Use the existing policy fence for compatible writers. Exclude raw writers by deployment ownership, including AGE1 and ha_shared, which can bypass the gateway. A flag on one peer is insufficient. New empty databases may start READY only when emptiness and exclusive writer control are established at that cut.
2. Admit normal saves after T with synchronous catalogue additions into that generation. On a separate migration peer, stream the immutable history at T in AEVT order for :triplex.entity/row. Count retractions, extract column 3 from each assertion with ERA10's plain, packed and compressed decoders. Apply the policy at T for already declared names. Only write distinct names, in bounded idempotent batches. Existing reads and saves continue. Refuse unsupported layouts until an equivalent legacy extractor has been verified.
3. Persist generation, database identity, T, layout and a full ordered resume cursor with each batch. Replay an overlapping boundary safely. An unreadable assertion, lost snapshot, interrupted batch or partial range leaves BUILDING. Publish READY by CAS only after exhausting the exact pinned range with continuous writer coverage since T. A full pass plus atomic concurrent additions covers both sides of T. Catalogue-only transactions must leave the public feed, head position and application journal unchanged.
4. Before move-back, restore, clone promotion, bulk load or any period with an uncovered writer, drain/fence writers and invalidate readiness. Reopen with a new incarnation and empty positive caches. An offline restore can resurrect an old READY flag, so mandatory restore admission must establish fresh coverage before serving. Never trust a marker solely because it was copied. A staged loader can build coverage atomically while loading only if it covers every historical row and binds the marker to that copy. Otherwise backfill it.

At one billion records the review estimates 1.6 billion row texts averaging 394 characters, roughly 630 GB before compression. The estimated warm decode floor is 9–13 minutes for one historical pass. At 100–500 MB/s the illustrative read time alone is about 105–21 minutes. Retractions, checkpoint writes, contention and cache state affect elapsed time. Neither estimate is a server result. The old live type pass alone was estimated at 45–54 minutes. Do neither pass per declaration. Today's TX2_PROTECTION_CHECK_ROWS and TX2_PROTECTION_CHECK_STAGED_ROWS default to 2,000,000 row datoms and apply to the old route.

## Removal, installation and identities

Removal on request leaves the catalogue alone. The only retained payload is a pre-protection schema name with a database-wide existence bit. It cannot identify a removed subject or encode, compare or recover a protected value. No writes to an already declared field change the catalogue, even at its first protected use. Clearing rows on removal would make the historical declaration answer wrong. Journals remain stored and queryable.

Proposed option **TX2_ATTRIBUTE_CATALOGUE=1**, enabled with per-account removal in the release profile after qualification. Install only then the private schema, generation entity, readiness/checkpoint metadata and policy recovery fields. Never reuse :triplex.attr/key, which lean queries already synthesize. Cutover is a database operation, not a rolling gateway-only toggle. To serve again with the option off, fence and invalidate before switching. Turning it off cannot undo schema transactions from a prior enabled period.

**Predicted stored-function identity changes: none**, including :triplex/commit, its generated variants, the subject/group functions, the removal fence and :triplex.privacy/declare-v2. All new data is prepared by the peer. Use existing CAS primitives/transaction data for generation checks. Put helpers in a late-loaded namespace and register the new lazy call sites. Early namespace edits must preserve generated-symbol order. With the option off from the outset, branch before namespace resolution, schema installation, catalogue reads and ops construction. Existing plans, stored function bodies, SDK wire forms, replies, key-store writes and native log therefore follow the original path. Restrict any new SDK retry behavior to an explicitly enabled profile so off-path retries stay identical.

## Predictions and falsifiers

Run these after implementation. Mac runs establish correctness only. Each proposed gate requires exit 0 from a comparator that fails on any mismatch. Archive raw observations and comparison output per case under DX-CAT1-build/<case>/ with the exact source, image, database generation, settings and input tape. No gate was run for this design.

| Case | Inputs, expected result and falsifier |
| --- | --- |
| Presence and bytes | Two accounts, same field across kinds, then string/number, retraction, duplicate and lost ACK. Compare set with an independent full history decoder at each basis. Exactly one membership for the common clear field, zero further datoms for repeats. A fresh protected field saved then removed produces zero membership. Count journal names separately. |
| Ordering and failure | Two peers simultaneously introduce one name. Expect one new datom. Abort both and expect zero. Hold a planned save across the pending CAS in both orders. Expect the two outcomes above. Stop between CASes during a mixed batch and require independent completion adding none. |
| Upgrade and restore | Seed plain, escaped, packed, compressed and retired-only rows before T. Save new and overlapping names after T. Interrupt after a batch and before READY. Every unfinished addition returns not-ready. Compare finished membership to the history oracle. Restore an earlier copy with a warm peer and ensure neither a stale positive nor a copied marker certifies it. |
| Every writer | Exercise single transact, several inside withTransaction, mixed SPI/journal, commands, imports, Publish and settlement, retries and replay. Compare native rows and names per transaction; include group split and one rejected member. Confirm actual one-owner/general route selection. Run every SDK live file plain and save-wire and record skips. A silently discarded or orphaned membership refutes the design. |
| Off and identity | Compare fresh base and candidate in every TH1 setting, including import. Require identical full identity maps, SDK requests/replies, stored log, journal and datom counts on identical tape. Exercise database-wide staging with both bounds. Any new key, changed hash or differing bytes requires explanation before merge. |
| Cost counters | Repeated ten-field saves, fresh peer, bounded cache eviction, 160 distinct new names and a churn tape. Count catalogue index calls, cache probes, ops, datoms, logical payload bytes and writer fallback. A hot repeat doing one catalogue database read or persisting one extra byte refutes the steady-state prediction. |

**One server comparison.** Pre-register the paired change in ten-fact commit p99 in milliseconds (on minus off) at one billion records with 256 pinned readers. Restore identical copies, keep per-account policy and synchronous commits on in both arms, replay the same writer/reader tape including its natural first appearances, alternate arm order over repeated pairs. Bind runs to source, settings, tape and copy. Predict a difference indistinguishable from repeated off/off variation. Report paired uncertainty and both absolute p99s. Define the acceptable regression margin from off/off repeatability with the owner before looking at on/off results. A wide interval is inconclusive; a reproducible slowdown or a confidence bound beyond the agreed margin prevents claiming equivalence. Record p50 against its 10 ms bar in the ordinary scorecard.

## Alternatives and owner decisions

| Alternative | Why decline it |
| --- | --- |
| B, a log-reading worker | A negative lookup also needs an exact tail read from the worker's cut. Cost returns when it lags or stops. |
| Bounded request scan | Exact refusal at the bound, but even an unused field cannot be declared on a large copy. |
| Sampled catalogue | One missed historical assertion permits a declaration that leaves clear history. |
| Per-account/type/position rows | More first writes, greater disclosure and the wrong scope for the present policy. A new business requirement for exact type diagnostics would need its own design. |

**Owner decisions.** Recommend the uniform HoldsValues answer for every populated undeclared field. If callers require the existing live-type diagnostic, settle that contract before implementation. Recommend migration to a fresh field for existing clear history; in-place conversion of retained history requires a separate product decision. Recommend reserving field names for non-personal schema identifiers. Agree the maximum tolerable p99 delta before the server comparison.

**Design evidence.** [ERA10 builder, sections 2–3](../era10/DECLARATION-FIXES.md), ERA10 independent review at `86ecdb6e4` sections 1, 3 and 6–7, [TH1 identity inventory](../th1/IDENTITY-CHECKS.md), ACT10 review 7 of Publish at `ea068010e`. Gateway paths inspected on `bb8bebd80` include storage/tx-data, commit/entry, subject-save/plan-with-erasure, removal-commit/holding-values and protect!, removal-scope/fence-op, privacy and erase/declare!. This document changes no pinned file, records no gate verdict and adds no product code.
