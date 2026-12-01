// [DX-XQ7] Server run for the question reader on the sealed 1 billion database (QUESTION-READER.md section 6 has the
// command, its duration and the predictions, written before any run). The sweep builder's arm B (xq6/server.ts) twice
// on one stack: 256 pinned readers re-reading a fixed set of subjects of other accounts at position 87,002 on the main
// reader, a save loop of one commit per subject's save (17 facts, 23 saves/s) on account-005, and an exact count of
// account-003's 100,000 subjects (one part, then three parts at once), first on the main reader, then on the question
// reader. Every window records the main reader's own io-stats counters (object cache hits, storage reads, loads per
// pinned read: DX_READ_IO_COUNTERS=1), which gateway served the sweep pages, and the readers' and saves' latencies.
//   node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq7/server.ts READY_FILE NEW_OUT [QUESTION_URL]
// The stack: demo/server-up.sh with DEMO_QUESTION_READER=1 (demo/server/profile.mjs) and the sweep options (section 6).
// [DX-SRV4] DX_XQ7_PLAN=index (srv4/SESSION-PLAN-2.md step Q2): the same stack on the copy with the commit-time index
// backfilled (DX_CROSS_INDEX=1, DEMO_INDEXED_COPY=1). Four questions about account-003 at the head, through the SDK's one
// call (askAll, route auto: the index when it can answer, else the sweep, and the answer names the route) on the
// question reader: a count of the subjects, a filter (profiles with background "pending"), a count through a child
// record (subjects with 3 or more tasks not complete) and the top 100 profiles by pay. Each is split into the kind's ten
// ID parts and run by 1, 3 and 6 workers (DX_XQ7_WIDTHS), first cold (the question reader restarted), then warm
// (DX_XQ7_WARM times); every split of one question must give the same answer, and the count must be the account's
// subjects. Then the window series of the sweep plan with each question looped for a whole window at width 3 on the
// question reader beside the 256 pinned re-readers and the save loop: what the question reader costs them, and what
// they cost it. Unset (sweep): exactly the run of 2026-11-26.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Effect, Layer, ManagedRuntime } from "effect";

