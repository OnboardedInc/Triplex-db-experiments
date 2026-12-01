// [DX-SRV5] Why: an independently specified toy cost must be recovered and a held-out error must remain visible.
// Rejected: using server timings as the dry-run's expected values.
import assert from "node:assert/strict";
import { calibrateFrames, frameMatrix, summary } from "./frame-matrix.mjs";

assert.equal(frameMatrix.length, 20);
assert.equal(new Set(frameMatrix.map(JSON.stringify)).size, 20);
const points = frameMatrix.map((shape) => {
  const rows = 16 + 5 * shape.rows;
  const bytes = 1024 * shape.rows * (shape.bytes === 64 ? 4 : 12);
  const us = 2300 + 30 * rows + 70 * bytes / 1024 + (shape.holdout ? 900 : 0);
  return { shape, frame: { rows, bytes, applyMs: us / 1000 }, estimate: { us: 7600, wire: bytes } };
});
const cells = points.map(({ shape, frame }) => ({ ...shape,
  sdkRows: summary([frame.rows]), wireBytes: summary([frame.bytes]), applyMs: summary([frame.applyMs]) }));
const fits = calibrateFrames(points, cells);
for (const fit of fits) {
  assert.equal(fit.slopes.length, 4);
  assert.equal(Math.round(fit.rowUs), 30);
  assert.equal(Math.round(fit.kibUs), 70);
  assert.equal(Math.round(fit.fixedUs), 2300);
  assert.equal(Math.round(fit.holdoutResidualUs.max), 900);
}
assert.equal(summary([]).p99, null);
console.log("SRV5 FRAME FIXTURE PASS 20 cells, 70 us/KiB, held-out error 900 us");
