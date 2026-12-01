// [DX-S5 sixth review] The two checks the builder changed after they failed (save-line page 15.7), on the PostgreSQL
// stack (s5/stack8-run.sh): the settings call (s6/transition4.ts) and the SDK stack's classifier of unknown outcomes
// (s6/sdk-stack.ts). Reviewer's driver; it changes no gateway or SDK code.
//   G1, G2  head with TX2_ACCOUNT_CLAIMS=1      G3  head (the card, no claims)      GB  23b7df344 (an older build)
// Part S, the settings call. Each call's time is logged, and a call still waiting after 2 s makes the stack script
// take a thread dump of the gateway serving it (SIGQUIT), so where it waits is read, not guessed.
//   S1 first contact: G1 has never opened the database;   S2 both permitted gateways at once beside six old-build
//   workers;   S3 two callers, the transactor paused, the first caller's gateway killed with the call in flight, then
//   restarted, then the first caller retries (the same t for everyone, one setting datom);   S4 the transactor killed
//   0, 25 or 80 ms into the call, then the call again about 20 s after the restart (transition4's case B).
// Part U, unknown outcomes forced five ways through the SDK (openProduct, the options of s6/transition4.ts, an 8 s
// resolution deadline): U1 transactor paused through the deadline, then resumed (stored); U2 paused, then killed (not
// stored); U3 the gateway killed 0 and 300 ms after the save was sent; U4 the reply lost; U5 the request lost; U6 the
// transactor paused 6 s (sdk-stack's fault). Each answer is classified by sdk-stack's classifier as changed (15.7) and
// as before, and checked against the store (the command's claim after the stack is quiet).
//   node q3.mjs <G1> <G2> <G3> <GB> <work dir>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { core, datomic, Effect, openProduct, type ProductStore } from "../s2/product.ts";

const [g1, g2, g3, gb, work] = process.argv.slice(2);
assert(g1 && g2 && g3 && gb && work, "usage: q3 <G1> <G2> <G3> <GB> <work>");
const log = (tag: string, m: unknown) => { const l = `DX-S5R6_Q3_${tag} ${JSON.stringify(m)}`; console.log(l); appendFileSync(`${work}/driver.log`, l + "\n"); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pid = (file: string) => Number(readFileSync(`${work}/${file}`, "utf8").trim());
const signal = (file: string, sig: NodeJS.Signals) => { try { process.kill(pid(file), sig); return true; } catch { return false; } };
const pidFile: Record<string, string> = { [g1]: "gw-18081.pid", [g2]: "gw-18082.pid", [g3]: "gw-18083.pid", [gb]: "gw-18085.pid" };
const options = { resolutionTimeoutMs: 8_000, orderedSaves: true, saveSizeRule: true, severalOwners: true, creationSaves: true };
const fact = (entityId: string, attribute: string, value: string) => ({ op: "assert", entityId, attribute, value: { type: "string", value }, entityType: "subject", validFrom: 0 });
const scopes: string[] = [];
const verdicts: Record<string, boolean> = {};

async function healthy(url: string, ms: number) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) }); if (r.ok) return true; } catch { /* not yet */ }
    await sleep(250);
  }
  return false;
}
async function transact(store: ProductStore, ops: any[], commandId: string) {
  const exit = await store.exit(Effect.flatMap(core.Triples, (s: any) => s.transact(ops, { commandId })));
  return exit;
}
async function claimed(url: string, db: string, commandId: string) {
  const client = new datomic.DatomicClient(url, 60_000);
  try { const r = (await client.request("POST", `/v1/db/${db}/claim`, { commandId })) as { txId: string | null }; return r.txId ? "stored" : "not stored"; }
  catch (e: any) { return `lookup failed ${e?.code ?? String(e).slice(0, 80)}`; }
  finally { client.close(); }
}

// ---------------------------------------------------------------- part S
async function settings(url: string, db: string, label: string) {
  const client = new datomic.DatomicClient(url, 120_000);
  const start = performance.now();
  let dumped = 0;
  const dump = setInterval(() => { if (dumped < 3 && signal(pidFile[url]!, "SIGQUIT")) { dumped++; log("DUMP", { label, gateway: pidFile[url], afterMs: Math.round(performance.now() - start) }); } }, 2000);
  try {
    const body = (await client.request("POST", `/v1/db/${db}/settings`, { accountIds: true })) as any;
    return { ok: true, t: body?.t, ms: Math.round(performance.now() - start), dumps: dumped };
  } catch (e: any) {
    return { ok: false, error: `${e?.status ?? ""} ${e?.code ?? String(e).slice(0, 120)}`, ms: Math.round(performance.now() - start), dumps: dumped };
  } finally { clearInterval(dump); client.close(); }
}
async function seededScope(url: string, label: string) {
  const store = await openProduct(url, `q3-${label}-${randomUUID().slice(0, 8)}`, options);
  await transact(store, [fact("acct/q3/subject/seed", ":t/x", "seed")], `seed-${randomUUID()}`);
  scopes.push(store.db);
  return store;
}

