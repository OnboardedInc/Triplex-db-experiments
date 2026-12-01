// [DX-TH3 review's th3r/plants.mts, carried here unchanged but for this line and the usage path] Plants on a real stack's results.json (s6/sdk-stack.ts writes the SDK replies and the stored receipt
// index it built from the log and the claim route). Run from the checkout root:
//   node --disable-warning ExperimentalWarning lab/experiments/EXP-DX1/th3/stack-plants.mts STACK_OUT/work/results.json
// 1. The pin's receiptDifferences on the file as written: must equal the verdict's receiptDiffers count.
// 2. The stored index as a whole: every stored position and every stored transaction ID names one command only.
// 3. For PLANTS commands (default 20) answered ok, each paired with the command stored at the next position: a copy of
//    the replies with that command's position replaced by its neighbour's, then one with its txId replaced by the
//    neighbour's. Each copy must report exactly that command.
// 4. The same two plants made on the stored side only (the index entry, not the reply): each must report the command.
// Prints one TH3R_PLANTS line; exits 1 when any check fails.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { receiptDifferences } = await import(pathToFileURL(resolve("lab/experiments/EXP-DX1/s6/stack-receipts.ts")).href);
type Receipt = { position: number; txId: string };
type Result = { command: string; outcome: string; position?: number; txId?: string };
const file = process.argv[2];
if (!file) throw new Error("usage: plants.mts RESULTS_JSON");
const plantsWanted = Number(process.env.PLANTS ?? "20");
const data = JSON.parse(readFileSync(file, "utf8")) as {
  verdict: any; results: Result[]; storedReceipts?: Record<string, Receipt>;
};
const failures: string[] = [];
if (!data.storedReceipts) throw new Error("no storedReceipts in " + file);
const stored = new Map<string, Receipt>(Object.entries(data.storedReceipts));
const asWritten = receiptDifferences(data.results, stored) as string[];
const reported = data.verdict?.violations?.receiptDiffers?.count;
if (asWritten.length !== reported) failures.push(`recomputed ${asWritten.length} receiptDiffers, verdict says ${reported}`);
const byPosition = new Map<number, string[]>(), byTx = new Map<string, string[]>();
for (const [c, r] of stored) {
  byPosition.set(r.position, [...(byPosition.get(r.position) ?? []), c]);
  byTx.set(r.txId, [...(byTx.get(r.txId) ?? []), c]);
}
const sharedPositions = [...byPosition.values()].filter((cs) => cs.length > 1);
const sharedTxIds = [...byTx.values()].filter((cs) => cs.length > 1);
if (sharedPositions.length) failures.push(`${sharedPositions.length} stored positions name more than one command`);
if (sharedTxIds.length) failures.push(`${sharedTxIds.length} stored transaction IDs name more than one command`);
const ok = data.results.filter((r) => r.outcome === "ok" && stored.has(r.command));
const atPosition = new Map([...stored].map(([c, r]) => [r.position, c]));
const candidates = ok.filter((r) => atPosition.has(stored.get(r.command)!.position + 1));
const step = Math.max(1, Math.floor(candidates.length / plantsWanted));
const chosen = candidates.filter((_, i) => i % step === 0).slice(0, plantsWanted);
const counts = { replyPosition: 0, replyTxId: 0, storedPosition: 0, storedTxId: 0 };
for (const r of chosen) {
  const neighbour = stored.get(atPosition.get(stored.get(r.command)!.position + 1)!)!;
  for (const field of ["position", "txId"] as const) {
    const replies = data.results.map((x) => (x.command === r.command ? { ...x, [field]: neighbour[field] } : x));
    const got = receiptDifferences(replies, stored) as string[];
    const key = field === "position" ? "replyPosition" : "replyTxId";
    if (got.length === asWritten.length + 1 && got.includes(r.command)) counts[key]++;
    else failures.push(`reply ${field} planted on ${r.command}: reported ${JSON.stringify(got.slice(0, 3))}`);
    const index = new Map(stored);
    index.set(r.command, { ...stored.get(r.command)!, [field]: neighbour[field] });
    const got2 = receiptDifferences(data.results, index) as string[];
    const key2 = field === "position" ? "storedPosition" : "storedTxId";
    if (got2.length === asWritten.length + 1 && got2.includes(r.command)) counts[key2]++;
    else failures.push(`stored ${field} planted on ${r.command}: reported ${JSON.stringify(got2.slice(0, 3))}`);
  }
}
if (chosen.length === 0) failures.push("no command to plant on");
const line = {
  file, results: data.results.length, ok: ok.length, stored: stored.size, receiptDiffers: asWritten.length,
  groupedPhysicalCommits: data.verdict?.groupedPhysicalCommits, groupCoverageOk: data.verdict?.groupCoverageOk,
  sharedPositions: sharedPositions.length, sharedTxIds: sharedTxIds.length, planted: chosen.length, caught: counts,
  failures: failures.slice(0, 10),
};
console.log("TH3R_PLANTS " + (failures.length ? "fail " : "pass ") + JSON.stringify(line));
process.exitCode = failures.length ? 1 : 0;
