// [DX-ACT12R] The reviewer's own cases (REVIEW-1.md section 4), not the builder's routes.ts: every SDK read route over
// two removals on request, each answer checked against what the route should return, not only "it answered". Run by
// act12/review1-run.sh: the checkout's gateway on an in-memory Datomic (one container, every TX2_ variable empty on the
// client); RULE `wide` or `account` (TX2_REMOVAL_PER_ACCOUNT=1 on the gateway, the database moved to it); the gateway's
// writer switch set by the run script (`general`: none; `subject`: TX2_SUBJECT_SAVE=1 and TX2_SUBJECT_WIDE=1); the
// client plain or with TRIPLEX_DATOMIC_FAST_PATHS=save-wire.
// One lean database, `:person/note` protected (plain). In order:
//   1. save S1 (acct/a1/s1: name, note, ref to D1) with D1's note; save S2 (acct/a2/s2: name, note);
//   2. a replica of all three subjects bootstrapped at that point (it holds the notes in clear: before any removal);
//      the Datalog answer before any removal;
//   3. removal R1 of S1's and D1's notes;
//   4. save S1's name again; save a new note on S1 (a protected value saved after the removal);
//   5. removal R2 of S2's note (a second removal, another subject);
//   6. reads through every route at the head, at a basis before R1 and at a basis between R1 and the saves after it,
//      the change feed walked one transaction at a time, the replica followed across both removals, a save that reuses
//      R1's command ID, a forged removal ID; two routes compared field by field with the gateway's own rows.
// Printed: `ACT12R route <name> {...}` lines (ok, removed values in clear, problems against the route's contract, and a
// normalized answer with no random IDs, for comparison across rules and writers), then `ACT12R_SUMMARY ...` and
// `ACT12R_VERDICT PASS|FAIL`. The exit status is 0 exactly when the verdict is PASS.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { openTriples, runtimeApi } from "../../../bench/lib/triplex.ts";

const [out] = process.argv.slice(2) as [string];
const RULE = process.env.ACT12R_RULE as "wide" | "account";
const WRITER = process.env.ACT12R_WRITER ?? "unstated";
const MODE = process.env.TRIPLEX_DATOMIC_FAST_PATHS === "save-wire" ? "save-wire" : "plain";
assert(out && (RULE === "wide" || RULE === "account"));
assert(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")).every(([, v]) => v === ""), "every TX2_ variable empty");
assert(["", "save-wire", undefined].includes(process.env.TRIPLEX_DATOMIC_FAST_PATHS), "plain or save-wire only");
const RUN = randomUUID().slice(0, 8);
const URL_ = process.env.DATOMIC_URL!;
const peer = new DatomicClient(URL_, 600_000);
const client = new DatomicClient(URL_, 60_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const log = (line: string) => {
  console.log(line.slice(0, 3000));
  fs.appendFileSync(path.join(out, "review1.log"), line + "\n");
};
const chain = (e: unknown) => {
  const parts: string[] = [];
  for (let c: unknown = e, n = 0; c && n < 5; c = (c as { cause?: unknown }).cause, n++)
    parts.push(((c as Error)?.name ?? "Error") + ((c as any)?.code ? `[${(c as any).code}]` : "") + ((c as any)?._tag ? `{${(c as any)._tag}}` : "") +
      ": " + String((c as Error)?.message ?? c).replace(/\s+/g, " ").slice(0, 200));
  return parts.join(" <- ");
};
const tagged = (e: unknown, tag: string): any => {
  const seen = new Set<unknown>();
  const walk = (x: any, depth: number): any => {
    if (!x || typeof x !== "object" || seen.has(x) || depth > 8) return undefined;
    seen.add(x);
    if (x._tag === tag || x.name === tag) return x;
    for (const k of ["cause", "error", "failure", "defect", "value", "left"]) {
      const found = walk(x[k], depth + 1);
      if (found) return found;
    }
    return undefined;
  };
  return walk(e, 0);
};
const opt = (x: any) => (x && x._tag === "Some" ? x.value : x && x._tag === "None" ? undefined : x);
const dbOf = (scope: string) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(scope))).toString("base64url");
const SECRET = (n: number) => `act12r-secret-${n}-${RUN}`;
const core: any = await import("../../../../packages/core/dist/index.js");
const isRemoval: ((id: string) => boolean) | undefined = core.isRemovalTransactionId;
const api: any = await import("../../../../packages/datomic/dist/index.js");
const { inlineSource } = await import("../../../../packages/datomic/dist/replica/inlineSource.js");
const { journalPage } = await import("../../../../packages/datomic/dist/journalPage.js");
const { decodeEntity } = await import("../../../../packages/datomic/dist/reach.js");