const REPO = path.resolve(import.meta.dirname, "../../../..");
const dist = (pkg: string, file: string) => pathToFileURL(path.join(REPO, "packages", pkg, "dist", file)).href;
const core: any = await import(dist("core", "index.js"));
const runtimeApi: any = await import(dist("core", "runtime/index.js"));
const datomic: any = await import(dist("datomic", "index.js"));
const [readyFile, out, questionArg] = process.argv.slice(2);
assert(readyFile && out && !fs.existsSync(out), "usage: server.ts READY_FILE NEW_OUT [QUESTION_URL]");
fs.mkdirSync(out, { recursive: true });
const ready = JSON.parse(fs.readFileSync(readyFile, "utf8"));
assert(ready.version === "triplex-demo-ready/1" && /^tx2-dx[a-z0-9-]+$/.test(ready.prefix));
const readUrl = `http://127.0.0.1:${ready.readPort}`, writeUrl = `http://127.0.0.1:${ready.writePort}`;
const questionUrl = questionArg ?? `http://127.0.0.1:${ready.readPort + 10}`;
const db: string = ready.database;
// Overrides exist only for the Mac dry run; the server command sets none of them.
const OLD = Number(process.env["DX_XQ7_OLD"] ?? 87002), SUBJECTS = Number(process.env["DX_XQ7_SERVER_SUBJECTS"] ?? 100_000);
const HOT = Number(process.env["DX_XQ7_HOT"] ?? 1000), WINDOW_MS = Number(process.env["DX_XQ7_WINDOW_S"] ?? 120) * 1000;
const ACCOUNT = "account-003";
const log = (kind: string, data: object = {}) => {
  const line = JSON.stringify({ kind, at: new Date().toISOString(), ...data });
  console.log(line);
  fs.appendFileSync(path.join(out, "server.jsonl"), line + "\n");
};
const reader = new datomic.DatomicClient(readUrl, 600_000);
const qreader = new datomic.DatomicClient(questionUrl, 600_000);
const pad = (n: number) => String(n).padStart(8, "0");
const sid = (acct: string, i: number) => `acct/${acct}/pl:${pad(i)}`;
const mainStats = async () => (await reader.request("GET", "/v2/admin/scan-stats")) as any;
const qStats = async () => (await qreader.request("GET", "/v2/admin/scan-stats")) as any;
const s0 = await mainStats(), q0 = await qStats();
const strictSession = process.env.DX_SRV5_STRICT === "1";
// The main reader serves the sweep in the first two sweep windows, so it runs with DX_QUESTION_MAIN_REFUSES=0.
assert(s0.readIo, "the main reader must run with DX_READ_IO_COUNTERS=1");
assert(q0.questionReader?.questionReader === true, "QUESTION_URL is not a question reader");
if (strictSession) {
  for (const stats of [s0, q0])
    assert.equal(stats.pinnedShortcut?.cutLookupGuard?.installed, true, "requested pinned-read guard is missing");
}
const head = Number((await reader.basis(db)).position.v);
await qreader.basis(db, { position: head, waitMs: 2000 });
// The condition: the first unprotected string fact of subject 0 (an attribute every loader subject carries).
const sample = await reader.rows(db, { entityIds: [sid(ACCOUNT, 0)], basis: { recordedPosition: head, validAt: Date.now() } });
const fact = sample.find((r: any) => r.value_type === "string" && !/privacy|identity/.test(r.attribute));
assert(fact, "subject 0 has no string fact to filter on");
const where = [{ attribute: fact.attribute, op: "eq", value: { type: "string", value: fact.value_string } }];
const kind = { prefix: "pl:", shape: "pl:{8 digits}" };
// [DX-SRV4] The ten parts by the IDs' first significant digit (pl:000d at 100,000 subjects; SRV3's pl:0000d covered the
// first 10,000 only and was invisible on the 1,000-subject dry run).
const digits = String(SUBJECTS - 1).length;
const parts = Array.from({ length: 10 }, (_, d) => `pl:${"0".repeat(8 - digits)}${d}`);
const PLAN = process.env["DX_XQ7_PLAN"] ?? "sweep";
assert(PLAN === "sweep" || PLAN === "index", "DX_XQ7_PLAN is sweep or index");
log("question", { head, where, parts, readUrl, questionUrl });

// A pool of `width` workers over the ten parts of the account; every part pinned to one position and valid time.
const countOn = async (client: any, width: number) => {
  const validAt = Date.now(), t0 = performance.now();
  const queue = [...parts];
  let count = 0, pages = 0, examined = 0, busy = 0, cpu = 0, rows = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    for (let prefix = queue.shift(); prefix; prefix = queue.shift()) {
      let next: string | null = null;
      do {
        const r = { account: ACCOUNT, from: { ...kind, prefix }, where, result: "count", bounds: { subjects: 2000, ms: 2000 } };
        const page: any = await datomic.sweepPageWaiting(client, db, next ? { ...r, cursor: next } : { ...r, basis: { recordedPosition: head, validAt } });
        pages++; examined += page.examined; busy += page.busyRetries; cpu += page.cpuMicros; rows += page.rows; next = page.next;
        if (!next) count += page.count;
      } while (next);
    }
  }));
  // [DX-SRV4] A split that misses IDs stops the run.
  assert.equal(examined, SUBJECTS, `the count examined ${examined} subjects, the account has ${SUBJECTS}`);
  return { width, count, pages, examined, rows, busyRetries: busy, cpuSeconds: cpu / 1e6, seconds: (performance.now() - t0) / 1000 };
};