// S1
{
  const old = await seededScope(gb, "s1");
  const a = await settings(g1, old.db, "S1");
  log("CASE", { case: "S1: first contact (G1 never opened this database)", answer: a });
  verdicts.S1 = a.ok;
  await old.close();
}
// S2
{
  const old = await seededScope(gb, "s2");
  let stop = false; let n = 0;
  const workers = Array.from({ length: 6 }, (_, w) => (async () => { let i = 0; while (!stop) { await transact(old, [fact(`acct/q3/subject/w${w}-${i}`, ":t/x", String(i++))], `old-${w}-${i}-${randomUUID().slice(0, 6)}`); n++; } })());
  await sleep(1500);
  const [a1, a2] = await Promise.all([settings(g1, old.db, "S2-G1"), settings(g2, old.db, "S2-G2")]);
  await sleep(1500); stop = true; await Promise.all(workers);
  log("CASE", { case: "S2: both permitted gateways at once beside six old-build workers", answers: [a1, a2], oldSaves: n });
  verdicts.S2 = a1.ok && a2.ok && a1.t === a2.t;
  await old.close();
}
// S3
for (const round of [1, 2]) {
  const old = await seededScope(gb, `s3r${round}`);
  signal("tx.pid", "SIGSTOP");
  const x = settings(g1, old.db, `S3-${round}-X`);
  const y = settings(g2, old.db, `S3-${round}-Y`);
  await sleep(1500);
  const killed = signal(pidFile[g1]!, "SIGKILL");
  const xFirst = await x;
  await sleep(1000);
  signal("tx.pid", "SIGCONT");
  const back = await healthy(g1, 240_000);
  const xRetry = await settings(g1, old.db, `S3-${round}-X-retry`);
  const yAnswer = await y;
  const yAgain = await settings(g2, old.db, `S3-${round}-Y-again`);
  const oldAfter = await transact(old, [fact("acct/q3/subject/after", ":t/x", "a")], `old-after-${randomUUID().slice(0, 8)}`);
  log("CASE", { case: "S3: two callers; the transactor paused; X's gateway killed with X's call in flight; restarted; X retries", round,
    killed, xFirst, g1BackHealthy: back, xRetry, y: yAnswer, yAgain, oldBuildAfter: oldAfter._tag === "Success" ? "stored" : "refused" });
  verdicts[`S3-${round}`] = xRetry.ok && yAgain.ok && xRetry.t === yAgain.t && (!yAnswer.ok || yAnswer.t === xRetry.t) && oldAfter._tag !== "Success";
  await old.close();
}
// S4
for (const delay of [0, 25, 80]) {
  const old = await seededScope(gb, `s4d${delay}`);
  const first = settings(g1, old.db, `S4-${delay}-first`);
  await sleep(delay);
  signal("tx.pid", "SIGKILL");
  const a = await first;
  await sleep(3000);
  await healthy(g1, 240_000);
  await sleep(17_000);
  const again = await settings(g1, old.db, `S4-${delay}-again`);
  log("CASE", { case: "S4: the transactor killed during the settings call; the call again about 20 s after the restart", delayMs: delay, first: a, again });
  verdicts[`S4-${delay}`] = again.ok;
  await old.close();
}

