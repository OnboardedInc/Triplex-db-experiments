// [DX-SRV4] The protection block (K0 to K4 of srv4/SESSION-PLAN-2.md, from DX-LK1 lk1/PROTECTED-SAVE-LOCK.md section 3.4)
// on a running stack whose gateways run the trusted staging route (`erase1/erase1.clj`, the PostgreSQL removal
// authority and key store, the K counters): on the server srv4/protect/stack.ts starts it on a copy of the 1 billion
// seal; on the Mac srv4/protect/gate.sh starts a toy stack with DX_ERASE_STAGING=1. Lab code only.
//
//   node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/run.ts --write URL --read URL \
//     --scope SCOPE_JSON --token TOKEN --fields :form/government-id,:form/date-of-birth --writer per-person-ordered|grouped \
//     --out NEW_DIR [--rates 50,235,394,620] [--seconds 300] [--seats 256] [--read-seconds 60] [--removal on|off]
//     [--toy-people N]
//
// Phases, in order, on one stack:
//   off        the card's save tape (production shape S without the end burst, the card's four loaded rates, nine
//              neighbour accounts, through the product's save path) and the read line (SEATS pinned re-readers), with
//              no protection;
//   K0         protection declared at the stack's head through `server-protection` (sealed, the listed fields); the
//              declaration read back from the reader; the transactions it added listed by attribute;
//   on         the same tape (same offers, new values) and the same read line with protection on; then every field the
//              tape wrote read back at the head and compared with the value last acknowledged, protected fields
//              included (the gateway opens sealed values for its reader);
//   K4         (--removal on) a cell of the tape and the read line while one subject's protected fields are removed:
//              every request's answer with its time, the window in which they answer 503, the removed values gone at
//              the head and at a pin before the removal on both gateways, saves and reads answering again after.
// Readings per phase: saves (p50/p99 from the scheduled offer and from the send, refusals by code), reads (p50/p99,
// refusals), and on both gateways the database-wide lock's acquisitions, wait and hold, and the authority reads
// (erase1 k-counters); sealed values written (k-sealed). Any wrong value stops the run (exit 1).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { createHash } from "node:crypto";
import { DatomicClient, DatomicHttpError } from "../../../../../packages/datomic/dist/index.js";
import { SEED_VALID_FROM } from "../../../../bench/lib/world.ts";
import { productionNeighbours, rowTargets } from "../../v01/production-card.ts";
import { keyFor, task } from "../../scale1/decision/plan.ts";
import { slotAttribute } from "../../w1/field/production.ts";
import { productSaver } from "../../s2/product.ts";
import { postJson, ticker } from "../../xq1/long-post.ts";

const { values } = parseArgs({ options: {
  write: { type: "string" }, read: { type: "string" }, scope: { type: "string" }, token: { type: "string" },
  fields: { type: "string" }, writer: { type: "string" }, out: { type: "string" },
  rates: { type: "string", default: "50,235,394,620" }, seconds: { type: "string", default: "300" },
  seats: { type: "string", default: "256" }, "read-seconds": { type: "string", default: "60" },
  removal: { type: "string", default: "off" }, "toy-people": { type: "string" },
} });
const { write, read, scope, token, fields: fieldText, writer, out } = values;
assert(write && read && scope && token && fieldText && out && (writer === "per-person-ordered" || writer === "grouped"),
  "give --write --read --scope --token --fields --writer per-person-ordered|grouped --out");
assert(!fs.existsSync(out), "--out must be new");
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
const fields = fieldText.split(",");
const rates = values.rates!.split(",").map(Number), seconds = Number(values.seconds), seats = Number(values.seats);
const readSeconds = Number(values["read-seconds"]), toyPeople = values["toy-people"] ? Number(values["toy-people"]) : undefined;
assert(rates.every((r) => r > 0) && seconds >= 5 && seats >= 1 && readSeconds >= 2 && ["on", "off"].includes(values.removal!));
const now = () => performance.timeOrigin + performance.now();
const log = (kind: string, data: object = {}) => {
  const line = JSON.stringify({ kind, at: new Date().toISOString(), ...data });
  console.log(line);
  fs.appendFileSync(path.join(out, "k.jsonl"), line + "\n");
};
const pct = (xs: number[], f: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(f * s.length))]! * 100) / 100; };
const sha = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

