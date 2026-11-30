# DX-LK1: the database-wide lock on saves in a database that protects an attribute

Branch `exp/DX-LK1-protected-save-lock`, from `origin/exp/DX-INT1` at `65a851d1b`. Lab files only; no product code
changed, no product branch pushed. Analysis and design, with in-process probes on the Mac (toy sizes, in-memory
Datomic): **every time on this page measured on the Mac is diagnostic, never a result.** Written 2026-11-30 from 16:47
EST.

Heads read:
- **The one branch:** `origin/exp/DX-INT1` at `65a851d1b` (read, and run).
- **The removal line:** `origin/exp/DX-ERA6-removal-on-save-line` at `b50449560` (the ninth pass's first push: the
  eighth review merged onto `99359fa93`; read, and run). The client fix `d76b55e68` (`exp/DX-ERA6-stamp-from-answers`)
  changes the SDK only; read, not run. The ninth pass's local head `acb830f3e` (the builder's worktree, not pushed) was
  read only: its lock lines equal `b50449560`'s (`privacy/guard`, `with-privacy-guards`, the unlocked-path condition
  and the account locks do not differ between the two).

## 0. Recommendation

**Take the lock off every save of the same database and let the in-transaction fence decide (design D3, section 4),
on the one branch after the removal line merges, behind one option that defaults off, with the lk1 probes as its
standing gate.** Removals, declarations, restore replays and the removal line's administrative routes keep the
database lock among themselves; a delivery from **another** database keeps that source's lock, the one race no
transaction can see.

1. **The lock is not what keeps removal exact for saves of the same database.** Each save carries the removal sequence
   it was validated at; the stored commit function and the per-subject functions refuse it at Datomic's serial point
   when that sequence moved; each removal refuses its own commit when its selection was overtaken. With the lock
   removed for saves, the probes found **0 violations in 132 same-database race runs** (R1, R2a, R2b, R3, R4 and a
   delivery naming its own database, 22 runs each: four writer settings, both seals, both authorities, both heads,
   database-wide and per account; section 2.3). The one race the lock closes is a delivery from another database
   (R5): with its lock removed the delivered value committed after the source published a removal, in 22 of 22 runs.
2. **On version 0.1's default writer ordinary saves already skip the lock.** With the per-subject writer and the
   PostgreSQL key store, plain, protected, creation, two-subject, import, activation and notice saves, sealed or not,
   took 0 locks (section 2.2). The lock is taken by **every** save when the per-subject writer is off (the general and
   the "grouped" writer); on the default writer by derived writes holding a ticket (`erasureSeq`: the Publish line's
   background writes when their source is protected, `actv-lazy/join/bulk.ts` 68), import replays, deliveries, and sealed values on the file key store; and by every
   removal, declaration and restore replay.
3. **Where it is taken it serialises the whole database.** On the toy, 16 savers of 16 accounts on the general writer:
   503 saves a second with protection against 856 without, the lock held 78% of the wall time, each save waiting
   p50 28 ms and p99 58 ms for it, 15 PostgreSQL sessions waiting at once; on the "grouped" writer no group ever
   formed (332 against 556 saves a second with groups of up to 14). At full size the hold is the save's own time, 8 to
   14 ms, so **every path that takes it shares one queue of about 70 to 120 saves a second for the whole database**;
   the owner's ten deep accounts on the production tape offer 28 to 352 commits a second.
4. **The full scorecard of 2026-11-26 ran with no protected attribute and no removal authority** (0 of 82,808 traced
   requests had a protected cut). Every save and read figure the owner has seen excludes this lock, the per-request
   authority read and sealing.
5. **On the default writer the worse coupling is not the lock.** On the one branch's database-wide rule every save and
   every read of every account is refused 503 for the whole of every removal, from its intent to its publication: of 32
   saves of another account sent during a removal (R6), 24 were refused and the other 8 (guarded writers) waited the
   whole removal. The removal line's per-account rule serves them: 12 of 12 in 6 to 49 ms. D3 must land with that
   rule, not before it.

## 1. The lock, exactly

### 1.1 What it is and where it is taken

One exclusive lock per Datomic database **name**, taken through `privacy/guard`:

