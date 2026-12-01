# DX-ORD6 later-load review

Correctness review of `1e45ffbc7` at base `9223ffa37`.

## 1. The six edits

- `join/archive.ts:518` `stored` — yes. It uses the entry arguments and precedes the next count-page batch at line 519.
- `join/archive.ts:569` `storedStream` — yes. It uses the entry arguments and precedes the next frame batch at line 570.
- `join/archive.ts:633` `storedFrames` / `framesStream` — yes. It uses the stamp passed from `stored`'s entry check and the same component and account. The frame batch starts at line 634.
- `join/archive.ts:700` count callback — yes. Its sole check precedes the page batch at line 701. The stamp uses progress first, then the marker.
- `join/recorded.ts:496` `packets` — yes. It precedes the array return and matches the cursor arguments of the delegated batch check at line 460.
- `act7/stream.ts:31` `deliveriesOf` — yes. Every delivery uses the same check with its packet's stamp, then yields at line 32.

## 2. Remaining points after suspension

- Medium — `join/archive.ts:715`: the count callback awaits the page batch at line 701, then returns the matching answer without another check. A frontier change during that read leaves the callback's own return unchecked. Restore a check with the resolved stamp immediately before `return row.json`.
- Low — `join/archive.ts:654,663` and `:620`: `framesStream` can yield further buffered rows after resumption, and `storedFrames` returns the accumulated array after iteration. These are private hand-outs. `stored` does recheck before its public return at line 506. If the rule applies to the private boundaries too, check before those yields and that return, or keep the private rows inside one materialization function and check its result.
- Receipt, head, address, progress and cursor reads supply lookup metadata and precede stamp resolution. The coverage above is for protected page loads and outputs. The other listed readers have no further unchecked protected page load or direct hand-out.
