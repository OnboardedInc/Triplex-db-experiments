# Readers of settled pages and recorded packets: the order rule (2026-12-01)

**The rule.** A reader of an account's settled pages or recorded packets asks the removal authority for the
account's frontier before every load and before every hand-out. If the frontier has moved past the stamp the rows
were written under, the reader throws the typed error `ErasureFrontierChanged` and loads and hands out nothing more.

**The point in the order.** The authority's answer to that check is the read's position in the order. A row handed
out after a check that was answered before the frontier moved counts as read before it moved. A reader cannot take
back a row it has already handed out. (The stricter alternative, no hand-out after the publication instant with no
exception, needs one lock held across every load and hand-out; it is put to the owner as an open decision and is not
built.)

## Where the check runs (heads `579b82db9` and `1e45ffbc7`)

| Reader | File | Check before |
| --- | --- | --- |
| `stored` | `actv-lazy/join/archive.ts` | the first batch, every later batch, the return |
| `storedStream` | `actv-lazy/join/archive.ts` | the first batch, every later batch, every yield, completion |
| `storedFrames` / `framesStream` | `actv-lazy/join/archive.ts` | entry and every later batch |
| the count reader's archive lookup | `actv-lazy/join/archive.ts` | its page load (progress stamp first, then the marker's) |
| `orderedPackets`, `streamPackets` | `actv-lazy/join/recorded.ts` | every batch (cursor stamp) and every yield (packet stamp) |
| `packets` (the array collector) | `actv-lazy/join/recorded.ts` | as above, and once more before returning the array |
| `deliveriesOf` | `actv-lazy/act7/stream.ts` | every delivery it yields |

## The cases that hold it (`act11/notices.ts`, run under both removal rules)

| Case | Before the change | After |
| --- | --- | --- |
| `ACT11_SETTLED_READ` (first read after the frontier moved; three scopes) | `FAIL`: the first row was returned with the removed value | `PASS`: four reads refused, 0 page loads, 0 packet loads |
| `ACT11_LATER_BATCH` (a stream resumed after the frontier moved) | `FAIL`: `"pageLoadsAfterMove":1` | `PASS`: refused, `"pageLoadsAfterMove":0` |

## Open, version 0.2

- The ledger readers `readLedgers`, `readRetired` and `readFullLedgers` in `actv-lazy/join/ledger-parts.ts` make no
  check today. Whole ledgers and joined parts carry item payloads.
- The diagnostic and gate readers that load ledgers directly: `settle-frames-gate.ts`, `settle-live.ts`,
  `release-limits-gate.ts`, `beside-gate.ts`, `ledger-check.ts`.
- The held campaign's buffered deliveries (`actv-lazy/join/held-campaign.ts`, near lines 756 to 759).
- These belong with the design for removal at scale (`dsn1/`), which resets only the affected subject.

None of the code on this page is part of the private version 0.1 repository: it is the lab's runner for Publish,
notices and settlement. The playground's Publish is a separate implementation.