| | One branch `65a851d1b` | Removal line `b50449560` |
| --- | --- | --- |
| The function | `privacy.clj` 71-72: the PostgreSQL authority's lock when `TRIPLEX_ERASURE_JDBC` is set, else the file lock | unchanged |
| PostgreSQL authority | `authority_sql.clj` 56-62: `SELECT pg_advisory_lock(hashtextextended(?, 0))` on a pooled session, the work, then `pg_advisory_unlock` in `finally`. A session-level advisory lock, exclusive, no timeout, keyed by a 64-bit hash of the database name; reentrant on its own session | file identical |
| File authority | `privacy.clj` 59-69: an in-JVM monitor per name (`locking m`, 65) and `FileChannel.lock()` on `<authority dir>/<sha256(name)>/writer.lock` (67). Its waits are traced as `privacy/write-lock-wait` (68); the PostgreSQL lock's are not traced | unchanged |
| Key | the database name of the URL `/v[12]/db/<name>/...` (`main.clj` 521). Every account lives in that one database, so the key is database-wide | the same key, plus **account keys** `<name>#removal/<account>` (`removal_scope.clj` 137) on a database moved per account |
| Saves | `main.clj` 569-587: `with-privacy-guards` (515-518) over the sorted set {this database if it protects anything, the delivery's source database}, held from before the authority read through preparation and the commit's acknowledgement (`run` → `route-handler-base` → `storage/commit!`) | `main.clj` 690-737 (`with-privacy-guards` 549-552): the same, except that a ticket naming `erasureAccounts` on a database moved per account takes only those accounts' keys (693-694) |
| Removals | `erase.clj` 207: the whole removal (intent `prepare!` 224, native commit `apply-native!` 225, publication `publish!` 234) | database-wide `erase.clj` 245-246, per account `removal_commit.clj` 788-790: the database key, then the account keys its selectors reach |
| Declaration | `privacy.clj` 102 (`register!`) | also `removal_commit.clj` 1546 (`protect!`, policy additions) |
| Restore replay | `erase.clj` 240 (`replay-after-restore!`) | `erase.clj` 288 |
| Other routes | — | `removal_scope.clj` 294 (move per account), `removal_commit.clj` 755 (commit boundary), 1291 (policy copy drop), 1419 (log rebuild), 1584 (move back), 1629 (reconcile) |
| Reads | never (`main.clj` 590-595 reads the authority without the lock) | never (`main.clj` 740-751) |

**Who skips it.** `main.clj` 547-550 on the one branch: a save of a protected database takes the "independent" path,
with no lock, only when the per-subject writer is on (`TX2_SUBJECT_SAVE=1`), the save names no source database, carries
no `erasureSeq` and no `erasureReplay`, and the database is unsealed or the key store is the shared PostgreSQL one
(`envelope/shared?`, `envelope.clj` 98). The decision is made before any writer is chosen, so a save the per-subject
writer later declines still skips the lock. On the removal line (`main.clj` 623-631) the writer condition is
`(or subject/enabled per-account)`: on a database moved per account every writer's plain saves skip it.

### 1.2 Across gateways, and when a gateway dies

- **PostgreSQL:** the lock lives in a session of the removal authority, so every gateway on the same authority shares
  it. A waiting save blocks in `pg_advisory_lock`, with no timeout, holding its own session; sessions come from a pool
  of 8 idle ones and are otherwise opened without a cap (`authority_sql.clj` 7, 44-52), so N waiting saves hold N
  sessions (15 at once on the toy with 16 savers, section 3).
- **A gateway that dies (read, not run):** a session-level advisory lock ends with its session. If the gateway process
  dies its sockets close, PostgreSQL ends the session and the lock is free at once. If its host or network disappears
  without closing the socket, PostgreSQL keeps the session, and the lock, until TCP keepalive declares the peer dead:
  the authority's URL sets no keepalive or socket timeout and the server's default leaves it to the operating system
  (about 2 hours 11 minutes on Linux). For that time every guarded save and every removal of the database waits.
- **A lock lost while working:** if PostgreSQL ends the holder's session (a network reset), the holder's work goes on
  while another gateway takes the lock. The removal line guards its own intent against this (`put-intent!`, a
  compare-and-set on the stored intent); a save in this state is decided by its in-transaction fence (1.3). The code
  says the lock is not relied on there: "a late native write is fenced even if its peer request timed out. Rejected:
  releasing the gateway lock and trusting the delayed transactor outcome" (`storage.clj` 308-311).
- **File authority:** an operating-system file lock, released when the process dies, shared only by processes on one
  host.

### 1.3 What it protects, race by race

Every save of a protected database already carries an in-transaction fence, and every removal checks its selection at
Datomic's serial point:

| Fence | One branch | Removal line, per account |
| --- | --- | --- |
| The save carries the removal sequence its cut was validated at | `storage.clj` 310-311: `[:db/cas scope :triplex.scope/erasure-seq seq seq]` | `storage.clj` 314-324: the database-wide value held at its sentinel, plus `:triplex.removal/fence-v1` over the removal counter of each entity written and each account a ticket names (`removal_scope.clj` 98-118) |
| The stored commit function refuses a save of a protected database that does not carry the current sequence | `commit.clj` 185-190 (`TRIPLEX_ERASURE_FRONTIER`) | the same function (line 190), on the sentinel |
| The per-subject functions check it beside the subject's revision | `subject_save.clj` 112-115, and the several-owners and creation planners | the same, on `removal-scope/fence-seq` |
| A removal refuses its own commit when its selection was overtaken | `erase.clj` 10-21 and 179: `:triplex.erase/check-position-v1`, the database's head unchanged since the selection, else select again | `removal_commit.clj` 457-500, `:triplex.removal/commit-v1`: none of the selected subjects changed, else again; after 2 tries `hold!` (519) sets their counters negative so their saves fail their fence until it commits |

The races, what closes each today, and what the probes showed with the lock removed for saves (2.3):

| Race | Closed today by | Does it need the lock? |
| --- | --- | --- |
| **R1** a save framed before a removal of its subject, committed after the removal | the save's fence: its sequence moved | no: 0 violations in 22 runs with the lock removed |
| **R2b** a save that read its cut before a removal started, committed after the removal selected its rows and before the removal commits | the removal's own serial check; it selects again and removes the new value too | no: 0 of 22 |
| **R2a** a save sent while a removal is between its intent and its publication | database-wide: a guarded save waits; an unlocked save reads the pending intent and is refused 503 `ErasureFrontierUnavailable` (`privacy.clj` 148). Per account: served, its subject fenced | no, for exactness; on the database-wide rule the lock turns a refusal into a wait |
| **R4** a derived write holding a ticket (`erasureSeq`), a removal published meanwhile | `privacy/ensure-seq!` against the cut, then the fence carries that cut's sequence; per account the ticket's accounts | no: 0 of 22 |
| **R3** a save prepared before the protection declaration, committed after it | `commit.clj` 185-190 and the per-subject flags; the declaration checks that the database is still empty (`erase.clj` 36-50) | no: a database without protection never took the lock; 0 of 22 |
| **Key deletion** (sealed) | a key is deleted only for an identity of a published removal, after a grace (`envelope.clj` 198-214); each new value takes a fresh key and an erased identity is refused (`envelope.clj` 104-111); a removal selects only committed values, so this is R1 and R2b | no: the sealed arms of R1 and R2b, with a key-deletion pass and grace 0 before the reads, 0 violations |
| **Policy change** | one branch: the policy is immutable (`privacy.clj` 105-107). Removal line per account: an addition is one compare-and-set of the stored policy (`removal_commit.clj` 1421-1432) that no save's fence reads, so a plain save planned before an addition and committed after stores the added attribute's value in clear, treated as stored before it (read, not run) | no: the lock never covered plain saves there |
| **R5** a delivery from **another** database (`erasureSourceDatabase`), the source publishing a removal meanwhile | only the source database's lock: no transaction in this database can read the source's sequence | **yes**: 22 of 22 runs with it removed committed the delivered value after the source's removal |
| Removal against removal, declarations, restore replay, moves | the lock: one removal log chain per database (the removal line adds compare-and-sets on the intent) | yes, keep |
| **R7** a removal's progress beside busy savers of other accounts | database-wide: the removal selects again whenever any save moved the head; saves that meet its intent are refused, so only saves already in flight can overtake it. Per account: only its own subjects count | liveness, not exactness: 1 to 4 native attempts database-wide, 1 per account |

## 2. Which saves take it

### 2.1 How it was counted

`lk1/probe.clj` wraps the var `privacy/guard`, through which every lock acquisition on both heads goes
(`with-privacy-guards`, `erase.clj`, `privacy/register!`, the account locks of `removal_scope.clj`, `removal_commit.clj`),
and records the name of each lock a request takes. Every request shape was sent once through the gateway's own route
handler on a database with nothing protected, one with an attribute protected unsealed and one with it protected
sealed; in four writer settings; on the file and the PostgreSQL authority; on the one branch, and on the removal line
database-wide and moved per account. Settings (`lk1/run.sh`): **server** = the per-subject writer on (version 0.1's
default "per-person-ordered", with the wide, several-owners and creation options), group commit off; **general** =
per-subject writer off, group commit off; **grouped** = version 0.1's "grouped" writer (per-subject off, group commit,
small rows, save ledger, live priority, reuse of prepared plans, 32 members); **group** = the per-subject writer with
group commit on.

