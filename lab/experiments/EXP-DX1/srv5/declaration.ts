// [DX-SRV5] Why: one present marker and one absent attribute force the staged history check to finish its walk.
// Rejected: declaring a common populated field alone, which can stop on the first hit.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { productSaver } from "../s2/product.ts";
import { task } from "../scale1/decision/plan.ts";

const [url, scope, out, attempt, before] = process.argv.slice(2) as [string, string, string, string, string];
const token = process.env.SRV5_STAGING_TOKEN;
assert(url && scope && out && attempt && token && Number(before) > 0);
const saver = await productSaver([url], scope, { orderedSaves: true, writeClass: "live" });
try {
  const { client, db } = saver.stores[0]!;
  const head = async () => Number((await client.basis(db)).position.v);
  assert(!(await client.erasureFrontier(db)).protected);
  const owner = task(1, 100);
  const attribute = ":srv5/occupied";
  const { ack } = await saver.save(0, owner, [{ e: owner, a: attribute, v: { type: "string", value: attempt } }], [],
    "srv5/declaration/" + attempt);
  const position = Number(ack.position.v);
  assert(position > Number(before) && await head() === position);
  const witness = async () => {
    const rows = await client.rows(db, { entityIds: [owner], basis: { recordedPosition: position, validAt: 1 } });
    assert(rows.some((r: any) => r.attribute === attribute && r.value_string === attempt), "planted value differs");
  };
  await witness();
  const started = performance.now();
  const reply = await new Promise<{ status: number; code: string }>((resolve, reject) => {
    const req = http.request(new URL("/erase1/server-protection", url), {
      method: "POST", headers: { "content-type": "application/json", "x-erase1-token": token },
      signal: AbortSignal.timeout(120 * 60_000),
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("error", reject);
      res.on("end", () => {
        try { resolve({ status: res.statusCode!, code: JSON.parse(body).code }); }
        catch (error) { reject(error); }
      });
    });
    req.on("error", reject);
    req.end(JSON.stringify({ scope, position }));
  });
  const elapsedMs = performance.now() - started;
  assert.deepEqual(reply, { status: 409, code: "ProtectedAttributeHoldsValues" });
  assert.equal(await head(), position);
  assert(!(await client.erasureFrontier(db)).protected);
  await witness();
  writeFileSync(join(out, "declaration.json"), JSON.stringify({ attempt, position, reply, elapsedMs }, null, 2) + "\n", { flag: "wx" });
  console.log("SRV5 DECLARATION HTTP 409 ProtectedAttributeHoldsValues");
} finally {
  await saver.close();
}