const [tag, env, tenant, database, generation] = JSON.parse(Buffer.from(db.slice(3), "base64url").toString());
assert(tag === "triplex-scope-v1", "unexpected database name");
const scope = runtimeApi.DatabaseScope.make({ env, tenant, database, generation });
const writer = new datomic.DatomicClient(writeUrl, 60_000);
const rt = ManagedRuntime.make(runtimeApi.Runtime.define({
  name: "datomic",
  storage: Layer.succeed(runtimeApi.StorageAdapter, datomic.makeDatomicStorageAdapter(writer, scope, { layout: "lean", serverRecordTime: true })),
  queries: Layer.succeed(runtimeApi.QueryExecutor, datomic.makeDatomicQueryExecutor(writer, scope)),
}).layer({ scope, capabilities: runtimeApi.Capabilities.none })) as any;
const others = ["account-001", "account-002", "account-004", "account-006", "account-007", "account-008", "account-009", "account-010"];
// The re-read set: HOT subjects of the other accounts, small enough for the main reader's 1.5 GiB object cache once warm
// (about 1.7 segments each, about 0.5 MB decoded per segment: 1,000 subjects need about 0.85 GB).
const hot = Array.from({ length: HOT }, (_, k) => sid(others[k % others.length]!, (k * 7919) % SUBJECTS));
const numeric = (x: any) => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => typeof v === "number")) as Record<string, number>;
const delta = (a: Record<string, number>, b: Record<string, number>) => Object.fromEntries(Object.keys(b).map((k) => [k, b[k]! - (a[k] ?? 0)]));
// [DX-SRV4] The read guard of the hardened cut lookup reports itself in scan-stats (pinnedShortcut.cutLookupGuard) when
// the gateway has it; each window records its change (null when absent: the guard is not on this build).
const guardOf = (stats: any) => stats?.pinnedShortcut?.cutLookupGuard ?? null;
const guardDelta = (a: any, b: any) => (a && b ? { installed: b.installed, ...delta(numeric(a), numeric(b)) } : null);
const window = async (label: string, where_: "none" | "main" | "question", width: number, job?: () => Promise<object>) => {
  const m0 = await mainStats(), qq0 = await qStats();
  let stop = false;
  const lat: number[] = [], saveLat: number[] = [];
  let reads = 0, saves = 0, saveErrors = 0, readErrors = 0;
  const readers = Array.from({ length: 256 }, async () => {
    while (!stop) {
      const id = hot[Math.floor(Math.random() * hot.length)]!;
      const t0 = performance.now();
      try { await reader.rows(db, { entityIds: [id], basis: { recordedPosition: OLD, validAt: 1.8e12 } }); reads++; lat.push(performance.now() - t0); }
      catch { readErrors++; }
    }
  });
  const saver = (async () => {
    for (let n = 0; !stop; n++) {
      const due = performance.now() + 1000 / 23;
      const s = sid("account-005", Math.floor(Math.random() * SUBJECTS));
      const t0 = performance.now();
      try {
        await rt.runPromise(Effect.flatMap(core.Triples, (t: any) => t.transact(Array.from({ length: 17 }, (_, k) => ({
          op: "assert", entityId: s, entityType: "Subject", attribute: `:xq7/probe-${k}`, value: { type: "string", value: `${label} ${n}` }, validFrom: 0 })), { actor: "xq7-server" })));
        saves++; saveLat.push(performance.now() - t0);
      } catch { saveErrors++; }
      const wait = due - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
  })();
  const t0 = performance.now();
  let sweep: object | null;
  if (job) {  // [DX-SRV4] the index plan: the question again and again for a whole window (at least once)
    const runs: any[] = [], until = performance.now() + WINDOW_MS;
    do runs.push(await job()); while (performance.now() < until);
    sweep = { runs: runs.length, seconds: runs.map((r) => r.seconds), answers: [...new Set(runs.map((r) => r.answer))], routes: [...new Set(runs.flatMap((r) => r.routes))] };
  } else sweep = where_ === "none" ? (await new Promise((r) => setTimeout(r, WINDOW_MS)), null) : await countOn(where_ === "main" ? reader : qreader, width);
  stop = true;
  await Promise.all([...readers, saver]);
  const m1 = await mainStats(), qq1 = await qStats();
  const io = delta(numeric(m0.readIo), numeric(m1.readIo));
  const per = (k: string) => (io[k] ?? 0) / Math.max(1, io["reads"] ?? 0);
  const loads = Object.keys(io).filter((k) => k.endsWith("-load")).reduce((n, k) => n + io[k]!, 0);
  const q = (xs: number[], f: number) => { const s = [...xs].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(f * s.length))]! * 10) / 10; };
  const seconds = (performance.now() - t0) / 1000;
  log("window", { label, sweepOn: where_, width, seconds, reads, readsPerSecond: reads / seconds, readP50: q(lat, 0.5), readP99: q(lat, 0.99), readErrors,
    saves, saveP50: q(saveLat, 0.5), saveP99: q(saveLat, 0.99), saveErrors,
    mainReader: { reads: io["reads"] ?? 0, ocachePerRead: per("ocache"), storageReadsPerRead: per("sql"), loadsPerRead: loads / Math.max(1, io["reads"] ?? 0), io },
    sweepPagesOnMain: ((m1.sweep?.requests ?? 0) - (m0.sweep?.requests ?? 0)), sweepPagesOnQuestionReader: ((qq1.sweep?.requests ?? 0) - (qq0.sweep?.requests ?? 0)),
    readGuard: guardDelta(guardOf(m0), guardOf(m1)), sweep });
  // [DX-SRV5] Why: a failed read or save cannot feed the next server cell. Rejected: logging and continuing.
  if (strictSession) assert(reads > 0 && saves > 0 && readErrors === 0 && saveErrors === 0, `incomplete live window: ${label}`);
};