const writerClient = new DatomicClient(write, 120_000), readerClient = new DatomicClient(read, 120_000);
// The scope is the seal's (server) or the gate's (toy): ["triplex-scope-v1","test","test",NAME,0]; the database's name is
// derived from it as the gateway derives it, and the product's store opens (or, on the toy, creates) it.
assert(/^\["triplex-scope-v1","test","test","[A-Za-z0-9_.-]+",0\]$/.test(scope), "--scope is the seal's scope JSON");
const db = "s2-" + Buffer.from(scope).toString("base64url");
const diag = async (gateway: string, op: string, input: object = {}) => {
  const r = await fetch(`${gateway}/erase1/${op}`, { method: "POST", headers: { "content-type": "application/json", "x-erase1-token": token },
    body: JSON.stringify({ ...input, scope }), signal: AbortSignal.timeout(15 * 60_000) });
  const body = await r.json();
  assert(r.ok, `erase1 ${op}: ${r.status} ${JSON.stringify(body)}`);
  return body as any;
};
const counters = async () => ({ write: await diag(write, "k-counters"), read: await diag(read, "k-counters") });
const counterDelta = (a: any, b: any) => Object.fromEntries(["write", "read"].map((g) => [g, Object.fromEntries(Object.keys(b[g])
  .map((k) => [k, k.startsWith("guardMax") ? b[g][k] : b[g][k] - a[g][k]]))]));
// Setup reads (not measured) wait out a 503 ErasureFrontierUnavailable for up to 60 s, as erase1/measure-server.ts does.
async function available<T>(what: string, call: () => Promise<T>): Promise<T> {
  const end = now() + 60_000;
  for (;;) {
    try { return await call(); } catch (e: any) {
      if (e?.code !== "ErasureFrontierUnavailable" || now() > end) throw Object.assign(e, { message: `${what}: ${e?.message}` });
      await sleep(50);
    }
  }
}
const basis = async () => { const b: any = await available("basis", () => writerClient.basis(db)); return { head: Number(b.position.v ?? b.position), t: Number(b.t?.v ?? b.t) }; };

// ---- the card's tape: production shape S without the end burst, nine neighbour accounts, the card's four rates ----
const fold = toyPeople ? (_a: number, p: number) => p % toyPeople : undefined;
const tapeOf = (rate: number, label: string) => productionNeighbours("S", rate, rowTargets(rate, seconds, 0), seconds, label, fold, "spread");
const savers = new Map<number, Awaited<ReturnType<typeof productSaver>>>();
const saverFor = async (account: number) => {
  if (!savers.has(account)) savers.set(account, await productSaver([write], scope, { orderedSaves: true, saveSizeRule: true,
    groupAccount: keyFor(account), writeClass: "live" }));
  return savers.get(account)!;
};
// The current row of every written field (entity|attribute -> row id) and the value last acknowledged.
const current = new Map<string, string>(), lastValue = new Map<string, string>();
const dirty = new Set<string>();
// The two protected fields stand for an onboarding form's government ID number and date of birth: the tape's slots 0 and
// 1 (shape S writes slot 0 in every commit and slot 1 in about three of four). They get attributes the seal has never
// held, because a declaration over an attribute with clear values makes every read of those rows answer 503 (shown on
// the toy, 2026-11-30: envelope/decode! refuses a value that is not a sealed token); before the declaration ("off")
// they are written under unprotected names ("-off" added), so both phases write the same facts and nearly the same bytes.
// [labels 0 and 1 of --fields]
const formName = (slot: number, protectedPhase: boolean) =>
  slot < fields.length ? (protectedPhase ? fields[slot]! : fields[slot]! + "-off") : slotAttribute(slot);
