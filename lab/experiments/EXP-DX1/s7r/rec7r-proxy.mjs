// [DX-S7R] A recording HTTP proxy between the SDK's live files and one gateway (the form of the sixth review's
// rec-proxy.mjs): each request and reply becomes one JSON line (method, path, request body up to 8 MiB, status, reply
// length and SHA-256, reply body up to 4 KiB). With TURN_ON=1, every database a test creates (POST /v1/db/create
// answered 200) gets the account-ID setting turned on (POST /v1/db/<db>/settings {"accountIds": true}) before the
// create's reply reaches the test; that call is logged as its own line with "turnOn": true. The tests themselves send
// what they send (no account), so they run as clients without claimAccount on databases under the setting.
// usage: node rec7r-proxy.mjs TARGET_URL LISTEN_PORT OUT.jsonl
import http from "node:http";
import { createHash } from "node:crypto";
import fs from "node:fs";
const [target, port, out] = process.argv.slice(2);
const t = new URL(target);
const turnOn = process.env.TURN_ON === "1";
const log = fs.createWriteStream(out, { flags: "a" });
let n = 0;
const send = (method, path, headers, body) =>
  new Promise((resolve, reject) => {
    const up = http.request({ host: t.hostname, port: t.port, method, path, headers: { ...headers, host: t.host } }, (r) => {
      const rc = [];
      r.on("data", (c) => rc.push(c));
      r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(rc) }));
    });
    up.on("error", reject);
    up.end(body);
  });
const record = (i, method, path, body, r, extra = {}) =>
  log.write(JSON.stringify({ i, method, path, reqLen: body.length,
    req: body.length <= 8388608 ? body.toString("utf8") : null, reqSha: createHash("sha256").update(body).digest("hex"),
    status: r.status, resLen: r.body.length, resSha: createHash("sha256").update(r.body).digest("hex"),
    res: r.body.subarray(0, 4096).toString("utf8"), ...extra }) + "\n");
http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const body = Buffer.concat(chunks), i = n++;
    try {
      const r = await send(req.method, req.url, req.headers, body);
      record(i, req.method, req.url, body, r);
      if (turnOn && req.method === "POST" && req.url === "/v1/db/create" && r.status === 200) {
        const db = JSON.parse(r.body.toString("utf8")).db;
        const sb = Buffer.from(JSON.stringify({ accountIds: true }));
        const s = await send("POST", `/v1/db/${db}/settings`, { "content-type": "application/json", "content-length": String(sb.length) }, sb);
        record(i, "POST", `/v1/db/${db}/settings`, sb, s, { turnOn: true });
      }
      res.writeHead(r.status, r.headers);
      res.end(r.body);
    } catch (e) {
      res.writeHead(502);
      res.end(String(e));
    }
  });
}).listen(Number(port), "127.0.0.1");