### 2.2 The table

Cells: the locks the request took. "db" = this database's lock, "src" = the source database's, "acct a" = account a's.
In every protected column every save and every removal answered 200 (statuses in `results-table-and-cost.md`). The
PostgreSQL and file authorities agree except in the second column: on the file key store a sealed save is guarded and
goes to the general writer, since the per-subject writers take sealed values only with the shared key store
(`storage.clj` 719, 727, 735).

| Request | One branch, server (v0.1 default), unsealed or sealed on PostgreSQL | server, sealed on the **file** key store | general, any protection | grouped, any protection | group (per-subject + group commit) | Removal line database-wide (server; general) | Removal line **per account**, every writer, unsealed or sealed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plain save, no protected value | **0** | db | db | db | 0 | 0; db | **0** |
| Save writing a protected value | **0** | db | db | db | 0 | 0; db | **0** |
| Creation save (with or without a protected value) | **0** | db | db | db | 0 | 0; db | **0** |
| Save of two subjects | **0** | db | db | db | 0 | 0; db | **0** |
| Import, activation, notice frames (`writeClass`) | **0** | db | db | db | 0 | 0; db | **0** |
| Derived write with a ticket (`erasureSeq`) | db | db | db | db | db | db; db | db |
| Ticket naming its accounts (`erasureAccounts`) | db | db | db | db | db | db; db | **acct a** |
| Import replay (`erasureReplay`) | db | db | db | db | db | db; db | db |
| Delivery naming this database as its source (a settlement or notice write in one database) | db | db | db | db | db | db; db | db |
| Delivery from another database | db + src | db + src | db + src | db + src | db + src | db + src | db + src |
| Read, removal frontier | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Removal on request | db | db | db | db | db | db | db + acct a |
| Declaration, the same declaration again | db | db | db | db | db | db | db |
| Restore replay | db | db | db | db | db | db | db |
| Move per account | — | — | — | — | — | — | db |

On a database **without** protection no save takes a lock, except a delivery (it takes the source's), which is then
refused (409 `ErasureFrontierChanged` on PostgreSQL; 503 `OutcomeUnknown` on the file authority, whose lock file does not
exist for an unprotected name).

**Read against the version 0.1 profile:** with the per-subject writer and the PostgreSQL key store, ordinary saves of
every kind take no lock; with the "grouped" writer every save does. The paths that keep the lock on the default writer
are derived writes with tickets, import replays, deliveries and removals. **Not probed:** the save-wire body form
(`TRIPLEX_DATOMIC_FAST_PATHS=save-wire`): the lock decision reads no body-format field (`main.clj` 541-550).

### 2.3 The races, with the lock as today and removed for saves

`lk1/probe.clj` `race-part`. Each race ran in every writer setting and both seals, once with the lock as today and
once with the probe's wrapper skipping the lock for **saves only** (removals and declarations keep it): 22 runs per
race and arm, from run `A` (one branch, file authority, server and general) and the rerun `batch2` (PostgreSQL
authority: the one branch in four settings, the removal line database-wide in two, per account in three). The
check after each race: the subject's protected history read through the gateway (every value a removal covered reads
as the removal's marker, never its value; for sealed values after a key-deletion pass with grace 0, so a deleted key
under a live value would answer 503), and the database's native removal sequence equal to the published one.

| Race | With the lock as today | With the lock removed for saves | Violations (removed) |
| --- | --- | --- | --- |
| **R1** a save framed before a removal of its subject's protected value, held before its commit while the removal runs | guarded writers: the removal waited for the save, then removed both values (9); unlocked writers: the save refused, 409 `CasConflict` (7) or, per account, `ErasureReplayDeclined` (6) | the removal ran first; the save refused at the serial point, 409 `CasConflict` (16) or `ErasureReplayDeclined` (6) | **0 of 22** |
| **R2a** a save of that value sent while the removal is between its selection and its commit | guarded: waited, then declined (8); unlocked database-wide: 503 (8); per account: served, committed before the removal, and removed by it (6) | database-wide 503 (16); per account served and removed (6) | **0 of 22** |
| **R2b** a save that read its cut before the removal started, committed after the removal selected its rows | guarded: the removal waited (9); unlocked: the removal selected again and removed the new value too (13) | the removal selected again and removed the new value (22) | **0 of 22** |
| **R3** a save prepared before the declaration, committed after it | refused 409 `CasConflict` (22) | the same (22) | **0 of 22** |
| **R4** a derived write with a ticket for account b, a removal in account a published meanwhile | the removal waited for the write (16); per account the write was served (6) | database-wide refused 409 `ErasureFrontierChanged` (16); per account served: its ticket names account b only, which the removal never touched (6) | **0 of 22** |
| **R5** a delivery naming **its own** database as source, a removal published meanwhile | the removal waited (22) | refused 409 `ErasureFrontierChanged` (22) | **0 of 22** |
| **R5** a delivery from **another** database, that source publishing a removal meanwhile | the source's removal waited for the delivery (22) | the delivered value committed after the source's removal published (22) | **22 of 22** |
| **R6** a plain save of another account sent while a removal is pending (held 1.5 s at its native step) | guarded writers (general, grouped): waited 1,516 to 1,555 ms, then 200 (8); unlocked writers database-wide (per-subject, and sealed on the file key store, which reads the cut before choosing): 503 in 1 to 16 ms (8); per account: 200 in 10 to 48 ms (6) | database-wide: 503 in 1 to 3 ms (16); per account: 200 in 6 to 49 ms (6) | — |
| **R7** one removal while four savers of other accounts save without pause | guarded writers: 1 native attempt (9); unlocked writers database-wide: 2 to 3 attempts, the savers refused 503 7 to 23 times (6); per account: 1 (6) | database-wide: 1 to 4 attempts, the savers refused 503 8 to 44 times (12; the grouped writer 1 attempt and 4 `CasConflict`); per account: 1 (6) | — (liveness) |