// ---- [DX-SRV4] The index plan ----
let asker = new datomic.DatomicClient(readUrl, 900_000, undefined, { questionReaderUrl: questionUrl });
const restartQuestionReader = async () => {
  asker.close();
  execFileSync("docker", ["restart", `${ready.prefix}-gw-q`], { stdio: "ignore" });
  for (let i = 0; i < 600; i++) {
    try { if ((await fetch(`${questionUrl}/health`, { signal: AbortSignal.timeout(2000) })).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  asker = new datomic.DatomicClient(readUrl, 900_000, undefined, { questionReaderUrl: questionUrl });
  await asker.basis(db);
};
const wk = (p: string) => p.replace(/^pl:/, "wk:");
const questionSet: Record<string, (p: string) => object> = {
  count: (p) => ({ from: { ...kind, prefix: p }, result: "count" }),
  filter: (p) => ({ from: { prefix: wk(p) }, where: [{ attribute: ":person/custom-background", op: "eq", value: { type: "string", value: "pending" } }], result: "count" }),
  child: (p) => ({ from: { ...kind, prefix: p }, result: "count",
    where: [{ op: "has", related: { prefix: "i9:", link: "key" }, quantifier: { op: "gte", value: 3 }, where: [{ attribute: ":task/status", op: "ne", value: { type: "string", value: "complete" } }] }] }),
  top: (p) => ({ from: { prefix: wk(p) }, result: "top", limit: 100, order: { by: ":person/custom-pay-cents", type: "integer", direction: "desc" } }),
};
/** One question over the ten parts by `width` workers on the question reader, pinned to the head and one valid time. */
const ask = async (name: string, width: number, validAt: number) => {
  const queue = [...parts], finals: any[] = [], t0 = performance.now();
  await Promise.all(Array.from({ length: width }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const a: any = await datomic.askAll(asker, db, { account: ACCOUNT, ...questionSet[name]!(p), basis: { recordedPosition: head, validAt },
        bounds: { index: { entries: 1_000_000, ms: 1000, segments: 4096 }, sweep: { subjects: 2000, ms: 2000 } } });
      finals.push(a);
    }
  }));
  const seconds = (performance.now() - t0) / 1000;
  assert(finals.every((a) => a.position === head), `${name}: a part answered at another position`);
  if (strictSession) {
    const expected = name === "count" || name === "filter" ? "index" : "sweep";
    assert(finals.length === parts.length && finals.every((a) => a.route === expected), `${name}: unexpected route`);
  }
  let answer: string;
  if (name === "top") {
    const all = finals.flatMap((a) => (a.top?.ids ?? []).map((id: string, i: number) => [id, a.top.values[i] === null ? null : BigInt(a.top.values[i].value)] as [string, bigint | null]));
    all.sort((x, y) => (x[1] === y[1] ? (x[0] < y[0] ? -1 : 1) : x[1] === null ? 1 : y[1] === null ? -1 : x[1] > y[1] ? -1 : 1));
    answer = JSON.stringify(all.slice(0, 100).map(([id, v]) => [id, String(v)]));
  } else answer = String(finals.reduce((n, a) => n + (a.count ?? 0), 0));
  const sum = (k: string) => finals.reduce((n, a) => n + (a.examined?.[k] ?? 0), 0);
  return { question: name, width, seconds, answer, routes: [...new Set(finals.map((a) => a.route))],
    indexRefusals: [...new Set(finals.map((a) => a.indexRefusal?.code).filter(Boolean))],
    pages: finals.reduce((n, a) => n + a.pages, 0), examined: { indexEntries: sum("indexEntries"), entityReads: sum("entityReads"),
      subjectsRead: sum("subjectsRead"), segmentsLoaded: sum("segmentsLoaded") } };
};
const indexPlan = async () => {
  const names = (process.env["DX_XQ7_QUESTIONS"] ?? "count,filter,child,top").split(",");
  const widths = (process.env["DX_XQ7_WIDTHS"] ?? "1,3,6").split(",").map(Number);
  const warmRuns = Number(process.env["DX_XQ7_WARM"] ?? 2);
  assert(names.every((n) => questionSet[n]) && widths.every((w) => w >= 1 && w <= 10) && warmRuns >= 1, "DX_XQ7_QUESTIONS, DX_XQ7_WIDTHS, DX_XQ7_WARM");
  const validAt = Date.now();
  const answers = new Map<string, Set<string>>();
  for (const name of names) for (const width of widths) {
    await restartQuestionReader();
    const runs = [await ask(name, width, validAt)];
    for (let k = 0; k < warmRuns; k++) runs.push(await ask(name, width, validAt));
    for (const [i, r] of runs.entries()) {
      log("index-question", { ...r, temperature: i === 0 ? "cold" : "warm", answer: name === "top" ? r.answer.slice(0, 160) : r.answer });
      answers.set(name, (answers.get(name) ?? new Set()).add(r.answer));
    }
  }
  for (const [name, set] of answers) assert.equal(set.size, 1, `${name}: the splits and runs gave ${set.size} different answers`);
  if (answers.has("count")) assert.equal(Number([...answers.get("count")!][0]), SUBJECTS, "the count is not the account's subjects");
  log("index-alone-done", Object.fromEntries([...answers].map(([n, set]) => [n, n === "top" ? "one answer" : [...set][0]])));
  // Beside: the sweep plan's window series, each question looped for a whole window at width 3 on the question reader.
  const besideWidth = Number(process.env["DX_XQ7_BESIDE_WIDTH"] ?? 3);
  await window("warm-up", "none", 0);
  await window("control", "none", 0);
  for (const name of names) {
    const want = [...answers.get(name)!][0];
    await window(`question reader, ${name}, width ${besideWidth}`, "question", besideWidth, async () => {
      const r = await ask(name, besideWidth, validAt);
      assert.equal(r.answer, want, `${name} beside load gave another answer`);
      return r;
    });
  }
  await window("control after", "none", 0);
};
if (PLAN === "index") await indexPlan();
else {
  await window("warm-up", "none", 0);
  await window("control", "none", 0);
  await window("main reader, one part", "main", 1);
  await window("main reader, three parts", "main", 3);
  await window("control after the main reader", "none", 0);
  await window("question reader, one part", "question", 1);
  await window("question reader, three parts", "question", 3);
  await window("control again", "none", 0);
}
await rt.dispose();
writer.close(); reader.close(); qreader.close(); asker.close();
log("done");
