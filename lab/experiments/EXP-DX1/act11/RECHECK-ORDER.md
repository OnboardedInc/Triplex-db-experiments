# FIX-FIRST — DX-ORD3 ordering recheck

Reviewed `fd8bbd3ee` (reader change `579b82db9`, parent `8dcd3c15d`). Correctness goal: removal ordering on settled reads.

## 1. Readers

Paths below are relative to `actv-lazy/`. Findings are from source inspection unless a run is cited.

| Reader | Check before load and hand-out |
| --- | --- |
| `join/archive.ts:493` `stored`, count | One check at 502 before the first batch. Later batches at 516 have no check. Final return checked at 536. |
| `join/archive.ts:493,611,616` `stored` / `storedFrames` / `framesStream` | The outer check covers entry. Later loads at 626 and private yields at 646/655 have no checks. Only `stored` exposes the array, after 506. |
| `join/archive.ts:545` `storedStream` | Entry checked at 554, each yield at 587/601 and completion at 605. No check at 564 before later batches. |
| `join/archive.ts:663` `reader` count archive callback | At 690 the page loads before the page's stamp is read and checked (706–709). `read.ts:206–211` adds a final outer check. Byte mode reads authoritative facts instead. |
| `join/recorded.ts:443,487,490` `orderedPackets`, `streamPackets`, `packets` | Each batch checks the cursor (460) and each yield checks the packet (480). The public stream delegates directly. The array collector has no final check after iteration (492–493). |
| `join/recorded.ts:495` `deliver` | Same packet iterator. `notify1/receiver.ts:24–34,75–93` checks before processing and fences the receiver commit. Returns a count. |
| `join/ledger-parts.ts:75,177,202` `readLedgers`, `readRetired`, `readFullLedgers` | No frontier check before loads or returns. Whole ledgers and joined parts carry item payloads. Retired metadata rows carry no payload (150–161). |
| `join/recorded.ts:201,347` `turn`, `byteFrame` | Internal settlement reads at 277/383/390. Restart reads the old ledger for replacement and folds from empty. These paths return progress and use the write fence, rather than returning ledger rows. |
| `act7/stream.ts:25,28,32` `packetsOf`, `deliveriesOf`, `streamCheck` | Packet and archive iteration delegate. Inner delivery flattening (29) can resume from a buffered packet without a new check. The direct ledger load (97) is unchecked. The checker returns counts. |
| `join/held-campaign.ts:314,698,710` `runHeld`, `needNotices`, `nextStored` | Calls checked streams (694–695) or collectors (684–685). `nextStored` relays a row and the campaign consumes buffered deliveries at 756–759 without a further check. |

Other diagnostic readers include `join/settle-frames-gate.ts:84,88,233` (delegated packets, direct ledger and frame rows), `join/settle-live.ts:561` (direct ledgers), and `join/release-limits-gate.ts:88–89`, `join/beside-gate.ts:451`, `join/ledger-check.ts:123,156,185` (ledger helpers). External callers in `act10/`, `act11/`, `scale2/mini.ts:699` and `erase1/regression.ts:940,1017` inherit their reader's checks. Their oracle and test code consumes the results.

- **High — later value-page loads** (`join/archive.ts:516,564,626`). A read pins an old frontier and completes its first batch. Removal publishes before the next batch, then the reader loads old pages. In the stream this can happen on resumption or before completion of a long split subject. A later check can refuse the output. Check immediately before each batch, including after resumption.
- **High — count archive lookup** (`join/archive.ts:690`). If removal publishes before the lookup reaches the page read, it can still load old pages. The matching-row check can refuse only after the load. Resolve the saved progress stamp from the same cut and check it before loading pages.
- **High — ledger reads** (`join/ledger-parts.ts:76,85,110,181,218`). With a pinned old ledger and the frontier now advanced, the helper still returns that ledger's previous parts and decoded items. Fence each protected load and return using the ledger's own generation. Route direct diagnostic loads through the guarded reader. Keep the writer's metadata-only restart path explicit.
- **High — buffered delivery hand-out** (`act7/stream.ts:29`). After yielding one delivery and suspending, the iterator can yield the next from the same packet after removal. Validate at each delivery hand-out or keep packet ownership through guarded consumption. Apply the same rule when reading the campaign's buffer.

## 2. Check-to-yield window

- **High — authority sample and hand-out are separate** (`join/archive.ts:587–588,601–602`, `lab/bench/lib/datomic-erasure.ts:19–37`). There is no explicit `await` between the completed check and starting `yield`. The check itself awaits remote I/O. If the authority samples the old stamp, then removal publishes before the response is used, `next()` can resolve with one old-stamp subject and its changes. Async-generator `yield` also awaits the yielded value before settling the iterator result. The same remote sampling gap exists before `orderedPackets` yields at 480–481 and before the materialized returns.
- Moving a check after a page await closes that earlier gap. A check on resumption can stop later loads or yields. Neither revokes an already handed-out row. The irreducible gap with standalone async probes is from the last authority sample to handing out the iterator result, including transport and scheduling. The stated publication-time rule requires a shared fence through the load and hand-out boundary. Alternatively, the contract would need to define the authority sample as the read's linearization point. Under the stated rule, a row handed out before publication is already valid.
- **High — collecting packets** (`join/recorded.ts:490–493`). After the last checked iterator yield, removal can publish while the collector resumes and finishes iteration. The collector returns the old packet array with no final stamp check. Fence the collector's own hand-out, too.

## 3. Stamp basis

- The four new archive calls use the exact original expression and account at each site. Progress and pages use a single archive position `at`. The writer sets a newer progress stamp only before the first frame (345–358) and carries it forward (147,422). Interrupted settlement keeps its original stamp. The marker is the fallback when there is no progress override.
- The packet preload uses the same account but the pinned cursor's stamp. The yield still checks the packet's own stamp. Both writers set packet and cursor stamps from the same authority sample (112–140,302–331). A later cursor may carry a higher global stamp after a removal in another account. The narrower comparison accepts both stamps while the account and unscoped sequences still qualify. A relevant removal starts a new numbered stream and genesis (232–251). Under the writer invariants, a later cursor does not authorize an old generation's packets.
- The separate count-reader callback uses a conditional fallback (706–708). If a marker has no stamp and a first settlement acquires one, the callback ignores that persisted stamp while `stored` uses it. Use the same progress-first basis there. Ledger readers have no per-row stamp argument. A fresher cursor alone cannot establish the age of a subject's ledger during a partial restart.
