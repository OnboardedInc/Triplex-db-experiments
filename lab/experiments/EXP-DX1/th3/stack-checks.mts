// [TH3R-3] Offline checks of s6/stack-receipts.ts's indexStoredCommit on a grouped commit (two members, one native t):
// members claiming distinct positions and IDs are indexed; two members claiming one position, or one transaction ID,
// are refused, naming the commit. Run from the checkout root:
//   node --disable-warning ExperimentalWarning lab/experiments/EXP-DX1/th3/stack-checks.mts
// Prints one TH3_STACK_CHECKS line; exits 1 when any case does not behave as stated.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { indexStoredCommit } = await import(pathToFileURL(resolve("lab/experiments/EXP-DX1/s6/stack-receipts.ts")).href);
const commit = { commandIds: ["a", "b"], positions: ["7", "8"], txIds: ["_tx/a", "_tx/b"] };
const claim = (pos: Record<string, string>, tx: Record<string, string>) => async (id: string) =>
  ({ commandId: id, txId: tx[id], receipt: { status: "committed", t: { t: "long", v: "40" }, position: { t: "long", v: pos[id] }, txId: tx[id] } });
const cases: [string, ReturnType<typeof claim>, string | null][] = [
  ["distinct", claim({ a: "7", b: "8" }, { a: "_tx/a", b: "_tx/b" }), null],
  ["same position", claim({ a: "7", b: "7" }, { a: "_tx/a", b: "_tx/b" }), "claim position 7"],
  ["same transaction ID", claim({ a: "7", b: "8" }, { a: "_tx/a", b: "_tx/a" }), "claim transaction ID _tx/a"],
];
const results: Record<string, string> = {};
let ok = true;
for (const [label, fn, expected] of cases) {
  const stored = new Map();
  let error: string | null = null;
  try { await indexStoredCommit(stored, "40", commit, fn); } catch (e) { error = (e as Error).message; }
  const good = expected === null ? error === null && stored.size === 2 : error !== null && error.includes(expected);
  results[label] = good ? "as stated" : `unexpected: ${error ?? "accepted"}`;
  ok &&= good;
}
console.log("TH3_STACK_CHECKS " + (ok ? "pass " : "fail ") + JSON.stringify(results));
process.exitCode = ok ? 0 : 1;