let protectedPhase = false;
const slotAttrs = (slots: number[]) => slots.map((slot) => formName(slot, protectedPhase));
const formValue = (slot: number, seed: string) => {
  const h = sha(seed);
  return slot === 0 ? String(parseInt(h.slice(0, 12), 16) % 1_000_000_000).padStart(9, "0")
    : slot === 1 ? `19${String(40 + parseInt(h.slice(0, 2), 16) % 60).padStart(2, "0")}-${String(1 + parseInt(h.slice(2, 4), 16) % 12).padStart(2, "0")}-${String(1 + parseInt(h.slice(4, 6), 16) % 28).padStart(2, "0")}`
    : h.slice(0, 57);
};
async function readCurrent(entities: string[], head: number) {
  for (let i = 0; i < entities.length; i += 64) {
    const batch = entities.slice(i, i + 64);
    const rows: any[] = await available("current rows", () => readerClient.rows(db, { entityIds: batch, basis: { recordedPosition: head, validAt: SEED_VALID_FROM } })) as any[];
    for (const e of batch) { for (const k of [...current.keys()]) if (k.startsWith(e + "|")) current.delete(k); dirty.delete(e); }
    for (const r of rows) if (/^:task\/field-\d+$/.test(r.attribute) || r.attribute.startsWith(":form/")) current.set(r.entity_id + "|" + r.attribute, r.id);
  }
}
type Outcome = { kind: "save" | "read"; subject: string; start: number; end: number; status: number | "ok"; code?: string; offer?: number };
const perAccount = process.env.SRV6_REMOVAL === "1";
async function playCell(rate: number, label: string, outcomes: Outcome[], onStart?: (start: number) => void, tapeLabel = label) {
  const tape = tapeOf(rate, tapeLabel);
  const entities = [...new Set(tape.map((e) => e.owner))];
  await readCurrent(entities, (await basis()).head);
  for (const a of new Set(tape.map((e) => e.account))) await saverFor(a);
  const start = now() + 1500, chains = new Map<string, Promise<void>>();
  const fromOffer: number[] = [], fromSend: number[] = [], refused: Record<string, number> = {};
  let saves = 0, protectedFacts = 0, facts = 0;
  onStart?.(start);
  const send = async (e: (typeof tape)[number]) => {
    await sleep(Math.max(0, start + e.ms - now()));
    if (dirty.has(e.owner)) await readCurrent([e.owner], (await basis()).head);
    const attrs = slotAttrs(e.slots);
    const factsOf = attrs.map((a, i) => ({ e: e.owner, a, v: { type: "string", value: formValue(e.slots[i]!, JSON.stringify([label, e.version, e.slots[i]])) } }));
    const old = attrs.flatMap((a) => current.has(e.owner + "|" + a) ? [{ id: current.get(e.owner + "|" + a)! }] : []);
    const sent = now();
    try {
      const { input } = await (await saverFor(e.account)).save(0, e.owner, factsOf, old, `k/${label}/${e.account}/${e.ordinal}`);
      const end = now();
      fromOffer.push(end - (start + e.ms)); fromSend.push(end - sent); saves++; facts += factsOf.length;
      protectedFacts += attrs.filter((a) => fields.includes(a)).length;
      outcomes.push({ kind: "save", subject: e.owner, offer: start + e.ms, start: sent, end, status: "ok" });
      const added = new Set<string>(input.newIds ?? []);
      for (const r of input.rows ?? []) if (added.has(r.id) && attrs.includes(r.attribute)) current.set(e.owner + "|" + r.attribute, r.id);
      for (const f of factsOf) lastValue.set(e.owner + "|" + f.a, f.v.value);
    } catch (error: any) {
      const status = error instanceof DatomicHttpError ? error.status : (error?.status ?? 0);
      const code = error?.code ?? String(error?.message ?? error).slice(0, 60);
      refused[status + " " + code] = (refused[status + " " + code] ?? 0) + 1;
      outcomes.push({ kind: "save", subject: e.owner, offer: start + e.ms, start: sent, end: now(), status, code });
      dirty.add(e.owner);   // the outcome may be unknown: read the subject's rows again before its next save
      for (const f of factsOf) lastValue.delete(e.owner + "|" + f.a);
    }
  };
  for (const e of tape) chains.set(e.owner, (chains.get(e.owner) ?? Promise.resolve()).then(() => send(e)));
  await Promise.all(chains.values());
  const half = (xs: number[]) => xs.slice(Math.floor(xs.length / 2));
  return { rate, offered: tape.length, saves, facts, protectedFacts, refused,
    fromOffer: { p50: pct(fromOffer, 0.5), p99: pct(fromOffer, 0.99), secondHalfP99: pct(half(fromOffer), 0.99) },
    fromSend: { p50: pct(fromSend, 0.5), p99: pct(fromSend, 0.99) } };
}
// ---- the read line: SEATS pinned re-readers over the tape's subjects at one position ----
async function readLine(label: string, duration: number, outcomes: Outcome[], pin?: number, exclude?: string) {
  const entities = [...new Set(tapeOf(rates[0]!, "hot").map((e) => e.owner))].filter(e => e !== exclude).slice(0, 1000);
  const position = pin ?? (await basis()).head;
  const basisAt = { recordedPosition: position, validAt: SEED_VALID_FROM };
  const fingerprint = (rows: unknown[]) => sha(rows.map(row => JSON.stringify(row)).sort());
  const reference = new Map<string, string>();
  if (exclude) for (let i = 0; i < entities.length; i += 64) {
    const batch = entities.slice(i, i + 64);
    const rows = await available("pinned control", () => writerClient.rows(db, { entityIds: batch, basis: basisAt }));
    for (const subject of batch) reference.set(subject, fingerprint(rows.filter(row => row.entity_id === subject)));
  }
  const lat: number[] = [], refused: Record<string, number> = {};
  const end = now() + duration * 1000;
  await Promise.all(Array.from({ length: seats }, async (_, seat) => {
    for (let k = seat; now() < end; k += seats) {
      const t0 = now();
      const subject = entities[k % entities.length]!;
      try {
        const rows = await readerClient.rows(db, { entityIds: [subject], basis: basisAt });
        const t1 = now();
        const correct = !exclude || reference.get(subject) === fingerprint(rows);
        if (correct) lat.push(t1 - t0);
        outcomes.push({ kind: "read", subject, start: t0, end: t1, status: correct ? "ok" : 0,
          ...(correct ? {} : { code: "PinnedRowsDiffer" }) });
      } catch (error: any) {
        const status = error?.status ?? 0, code = error?.code ?? "error";
        refused[status + " " + code] = (refused[status + " " + code] ?? 0) + 1;
        outcomes.push({ kind: "read", subject, start: t0, end: now(), status, code });
      }
    }
  }));
  return { label, seats, seconds: duration, reads: lat.length, readsPerSecond: lat.length / duration, p50: pct(lat, 0.5), p99: pct(lat, 0.99), refused };
}
async function phase(name: string) {
  const c0 = await counters(), s0 = await diag(write, "k-sealed"), outcomes: Outcome[] = [];
  const cells = [];
  for (const rate of rates) cells.push(await playCell(rate, `${name}-${rate}`, outcomes));
  const c1 = await counters();
  const reads = await readLine(name, readSeconds, outcomes);
  const c2 = await counters(), s1 = await diag(write, "k-sealed");
  const result = { phase: name, writer, cells, tapeCounters: counterDelta(c0, c1), reads, readCounters: counterDelta(c1, c2),
    sealedWritten: s1.sealedValues - s0.sealedValues };
  log("phase", result);
  return result;
}

