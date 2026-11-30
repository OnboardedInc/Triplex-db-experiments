// [DX-SRV4] A local stand-in for the provider's API, for the self-delete tests on the Mac (test.sh). Listens on
// 127.0.0.1 at a free port (written to PORT_FILE); answers GET and DELETE /servers/<id> by the mode in DIR/mode, read at
// every request: 204, 404, 500, or auth (401 unless the bearer key equals KEY, then 204 for DELETE and 200 for GET).
// Each request is appended to DIR/requests.jsonl as {method, path, key: right|wrong|none}; the key itself is never kept.
//   node stand-in.mjs PORT_FILE DIR KEY
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [portFile, dir, key] = process.argv.slice(2);
const server = http.createServer((req, res) => {
  const auth = req.headers.authorization ?? "";
  const keyState = auth === `Bearer ${key}` ? "right" : auth ? "wrong" : "none";
  fs.appendFileSync(path.join(dir, "requests.jsonl"), JSON.stringify({ method: req.method, path: req.url, key: keyState }) + "\n");
  const mode = fs.readFileSync(path.join(dir, "mode"), "utf8").trim();
  const ok = req.method === "GET" ? 200 : 204;
  const status = mode === "auth" ? (keyState === "right" ? ok : 401) : mode === "204" ? ok : Number(mode);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(status === 204 ? undefined : JSON.stringify({ status }));
});
server.listen(0, "127.0.0.1", () => fs.writeFileSync(portFile, String(server.address().port)));
