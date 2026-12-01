import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
} catch (error) {
  console.error(`fleet phase: ${error.message}`);
  process.exitCode = 1;
}
