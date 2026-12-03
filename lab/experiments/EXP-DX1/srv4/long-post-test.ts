// [DX-SRV4] Mac test of xq1/long-post.ts (about 5.5 minutes, no Docker): a local server holds its answer headers for
// DELAY seconds (default 310, past undici's 300 s headersTimeout). fetch with a 400 s signal must fail with
// HeadersTimeoutError at about 300 s (SRV3 b4 try 3, reproduced); postJson with a 400 s deadline must get the answer;
// the ticker must print progress meanwhile; and postJson must still end a request at its own deadline.
//   node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/long-post-test.ts [DELAY]
import assert from "node:assert/strict";
import http from "node:http";
import { postJson, ticker } from "../xq1/long-post.ts";

const delay = Number(process.argv[2] ?? 310) * 1000;
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => setTimeout(() => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ echo: JSON.parse(body), added: 17934000, marker: req.headers["x-test-marker"] }));
  }, req.url === "/quick-deadline" ? 60_000 : delay).unref());
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
let ticks = 0;
const stop = ticker("[long-post-test] waiting", 60_000, async () => `tick ${++ticks}`);
const t0 = Date.now();
const viaFetch = fetch(`${base}/backfill`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(400_000) })
  .then(() => ({ ok: true, s: (Date.now() - t0) / 1000 }), (e) => ({ ok: false, s: (Date.now() - t0) / 1000, cause: String(e?.cause?.name ?? e?.name) }));
const viaHttp = postJson(new URL(`${base}/backfill`), { batchDatoms: 4000 }, 400_000, { "x-test-marker": "staged" })
  .then((r) => ({ ...r, s: (Date.now() - t0) / 1000 }));
const ownDeadline = postJson(new URL(`${base}/quick-deadline`), {}, 2_000).then(() => "answered", (e) => String(e.message));
const [f, h, d] = await Promise.all([viaFetch, viaHttp, ownDeadline]);
stop();
server.close();
console.log(JSON.stringify({ delaySeconds: delay / 1000, fetch: f, postJson: { status: h.status, seconds: h.s, body: h.body }, ticks, ownDeadline: d }));
if (delay > 300_000) assert(!f.ok && f.cause === "HeadersTimeoutError" && f.s >= 295 && f.s < 320, "fetch should fail at 300 s with HeadersTimeoutError");
assert.equal(h.status, 200); assert.equal(h.body.added, 17934000); assert.deepEqual(h.body.echo, { batchDatoms: 4000 });
assert.equal(h.body.marker, "staged");
assert(ticks >= Math.floor(delay / 60_000) - 1, "the ticker printed progress");
assert.match(d, /no answer within 2000 ms/);
console.log("long-post test: PASS");
