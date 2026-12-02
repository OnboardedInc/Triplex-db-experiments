# FIX-FIRST — holds with an independently rerun predecessor gate still required

Reviewed code `aab09602c` at branch head `6640e48ff`, against `756bea034`.

## Fixture ruling

Accept the fixture repair. `selftest.clj:557–594` hand-builds a speculative payload. Its old journal had a change and changed-entity row with no position. Core's `transactionMetadata.ts:29–54` emits a position in every journal. The old fixture therefore does not represent a generated journal.

Shape D (`layout_replay.clj:146–153`) removes the change and changed-entity assertions. The logical row delta (`layout_replay.clj:128–143`) now includes `fact-a` and `position-a`, making 2 the expected count at `selftest.clj:593`.

The fourth-pass hybrid swaps the base test files onto the reviewed gateway (`DX-RT2d/codex/units.sh:14–18`). Its `units-hybrid.log:10–13,73–74` records `no :_tx/position row of journal in this save` and `0 failures, 1 errors.` This is C2 before the count. `DX-RT2d/units-shapeD/units-head.log:10–17` separately reports `expected: (= 1 (count delta))` and `actual: (not (= 1 2))` after adding the position. The earlier third-pass hybrid log instead fails on record keys.

SDK source audit and independent execution are in progress.
