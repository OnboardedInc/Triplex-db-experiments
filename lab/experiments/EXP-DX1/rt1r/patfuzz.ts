// [DX-RT2 review 2, question 6] The journal-rule builder's SDK fuzz in its first form (rt2/journalfuzz.ts at
// fbb0412fe, with retract-pattern saves on plain scopes), copied unchanged except: the model's validity fix from
// c82d62789 (a row whose validity ends in the future is live), PATFUZZ_PATTERNS=0 turns patterns off (the control), and
// every save is logged (its ops, the outcome, each answer that was not 200 with the request's retirements) to
// saves.jsonl, with every read-back difference in full, so each difference and each 409 can be traced to its saves.
// [DX-RT2 second pass] The journal rule's own SDK fuzz: a copy of the reviewer's generator (rt1r/sdkgen.ts, unchanged
// there) through the same product path (openProduct: TriplesLive over the Datomic adapter, the SDK's own journal writer,
// real HTTP and commits), with what that generator does not reach and the rule now compares:
// - the client's record clock (RT2_CLOCK=client: serverRecordTime false), as well as the server's;
// - rows with no entity type and with other entity types, and bounded validity (validTo) more often, at edge offsets;
// - retract-pattern saves (plain protection only: the SDK refuses a pattern read on a scope with sealed protection
//   outside a guarded save, before anything is sent). A pattern does not see rows staged earlier in the same save, so
//   it retires the rows that were live before it: the journal carries their retract records beside the new rows'
//   assert records. (A born-retired row is not reachable through TriplesLive this way.)
// - journal metadata (actor, correlation ID) on some saves.
// Every refusal of an SDK-built save is a failure; every subject is read back and compared at the end.
//   node journalfuzz.mjs <gateway url> <work dir> <target new rows> <seed> <mode> [sealed|plain]   (RT2_CLOCK)
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import http from "node:http";
import { core, datomic, Effect, openProduct, runtimeApi } from "../s2/product.ts";

const [url, work, targetArg, seedArg, mode, protection = "sealed"] = process.argv.slice(2);
assert(url && work && targetArg && seedArg && mode, "usage: sdkgen <url> <work> <target rows> <seed> <mode> [sealed|plain]");
const target = Number(targetArg);
let seed = Number(seedArg) >>> 0 || 1;
const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const clock = (process.argv[8] ?? process.env.RT2_CLOCK) === "client" ? "client" : "server";
if (process.argv[9] !== undefined) process.env.PATFUZZ_PATTERNS = process.argv[9];
const log = (tag: string, m: unknown) => { const l = `RT2_FUZZ_${tag} ${JSON.stringify(m)}`; console.log(l); appendFileSync(`${work}/sdkgen.log`, l + "\n"); };