// ---------------------------------------------------------------- part U
const classifyNow = (cause: unknown) => { // s6/sdk-stack.ts classify at 74bd9f562 (copied)
  const text = JSON.stringify(cause) ?? String(cause);
  if (/TransactionOutcomeUnknown|Transaction outcome is unknown; resolve operation/.test(text)) return "TransactionOutcomeUnknown";
  if (/"notApplied":true/.test(text)) return "OperationNotApplied";
  if (/ConstraintViolationError/.test(text)) return "ConstraintViolation";
  if (/TransactionConflictError/.test(text)) return "TransactionConflict";
  if (/serialization-conflict/.test(text)) return "SerializationConflict";
  const code = text.match(/"code":"([A-Za-z]+)"/)?.[1];
  return code ? `WriteError:${code}` : `WriteError:${text.slice(0, 160)}`;
};
const classifyBefore = (cause: unknown) => { // the same before 74bd9f562
  const text = JSON.stringify(cause) ?? String(cause);
  if (/TransactionOutcomeUnknown/.test(text)) return "TransactionOutcomeUnknown";
  if (/"notApplied":true/.test(text)) return "OperationNotApplied";
  if (/ConstraintViolationError/.test(text)) return "ConstraintViolation";
  if (/TransactionConflictError/.test(text)) return "TransactionConflict";
  if (/serialization-conflict/.test(text)) return "SerializationConflict";
  const code = text.match(/"code":"([A-Za-z]+)"/)?.[1];
  return code ? `WriteError:${code}` : `WriteError:${text.slice(0, 160)}`;
};
// A proxy in front of G3 that can lose the next transact request or its reply.
const lose = { request: false, reply: false };
const proxied = await new Promise<string>((resolve) => {
  const t = new URL(g3);
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const write = req.method === "POST" && /\/transact$/.test(req.url ?? "");
      if (write && lose.request) { lose.request = false; req.socket.destroy(); return; }
      const out = http.request({ host: t.hostname, port: t.port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
        const back: Buffer[] = [];
        answer.on("data", (c) => back.push(c));
        answer.on("end", () => {
          if (write && lose.reply) { lose.reply = false; req.socket.destroy(); return; }
          res.writeHead(answer.statusCode ?? 502, answer.headers); res.end(Buffer.concat(back));
        });
        answer.on("error", () => req.socket.destroy());
      });
      out.on("error", () => req.socket.destroy());
      out.end(Buffer.concat(chunks));
    });
  });
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as any).port}`));
});
const store = await openProduct(proxied, `q3-u-${randomUUID().slice(0, 8)}`, options);
scopes.push(store.db);
await transact(store, [fact("acct/q3/subject/useed", ":t/x", "seed")], `useed-${randomUUID()}`);
const cases: Array<{ name: string; during: (sent: Promise<any>) => Promise<void>; before?: () => void }> = [
  { name: "U1 transactor paused through the deadline, then resumed", before: () => { signal("tx.pid", "SIGSTOP"); },
    during: async (sent) => { await sent; signal("tx.pid", "SIGCONT"); } },
  { name: "U1b the same again", before: () => { signal("tx.pid", "SIGSTOP"); },
    during: async (sent) => { await sent; signal("tx.pid", "SIGCONT"); } },
  { name: "U2 transactor paused through the deadline, then killed", before: () => { signal("tx.pid", "SIGSTOP"); },
    during: async (sent) => { await sent; signal("tx.pid", "SIGKILL"); await sleep(1000); } },
  { name: "U2b the same again", before: () => { signal("tx.pid", "SIGSTOP"); },
    during: async (sent) => { await sent; signal("tx.pid", "SIGKILL"); await sleep(1000); } },
  { name: "U3 the gateway killed as the save is sent", during: async () => { signal(pidFile[g3]!, "SIGKILL"); } },
  { name: "U3b the gateway killed 300 ms after the save is sent", during: async () => { await sleep(300); signal(pidFile[g3]!, "SIGKILL"); } },
  { name: "U4 the reply lost", before: () => { lose.reply = true; }, during: async () => {} },
  { name: "U5 the request lost", before: () => { lose.request = true; }, during: async () => {} },
  { name: "U6 the transactor paused 6 s", before: () => { signal("tx.pid", "SIGSTOP"); }, during: async () => { await sleep(6000); signal("tx.pid", "SIGCONT"); } },
];
const results: any[] = [];
for (const c of cases) {
  await healthy(g3, 240_000);
  const command = `u-${randomUUID().slice(0, 12)}`;
  c.before?.();
  const start = performance.now();
  const sent = transact(store, [fact(`acct/q3/subject/${command}`, ":t/x", "v")], command);
  await c.during(c.name.startsWith("U1") || c.name.startsWith("U2") ? sent : Promise.resolve());
  const exit = await sent;
  const ms = Math.round(performance.now() - start);
  signal("tx.pid", "SIGCONT");
  await healthy(g3, 240_000); await sleep(3000);
  const truth = await claimed(g3, store.db, command);
  const answered = exit._tag === "Success" ? "ok" : classifyNow(exit.cause) === "TransactionOutcomeUnknown" ? "unknown" : "failed";
  const text = exit._tag === "Success" ? "" : (JSON.stringify(exit.cause) ?? String(exit.cause));
  const r = { case: c.name, ms, sdk: exit._tag, classifiedNow: exit._tag === "Success" ? "-" : classifyNow(exit.cause),
    classifiedBefore: exit._tag === "Success" ? "-" : classifyBefore(exit.cause), answered, truth,
    reasonField: /"reason":"outcome-unknown"/.test(text), causeExcerpt: text.slice(0, 400),
    right: answered === "unknown" ? truth === "stored" || truth === "not stored" : answered === "ok" ? truth === "stored" : truth === "not stored" };
  results.push(r); log("CASE", r);
}
verdicts.U = results.every((r) => r.right);
writeFileSync(`${work}/scopes`, scopes.join("\n") + "\n");
log("DONE", verdicts);
await store.close();
process.exit(Object.values(verdicts).every(Boolean) ? 0 : 1);
