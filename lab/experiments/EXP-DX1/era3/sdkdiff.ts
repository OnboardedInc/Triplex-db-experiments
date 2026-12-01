// [DX-ERA3 ninth review, part A question 2] The client's requests, request for request: one fixed workload through the
// Triplex runtime and the SDK's own client, run with an SDK source given on the command line, against one gateway,
// every request recorded by a proxy in front of it. Two SDK sources against the same gateway must send the same
// requests (method, path, body) once the values that are random per run are masked.
//   tsx sdkdiff.ts SDK_SRC_DIR GATEWAY_URL OUT.jsonl RUN_TAG
// The workload, on four databases (protected unsealed, protected sealed, protected with `sealed` left out, unprotected):
//   declarations; A saves two subjects and reads them (entity, Reach twice); X reads a1 and saves it after A changed it
//   (a conflict, then a replay); U's save loses its answer (the proxy cuts the connection after the gateway answered)
//   and another is answered 503 OutcomeUnknown by the proxy without reaching the gateway (lookup, fence, replay); a
//   derived write under the frontier's sequence; a removal of a1's protected value; reads after it; S (read before the
//   removal) and F (never read) save a1's protected value after it, twice each; a derived write under the old sequence;
//   the declaration sent again with `sealed` left out. Every step's outcome is recorded too.
import { writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { pathToFileURL } from "node:url";
import { Effect, ManagedRuntime } from "effect";
import { Triples, EntityId, string } from "../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope } from "../../../../packages/core/dist/runtime/index.js";

const [sdkDir, G, outFile, tag] = process.argv.slice(2) as [string, string, string, string];
const sdk = await import(pathToFileURL(`${sdkDir}/index.ts`).href);
const { makeDatomicRuntime, DatomicClient, withDatomicErasureSequence } = sdk;

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ulid = /\b[0-9A-HJKMNP-TV-Z]{26}\b/g;
const iso = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g;
let dbNames: [string, string][] = [];
const maskText = (s: string) => {
  let t = s.split(tag).join("<tag>");
  for (const [name, label] of dbNames) t = t.split(name).join(label);
  return t.replace(uuid, "<uuid>").replace(ulid, "<ulid>").replace(iso, "<iso>");
};
const timeKey = /(micros|Micros|Ms|millis|timeline|elapsed|recordedAt|instant|clock)$/;
const mask = (v: unknown, key = ""): unknown => {
  if (typeof v === "string") return maskText(v);
  if (typeof v === "number") {
    if (timeKey.test(key)) return "<time>";
    if (v > 1.6e12 && v < 2.1e12) return "<ms>";
    if (v > 1.6e15 && v < 2.1e15) return "<us>";
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => mask(x, key));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [maskText(k), timeKey.test(k) ? "<time>" : mask(x, k)]));
  return v;
};
const parse = (b: Buffer) => {
  if (!b.length) return undefined;
  try { return JSON.parse(b.toString("utf8")); } catch { return { raw: maskText(b.toString("latin1").slice(0, 400)), bytes: b.length }; }
};