// ---- K0 to K4 ----
await saverFor(1);   // opens the scope through the product's path (the toy creates it here)
const frontier0: any = await readerClient.erasureFrontier(db);
assert.equal(frontier0.protected, false, "the stack's database is already protected: start from an unprotected copy");
const off = await phase("off");
const b0 = await basis(), d0 = now();
// [DX-SRV9] Why: the staged history walk on the aged copy can take more than five minutes to send headers.
// Rejected: fetch with a longer signal (its own headers deadline still applies).
const stopDeclaration = ticker("[removal] staged declaration", 60_000, async () => "waiting for the history check");
const declaration = await postJson(new URL("/erase1/server-protection", write), { scope, position: b0.head },
  120 * 60_000, { "x-erase1-token": token }).finally(stopDeclaration);
assert.equal(declaration.status, 200, `erase1 server-protection: ${declaration.status} ${JSON.stringify(declaration.body)}`);
const declared = declaration.body;
const declareMs = now() - d0;
let frontier: any;
for (let i = 0; i < 300; i++) {
  try { frontier = await readerClient.erasureFrontier(db); if (frontier.protected) break; } catch { /* the reader catching up */ }
  await sleep(100);
}
// How long until both gateways answer a pinned read and a save's basis again (no request is sent in between).
const r0 = now();
await available("reader after K0", () => readerClient.rows(db, { entityIds: [task(1, 0)], basis: { recordedPosition: b0.head, validAt: SEED_VALID_FROM } }));
const readerReadyMs = now() - r0;
await available("writer after K0", () => writerClient.rows(db, { entityIds: [task(1, 0)], basis: { recordedPosition: b0.head, validAt: SEED_VALID_FROM } }));
const writerReadyMs = now() - r0;
const b1 = await basis();
const diff = await diag(write, "k-tx-diff", { fromT: b0.t + 1, toT: b1.t });
const k0 = { declared, declareMs, readerReadyMs, writerReadyMs, readBack: frontier, headBefore: b0.head, headAfter: b1.head, tBefore: b0.t, tAfter: b1.t, transactions: diff };
log("K0", k0);
assert(frontier?.protected === true && frontier.seq === 0 && b1.head === b0.head, "K0: declaration not read back, or the head moved");
if (perAccount) {
  // [DX-SRV6] Why: require the persisted account rule before the matched removal run.
  // Rejected: inferring the database mode from a gateway option.
  const mode = await writerClient.request<{ perAccount?: boolean }>("POST", `/v2/db/${db}/removal-per-account`, {});
  assert.equal(mode.perAccount, true);
  log("account-rule", mode);
}
assert.deepEqual([...declared.attributes].sort(), [...fields].sort());
protectedPhase = true;
const on = await phase("on");
assert(on.sealedWritten > 0, "the tape wrote no sealed value: the protected fields are not in the tape");