**Read with the exactness question.** Every race between saves and removals of the same database ended exactly with
the lock removed: the fence refused what the lock used to make wait, and the removal's own check caught what
slipped between its selection and its commit. The single race the lock decides is the delivery from another database.
**Probe faults, disclosed:** (1) in the first PostgreSQL runs (`batch1`) the racing thread inherited the held
request's PostgreSQL session (a Clojure future carries dynamic bindings; a session-level advisory lock is reentrant),
so the "lock as today" arm let the racing removal take the lock again; those race results are superseded by `batch2`
and not counted here (their "lock removed" arms agree with `batch2`). (2) In run `A` five of its eight R7 runs stopped on a
refused read (503 while the removal was pending; the savers stopped instead of counting it; fixed before `batch1`), so
R7 has 21 and 18 runs, not 22.

## 3. What it costs

### 3.1 The full scorecard of 2026-11-26 ran with no protected attribute at all

Said plainly: **every save and read figure the owner has seen from that card excludes this lock, the authority read
each request makes, and sealing.** Checked in the private evidence of machine A's step A4 (the card that finished on
2026-11-26, build `dcddacd15`):
- no gateway, transactor or reader container of its four campaigns had `TRIPLEX_ERASURE_JDBC`,
  `TRIPLEX_ERASURE_DIRECTORY` or `TRIPLEX_ERASURE_WRAPPING_KEY` set; without an authority a database that declared
  protection answers every request 503, and the card's saves answered 200;
- the writer gateway's trace marks every routed request with `erasureGuarded`, true whenever a protected cut is bound
  (`main.clj` 553, also on the unlocked path): 0 of 82,808 traced requests had it true (49,092, 1,475 and 32,241 false
  in the loaded, zero and barrier6 campaigns);
- the card's code declares nothing (`v01/*.ts` on the one branch has no protection call).

That card's saves ran on the per-subject writer, group commit off, at 2.78, 13.37, 23.06 and 35.23 commits a second on
the production tape: save p50 8.96 to 14.78 ms and p99 51.5 to 62.7 ms from the scheduled offer, p50 7.87 to 13.12 ms
from the actual send.

### 3.2 On the Mac (diagnostic)

In-memory Datomic, the PostgreSQL authority in its own container, each JVM limited to 2 cores and 3 GB, 3 seconds per
cell after 1 second of the same load unrecorded; every saver on its own subject of its own account (`acct/a<i>`); plain
values only (the common save). Run `B-int1-pg-cost` on the one branch:

| Writer | Protection | Saves a second, 1 / 4 / 16 savers | Save p50 / p99 at 16 (ms) | Lock held, share of wall time | Hold p50 / p99 (ms) | Wait for the lock p50 / p99 at 16 (ms) | PostgreSQL sessions waiting on it (peak) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| general | none | 234 / 589 / **856** | 12.4 / 71.6 | — | — | — | 0 |
| general | unsealed | 380 / 506 / **503** | 30.4 / 60.8 | 0.78 | 1.20 / 5.00 | 28.4 / 58.2 | 15 |
| general | sealed | 423 / 497 / **541** | 26.8 / 54.7 | 0.78 | 1.08 / 4.88 | 24.8 / 50.0 | 16 |
| grouped | none | 226 / 448 / **556** (groups of up to 14) | 18.9 / 79.1 | — | — | — | 0 |
| grouped | unsealed | 259 / 436 / **332** (every group of 1) | 46.1 / 102.7 | 0.78 | 2.00 / 8.41 | 43.2 / 97.6 | 15 |
| grouped | sealed | 277 / 488 / **418** (every group of 1) | 32.9 / 186.1 | 0.85 | 1.62 / 9.73 | 30.6 / 180.4 | 15 |
| server (v0.1 default) | none | 268 / 625 / 723 | 8.9 / 94.3 | — | — | — | 0 |
| server | unsealed | 312 / 728 / 702 | 9.8 / 104.4 | no lock taken | — | — | 0 |
| server | sealed | 367 / 796 / 969 | 7.1 / 76.5 | no lock taken | — | — | 0 |

How to read it: where the lock is taken, saves a second stop rising after 4 savers (general 506 then 503; grouped 436
then 332) while the same load without protection keeps rising (589 then 856; 448 then 556); the lock is held 78 to 85%
of the time, and the time a save spends **waiting for the lock** is most of its latency. On the grouped writer no group
of more than one save ever forms. The single-saver cells are not comparable across rows: each JVM ran the unprotected
kind first, so its one-saver cell includes the warm-up. On the removal line moved per account (run `D`, same cells) no
cell took the lock and the grouped writer formed groups of up to 15 with protection; that run's absolute rates are
lower in every row, protected or not (the Mac was busier), so only its within-run comparison counts.

Each guarded save costs the lock's hold plus about 0.8 ms of hand-over on this toy (1 / 503 saves a second = 2.0 ms of
serial time per save against a hold of 1.2 ms at p50): the unlock and the next waiter's grant, two PostgreSQL round
trips outside the hold (the authority read is inside it).

### 3.3 The ceiling it implies, against the owner's loads