// the proxy: every request and answer, and the two injected faults
type Fault = "cut" | "answer503" | null;
let fault: Fault = null;
const lines: Record<string, unknown>[] = [];
const proxy = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const isTransact = req.method === "POST" && /\/transact$/.test((req.url ?? "").split("?")[0]!);
    const injected = isTransact ? fault : null;
    if (injected) fault = null;
    const line: Record<string, unknown> = {
      n: lines.length, method: req.method, path: maskText(req.url ?? ""), body: mask(parse(body)),
      contentType: req.headers["content-type"] ?? null, contentEncoding: req.headers["content-encoding"] ?? null,
      sentHeaders: Object.keys(req.headers).filter((h) => h.startsWith("x-")).sort().map((h) => [h, maskText(String(req.headers[h]))]),
      injected,
    };
    lines.push(line);
    if (injected === "answer503") {
      const answer = JSON.stringify({ code: "OutcomeUnknown", message: "injected by the review's proxy", cause: "injected" });
      line["status"] = 503;
      res.writeHead(503, { "content-type": "application/json; charset=utf-8", "content-length": String(Buffer.byteLength(answer)) });
      res.end(answer);
      return;
    }
    const target = new URL(req.url ?? "/", G);
    const up = httpRequest(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => {
      const back: Buffer[] = [];
      r.on("data", (c: Buffer) => back.push(c));
      r.on("end", () => {
        const answer = Buffer.concat(back);
        line["status"] = r.statusCode;
        const enc = r.headers["content-encoding"];
        line["answer"] = enc ? { encoded: enc, bytes: answer.length } : mask(parse(answer));
        line["erasureSeq"] = r.headers["x-triplex-erasure-seq"] ?? null;
        line["removalStamp"] = r.headers["x-triplex-removal-stamp"] ?? null;
        if (injected === "cut") { req.socket.destroy(); return; }
        const headers = { ...r.headers };
        delete headers["transfer-encoding"];
        res.writeHead(r.statusCode ?? 502, { ...headers, "content-length": String(answer.length) });
        res.end(answer);
      });
    });
    up.on("error", (e) => { line["status"] = 502; res.writeHead(502); res.end(String(e)); });
    up.end(body);
  });
});
await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", () => done()));
const address = proxy.address();
const P = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

const steps: Record<string, unknown>[] = [];
const outcome = (error: any) => ({ tag: error?._tag, code: error?.cause?.code ?? error?.code, status: error?.cause?.status ?? error?.status });
const step = async (label: string, work: () => Promise<unknown>) => {
  const mark = lines.length;
  try {
    // a step that has not ended in 90 s is recorded as such (the SDK's own deadlines are 35 s a try)
    const value = await Promise.race([work(), new Promise((_, no) => setTimeout(() => no({ _tag: "Era3StepTimeout" }), 90_000))]);
    steps.push({ label, ok: true, value: mask(value), requests: lines.length - mark });
  } catch (error) {
    steps.push({ label, ok: false, error: outcome(error), requests: lines.length - mark });
  }
};
const text = (x: unknown) =>
  JSON.stringify(x, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : typeof v === "bigint" ? String(v) : v));

type App = { run: <A, E>(e: Effect.Effect<A, E, Triples>) => Promise<A> };
const app = (scope: string): App => {
  const definition = makeDatomicRuntime({ url: P, layout: "lean" });
  const runtime = ManagedRuntime.make(definition.layer({ scope, capabilities: Capabilities.none }) as never);
  return { run: (e) => (runtime as any).runPromise(e) };
};
const a1 = EntityId.make("acct/a/one"), b1 = EntityId.make("acct/b/one"), c1 = EntityId.make("acct/c/one");
const save = (rows: [EntityId, string, string][]) =>
  Effect.flatMap(Effect.service(Triples), (t: any) =>
    t.transact(rows.map(([entityId, attribute, value]) => ({ op: "assert", entityId, attribute, value: string(value) }))));
const entityText = (e: EntityId) => Effect.map(Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(e)), text);
const reachText = (e: EntityId) => Effect.map(Effect.flatMap(Effect.service(Triples), (t: any) => t.reach(e)), text);