type Result = { route: string; ok: boolean; clear: number; problems: string[]; norm?: unknown; error?: string; unsupported?: boolean };
const results: Result[] = [];

process.env.TRIPLEX_DATOMIC_LAYOUT = "lean";
const scope = `act12r-${RULE}-${WRITER}-${MODE}-${RUN}`;
const db = dbOf(scope);
await peer.create(String(runtimeApi.DatabaseScope.test(scope)), "lean", true);
await peer.declareProtection(db, [":person/note"], false);
if (RULE === "account") await peer.request("POST", `/v2/db/${db}/removal-per-account`, {});
const writeOptions = await peer.request<any>("GET", `/v1/db/${db}/write-options`).catch((e: unknown) => ({ error: chain(e) }));
log("ACT12R setup " + text({ rule: RULE, writer: WRITER, mode: MODE, subjectSave: writeOptions?.subjectSave ?? null,
  subjectFunction: writeOptions?.subjectFunction ?? null, writeOptionsError: writeOptions?.error ?? null }));
const h = await openTriples("datomic", scope);
const T = h.triples;
const run = (e: unknown) => h.run<any>(e);
const S1 = "acct/a1/s1", D1 = "acct/a1/d1", S2 = "acct/a2/s2";
const as = (entityId: string, attribute: string, value: unknown, entityType?: string) =>
  ({ op: "assert", entityId, attribute, value, validFrom: 0, ...(entityType ? { entityType } : {}) });
const str = (value: string) => ({ type: "string", value });
const save1 = await run(T.transact([
  as(S1, ":person/name", str("n1"), "Person"), as(S1, ":person/note", str(SECRET(1)), "Person"),
  as(S1, ":person/doc", { type: "ref", value: D1 }, "Person"), as(D1, ":person/note", str(SECRET(2)), "Doc"),
], { commandId: "act12r-c1-" + RUN }));
const save2 = await run(T.transact([as(S2, ":person/name", str("n2"), "Person"), as(S2, ":person/note", str(SECRET(3)), "Person")],
  { commandId: "act12r-c2-" + RUN }));
const notesOf = async (ids: string[]) =>
  (await peer.rows(db, { entityIds: ids })).filter((r: any) => r.attribute === ":person/note").map((r: any) => r.id as string);
const s1Removed = (await notesOf([S1]))[0]!, d1Removed = (await notesOf([D1]))[0]!;
const r1Rows = [s1Removed, d1Removed];
const r2Rows = await notesOf([S2]);
assert.equal(new Set(r1Rows).size, 2);
assert.equal(r2Rows.length, 1);
const q = { find: ["?e", "?v"], where: [["?e", ":person/note", "?v"]] };
const datalogBefore: Record<string, string> = {};
for (const [name, f] of Object.entries({
  queryAll: () => run(T.queryAll(q)), query: () => run(T.query(q)),
  queryPage: () => run(T.queryPage({ inner: q } as any)), explain: () => run(T.explain(q)),
}))
  datalogBefore[name] = await f().then(() => "answered", (e: unknown) => chain(e));
log("ACT12R datalog-before-any-removal " + text(datalogBefore));

// A replica of all three subjects at this point: it holds the notes in clear, legitimately (no removal yet).
const head = async () => (await run(T.currentPosition())) as number;
const replica = new api.Replica(api.datomicReplicaSource(client, db, head), 1, "all");
let replicaError: string | undefined;
try {
  await replica.bootstrap([S1, D1, S2], save2.position);
} catch (e) {
  replicaError = chain(e);
}
const replicaBefore = replicaError ? replicaError : text(await replica.readWorld(S1));
log("ACT12R replica-before-removal " + text({ error: replicaError ?? null, holdsSecret1: replicaBefore.includes(SECRET(1)) }));