The lock serialises every save that takes it, so for the whole database those saves cannot exceed 1 / (hold +
hand-over). On a full-size machine the hold is the save's own time inside the gateway: its authority read, its
preparation and its commit to storage. The 2026-11-26 card measured that path at p50 7.9 to 13.1 ms from the actual
send (the client's side included) without protection; protection adds the lock's round trips and sealing. Taking 8 to
14 ms of serial time per save:

- **Ceiling: about 70 to 120 guarded saves a second for the whole database**, at 100% lock occupancy. The toy's p99 had
  already passed the 50 ms bar at 78% occupancy, so for the bar the usable rate is nearer **55 to 95 a second.**
- **Against the owner's loads:** one deep account on the production tape offers 2.78 to 35.23 commits a second; ten
  deep accounts at once 28 to 352, and the hundred small accounts add to that. On any path where every save takes the
  lock (the grouped writer, the general writer), two or three deep accounts at the tape's top rate fill it, and ten
  overflow it three to six times: the queue grows without bound and saves expire.
- **On the default writer** only derived writes with tickets, replays, deliveries and removals share that one queue:
  every account's settlement and notice frames queue behind each other and behind every removal. A Publish whose
  settlement writes carry tickets (the Publish line's `actv-lazy/join/bulk.ts` 68 adds one whenever its source is
  protected) is limited to that rate for the whole database (computed, not run).

### 3.4 The measurement at 1 billion records: a step for the next server session

**What it must show.** What protection costs a save at full size on the version 0.1 writer, and what the lock costs on
the paths that still take it, against the same copy without protection.

**Precondition (the main work).** The 1 billion copy has no protection, and the public declaration refuses a database
that already holds saves (`erase.clj` 58-59, 409 `ProtectedScopeNeedsMigration`). The declaration must be made at
staging on the stopped copy at its head position, as DX-ERASE1's trusted staging route does
(`erase1/erase1.clj` 307-314, `erase/declare!` with `staged-position`), sealed, on the PostgreSQL authority with a
wrapping key, naming one or two tape fields whose values are strings. Values saved before the declaration stay as they
are (a migration of old values is out of scope). The run needs either a trace span around the PostgreSQL lock or a
sampler of `pg_stat_activity` (advisory waiters and sessions every 50 ms), since the lock has no span today.

**Arms, paired on one staged copy (the barrier6 pattern):**

| Arm | Writer | Protection | What it isolates |
| --- | --- | --- | --- |
| S1 | per-subject (version 0.1 default) | none | today's card, the control |
| S2 | per-subject | sealed, PostgreSQL authority | protection on the default path: one authority read per save, sealing; no lock |
| S3 | grouped | none | group commit, unprotected |
| S4 | grouped | sealed | the lock on every save |
| S5 | per-subject, plus a ticketed derived-write stream (20 writes a second over 10 accounts) | sealed | the lock on the paths that keep it in version 0.1 |

Load: P2's four offered rates (2.78, 13.37, 23.06 and 35.23 commits a second on the production tape), then, if money
allows, ten tape streams at once (about 28 to 352 commits a second). Read every save back as the card does.

**Predictions, written before any run:**
- S2 against S1: save p50 higher by 0.3 to 1.0 ms, p99 by at most 5 ms; no lock acquisition by any tape save; at most one
  authority query per save.
- S4 against S3: commits a second capped near 1 / (mean hold); with the hold at 8 to 14 ms, 70 to 120 saves a second at
  most. At the 620 cell (35 commits a second) p99 rises by 20 to 60 ms over S3; at ten streams the queue grows without
  bound and saves expire.
- S5: each derived write waits behind every other derived write of every account; at 20 a second and a hold of 8 to
  14 ms, their p99 is 30 to 80 ms; the tape's own saves unchanged against S2.
- **What would show me wrong:** S4 holding p99 at or under 50 ms at 100 commits a second or more (the lock is cheaper
  than its hold suggests, or holds are much shorter at full size); S2 adding more than 3 ms at p50 (the authority read
  or sealing costs more than predicted, a finding of its own); any tape save in S2 taking the lock.
- Cost: about 40 minutes of machine time on one server beyond the staging.

## 4. Designs that remove the serialisation, keeping removal on request exact

Common ground for every design: removals, declarations and policy additions, restore replays and the removal line's
administrative routes keep the database lock, exclusive among themselves. They are rare, and the removal log is one
chain per database. What changes is only what a **save** holds.

### D1. Saves that write no protected value skip the lock (the hardening builder's proposal)

**Change.** `main.clj` `independent` (one branch 547; removal line 623): replace `subject/enabled` with "the per-subject
writer is on, or this save's new rows hold no protected attribute". The test needs the cut's attributes and the
input's new rows before the path is chosen (the removal line's `removal-commit/written-protected` already computes
it).

**Exactness.** A save on the independent path is decided by the fences of 1.3: R1 and R4 by the save's sequence, R2b by
the removal's serial check, R3 by the commit function. Saves that write no protected value need nothing more. D1
keeps the lock for saves that do write one, although the per-subject writer already takes those without it today.

