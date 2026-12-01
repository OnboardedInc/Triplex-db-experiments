import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// [TH3R-5] Why: `compared > refused` passed a fleet with one answered comparison. A comparison is answered when neither
// reader refused; the fleet's refusals come only from reads that land behind a removal's frontier, a small share of a
// real run (the DX-RD8 merged fleet: 140 differing refusals in 101,234 comparisons; identical refusals are now counted
// too, rd6/fleet.clj [DX-TH3]). The floor: at least half of all comparisons answered, and at least 1,000 of them, so a
// fleet whose readers mostly refused, or that compared a handful, fails.
// Rejected: one answered comparison (the old floor); a floor per reader and route (fleet.clj does not report them).
const MIN_ANSWERED = 1000;
try {
  const result = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { unavailable, compared, differences, pass } = result;
  assert(unavailable && typeof unavailable === "object" && !Array.isArray(unavailable), "missing refusal counts");
  const counts = Object.values(unavailable);
  assert(counts.every((n) => Number.isSafeInteger(n) && n >= 0), "invalid refusal counts");
  const refused = counts.reduce((sum, count) => sum + count, 0);
  assert(pass === true && differences === 0, "fleet did not report a clean comparison");
  assert(Number.isSafeInteger(compared) && compared > refused,
    `no answered comparisons (compared ${compared}, refused ${refused})`);
  const answered = compared - refused;
  assert(2 * answered >= compared && answered >= MIN_ANSWERED,
    `too few answered comparisons: ${answered} of ${compared} (need at least half and at least ${MIN_ANSWERED})`);
  console.log(`fleet phase: ${answered} of ${compared} comparisons answered, ${refused} refused, 0 differences`);
} catch (error) {
  console.error(`fleet phase: ${error.message}`);
  process.exitCode = 1;
}