const r1Command = "act12r-remove1-" + RUN;
const r1 = await peer.erase(db, r1Command, r1Rows.map((id) => ({ id })));
const save3 = await run(T.transact([as(S1, ":person/name", str("n1b"), "Person")], { commandId: "act12r-c3-" + RUN }));
const save4 = await run(T.transact([as(S1, ":person/note", str(SECRET(4)), "Person")], { commandId: "act12r-c4-" + RUN }));
const s4Note = (await notesOf([S1])).find((id) => !r1Rows.includes(id))!;
assert(s4Note);
const r2Command = "act12r-remove2-" + RUN;
const r2 = await peer.erase(db, r2Command, r2Rows.map((id) => ({ id })));
const removed = [SECRET(1), SECRET(2), SECRET(3)];
const removedRows = [...r1Rows, ...r2Rows];
const erasureOf: Record<string, string> = Object.fromEntries([...r1Rows.map((id) => [id, r1.txId]), ...r2Rows.map((id) => [id, r2.txId])]);
const order = [save1, save2, r1, save3, save4, r2].map((x: any) => ({ txId: x.txId as string, position: Number(x.position) }));
log("ACT12R setup-done " + text({ positions: order.map((o) => o.position), r1: { seq: r1.seq }, r2: { seq: r2.seq },
  removalIdForm: { r1: isRemoval ? isRemoval(r1.txId) : "no isRemovalTransactionId at this head", r2: isRemoval ? isRemoval(r2.txId) : null } }));

// The public basis is {recordedAt, validAt} (core Temporal.ts); `recordedPosition` is internal and the Triples routes do
// not honour it (the builder's routes.ts pinned with it: its two "before removal" reads read the head). The internal
// page routes of the replica sources take the resolved basis with a position.
const before = { validAt: 1, recordedAt: Number(save2.instant) };
const between = { validAt: 1, recordedAt: Number(r1.erasedAt) };
const beforePosition = { validAt: 1, recordedPosition: Number(save2.position) };

// What an answer holds, as rows: every object with an id and an attribute (triples, wire rows, replica rows).
const rowsIn = (v: unknown): any[] => {
  const found: any[] = [];
  const walk = (x: any, depth: number) => {
    if (!x || typeof x !== "object" || depth > 12) return;
    if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
    if (typeof x.id === "string" && typeof x.attribute === "string") found.push(x);
    for (const y of Object.values(x)) walk(y, depth + 1);
  };
  walk(v, 0);
  return found;
};
const erasedMarker = (row: any) => {
  const v = row.value ?? (row.value_type === "erased" ? { type: "erased", ...(typeof row.value_json === "string" ? JSON.parse(row.value_json) : row.value_json ?? {}) } : undefined);
  return v && v.type === "erased" ? v : undefined;
};
// Every removed row an answer holds reads as its removal's marker; the note saved after R1 reads in clear where held.
const rowContract = (v: unknown, expect: { removedHeld?: string[]; liveHeld?: string[]; absent?: string[] } = {}) => {
  const problems: string[] = [];
  const rows = rowsIn(v);
  for (const row of rows) {
    if (!removedRows.includes(row.id)) continue;
    const m = erasedMarker(row);
    if (!m) problems.push(`removed row ${row.id.slice(0, 6)} not shown as removed`);
    else if (m.erasureTxId !== undefined && m.erasureTxId !== erasureOf[row.id]) problems.push(`removed row ${row.id.slice(0, 6)} names another removal`);
  }
  for (const id of expect.removedHeld ?? []) if (!rows.some((r) => r.id === id)) problems.push(`removed row ${id.slice(0, 6)} missing`);
  for (const id of expect.liveHeld ?? []) {
    const r = rows.find((x) => x.id === id);
    if (!r) problems.push(`live row ${id.slice(0, 6)} missing`);
    else if (!text(r).includes(SECRET(4))) problems.push(`live row ${id.slice(0, 6)} lost its value`);
  }
  for (const id of expect.absent ?? []) if (rows.some((r) => r.id === id)) problems.push(`row ${id.slice(0, 6)} present at a basis before it was saved`);
  return problems;
};
const normRows = (v: unknown) =>
  rowsIn(v).map((r) => `${r.attribute}:${erasedMarker(r) ? "erased" : r.id === s4Note ? "live-note" : (r.value?.type ?? r.value_type ?? "?")}`).sort();

