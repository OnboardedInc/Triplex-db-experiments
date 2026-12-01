# FIX-FIRST — DX-SDK5R second SDK recheck

Reviewed `1d3f5c86f`, changes after `dd306c399`, with legacy comparison at `bb8bebd80`.
North star P2. One atomic save must keep its clocks, ordering and typed outcome.

## 1. Frame-level import clock

- An ordinary parent and fixed child send one frame with clocks `[42, 200]`. A fixed parent surrounding an
  unclocked child sends `[42, 200, 42]`. Both advertise `replaySafe: false`.
- Sibling clocks 42 and 43 yield the same typed clock error as a direct mismatch and send nothing.
  Three levels send `[42, 200, 300]` once on pending. A rolled-back middle frame drops its merged clock 42,
  allowing a subsequent clock 43.
- **High — `DatomicStorageAdapter.ts:1049–1054,1204–1213`.** A merged clock leaves the raw
  `state.replaySafe` true. The pending path and wire flag honor the clock. The serialization path still
  uses the caller's option. “Records that a fixed frame still takes the separate serialization retry”
  returns success after a mocked CAS conflict runs the callback and sends the fixed frame twice.
  Minimum change: when removal mode is on, return the serialization conflict if the frame has a fixed
  clock, including a clock merged from a child.
- `case1-confirmed.log` in private evidence DX-SDK5R: exit 0, `Tests  6 passed (6)`.
