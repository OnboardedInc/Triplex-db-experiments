# DX-ORD6 later-load review

Correctness review of `1e45ffbc7` at base `9223ffa37`.

## 1. The six edits

- `join/archive.ts:518` `stored` — yes. It uses the entry arguments and precedes the next count-page batch at line 519.
- `join/archive.ts:569` `storedStream` — yes. It uses the entry arguments and precedes the next frame batch at line 570.
- `join/archive.ts:633` `storedFrames` / `framesStream` — yes. It uses the stamp passed from `stored`'s entry check and the same component and account. The frame batch starts at line 634.
- `join/archive.ts:700` count callback — yes. Its sole check precedes the page batch at line 701. The stamp uses progress first, then the marker.
- `join/recorded.ts:496` `packets` — yes. It precedes the array return and matches the cursor arguments of the delegated batch check at line 460.
- `act7/stream.ts:31` `deliveriesOf` — yes. Every delivery uses the same check with its packet's stamp, then yields at line 32.