const admin = new DatomicClient(P);
for (const kind of ["unsealed", "sealed", "default", "none"] as const) {
  const scope = DatabaseScope.test(`era3-sdkdiff-${tag}-${kind}`);
  let db = "";
  await step(`${kind}: create`, async () => { const created = await admin.create(scope, "lean", true); db = created.db; return created; });
  dbNames.push([db, `<db:${kind}>`]);
  if (kind === "unsealed") await step(`${kind}: declare false`, () => admin.declareProtection(db, [":person/secret"], false));
  if (kind === "sealed") await step(`${kind}: declare true`, () => admin.declareProtection(db, [":person/secret"], true));
  if (kind === "default") await step(`${kind}: declare, sealed left out`, () => admin.declareProtection(db, [":person/secret"]));
  const A = app(scope), X = app(scope), S = app(scope), F = app(scope), U = app(scope);
  await step(`${kind}: A saves a1 and b1`, () => A.run(save([[a1, ":person/secret", `SECRET-${kind}-a1`], [a1, ":person/name", "Ann"], [b1, ":person/secret", `SECRET-${kind}-b1`]])));
  await step(`${kind}: A reads a1 (entity)`, () => A.run(entityText(a1)));
  await step(`${kind}: A reads a1 (Reach)`, () => A.run(reachText(a1)));
  await step(`${kind}: A reads a1 (Reach again)`, () => A.run(reachText(a1)));
  await step(`${kind}: A reads b1 (entity)`, () => A.run(entityText(b1)));
  await step(`${kind}: X reads a1`, () => X.run(entityText(a1)));
  await step(`${kind}: S reads a1`, () => S.run(entityText(a1)));
  await step(`${kind}: A changes a1's name`, () => A.run(save([[a1, ":person/name", "Ann2"]])));
  await step(`${kind}: X changes a1's name on its old read`, () => X.run(save([[a1, ":person/name", "Ann3"]])));
  fault = "cut";
  await step(`${kind}: U's save whose answer is lost`, () => U.run(save([[a1, ":person/name", "Ann4"]])));
  fault = "answer503";
  await step(`${kind}: U's save answered 503 by the proxy`, () => U.run(save([[b1, ":person/name", "Bob"]])));
  fault = null;
  let seq = 0;
  await step(`${kind}: frontier`, async () => { const f = await admin.erasureFrontier(db); seq = f.seq; return f; });
  await step(`${kind}: a derived write under the frontier's sequence`, () =>
    withDatomicErasureSequence(seq, () => A.run(save([[c1, ":person/secret", `SECRET-${kind}-c1`]]))));
  await step(`${kind}: the removal of a1's protected value`, () =>
    admin.erase(db, `era3-rm-${tag}-${kind}`, [{ entityId: "acct/a/one", attribute: ":person/secret" }]));
  await step(`${kind}: A reads a1 after (entity)`, () => A.run(entityText(a1)));
  await step(`${kind}: A reads a1 after (Reach)`, () => A.run(reachText(a1)));
  await step(`${kind}: S saves a1's protected value`, () => S.run(save([[a1, ":person/secret", `SECRET-${kind}-s2`]])));
  await step(`${kind}: S saves it again`, () => S.run(save([[a1, ":person/secret", `SECRET-${kind}-s2`]])));
  await step(`${kind}: F saves a1's protected value`, () => F.run(save([[a1, ":person/secret", `SECRET-${kind}-f`]])));
  await step(`${kind}: F saves it again`, () => F.run(save([[a1, ":person/secret", `SECRET-${kind}-f`]])));
  await step(`${kind}: X saves a1's name`, () => X.run(save([[a1, ":person/name", "Ann5"]])));
  await step(`${kind}: a derived write under the old sequence`, () =>
    withDatomicErasureSequence(seq, () => A.run(save([[c1, ":person/secret", `SECRET-${kind}-c2`]]))));
  if (kind !== "none") await step(`${kind}: the declaration again, sealed left out`, () => admin.declareProtection(db, [":person/secret"]));
  await step(`${kind}: the end (entity a1, b1)`, async () => [await A.run(entityText(a1)), await A.run(entityText(b1))]);
}
writeFileSync(outFile, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
writeFileSync(outFile.replace(/\.jsonl$/, ".steps.json"), JSON.stringify(steps, null, 1));
console.log("ERA3_SDKDIFF", JSON.stringify({ sdk: sdkDir.split("/").slice(-2).join("/"), requests: lines.length, steps: steps.length,
  failedSteps: steps.filter((s) => !s.ok).map((s) => `${s["label"]}: ${JSON.stringify(s["error"])}`) }));
process.exit(0);