// ---------------------------------------------------------------- the proxy: wire forms and refusals
const forms: Record<string, number> = {};
const refusals: unknown[] = [];
const firstRequests: string[] = [];
let firstSaveForm: string | undefined;
const classify = (raw: Buffer): string => {
  let b: any;
  try { b = JSON.parse(raw.toString("utf8")); } catch { return "not-json"; }
  return b.protectedWrite ? "envelope"
    : Array.isArray(b.freshTexts) ? "fresh"
    : b.rowOrder === "assertions-first-v1" ? "ordered"
    : b.rowMode === "texts" ? "compact"
    : "rows";
};
const upstream = new URL(url);
const proxied = await new Promise<string>((resolve) => {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const transact = req.method === "POST" && /\/transact$/.test(req.url ?? "");
      const form = transact ? classify(body) : undefined;
      if (firstRequests.length < 8) firstRequests.push(`${req.method} ${(req.url ?? "").replace(/\/db\/[^/]+\//, "/db/{db}/")}${form ? " " + form : ""}`);
      const out = http.request({ host: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
        const back: Buffer[] = [];
        answer.on("data", (c) => back.push(c));
        answer.on("end", () => {
          const text = Buffer.concat(back);
          if (form) {
            firstSaveForm ??= form;
            if (answer.statusCode === 200) forms[form] = (forms[form] ?? 0) + 1;
            else refusals.push({ form, status: answer.statusCode, body: text.toString("utf8").slice(0, 400) });
          }
          res.writeHead(answer.statusCode ?? 502, answer.headers); res.end(text);
        });
      });
      out.on("error", () => req.socket.destroy());
      out.end(body);
    });
  });
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as any).port}`));
});

// ---------------------------------------------------------------- values of every family
// The Datomic value domain (core ValueDomain.ts) refuses NUL, lone surrogates and -0 in values before anything is sent,
// so the SDK never builds them; every generated value is also checked with the SDK's own invalidValue and generated
// again when the domain refuses it (counted), so every save the generator makes is one the SDK sends.
const pieces = ['"', "\\", "\n", "\t", "😀", "-0", "é", "/", " ", " ", "<", "\u007f", "日本", "x", "null", '{"j":1}', "]", "\",\"", "e\u0301", "\u00e9", "\u212b", "\u00c5", "\ufeff", "\u200d", "\u202e", "\ufb01", "\u0301", "\ud835\udfd8",
  "\ud83d\udc69\ud83c\udffd\u200d\ud83d\udcbb", "\u0000".slice(1), "\\u0041", "\u00a0", "\u3000", "\r\n"];
// [review 2] strings: Unicode normal forms (NFD and NFC e-acute, the Angstrom sign and A-ring), BOM, ZWJ sequences,
// bidi override, ligature, a lone combining mark, astral characters, a JSON escape spelled as text, NBSP, CRLF; empty
// strings (length 0); rarely a 100,000-character string.
const longest = mode === "import" ? 900 : 3000;
const str = () => mode !== "import" && rand() < 0.003 ? "y".repeat(100_000) : rand() < 0.02 ? "z".repeat(int(200, longest)) : Array.from({ length: int(0, 14) }, () => pick(pieces)).join("");
// [review 2] numbers chosen against the gateway's two number readers (data.json: integer spellings become Long or
// BigInt, others Double) and the SDK's writers (JavaScript spelling: integral doubles without ".0", 1e21 and up in
// exponent form, 2^69 as 590295810358705700000): the largest safe integer and its neighbours, powers of two beyond it,
// integral doubles, exponents, decimals that print with many digits, subnormals, the smallest normal, the largest.
const numbers = [0, 1, -1, 0.1, 1e21, 2 ** 69, 5e-324, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 2,
  Number.MAX_SAFE_INTEGER - 1, -Number.MAX_SAFE_INTEGER, 2 ** 53 - 2, 2 ** 63, 2 ** 64, -(2 ** 63), 1e20, 1e22, 123456789012345680000,
  1e-6, 0.000001, 1.5, 100, 1e300, -1e300, 2.2250738585072014e-308, 0.1 + 0.2, 1e15 + 0.3, 4294967296, 4294967295, 2147483648,
  -2147483649, 1e-7, 123e-20, -0.5, -1e-300, 1 / 3, 1e15 + 0.5, -123456.789, 2 ** 53, 9.999999999999999e22, 5e-7];
const integers = ["0", "-1", "42", "9007199254740993", "9223372036854775807", "-9223372036854775808", "-9007199254740993", "9007199254740991", "9007199254740992", "-9007199254740992", "9223372036854775806", "1", "4294967296"];
const datetimes = [0, -1, 1.7e12, -62135596800000, 253402300799999, 1, 1764547200000, -8640000000000000, 8640000000000000, -8639999999999999, 8639999999999999, 1e15, -1e15, 1.7e12 + 0.25, 0.5];
const hex = () => Array.from({ length: 64 }, () => "0123456789abcdef"[int(0, 15)]).join("");
const deep = (d: number): unknown => (d === 0 ? pick(numbers) : rand() < 0.5 ? [deep(d - 1), str()] : { [str() || "k"]: deep(d - 1), "\u00e9": d });
const jsonValue = (): unknown => ({ s: str(), n: pick(numbers), z: 0, arr: [1, "two", { three: true }, null, 2 ** 60, pick(numbers), pick(numbers)],
  deep: { k: [str()] }, nested: deep(int(0, 20)), empty: rand() < 0.5 ? {} : [], keys: { [str()]: str() } });
const account = `g${Number(seedArg) % 7}`;
const subject = (i: number) => `acct/${account}/subject/s${i}`;
const families: Record<string, () => any> = {
  ":t/s": () => ({ type: "string", value: str() }),
  ":t/n": () => ({ type: "number", value: pick(numbers) }),
  ":t/i": () => ({ type: "integer", value: pick(integers) }),
  ":t/b": () => ({ type: "boolean", value: rand() < 0.5 }),
  ":t/d": () => ({ type: "datetime", value: pick(datetimes) }),
  ":t/j": () => ({ type: "json", value: jsonValue() }),
  ":t/blob": () => ({ type: "blob", value: "sha256:" + hex(), mimeType: pick(["application/pdf", "image/png"]), size: int(1, 1 << 20), filename: str() + ".pdf" }),
  ":t/ref": () => ({ type: "ref", value: subject(int(0, 199)) }),
  ":p/secret": () => ({ type: "string", value: "secret " + str() }),
};
const attributes = Object.keys(families);
let domainRejects = 0;
const value = (a: string) => {
  for (let k = 0; k < 50; k++) {
    const v = families[a]!();
    if (runtimeApi.invalidValue(v, runtimeApi.ValueDomains.datomic) === undefined) return v;
    domainRejects++;
  }
  throw new Error("no in-domain value for " + a);
};
let validFroms = [0, 1.7e12, -1000.25, 5e-324, 1.5, -0, -8.64e15, 8.64e15, 1e15, -1e15];

// ---------------------------------------------------------------- the store
const options: Record<string, unknown> = { orderedSaves: true, saveSizeRule: true, severalOwners: true, creationSaves: true, resolutionTimeoutMs: 30_000,
  ...(mode === "import" ? { writeClass: "import" } : {}), ...(clock === "client" ? { serverRecordTime: false } : {}) };
const store = await openProduct(proxied, `rt2-fuzz-${mode}-${clock}-${protection}-${seedArg}`, options);
const direct = new datomic.DatomicClient(url, 60_000);
const declared = await direct.declareProtection(store.db, [":p/secret"], protection === "sealed").then(() => "declared", (e: any) => `failed ${e?.code ?? e?.message ?? e}`);
if (mode === "rows") (store.client as any).layouts.delete(store.db);

// Valid times the SDK refuses before sending are dropped from the set (each probed once with a plain string value).
const validTimeProbe: Record<string, string> = {};
for (const from of [...validFroms]) {
  const label = Object.is(from, -0) ? "-0" : String(from);
  const probe = await store.exit(Effect.flatMap(core.Triples, (s: any) => s.transact(
    [{ op: "assert", entityId: subject(9999), attribute: ":t/probe", value: { type: "string", value: "p" }, entityType: "subject", validFrom: from }],
    { commandId: `probe-${mode}-${seedArg}-${label}` })));
  validTimeProbe[label] = probe._tag === "Success" ? "stored" : String(probe.cause).slice(0, 160);
  if (probe._tag !== "Success") validFroms = validFroms.filter((x) => !Object.is(x, from));
}
store.wire.length = 0;
type Live = { attribute: string; value: any };
const model = new Map<string, Map<string, Live>>(); // subject -> row ID -> what the SDK reported stored
const clientErrors: unknown[] = [];
let saves = 0, attempts = 0, failed = 0, fresh = 0, newRows = 0, retired = 0, onlyRetire = 0, otherFailures = 0;
const routes = () => Object.fromEntries((store.client?.saveRoutes as Map<string, number> | undefined) ?? []);
while (newRows < target) {
  attempts++;
  const ops: any[] = [];
  const retiredIds = new Set<string>();
  const patterned = new Set<string>(); // "subject|attribute" retired by a retract-pattern in this save
  // Every 200th save (not under the import class's 96-row frame bound) is 520 facts on new subjects, so its body takes
  // the SDK's large-request encoder (512 or more rows); fresh mode's other saves are 40 new facts on 20 new subjects.
  const big = mode !== "import" && attempts % 200 === 0;
  if (mode === "fresh" || big) {
    const size = big ? 520 : 40;
    const base = 100_000 + fresh; fresh += size;
    for (let k = 0; k < size; k++) {
      const a = pick(attributes);
      ops.push({ op: "assert", entityId: subject(base + (k >> 1)), attribute: a, value: value(a), entityType: "subject", validFrom: pick(validFroms) });
    }
  } else {
    const picks = int(1, 12);
    for (let j = 0; j < picks; j++) {
      const s = subject(int(0, 199)), a = pick(attributes);
      if (patterned.has(`${s}|${a}`)) continue; // nothing more on a (subject, attribute) this save retired by pattern
      const live = [...(model.get(s) ?? new Map()).entries()].filter(([id, l]) => l.attribute === a && !retiredIds.has(id));
      if (live.length > 0 && rand() < 0.7) { const [id] = pick(live); ops.push({ op: "retract", id }); retiredIds.add(id); }
      if (live.length === 0 || rand() < 0.9) {
        const from = pick(validFroms);
        const type = pick(["subject", "subject", "Person", "", "x/" + str().slice(0, 8)]);
        ops.push({ op: "assert", entityId: s, attribute: a, value: value(a), ...(type ? { entityType: type } : {}), validFrom: from,
          ...(rand() < 0.3 ? { validTo: from + pick([1, 1000, 0.5, 1e12]) } : {}) });
        // a born-retired row: the same save retires what it just asserted on (s, a), and every live row there
        // (not on the sealed attribute: the SDK refuses a pattern read of protected rows outside a guarded save, before
        // anything is sent)
        if (protection === "plain" && process.env.PATFUZZ_PATTERNS !== "0" && rand() < 0.15) { ops.push({ op: "retract-pattern", pattern: { entityId: s, attribute: a } }); patterned.add(`${s}|${a}`); }
      }
    }
  }
  if (ops.every((o) => o.op === "retract")) onlyRetire++;
  const commandId = `gen-${mode}-${seedArg}-${attempts}`;
  const meta = { commandId, ...(rand() < 0.3 ? { actor: "fuzz-" + str().slice(0, 6), correlationId: `c-${attempts}` } : {}) };
  const exit = await store.exit(Effect.flatMap(core.Triples, (s: any) => s.transact(ops, meta)));
  for (const w of store.wire) if (w.ack) newRows += (w.input.newIds ?? []).length;
  {
    const answers = store.wire.map((w) => {
      const retiredRows = (w.input.rows ?? []).filter((r: any) => !(w.input.newIds ?? []).includes(r.id?.v ?? r.id)).map((r: any) => r.id?.v ?? r.id);
      return { ok: !!w.ack, error: w.error, newIds: (w.input.newIds ?? []).length, retiredRows };
    });
    appendFileSync(`${work}/saves.jsonl`, JSON.stringify({ attempt: attempts, commandId,
      ops: ops.map((o) => o.op === "retract" ? { op: "retract", id: o.id } : o.op === "retract-pattern" ? { op: "pattern", s: o.pattern.entityId, a: o.pattern.attribute }
        : { op: "assert", s: o.entityId, a: o.attribute, validFrom: o.validFrom, validTo: o.validTo }),
      outcome: exit._tag, triples: exit._tag === "Success" ? exit.value.triples.map((t: any) => ({ id: t.id, s: t.entityId, a: t.attribute, validTo: t.validTo?._tag === "Some" ? t.validTo.value : null, validFrom: t.validFrom })) : undefined,
      retracted: exit._tag === "Success" ? exit.value.retracted : undefined, cause: exit._tag === "Success" ? undefined : String(exit.cause).slice(0, 300), answers }) + "\n");
  }
  store.wire.length = 0;
  if (exit._tag === "Success") {
    saves++;
    retired += retiredIds.size;
    for (const m of model.values()) for (const id of retiredIds) m.delete(id);
    // the rows live before this save on a patterned (subject, attribute) are retired; this save's new rows stay
    for (const key of patterned) {
      const [s, a] = key.split("|") as [string, string];
      const m = model.get(s);
      if (m) for (const [id, l] of [...m]) if (l.attribute === a) { m.delete(id); retired++; }
    }
    for (const t of exit.value.triples) {
      if (t.validTo?._tag === "Some" && t.validTo.value <= Date.now()) continue; // a row whose validity has ended is not live now
      if (t.validFrom > Date.now()) continue; // nor a row valid only from a future time (1e15, 8.64e15)
      const m = model.get(t.entityId) ?? new Map<string, Live>(); model.set(t.entityId, m);
      m.set(t.id, { attribute: t.attribute, value: t.value });
    }
  } else {
    failed++;
    const cause = String(exit.cause);
    if (!/InvalidTripleError/.test(cause)) otherFailures++;
    if (clientErrors.length < 10) clientErrors.push({ commandId, cause: cause.slice(0, 500) });
  }
  if (attempts % 1000 === 0) log("PROGRESS", { attempts, saves, failed, newRows, forms, refusals: refusals.length });
}

// ---------------------------------------------------------------- read back through the store
const exact = (v: unknown) => JSON.stringify(v, (_k, x) => (Object.is(x, -0) ? "-0" : typeof x === "bigint" ? `${x}n` : x));
let subjects = 0, rowsCompared = 0;
const diffs: string[] = [];
for (const [s, rows] of model) {
  subjects++;
  const read = await store.run(Effect.flatMap(core.Triples, (t: any) => t.entity(s))) as any[];
  const byId = new Map(read.map((t) => [t.id, t]));
  for (const [id, l] of rows) {
    rowsCompared++;
    const t = byId.get(id);
    if (!t) diffs.push(`${s} ${l.attribute} ${id} missing`);
    else if (exact(t.value) !== exact(l.value)) diffs.push(`${s} ${l.attribute} ${id} value ${exact(t.value).slice(0, 120)} != ${exact(l.value).slice(0, 120)}`);
  }
  for (const t of read) if (!rows.has(t.id)) diffs.push(`${s} ${t.attribute} ${t.id} extra`);
}
appendFileSync(`${work}/diffs.json`, JSON.stringify(diffs));
log("DONE", { mode, clock, protection, declared, fastPaths: process.env.TRIPLEX_DATOMIC_FAST_PATHS ?? "", envelope: !!process.env.TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY,
  validTimeProbe, domainRejects, target, attempts, saves, failed, otherFailures, newRows, retired, onlyRetire, refusals: refusals.length, firstRefusals: refusals.slice(0, 5), clientErrors,
  savesByForm: forms, firstSaveForm, firstRequests, routes: routes(), readbackSubjects: subjects, rowsCompared, readbackDiffs: diffs.length, firstDiffs: diffs.slice(0, 8) });
direct.close(); await store.close();
process.exit(refusals.length === 0 && otherFailures === 0 && diffs.length === 0 && declared === "declared" && saves > 0 ? 0 : 1);
