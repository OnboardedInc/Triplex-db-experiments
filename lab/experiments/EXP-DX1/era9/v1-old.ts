// [DX-ERA9, second pass, V1] The `legacy` case's first phase, run by era9/v1.ts from a copy of the first pass's source
// (commit 08d819c81, before V1's fix) against the same gateway: the account of era9/f1r.ts (subjects X, Y, Z; X holds D
// expired documents), a release of 20 forms recorded (X's ledger packed in its head, its kept set of D IDs in its own
// row), then a release of F forms: under the first pass's cap a subject with 58 or more expired documents is stopped
// (LedgerFull) at it. Prints one line `V1_OLD <json>` (the state the second phase starts from) and exits 0, or 1 when a
// step failed. Arguments: the store's name, F, D.
import assert from "node:assert/strict";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn } from "../../../bench/lib/derived-seal.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [name, f, d] = process.argv.slice(2) as [string, string, string];
assert(name && derivedSealOn(), "v1-old.ts: a store name, F and D, with TX2_DERIVED_SEAL=1");
const F = Number(f), D = Number(d);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const requireSealed = (s: Pick<Store, "scope">) => peer.request("POST", `/v2/db/${dbOf(s)}/derived-seal-required`, {});
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 300);
const X = W0.placementId(0), Y = W0.placementId(1), Z = W0.placementId(2);
const SUBJECTS = [X, Y, Z];
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const letter = (k: number) => String.fromCharCode(97 + k);
const docsOf = (s: string, n: number) => Array.from({ length: n }, (_, k) => s + "/doc:" + (k < 26 ? letter(k) : letter(Math.floor(k / 26)) + letter(k % 26)));
const facts = (s: string, docs: { id: string; type: string; expires: string }[]) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:era5"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...docs.flatMap((x) => [seed(s, "documents", x.id), seed(x.id, "docType", x.type), seed(x.id, "expiresOn", x.expires)]),
];
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));

const store = await openStore(name);
await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], true);
await requireSealed(store);
const a = new JoinedAccount(store);
const xd = docsOf(X, D).map((id, k) => ({ id, type: "ead", expires: "2025-12-" + String(10 + (k % 18)).padStart(2, "0") }));
await store.input("v1-old-seed", { kind: "baseline", at: valid }, [
  fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
  seed("loc:era5", "jurisdiction", "jur:era5"), seed("loc:era5", "localMinWageCents", 1700), seed("jur:era5", "stateMinWageCents", 1650),
  ...facts(X, xd), ...facts(Y, [{ id: Y + "/doc:a", type: "ead", expires: "2025-12-29" }]),
  ...facts(Z, [{ id: Z + "/doc:a", type: "ead", expires: "2027-08-15" }]),
]);
await a.install(SUBJECTS, valid);
const values = await Archive.open(a, new BulkQueue(1));
const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
await requireSealed(values.store);
await requireSealed(noticeArchive.store);
const notices = new RecordedNotices(noticeArchive);
const steps: unknown[] = [];
let failed = false;
for (const [tag, forms] of [["A", 20], ["B", F]] as const) {
  await a.publish(`v1-old-${tag}-${name}`, release(forms), valid, "owed", undefined, { sources: "census" });
  const seq = (await a.notices.observe()).value.sequence;
  const settlement = await values.runValues(seq).then((p) => p.status, (e) => "FAILED: " + short(e));
  const recorder = await notices.record(seq).then(() => "recorded", (e) => "FAILED: " + short(e));
  if (String(settlement).startsWith("FAILED") || recorder !== "recorded") failed = true;
  const at = await noticeArchive.store.head();
  const led = await readLedgers(noticeArchive.db, SUBJECTS, at);
  const docs = await noticeArchive.db.rows<unknown>(SUBJECTS.flatMap((s) => ["recorded-stopped:" + s, "recorded-kept:" + s]), at);
  steps.push({ release: tag, forms, settlement, recorder, state: Object.fromEntries(SUBJECTS.map((s) => [s, {
    head: (() => { const h = led.get(s)?.head?.value; return h === undefined ? null : typeof h === "string" ? "packed " + h.length : "parts " + h.parts; })(),
    stopped: docs.get("recorded-stopped:" + s)?.value ?? null,
    kept: ((docs.get("recorded-kept:" + s)?.value as string[] | undefined) ?? []).length,
  }])) });
}
console.log("V1_OLD " + JSON.stringify({ name, F, D, steps }));
for (const s of [store, values.store, noticeArchive.store]) await s.close().catch(() => {});
peer.close();
process.exit(failed ? 1 : 0);