**Stored functions.** None move: `main.clj` loads after every installed function's code (its `ns` form requires them
first), and the test can live in a late namespace (the removal line's pattern). To be shown with `s3/idents.clj` in
every writer setting.

**Mixed fleet.** Old gateways lock every guarded save; new ones skip it for saves without protected values. Exactness
never rested on the lock for these saves, so a mix is exact. A removal on either build still takes the lock and
still excludes the old gateways' guarded saves.

**Tests a builder must pass.** lk1 races R1, R2b, R4, R3 in every writer setting (server, general, grouped, group), both
seals and both authorities, with saves unlocked: 0 violations. The lock-count table (lk1 table) as a standing check:
0 acquisitions for every save without a protected value, 1 for each save with one. S5 fuzz with removals
(`S5_PROTECTED`, `S5_REMOVALS=1`) in the general and grouped settings. b2-keys gate. Identities. Paired option-off
log.

**Reviewer attacks.** A save whose rows hold a protected value only in its journal change rows (not a new value row);
a save that retires a protected value without writing one; a save racing a policy addition (removal line) that makes
an attribute protected between the test and the commit.

**Predicted gain.** On the general and grouped writers, every save without a protected value leaves the queue: on the
toy at 16 savers, the general writer's 503 saves a second becomes the unprotected 856 (+70%) and the grouped writer's 332
becomes 556 with groups forming (+67%); at full size the 70 to 120 a second ceiling no longer applies to them. A save
with a protected value (at onboarding, for example) still queues behind every other one and behind removals, and
derived writes, replays and deliveries keep the lock. Nothing changes on the default writer, which already runs
these saves unlocked.

### D2. The lock narrowed to the account, or to the subject

**Change.** A save takes `<name>#removal/<account>` for each account it writes (or `<name>#subject/<entity>` for each
subject) instead of `<name>`; a removal takes the database key and then the keys its selectors reach (the removal
line's `erase!` already does this for accounts, `removal_scope.clj` 218-240).

**Exactness.** On the database-wide rule this does not narrow what a save waits for, it moves it: a removal in account A
still moves the one database-wide sequence, so a save in account B prepared before it fails its fence at commit
(409 `CasConflict`) instead of waiting. Narrowing the lock only helps together with narrowed fences, which is what the
removal line's per-account rule is (per-entity and per-account counters). With those fences, the lock adds nothing at
account or subject level either: the fence already refuses exactly the saves a removal can affect.

**Stored functions.** Lock keys only: none move. Per-account fences: the removal line's `:triplex.removal/fence-v1` and
`:triplex.removal/commit-v1`, two new keys, 66 of 66 shared identities equal (its page, section 3).

**Mixed fleet.** An old gateway's save takes the database key, a new one's an account key: they no longer exclude each
other or an old gateway's removal (which takes only the database key). Exact only because the fences decide.

**Tests.** As D1, plus two accounts saving while a removal of a third runs: no save of the other accounts waits (per
account) or every save waits (database-wide).

**Reviewer attacks.** A save writing subjects of two accounts (two keys, lock order); a removal by assertion ID whose
subject lies in an account the selector does not name; a subject moved between accounts.

**Predicted gain.** Per account: the queue is one account's saves, 70 to 120 a second each; a deep account at the tape's
top rate (35 commits a second) and 8 to 14 ms of serial time fills 28 to 49% of its own queue, so its p99 still rises;
other accounts no longer wait for it. Per subject: no queue across subjects. Both keep the lock's round trips on every
save and one PostgreSQL session per waiting save. The removal line's per-account rule already gives the account-level
separation without any save lock (section 2.2, last column), so D2 adds nothing to it.

### D3. No lock for saves of the same database: the in-transaction check decides

**Change.** In `main.clj` (removal line's, after it merges):
1. Every save of a protected database takes the independent path unless it names a source database **other than its
   own**: drop `(or subject/enabled per-account)`, and drop the `erasureSeq` and `erasureReplay` exclusions, running the
   ticket check (`removal-scope/ensure-ticket!`, or `privacy/ensure-seq!` on the database-wide rule) against the
   request's own cut on that path. The fence then carries that cut, so a ticket older than a removal that can reach it
   fails at the serial point.
2. A delivery from another database takes that **source's** lock only (its own fence covers its own removals).
3. On the database-wide rule, a save whose cut read finds a removal pending waits for its publication (a bounded poll of
   the authority, as long as the removal's own native wait, 5 s) instead of answering 503. Per account the removal line
   already serves the published cut while a removal is pending (`removal_scope.clj` 257-281).
4. Sealed values on the file key store: probe R1 and R2b show no race (section 2.3), so they need no lock either; the
   file store is not a production configuration in any case.

**Exactness, race by race.** R1, R4: the fence (1.3). R2b: the removal's serial check, then its retry selects the new
value. R3: the commit function. Key deletion: R1 and R2b with sealed values and a shred pass, reads answer the marker.
Restore replay: holds the lock; a save during it reads a cut ahead of the restored data and is refused by
`verify-data!` until the replay ends, as today. R5 keeps its lock. A save whose lock was lost or whose request timed out
is decided by the same fence today.

**Liveness.** The database-wide removal selects again whenever any save moved the head after its selection. Saves that
arrive after its intent meet the pending intent (refused today, waiting under D3), so only saves already past their
authority read can overtake it: R7 measured 1 to 4 native attempts with four busy savers and the lock removed,
against 1 with it. The per-account removal checks only its own subjects and holds them after two tries (bounded):
1 attempt in every per-account run. So D3 belongs on the per-account rule.

**Stored functions.** None: `main.clj` only. The group writer needs no change: when `evaluate` meets a member whose
fence fails (`TRIPLEX_ERASURE_FRONTIER` is not in its per-member list) it gives up the group and commits each member
alone (`group.clj` 274-280), so a stale member is refused alone and the rest commit (read, not run with a mixed group).

**Mixed fleet.** Old gateways keep locking their guarded saves; new gateways do not. A removal on either takes the lock.
Same argument as D1. One difference: an old gateway's ticketed write waits for a new gateway's removal; a new gateway's
ticketed write is refused at the serial point if a removal it can reach commits first. Both exact.

**Tests.** D1's, with every request shape of the table unlocked, plus: R5 with the source lock kept (0 violations) and
removed (the violation, proving the test bites); R6 (another account's save during a pending removal: served per
account, waits on the database-wide rule, never 503 before the bound); R7 per account (bounded tries); a group with a
stale and a fresh member (stale refused, fresh committed); mixed fleet: two gateways of the old and the new build on
one PostgreSQL authority under the S5 fuzz with removals.

**Reviewer attacks.** A save held between its cut read and its commit across a whole removal (intent, native commit,
publication); a ticket naming account B while the derived value read account A; a removal whose selection is
overtaken every time (liveness); a gateway killed while a removal is pending (the completion path, `complete-pending!`)
with unlocked saves arriving; a restore replay with unlocked saves arriving.

**Predicted gain.** No database-wide queue for any save of the same database. On the toy: the general writer's 503 saves a
second at 16 savers becomes the unprotected 856, the grouped writer's 332 becomes 556 with groups, and the lock wait of
p50 24 to 43 ms and p99 50 to 180 ms goes to 0 (the per-account run of the removal line, where no save takes the lock,
formed groups of up to 15 with protection). At full size: the 70 to 120 a second ceiling is gone for every save;
each formerly guarded save loses two authority round trips (lock and unlock, about 0.2 to 0.6 ms on one network) and
its whole queue wait; derived writes, replays and same-database deliveries stop queueing behind each other and behind
removals; no PostgreSQL session is held waiting.

### D4. Shared and exclusive: saves share the lock, removals take it alone

**Change.** Saves take the same key in shared mode (`pg_advisory_lock_shared`; on the file authority a shared
`FileChannel` lock and the read side of a read-write lock), removals and the administrative routes in exclusive mode.

**Exactness.** Identical to today by construction: no save overlaps a removal's window, as now. Nothing new to argue.

**Stored functions.** None, but `authority_sql.clj` and `privacy.clj` load before the commit function, so the new code
must go in a late namespace behind a hook (the pattern of `privacy/drop-hook`), or it moves every stored identity.

**Mixed fleet.** An old gateway's exclusive save excludes new shared saves while it runs; never less exclusion than
today. PostgreSQL queues a new shared request behind a waiting exclusive one, so a removal is not starved (documented
lock-manager behaviour; read, not run).

**Tests.** The lock-count table (shared for saves, exclusive for removals), R1 to R7 with the lock in each mode, S5 fuzz,
b2-keys, identities, paired log.

**Reviewer attacks.** A removal waiting behind a long shared holder (a save stuck in its 5 s transactor wait); a
gateway dying while holding a shared lock (the host-loss case of 1.2 blocks every removal instead of every save).

**Predicted gain.** Saves stop queueing behind each other (the toy's 503 a second becomes about the unprotected rate,
less the round trips); they still wait for every removal of every account (R6 on the general writer: another account's
plain save waited 1,516 to 1,555 ms, the whole of a removal held 1.5 s, in 8 of 8 runs) and still pay three authority round trips and
a session each.

### D5. The removal line's stamp, its S1 seam and its replay rule

These give the in-transaction check for free in this sense: the save states what it saw (`removalSeen`, the stamp),
the gateway judges the frame before the save (`decline-check!`) and again after any refusal at the serial point
(`after-refusal`), and the fence makes every removal that lands between the two a refusal at the serial point. That is
exactly the pair "fence at Datomic, judgement in the gateway" D3 relies on. They add no new mechanism to D3; D3 should
keep them as they are and take its tickets through the same seam.

## 5. The recommendation in full

**Design: D3, the fence decides.** No save of the same database takes the lock; only a delivery from another database
takes that source's lock; removals and the administrative routes keep the database lock among themselves. On the
database-wide rule a save that meets a pending removal waits for its publication (bounded) instead of being refused;
on the per-account rule the removal line's published-cut rule already serves it.

**Why this one.**
1. The guarantee already lives in the transaction. Every same-database race the lock is said to close is closed today
   by a fence at Datomic's serial point, and the probes show it with the lock removed (section 2.3): R1, R2b, R3, R4 and
   the same-database delivery, in both seals, both authorities and every writer setting run. The code says the lock
   is not trusted for this ("Rejected: releasing the gateway lock and trusting the delayed transactor outcome",
   `storage.clj` 308-311).
2. The version 0.1 default writer already runs every ordinary save without the lock, sealed values included on the
   PostgreSQL key store (section 2). D3 extends a path that is in production use to the paths that still queue: the
   general and grouped writers, tickets, replays and same-database deliveries.
3. It removes the queue rather than narrowing it (D2) or sharing it (D4): no per-save lock round trips, no PostgreSQL
   session held while waiting, no pause of every account during a removal once the per-account rule is on.
4. It moves no stored function. D4 is the fallback if the owner wants a change with nothing new to argue: it can land
   before the removal line, but it keeps every save waiting for every removal and keeps the round trips.

**What it costs to build.** In `main.clj` (after the removal line's merge): the unlocked-path condition (one form), the
ticket check moved onto that path (two calls the guarded branch already makes), the source lock narrowed to the source,
and the bounded wait on a pending removal (database-wide rule only), behind one option that defaults off so the
option-off log and replies stay the one branch's. About 30 to 60 lines in the gateway, in `main.clj` and one late
namespace, none in a file loaded before the commit function. The gates are the larger part: the lk1 table and races as
a standing gate in every writer setting on both authorities, S5's fuzz with removals in the general and grouped
settings, the removal gates (b2-keys, era2/era3), identities, the paired option-off log, a two-build mixed-fleet fuzz on
one PostgreSQL authority. One builder pass and one independent review.

**Where it lands.** On the one branch **after the removal line merges.** The removal line rewrites the same block of
`main.clj` (`[independent db]`, `b50449560` 623-631), brings the per-account fences that make a narrowed lock pointless
and the published-cut rule that removes the pending-window refusals, and its removal checks only its own subjects
(bounded tries), so unlocked saves of other accounts cannot hold a removal back. Landing before it would conflict in
the same lines and would need the database-wide bounded wait as its only answer to the pending window.

**The standing gate it needs.** `lk1` as one command with one exit code: (a) the lock-count table for every request
shape in the four writer settings, both seals, both authorities, database-wide and per account, against its expected
counts (0 for every same-database save; 1 database lock for each removal, declaration and restore replay; the source's
lock for a delivery from another database); (b) races R1, R2b, R3, R4, R5 (both forms), R6 and R7 with 0 violations, and
R5 from another database with its lock removed failing (proof the gate bites). Run on every head that touches
`main.clj`'s routing, `privacy.clj`, `authority_sql.clj`, `erase.clj`, `removal_commit.clj` or `removal_scope.clj`.

## 6. Found beside it

1. **Every request of a protected database reads the removal authority once.** `privacy/cut` runs one PostgreSQL query
   (`authority_sql.clj` 68-73, `read-frontier`) on every call (`privacy.clj` 142), and it is called for every save on the
   unlocked path (`main.clj` 550) and **every read** (`main.clj` 590-592, the `:else` branch serves every non-save
   route, reads included). The parsed cut is cached; the query is not. On the scorecard's read line (12,344 reads a
   second at 1 billion) that is about 12,000 queries a second on one authority row, on sessions opened without a cap
   beyond the 8 idle ones. Not measured; the scorecard of 2026-11-26 had no protection (section 3.1), so its read
   figures exclude it too.
2. **Every request of the database is refused while any removal is pending, on the database-wide rule.** `privacy/cut`
   refuses with 503 `ErasureFrontierUnavailable` whenever the authority holds a pending intent (`privacy.clj` 148). A
   save on the unlocked path (the version 0.1 default writer) and every read hit it for the whole of every removal,
   from its intent to its publication, in every account (R2a, R6). The SDK does not retry it (`DatomicClient.ts` has no
   case for it). The lock hides this only for guarded saves, which wait instead. The removal line's per-account rule
   removes it (R6 per account). READINESS lists the crash case of this ("a pending removal still makes every request
   answer 503 until the client resends"); the normal case, during every removal, is the same mechanism.
3. **The protected transport is checked only on the guarded path.** `main.clj` 577-578 refuses a sealed save sent
   without the configured protected transport (`ProtectedWriteRequired`) inside the guarded branch only; the unlocked
   branch (547-567) has no such check, so with `TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY` set, a sealed save sent in plain on
   the version 0.1 default writer and the PostgreSQL key store is accepted. Read, not run. The removal line has the
   same structure (`b50449560` `main.clj` 674-689 against 705-706).
4. **The PostgreSQL lock has no trace span.** The file lock records `privacy/write-lock-wait` (`privacy.clj` 68); the
   PostgreSQL lock records nothing, so a server run cannot see lock waits in the trace. The attribute
   `erasureGuarded` means "a protected cut is bound", not "the lock was held" (`main.clj` 553): it is true on the
   unlocked path too.

## 7. What I did not verify

- **Any stack.** Every probe ran in one JVM with in-memory Datomic and the gateway's own route handler, the gateway
  sources of the named commit mounted read-only on the shared runtime image by ID (as `n1-keys/run.sh` and the removal
  gates do). No transactor, no PostgreSQL storage, no HTTP; the PostgreSQL removal authority was a real PostgreSQL
  container (fsync off). Hold times therefore lack the real commit's storage write; section 3 scales them with the
  server's own save times, which is an estimate.
- **No image built from the head.** The isolated image build is limited to five named holders (`engine.mjs`
  `buildDatomic`); I did not use another holder's name. The runtime image's gateway code is replaced by the mounted
  sources, so the code that ran is the named commit's.
- **Gateway death with the lock held**, both the process case (released at once) and the host-loss case (held until TCP
  keepalive): PostgreSQL behaviour as documented; not run.
- **PostgreSQL queueing a shared lock request behind a waiting exclusive one** (D4's no-starvation claim): documented
  lock-manager behaviour; not run.
- **The save-wire format** (`TRIPLEX_DATOMIC_FAST_PATHS=save-wire`): the lock decision reads no body-format field
  (`main.clj` 541-550), so it cannot change the answer; not probed with that body form.
- **Settlement and notice writes after a Publish**: the Publish line is not on the one branch; its settlement writer
  (`actv-lazy/join/bulk.ts` 68) sends `erasureSeq` and its source database. Probed as the two request shapes it sends
  (a ticket naming this database, a ticket naming another), not through the Publish line's code.
- **The protected-transport gap** (6.3) and **the per-request authority read on reads** (6.1): read in the code, not run.
- **The policy-addition race on the removal line** (1.3, the policy-change row): read, not run.
- **Stored-function identities under any design:** no design was built, so `s3/idents.clj` was not run; the claims in
  section 4 come from the load order (`main.clj` requires every installed function's namespace before its own body).
- **The 1 billion step:** a plan with predictions only (3.4).
- **The removal line's ninth pass** beyond `b50449560`: its local head `acb830f3e` was read, not run.

## 8. Runs, evidence and cleanup

Every run: one ordinary heavy token (never the measurement lease), one at a time; the gateway sources of the named commit
mounted read-only on the shared runtime image `sha256:21a67288007d…` by ID, PostgreSQL `sha256:526f86d93c6e…` by ID
(tmpfs data, fsync off, a throwaway password and wrapping key never written down), containers `tx2-dxlk1-*` labelled
`tx2.holder=DX-LK1`, each JVM `--cpus 2 --memory 3g`.

| Run | Token wait | Ran (EST, 2026-11-30) | Head of the gateway sources | Authority | Settings | Parts |
| --- | --- | --- | --- | --- | --- | --- |
| `A-int1-file` (`lk1/run.sh`) | 10 min | 16:50:56 to 16:52:26 | `65a851d1b` (this branch's lab commit `4fae80d26`) | file | server, general | table, race |
| `batch1` (`lk1/batch.sh`) | 20 min | 17:12:31 to 17:21:07 | `65a851d1b` (`53242d6ea`); `b50449560` | PostgreSQL | B: four; B cost: server, general, grouped; C (removal line, database-wide): server, general; D (per account): server, general, grouped | table, cost, race (its race results superseded, 2.3) |
| `batch2` (`lk1/batch-races.sh`) | under 1 min | 17:22:19 to 17:28:57 | `65a851d1b` (`2733a8c6b`); `b50449560` | PostgreSQL | B four, C two, D three | race |

How to run again (the lab VM socket and a new absolute directory in place of the placeholders):

```
DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-LK1 -- \
  bash lab/experiments/EXP-DX1/lk1/run.sh <new dir> worktree pg "server general grouped group" '(lk1-probe/main)' "LK1_PARTS=table cost race"
DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-LK1 -- \
  bash lab/experiments/EXP-DX1/lk1/run.sh <new dir> b50449560 pg "server general grouped" '(lk1-probe/main)' \
  "LK1_PARTS=table cost race" TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
python3 -I lab/experiments/EXP-DX1/lk1/summarise.py X=<new dir>; python3 -I lab/experiments/EXP-DX1/lk1/races.py X=<new dir>
```

Files on this branch: `lk1/probe.clj` (the probes), `lk1/run.sh`, `lk1/batch.sh`, `lk1/batch-races.sh`,
`lk1/summarise.py`, `lk1/races.py`, `lk1/results-table-and-cost.md` (every lock count and cost cell),
`lk1/results-races.md` (every race outcome), this page.

Evidence: the run logs as one archive in the private evidence folder (`DX-LK1/DX-LK1-runs-2026-11-30.tar.gz`, SHA-256
`bb3f70a26550b8dcd308ac62c6d516c36925137cf39066cb62dcb32730791bdd`, 126 entries); the unpacked trees removed. The
2026-11-26 scorecard's evidence was read from its existing archive (machine A, step A4) into a scratch copy and that
copy removed.

**Cleanup:** 0 containers, 0 networks, 0 volumes and 0 images of mine left in the lab VM (each container ran with
`--rm`, the PostgreSQL container and its network removed by `run.sh`'s exit trap, checked by label and by name after
the last run); no image built; scratch copies of the removal line's sources and of the card's evidence removed; this
branch's worktree kept (`.claude/worktrees/dx-lk1`, removable with `git worktree remove`). Nothing touched outside
this worktree, the private evidence folder and the lab VM.