const route = async (name: string, f: () => Promise<unknown>, check: (v: any) => string[] = () => [], norm?: (v: any) => unknown) => {
  try {
    const v = await f();
    const t = text(v);
    const clear = removed.filter((s) => t.includes(s)).length;
    const problems = check(v);
    results.push({ route: name, ok: true, clear, problems, norm: norm ? norm(v) : normRows(v) });
  } catch (e) {
    results.push({ route: name, ok: false, clear: 0, problems: [], error: chain(e) });
  }
};

// ---- the Triples service ----
await route("get(R1's row of S1)", () => run(T.get(s1Removed)), (v) => [
  ...rowContract([v], { removedHeld: [s1Removed] }),
  ...(opt(v?.txId) === save1.txId ? [] : ["the row's own transaction changed"])]);
await route("get(R2's row)", () => run(T.get(r2Rows[0])), (v) => [
  ...rowContract([v], { removedHeld: [r2Rows[0]!] }), ...(opt(v?.txId) === save2.txId ? [] : ["the row's own transaction changed"])]);
await route("get(the note saved after R1)", () => run(T.get(s4Note)), (v) => rowContract([v], { liveHeld: [s4Note] }));
await route("entity(S1)", () => run(T.entity(S1)), (v) => rowContract(v, { removedHeld: [s1Removed], liveHeld: [s4Note] }));
await route("entity(S1, before R1)", () => run(T.entity(S1, before)), (v) => rowContract(v, { removedHeld: [s1Removed], absent: [s4Note] }));
await route("entity(S1, between R1 and the saves after it)", () => run(T.entity(S1, between)), (v) => rowContract(v, { removedHeld: [s1Removed], absent: [s4Note] }));
await route("entities(S1, D1, S2)", () => run(T.entities([S1, D1, S2])), (v) => rowContract(v, { removedHeld: removedRows, liveHeld: [s4Note] }));
await route("entities(S1, D1, S2, before R1)", () => run(T.entities([S1, D1, S2], before)), (v) => rowContract(v, { removedHeld: removedRows, absent: [s4Note] }));
await route("reach(S1)", () => run(T.reach(S1)), (v) => rowContract(v, { removedHeld: r1Rows, liveHeld: [s4Note] }));
await route("reach(S1, before R1)", () => run(T.reach(S1, before)), (v) => rowContract(v, { removedHeld: r1Rows, absent: [s4Note] }));
await route("reach(S2)", () => run(T.reach(S2)), (v) => rowContract(v, { removedHeld: r2Rows }));
await route("match(note)", () => run(T.match({ attribute: ":person/note" })), (v) => rowContract(v, { removedHeld: removedRows, liveHeld: [s4Note] }));
await route("match(note, before R1)", () => run(T.match({ attribute: ":person/note" }, before)), (v) => rowContract(v, { removedHeld: removedRows, absent: [s4Note] }));
await route("match(S2)", () => run(T.match({ entityId: S2 })), (v) => rowContract(v, { removedHeld: r2Rows }));
await route("history(S1)", () => run(T.history(S1)), (v) => rowContract(v, { removedHeld: [s1Removed], liveHeld: [s4Note] }));
await route("history(D1)", () => run(T.history(D1)), (v) => rowContract(v, { removedHeld: [d1Removed] }));
await route("history(S2)", () => run(T.history(S2)), (v) => rowContract(v, { removedHeld: r2Rows }));
const journalCheck = (txId: string, changes: number, entities: number) => (v: any[]) => {
  const p: string[] = [];
  if (!Array.isArray(v) || v.length !== 4 + entities + changes) p.push(`journal rows ${v?.length} not ${4 + entities + changes}`);
  if (v?.some((r: any) => r.entityId !== txId)) p.push("a journal row of another entity");
  return p;
};
await route("history(R1's journal entity)", () => run(T.history(r1.txId)), journalCheck(r1.txId, 2, 2), (v) => (v as any[]).map((r) => r.attribute).sort());
await route("history(R2's journal entity)", () => run(T.history(r2.txId)), journalCheck(r2.txId, 1, 1), (v) => (v as any[]).map((r) => r.attribute).sort());
const removalRecord = (rx: any, command: string, rows: string[], entities: string[], seq: number) => (v: any) => {
  const p: string[] = [];
  if (!v) return ["no record"];
  if (v.txId !== rx.txId) p.push("txId");
  if (v.position !== Number(rx.position)) p.push(`position ${v.position} not ${rx.position}`);
  if (v.actor !== "privacy-erasure") p.push(`actor ${v.actor}`);
  if (v.commandId !== command) p.push(`commandId ${v.commandId}`);
  const ch = v.changes ?? [];
  if (ch.length !== rows.length || ch.some((c: any) => c.op !== "erase")) p.push(`changes ${text(ch.map((c: any) => c.op))}`);
  if (text([...ch.map((c: any) => c.tripleId)].sort()) !== text([...rows].sort())) p.push("the changes name other rows");
  if (text([...new Set(ch.map((c: any) => c.entityId))].sort()) !== text([...entities].sort())) p.push("the changes name other subjects");
  if (ch.some((c: any) => c.erasureSeq !== seq)) p.push(`erasureSeq ${text(ch.map((c: any) => c.erasureSeq))} not ${seq}`);
  if (ch.some((c: any) => "value" in c && c.value !== undefined)) p.push("an erase change carries a value");
  if (isRemoval && !isRemoval(v.txId)) p.push("isRemovalTransactionId false");
  return p;
};
const recordNorm = (v: any) => v && { position: "p", actor: v.actor ?? null, ops: (v.changes ?? []).map((c: any) => c.op), seq: (v.changes ?? []).map((c: any) => c.erasureSeq ?? null) };
let r1Record: any;
await route("transaction(R1)", async () => (r1Record = await run(T.transaction(r1.txId))), removalRecord(r1, r1Command, r1Rows, [S1, D1], Number(r1.seq)), recordNorm);
await route("transaction(R2)", () => run(T.transaction(r2.txId)), removalRecord(r2, r2Command, r2Rows, [S2], Number(r2.seq)), recordNorm);
await route("transaction(save1)", () => run(T.transaction(save1.txId)), (v) => {
  const p: string[] = [];
  if (!v || v.changes?.length !== 4 || v.changes.some((c: any) => c.op !== "assert")) p.push("save1's record changed");
  return p;
}, recordNorm);
await route("transaction(save4: the note saved after R1)", () => run(T.transaction(save4.txId)), (v) =>
  v && text(v).includes(SECRET(4)) ? [] : ["save4's record lost its value"], recordNorm);
