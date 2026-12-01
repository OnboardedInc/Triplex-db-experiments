// [DX-SRV4] The protection block's server launcher (bare metal only): one scale stack on a stopped copy of the 1 billion
// seal whose gateways run the trusted staging route (`erase1/erase1.clj`, started by stack/up.sh's staged-copy path:
// the PostgreSQL removal authority and key store in the stack's own PostgreSQL, a fresh wrapping key, a random token),
// then srv4/protect/run.ts against it, then the stack removed. The copy is made by `session.sh k1|k2` (make_copy) and
// removed after; the original and the archive in object storage are never written.
//   node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/stack.ts --commit COMMIT \
//     --pgdata COPY --aged-bundle HANDOFF --aged-bundle-sha256 SHA --writer per-person-ordered|grouped --out NEW_DIR \
//     [--removal on|off] [run.ts's --rates --seconds --seats --read-seconds]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { scaleHost, startScaleStack } from "../../scale1/bench.ts";
import { launchProfile } from "../../jvm1/launch.mjs";
import { stackOptions } from "../../v01/profile.ts";
import { cleanSource, verifyBuild } from "../../v01/source.ts";

const { values } = parseArgs({ options: {
  commit: { type: "string" }, pgdata: { type: "string" }, "aged-bundle": { type: "string" }, "aged-bundle-sha256": { type: "string" },
  writer: { type: "string" }, out: { type: "string" }, removal: { type: "string", default: "off" },
  fields: { type: "string", default: ":form/government-id,:form/date-of-birth" },
  rates: { type: "string", default: "50,235,394,620" }, seconds: { type: "string", default: "300" },
  seats: { type: "string", default: "256" }, "read-seconds": { type: "string", default: "60" },
} });
const writer = values.writer as "per-person-ordered" | "grouped";
assert(values.commit && values.pgdata && values["aged-bundle"] && values.out && (writer === "per-person-ordered" || writer === "grouped"));
const out = path.resolve(values.out);
assert(!fs.existsSync(out), "Use a new --out directory");
scaleHost.physical();
const source = cleanSource(values.commit);
verifyBuild(source, process.env.DX_V01_BUILD_RECEIPT);
const bytes = fs.readFileSync(values["aged-bundle"]);
assert.equal(createHash("sha256").update(bytes).digest("hex"), values["aged-bundle-sha256"], "AGE1 handoff digest differs");
const bundle = JSON.parse(bytes.toString());
const scope: string = bundle.scope;
assert.equal("s2-" + Buffer.from(scope).toString("base64url"), bundle.database, "the handoff's scope and database disagree");
const pgData = fs.realpathSync(values.pgdata);
assert(fs.readFileSync(path.join(pgData, "PG_VERSION"), "utf8").trim() === "17" && !fs.existsSync(path.join(pgData, "postmaster.pid")));
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
const attempt = randomUUID(), slot = "tx2-dxscale1-removal-" + attempt.slice(0, 12), token = randomBytes(32).toString("hex");
const stackDir = path.join(out, "stack");
fs.mkdirSync(stackDir);
// The card's tuned reader (three cores, 3 GiB cache) and both pinned-read options, as xq1/server.ts runs it.
const policy = launchProfile("server", { readTuned: true, readCacheMiB: 3072 });
fs.writeFileSync(path.join(out, "input.json"), JSON.stringify({ source, writer, slot, attempt, database: bundle.database,
  head: bundle.logicalHead, fields: values.fields, pgData, startedAt: new Date().toISOString() }, null, 2) + "\n");
let code = 1;
try {
  const { engines } = startScaleStack(stackDir, slot, source, false, {
    ...stackOptions(writer, attempt), DX_PINNED_SHORTCUT: "1", DX_PINNED_CUT_LOOKUP: "1", DX_RD1_READ_FILTER: "1",
    DX_ERASE2_SCOPE: scope, DX_ERASE2_FIELD: values.fields!, DX_ERASE_TOKEN: token,
    TRIPLEX_ERASURE_WRAPPING_KEY: randomBytes(32).toString("base64"),
  }, { policy, pgData });
  const w = `http://${engines["gw-w"]!.address}:8080`, r = `http://${engines["gw-r"]!.address}:8080`;
  try {
    execFileSync(process.execPath, ["--no-warnings", "--experimental-transform-types", path.join(import.meta.dirname, "run.ts"),
      "--write", w, "--read", r, "--scope", scope, "--token", token, "--fields", values.fields!, "--writer", writer,
      "--out", path.join(out, "run"), "--rates", values.rates!, "--seconds", values.seconds!, "--seats", values.seats!,
      "--read-seconds", values["read-seconds"]!, "--removal", values.removal!], { stdio: "inherit", timeout: 4 * 3600_000 });
    code = 0;
  } catch (e: any) { code = e.status ?? 1; }
} finally {
  scaleHost.clean(stackDir, slot);
}
process.exit(code);
