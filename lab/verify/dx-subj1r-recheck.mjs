import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [dependencies, evidence] = process.argv.slice(2).map((arg) => resolve(arg));
const root = resolve(import.meta.dirname, "../..");
const candidate = "74b0327fb7453c158bf4e0e835d5fc0c8ddba5a3";
const previous = "5ecebd1622dd4f300298fb39bdb139cd52369e89";
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const fromRoot = (path) => join(root, path);
assert.equal(readFileSync(join(dependencies, "SOURCE"), "utf8").trim(), candidate);
git("diff", "--exit-code", candidate, "--", ".", ":(exclude)lab/verify/");

// [DX-SUBJ1R] Why: run the candidate's methods using its existing exported dependencies.
// Rejected: installing dependencies or starting an engine (the checks use in-memory IO).
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith("file:")) return next(specifier, context);
    const parent = fileURLToPath(context.parentURL);
    if (!parent.startsWith(root + "/") || specifier.startsWith(".") || specifier.includes(":"))
      return next(specifier, context);
    const exportedParent = join(dependencies, relative(root, parent));
    return next(specifier, { ...context, parentURL: pathToFileURL(exportedParent).href });
  },
});
const { Demo, loadConnection } = await import(fromRoot("examples/demo-mcp/src/store.ts"));
const { adaptExample } = await import(fromRoot("examples/demo-mcp/src/query.ts"));
const { Config } = await import(fromRoot("examples/demo-mcp/src/config.ts"));
const { defineEntityType } = await import(fromRoot("examples/demo-mcp/src/releases.ts"));
const { releaseAttributeKey } = await import(fromRoot("examples/shared/console-attributes.ts"));

const directory = mkdtempSync(join(evidence, "connection-"));
const converter = "demo/server/local-connection.mjs";
const oldConverter = join(directory, "previous-converter.mjs");
writeFileSync(oldConverter, git("show", previous + ":" + converter));
const healthy =
  "data:text/javascript," +
  encodeURIComponent("globalThis.fetch = async () => new Response(null, { status: 200 });");
const account = "example";
const namespace = "acct/example/";
const subject = 0;
const scope = JSON.stringify(["triplex-scope-v1", "review", "review", "review", 0]);
const common = {
  kind: "1b",
  scope,
  database: "s2-" + Buffer.from(scope).toString("base64url"),
  writePort: 0,
  readPort: 0,
  workingCopy: true,
  head: 7,
  recordsAtBringUp: 9,
  sealed: { head: 7 },
  pinnedReads: {},
};
const normalizedRoster = [{ account, namespace, firstSubject: 0, subjects: 1 }];
function convert(source, rev, label) {
  const input = join(directory, "ready-" + label + ".json");
  const output = join(directory, "connection-" + label + ".json");
  const roster = rev === 1 ? [{ account, namespace, firstPerson: 0, people: 1 }] : normalizedRoster;
  writeFileSync(input, JSON.stringify({ ...common, version: `triplex-demo-ready/${rev}`, roster }));
  const message = execFileSync(process.execPath, ["--import", healthy, source, input, output], {
    encoding: "utf8",
  });
  assert.match(message, /^CONNECTED LOCALLY 1b: head 7, records 9, pinned reads \{\}/);
  const connection = loadConnection(output);
  assert.equal(connection.version, "triplex-demo-connection/2");
  assert.deepEqual(connection.roster, normalizedRoster);
  assert.equal(connection.database, common.database);
  assert.equal(connection.headAtBringUp, common.head);
  return connection;
}
const converted = [1, 2].map((rev) => convert(fromRoot(converter), rev, `current-v${rev}`));
for (const connection of converted) assert.equal(connection.subjectAttributeNamespace, "person");
console.log(
  "New converter: readiness v1 and v2 both produce an archive-aware v2 connection (exit 0)",
);

const previousV2 = convert(oldConverter, 2, "previous-v2");
assert.equal(previousV2.subjectAttributeNamespace, undefined);
const examples = JSON.parse(readFileSync(fromRoot("demo/console/questions.json"), "utf8"));
const sample = examples.find((e) =>
  e.query.where.some((value) => Array.isArray(value) && value[1] === ":subject/placement"),
);
assert.ok(sample);
function exampleAttribute(connection) {
  return adaptExample(sample, account, subject, 7, 1, connection.subjectAttributeNamespace).query
    .where[0][1];
}
const legacyAttribute = exampleAttribute(converted[0]);
assert.equal(legacyAttribute, ":person/placement");
assert.equal(exampleAttribute(converted[1]), legacyAttribute);

async function placements(connection) {
  const demo = Object.assign(Object.create(Demo.prototype), {
    connection,
    head: async () => ({ position: 7 }),
    reader: {
      rows: async (_database, input) => {
        assert.deepEqual(input.entityIds, ["acct/example/pl:00000000"]);
        assert.equal(input.basis.recordedPosition, 7);
        return [{ entity_id: input.entityIds[0], attribute: legacyAttribute, recorded_at: 0 }];
      },
    },
  });
  return (await demo.findSubjects(account, subject, 1)).subjects[0].placements;
}
const previousCount = await placements(previousV2);
const currentCount = await placements(converted[1]);
assert.equal(currentCount, 1);
const previousAttribute = exampleAttribute(previousV2);
console.log(
  "Existing v2 connection:",
  previousCount,
  "archived placement(s); example key",
  previousAttribute,
);
console.log(
  "New v2 connection:",
  currentCount,
  "archived placement(s); example key",
  legacyAttribute,
);

assert.equal(releaseAttributeKey.test(":subject/note"), true);
assert.equal(releaseAttributeKey.test(":subject/1"), false);
assert.match(
  readFileSync(fromRoot("examples/console/src/pages/types/new-type-sheet.tsx"), "utf8"),
  /if \(!releaseAttributeKey\.test\(a\.key\)\)/,
);
const reachedCommit = new Error("release definition reached commit boundary");
Config.prototype.load = async () => ({ store: { snapshots: [], refs: new Map() } });
Config.prototype.commit = async () => {
  throw reachedCommit;
};
const demo = new Demo(converted[1]);
function define(key) {
  return defineEntityType(demo, {
    name: "ReviewCase",
    attributes: [{ key, valueType: "text" }],
  });
}
await assert.rejects(define(":subject/note"), (error) => error === reachedCommit);
await assert.rejects(define(":subject/1"), { code: "InvalidInput" });
demo.close();
console.log("Shared release rule: :subject/note reaches commit; :subject/1 returns InvalidInput");

assert.equal(
  previousCount,
  currentCount,
  "Existing v2 connection changed the archived placement count",
);
assert.equal(
  previousAttribute,
  legacyAttribute,
  "Existing v2 connection changed the archived example key",
);