await route("transaction(a forged removal ID)", () => run(T.transaction(("_tx/erase-" + randomUUID()) as any)), (v) => (v === null ? [] : ["a record for a removal that never happened"]), (v) => v);
await route("transactionByCommand(R1)", () => run(T.transactionByCommand(r1Command)), (v) => [
  ...removalRecord(r1, r1Command, r1Rows, [S1, D1], Number(r1.seq))(v), ...(text(v) === text(r1Record) ? [] : ["differs from transaction(R1)"])], recordNorm);
await route("transactionByCommand(R2)", () => run(T.transactionByCommand(r2Command)), removalRecord(r2, r2Command, r2Rows, [S2], Number(r2.seq)), recordNorm);
await route("transactionByCommand(save1)", () => run(T.transactionByCommand("act12r-c1-" + RUN)), (v) => (v?.txId === save1.txId ? [] : ["not save1"]), recordNorm);
const feedNorm = (v: any) => (v.transactions ?? []).map((t: any) => `${t.actor === "privacy-erasure" ? "removal" : "save"}:${(t.changes ?? []).map((c: any) => c.op).join(",")}`);
const feedOrder = (records: any[]) => {
  const p: string[] = [];
  const got = records.map((t: any) => `${t.txId}@${t.position}`);
  const want = order.map((o) => `${o.txId}@${o.position}`);
  if (text(got) !== text(want)) p.push(`feed ${text(records.map((t: any) => t.position))} not ${text(order.map((o) => o.position))}`);
  return p;
};
let feedAll: any;
await route("transactions(after 0)", async () => (feedAll = await run(T.transactions({ after: 0, limit: 1000 }))), (v) => feedOrder(v.transactions), feedNorm);
await route("transactions(walked one at a time)", async () => {
  const seen: any[] = [];
  let after = 0;
  for (let n = 0; n < 50; n++) {
    const page = await run(T.transactions({ after, limit: 1 }));
    seen.push(...page.transactions);
    if (page.next === undefined) break;
    after = page.next;
  }
  return { transactions: seen };
}, (v) => [...feedOrder(v.transactions), ...(text(v.transactions) === text(feedAll?.transactions) ? [] : ["differs from the one page"])], feedNorm);
await route("transactions(at the head, waiting 200 ms)", () => run(T.transactions({ after: order.at(-1)!.position, limit: 10, waitMs: 200 })),
  (v) => (v.transactions.length === 0 && v.next === undefined ? [] : ["a transaction after the head"]), feedNorm);