// Every field the tape wrote, read back at the head (protected fields opened for this reader), equal to the last ack.
const head = (await basis()).head;
const byEntity = new Map<string, string[]>();
for (const k of lastValue.keys()) { const [e, a] = k.split("|") as [string, string]; byEntity.set(e, [...(byEntity.get(e) ?? []), a]); }
let checked = 0, checkedProtected = 0;
const entities = [...byEntity.keys()];
for (let i = 0; i < entities.length; i += 64) {
  const batch = entities.slice(i, i + 64);
  const rows: any[] = await available("read-back", () => readerClient.rows(db, { entityIds: batch, basis: { recordedPosition: head, validAt: SEED_VALID_FROM } })) as any[];
  for (const e of batch) for (const a of byEntity.get(e)!) {
    const live = rows.filter((r) => r.entity_id === e && r.attribute === a);
    assert.equal(live.length, 1, `${e} ${a}: ${live.length} current rows`);
    assert.equal(live[0].value_string, lastValue.get(e + "|" + a), `${e} ${a}: read back differs from the last acknowledged value`);
    checked++; if (fields.includes(a)) checkedProtected++;
  }
}
log("read-back", { head, subjects: entities.length, fields: checked, protectedFields: checkedProtected, differences: 0 });

let k4: object | undefined;
let noticesFailed = false;
const noticeError = (phase: string, error: unknown) => {
  noticesFailed = true;
  log("notices-failed", { phase, error: String(error) });
};
if (values.removal === "on") {
  const outcomes: Outcome[] = [];
  const rate = rates[Math.min(1, rates.length - 1)]!;
  const candidate = perAccount ? [...lastValue.keys()].find(key => fields.includes(key.slice(key.indexOf("|") + 1))) : undefined;
  const victim = candidate?.slice(0, candidate.indexOf("|")) ?? tapeOf(rate, "victim")[0]!.owner;
  const control: Outcome[] = [];
  if (perAccount) await Promise.all([
    playCell(rate, "k4-control", control, undefined, "k4-matched"),
    readLine("k4-control", seconds, control, undefined, victim),
  ]);
  const accountKey = victim.split("/")[1]!;
  const notice = process.env.SRV6_NOTICES === "on" ? await (async () => {
    const { startNoticeProbe } = await import("../../srv6/notice-probe.ts");
    const stack = JSON.parse(fs.readFileSync(path.join(out, "..", "input.json"), "utf8"));
    assert(stack.source === process.env.COMMIT && stack.database === db &&
      /^tx2-dxscale1-removal-[a-f0-9-]+$/.test(stack.slot) && /^[a-f0-9-]{36}$/.test(stack.attempt));
    process.env.DATOMIC_URL = write;
    return startNoticeProbe({ scope: JSON.parse(scope)[3], account: accountKey, before: (await basis()).head, out,
      source: stack.source, agedSha256: process.env.AGE_HANDOFF_SHA256!, slot: stack.slot,
      stackAttempt: stack.attempt, readHead: async () => (await basis()).head });
  })().catch(error => { noticeError("before-removal", error); return undefined; }) : undefined;
  const pin = (await basis()).head;
  const before: any[] = await available("victim", () => readerClient.rows(db, { entityIds: [victim], basis: { recordedPosition: pin, validAt: SEED_VALID_FROM } })) as any[];
  const removedRows = before.filter((r) => fields.includes(r.attribute));
  const removedIds = removedRows.map((r) => r.id), removedValues = new Set(removedRows.map((r) => r.value_string));
  assert(removedIds.length > 0, "K4: the victim has no protected value");
  let removal: any, asked = 0, acked = 0;
  const removalCommand = "k4/" + victim;
  let startRemoval!: (start: number) => void;
  const startOfOffers = new Promise<number>(resolve => { startRemoval = resolve; });
  const removing = (async () => {
    await sleep(Math.max(0, await startOfOffers + Math.max(1000, seconds * 1000 / 3) - now()));
    asked = now();
    removal = await writerClient.erase(db, removalCommand, fields.map((attribute) => ({ entityId: victim, attribute })));
    acked = now();
  })();
  const [cell, reads] = await Promise.all([
    playCell(rate, "k4", outcomes, startRemoval, perAccount ? "k4-matched" : "k4"),
    readLine("k4", seconds, outcomes, pin, perAccount ? victim : undefined), removing,
  ]);
  const refusedAt = outcomes.filter((o) => o.status === 503);
  const window = refusedAt.length ? { first: Math.min(...refusedAt.map((o) => o.start)) - asked, last: Math.max(...refusedAt.map((o) => o.end)) - asked } : null;
  const after = outcomes.filter((o) => o.start > acked);
  // The removed values: gone at the head and at the pin before the removal, on both gateways. At the pin every removed
  // row answers "erased"; at the head the tape may have saved the subject again after the removal (new rows, new values),
  // so there every removed row still current answers "erased" and no row answers a removed value.
  const gone: Record<string, boolean> = {}, seen: Record<string, object> = {};
  for (const [name, client] of [["write", writerClient], ["read", readerClient]] as const)
    for (const [label, position] of [["head", (await basis()).head], ["pin-before", pin]] as const) {
      const rows: any[] = await available("gone", () => client.rows(db, { entityIds: [victim], basis: { recordedPosition: position, validAt: SEED_VALID_FROM } })) as any[];
      const hit = rows.filter((r) => removedIds.includes(r.id)), mine = rows.filter((r) => fields.includes(r.attribute));
      const erased = hit.every((r) => r.value_type === "erased" && r.value_string === null);
      const leaked = mine.filter((r) => removedValues.has(r.value_string)).length;
      gone[`${name}/${label}`] = erased && leaked === 0 && (label === "head" || hit.length === removedIds.length);
      seen[`${name}/${label}`] = { removedRowsAnswered: hit.length, erased: hit.filter((r) => r.value_type === "erased").length,
        protectedRowsNow: mine.length, rewrittenAfter: mine.filter((r) => !removedIds.includes(r.id)).length, removedValuesAnswered: leaked };
    }
  k4 = { rate, victimFields: removedIds.length, removalMs: acked - asked, command: removalCommand,
    removalPosition: Number(removal?.position), seq: removal?.seq, cell, reads,
    refused503: { saves: refusedAt.filter((o) => o.kind === "save").length, reads: refusedAt.filter((o) => o.kind === "read").length, windowMs: window },
    otherRefusals: outcomes.filter((o) => o.status !== "ok" && o.status !== 503).length,
    refused503AfterAck: { saves: after.filter((o) => o.status === 503 && o.kind === "save").length, reads: after.filter((o) => o.status === 503 && o.kind === "read").length,
      lastEndMs: Math.max(0, ...after.filter((o) => o.status === 503).map((o) => o.end - acked)) },
    afterAck: { saves: after.filter((o) => o.kind === "save" && o.status === "ok").length, reads: after.filter((o) => o.kind === "read" && o.status === "ok").length,
      refused: after.filter((o) => o.status !== "ok").length },
    gone, seen };
  if (perAccount) {
    const account = victim.split("/").slice(0, 2).join("/") + "/";
    const scopeOf = (o: Outcome) => o.subject === victim ? "subject" : o.subject.startsWith(account) ? "same" : "other";
    const windowOf = (o: Outcome) => o.end < asked ? "before" : o.start > acked ? "after" : "during";
    const groups = Object.fromEntries(["subject", "same", "other"].map(scope => [scope,
      Object.fromEntries(["control", "before", "during", "after"].map(window => [window,
        Object.fromEntries(["save", "read"].map(kind => {
          const hits = (window === "control" ? control : outcomes.filter(o => windowOf(o) === window))
            .filter(o => scopeOf(o) === scope && o.kind === kind);
          const good = hits.filter(o => o.status === "ok");
          const times = good.map(o => o.end - (o.offer ?? o.start));
          const refusals = hits.filter(o => o.status !== "ok").reduce<Record<string, number>>((counts, o) => {
            const key = `${o.status} ${o.code ?? ""}`;
            counts[key] = (counts[key] ?? 0) + 1;
            return counts;
          }, {});
          return [kind, { n: times.length, p99Ms: pct(times, 0.99), refusals }];
        }))])),
    ]));
    fs.writeFileSync(path.join(out, "account-windows.json"), JSON.stringify({ asked, acked, pin, groups, control, outcomes }, null, 2) + "\n", { flag: "wx" });
    assert(!outcomes.some(o => o.code === "PinnedRowsDiffer"), "Pinned read differed during the removal cell");
  }
  log("K4", k4);
  assert(Object.values(gone).every(Boolean), "K4: a removed value is still answered");
  assert((k4 as any).afterAck.saves > 0 && (k4 as any).afterAck.reads > 0, "K4: saves or reads did not resume");
  if (notice) {
    try {
      await notice.finish({ command: removalCommand, position: Number(removal.position), sequence: removal.seq }, removedValues);
    } catch (error) {
      noticeError("after-removal", error);
    } finally {
      await notice.close();
    }
  }
}
fs.writeFileSync(path.join(out, "k-result.json"), JSON.stringify({ writer, fields, rates, seconds, seats, off, k0, on, readBack: { checked, checkedProtected }, k4 }, null, 2) + "\n");
for (const s of savers.values()) await s.close();
writerClient.close(); readerClient.close();
if (noticesFailed) process.exit(1);
log("PASS", { writer, fields: checked, protectedFields: checkedProtected, sealed: on.sealedWritten });