const entityFeed = (want: any[]) => (v: any) => {
  const got = (v.transactions ?? []).map((t: any) => t.txId);
  return text(got) === text(want.map((x) => x.txId)) ? [] : [`order ${text((v.transactions ?? []).map((t: any) => t.position))}`];
};
await route("transactionsForEntity(S1)", () => run(T.transactionsForEntity(S1)), entityFeed([save4, save3, r1, save1]), feedNorm);
await route("transactionsForEntity(S1, one at a time)", async () => {
  const seen: any[] = [];
  let request: any = { limit: 1 };
  for (let n = 0; n < 20; n++) {
    const page = await run(T.transactionsForEntity(S1, request));
    seen.push(...page.transactions);
    if (page.nextBeforePosition === undefined) break;
    request = { limit: 1, snapshotPosition: page.snapshotPosition, beforePosition: page.nextBeforePosition };
  }
  return { transactions: seen };
}, entityFeed([save4, save3, r1, save1]), feedNorm);
await route("transactionsForEntity(D1)", () => run(T.transactionsForEntity(D1)), entityFeed([r1, save1]), feedNorm);
await route("transactionsForEntity(S2)", () => run(T.transactionsForEntity(S2)), entityFeed([r2, save2]), feedNorm);
await route("entityPage(_Transaction, two at a time)", async () => {
  const ids: string[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 20; n++) {
    const page = await run(T.entityPage({ entityType: "_Transaction", limit: 2, ...(cursor ? { cursor } : {}) }));
    for (const e of page.entities) ids.push(e[0]?.entityId);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return ids;
}, (v) => (text([...v].sort()) === text(order.map((o) => o.txId).sort()) ? [] : [`entities ${v.length}`]), (v) => v.length);
await route("entityPage(Person)", () => run(T.entityPage({ entityType: "Person" })), (v) => rowContract(v, { removedHeld: [s1Removed, ...r2Rows] }));
await route("entityPage(Person, before R1)", () => run(T.entityPage({ entityType: "Person", basis: before })), (v) => rowContract(v, { absent: [s4Note] }));
await route("currentPosition", () => run(T.currentPosition()), (v) => (v === order.at(-1)!.position ? [] : [`position ${v}`]), () => "p");
await route("dependencyState(note)", () => run(T.dependencyState([":person/note"])), () => [], (v) => Object.keys(v ?? {}).sort());
await route("dependencyState(note, before R1)", () => run(T.dependencyState([":person/note"], before)), () => [], (v) => Object.keys(v ?? {}).sort());
for (const [name, f] of Object.entries({
  queryAll: () => run(T.queryAll(q)), query: () => run(T.query(q)),
  queryPage: () => run(T.queryPage({ inner: q } as any)), explain: () => run(T.explain(q)),
}))
  await route(`Datalog ${name}`, f);
// ---- a save after the removals that reuses R1's command ID ----
const position0 = order.at(-1)!.position;
await route("a save reusing R1's command ID", async () => {
  try {
    await run(T.transact([as(S1, ":person/name", str("n1c"), "Person")], { commandId: r1Command }));
    return { outcome: "committed" };
  } catch (e) {
    const found = tagged(e, "CommandAlreadyCommittedError");
    return found ? { outcome: "CommandAlreadyCommittedError", transactionId: found.transactionId, removal: isRemoval ? isRemoval(found.transactionId) : null }
      : { outcome: "other", error: chain(e) };
  }
}, (v) => [
  ...(v.outcome === "CommandAlreadyCommittedError" ? [] : [`outcome ${v.outcome} ${v.error ?? ""}`]),
  ...(v.transactionId === undefined || v.transactionId === r1.txId ? [] : ["names another transaction"])],
(v) => v.outcome);
await route("currentPosition after that save", () => run(T.currentPosition()), (v) => (v === position0 ? [] : ["the store moved"]), () => "p");

// ---- the client's own routes ----
await route("client.rows(S1, D1, S2)", () => client.rows(db, { entityIds: [S1, D1, S2] }), (v) => rowContract(v, { removedHeld: removedRows, liveHeld: [s4Note] }));
await route("client.historyPage(S1, note)", () => client.historyPage(db, { entityId: S1, attribute: ":person/note", limit: 10 }), (v) => rowContract(v.rows, { removedHeld: [s1Removed], liveHeld: [s4Note] }));
await route("client.erasureFrontier", () => client.erasureFrontier(db), (v) => {
  const p: string[] = [];
  for (const id of removedRows) if (!(id in (v.erased ?? {}))) p.push(`frontier lacks ${id.slice(0, 6)}`);
  if (Number(v.seq) !== Number(r2.seq)) p.push(`seq ${v.seq}`);
  return p;
}, (v) => ({ seq: v.seq, erased: Object.keys(v.erased ?? {}).length }));
await route("client.log(from t 0)", () => client.log(db, "0", 1000, 0), () => [], (v) => (v.rows ?? []).length > 0);
await route("client.operation(R1)", () => client.operation(db, "privacy-" + createHash("sha256").update(r1Command).digest("hex")),
  (v) => (v.txId === r1.txId ? [] : ["another transaction"]), (v) => Object.keys(v).sort());
await route("client.basis", () => client.basis(db), () => [], (v) => Object.keys(v).sort());
// ---- the replica sources, and a replica that held the notes before the removals ----
const sourceNorm = (v: any) => (v.transactions ?? []).map((t: any) => t.entities.length);
const sourceFeed = (v: any) => {
  const got = (v.transactions ?? []).map((t: any) => `${t.position}:${[...t.entities].sort().join("|")}`);
  const want = [`${r1.position}:${[S1, D1].sort().join("|")}`, `${r2.position}:${S2}`];
  return want.every((w) => got.includes(w)) ? [] : [`removals not in the feed ${text(got)}`];
};
// A page is wire rows; the SDK's own decoder (reach.ts decodeEntity) turns them into rows, as the replica does.
const decodePage = (wire: any) => ({ wire, rows: (wire?.entities ?? []).flatMap((e: any) => (Array.isArray(e[2]) ? decodeEntity(e[0], e[1], e[2]).rows : [])) });
const timed = api.timedReplicaSource(client, db, head, 1).source;
for (const [name, source] of [
  ["replica source", api.datomicReplicaSource(client, db, head)],
  ["inline replica source", inlineSource(client, db, head, 1)],
  ["timed replica source", timed],
] as const) {
  await route(name + ".feed(after 0)", () => source.feed(0, 16, 0), sourceFeed, sourceNorm);
  await route(name + ".page(S1, D1, S2)", () => source.page([S1, D1, S2], { recordedPosition: order.at(-1)!.position, validAt: 1 }).then(decodePage),
    (v) => rowContract(v, { removedHeld: removedRows, liveHeld: [s4Note] }));
  await route(name + ".page(S1, D1, S2, before R1)", () => source.page([S1, D1, S2], beforePosition).then(decodePage), (v) => rowContract(v, { removedHeld: removedRows, absent: [s4Note] }));
}
await route("Replica bootstrapped before R1, followed across both removals", async () => {
  if (replicaError) throw new Error("bootstrap failed: " + replicaError);
  for (let n = 0; n < 20; n++) await replica.followOnce(0);
  return { s1: await replica.readWorld(S1), d1: await replica.readWorld(D1), s2: await replica.readWorld(S2) };
}, (v) => rowContract(v, { liveHeld: [s4Note] }));
// ---- two routes field by field against the gateway's own answer ----
await route("by hand: transaction(R1) against the gateway's journal rows", async () => {
  const raw = (await peer.rows(db, { entityIds: [r1.txId] })) as any[];
  const one = (a: string) => raw.filter((r) => r.attribute === a);
  const changes = one(":_tx/change").map((r) => (typeof r.value_json === "string" ? JSON.parse(r.value_json) : r.value_json));
  return {
    rawRows: raw.length,
    position: Number(one(":_tx/position")[0]?.value_number), instant: Number(one(":_tx/instant")[0]?.value_datetime),
    actor: one(":_tx/actor")[0]?.value_string, commandId: one(":_tx/command-id")[0]?.value_string,
    changed: one(":_tx/changed-entity").map((r) => r.value_string ?? r.value_ref).sort(),
    changes: changes.map((c: any) => `${c.op}|${c.entityId}|${c.attribute}|${c.tripleId}|${c.erasureSeq}`).sort(),
    sdk: {
      position: r1Record?.position, instant: r1Record?.instant, actor: r1Record?.actor, commandId: r1Record?.commandId,
      changes: (r1Record?.changes ?? []).map((c: any) => `${c.op}|${c.entityId}|${c.attribute}|${c.tripleId}|${c.erasureSeq}`).sort(),
    },
  };
}, (v) => {
  const p: string[] = [];
  if (!r1Record) return ["no SDK record to compare"];
  for (const k of ["position", "instant", "actor", "commandId"]) if (v[k] !== v.sdk[k]) p.push(`${k}: gateway ${v[k]}, SDK ${v.sdk[k]}`);
  if (text(v.changes) !== text(v.sdk.changes)) p.push(`changes: gateway ${text(v.changes)}, SDK ${text(v.sdk.changes)}`);
  if (text(v.changed) !== text([S1, D1].sort())) p.push(`changed entities ${text(v.changed)}`);
  return p;
}, (v) => ({ rawRows: v.rawRows, changes: v.changes?.length }));
await route("by hand: transactions(after 0) against the gateway's journal page", async () => {
  const page: any = await journalPage(client, db, { after: 0, limit: 100, waitMs: 0 });
  return { gateway: (page.transactions ?? []).map(([txId, position]: [string, number]) => `${txId}@${position}`),
    sdk: (feedAll?.transactions ?? []).map((t: any) => `${t.txId}@${t.position}`) };
}, (v) => (text(v.gateway) === text(v.sdk) && v.gateway.length === order.length ? [] : [`gateway ${v.gateway.length}, SDK ${v.sdk.length}`]), (v) => v.gateway.length);

// ---- the verdict ----
for (const r of results)
  if (!r.ok && /^Datalog /.test(r.route)) {
    const name = r.route.slice("Datalog ".length);
    if (datalogBefore[name] !== "answered" && datalogBefore[name] === r.error) r.unsupported = true;
  }
for (const r of results) log("ACT12R route " + text(r));
const failed = results.filter((r) => !r.ok && !r.unsupported);
const clear = results.reduce((n, r) => n + r.clear, 0);
const problems = results.filter((r) => r.problems.length > 0);
fs.writeFileSync(path.join(out, "review1-norm.json"), text(results.map((r) => ({ route: r.route, ok: r.ok, unsupported: !!r.unsupported, clear: r.clear, problems: r.problems.length, norm: r.norm }))));
log(`ACT12R_SUMMARY rule=${RULE} writer=${WRITER} mode=${MODE} routes=${results.length} answered=${results.filter((r) => r.ok).length} unsupported=${results.filter((r) => r.unsupported).length} failed=${text(failed.map((r) => r.route))} clear=${clear} problems=${text(problems.map((r) => r.route + ": " + r.problems.join("; ")))}`);
const pass = failed.length === 0 && clear === 0 && problems.length === 0;
log("ACT12R_VERDICT " + (pass ? "PASS" : "FAIL"));
await h.close();
client.close();
peer.close();
process.exit(pass ? 0 : 1);
