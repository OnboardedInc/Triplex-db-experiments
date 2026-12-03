import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [dependencyExport, evidence, oldManifest, newManifest] = process.argv
  .slice(2)
  .map((p) => resolve(p));
const source = resolve(import.meta.dirname, "../..");
const expected = "5ecebd1622dd4f300298fb39bdb139cd52369e89";
const releasedManifestHash = "59eef1f706bb23888bd885610f77763bbe6d45b598e5e9fca351466ffa4210cc";
const candidate = (path) => join(source, path);
const old = (path) => execFileSync("git", ["show", "v0.1.0-rc4:" + path], { cwd: source });
const read = (path) => readFileSync(candidate(path), "utf8");
const asModule = (body) => "data:text/javascript," + encodeURIComponent(body);
const frontend = candidate("examples/console/src/lib/config.ts");
const frontendDependencies = new Map([
  ["./api", "export const callTool = null"],
  ["@/hooks/use-tool", "export const useTool = null"],
  ["./catalogue", "export const useTools = null"],
]);
assert.equal(readFileSync(join(dependencyExport, "SOURCE"), "utf8").trim(), expected);
execFileSync(
  "git",
  ["diff", "--exit-code", expected, "--", ".", ":(exclude)lab/verify/dx-subj1r.mjs"],
  { cwd: source },
);

// [DX-SUBJ1R] Why: load the candidate's actual entry points with the existing exported
// package build. Rejected: installing or starting a stack (these checks stop at the IO boundary).
registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL?.startsWith("file:") && fileURLToPath(context.parentURL);
    if (typeof parent !== "string" || !parent.startsWith(source + "/"))
      return next(specifier, context);
    if (parent === frontend && frontendDependencies.has(specifier))
      return next(asModule(frontendDependencies.get(specifier)), context);
    if (specifier.startsWith(".") || specifier.includes(":")) return next(specifier, context);
    const equivalent = join(dependencyExport, relative(source, parent));
    return next(specifier, { ...context, parentURL: pathToFileURL(equivalent).href });
  },
});

const { Demo, loadConnection } = await import(candidate("examples/demo-mcp/src/store.ts"));
const { Config } = await import(candidate("examples/demo-mcp/src/config.ts"));
const { defineEntityType } = await import(candidate("examples/demo-mcp/src/releases.ts"));
const { isReservedAttribute } = await import(frontend);
const { inputFor, ownsAction } = await import(candidate("examples/playground/actions.ts"));
const { fixtureDigest } = await import(candidate("examples/playground/fixture.ts"));
const { hostedSmokeTier, parseSnapshot } = await import(
  candidate("examples/playground/snapshot.ts")
);
const reached = new Error("reached the next IO boundary");
const scope = JSON.stringify(["triplex-scope-v1", "review", "review", "review", 0]);
const demo = Object.assign(
  new Demo({
    scope,
    database: "s2-" + Buffer.from(scope).toString("base64url"),
    writeUrl: "http://example.invalid",
    readUrl: "http://example.invalid",
    workingCopy: true,
    playground: { validAt: 2 },
  }),
  {
    liveRows: async () => {
      throw reached;
    },
  },
);
Config.prototype.load = async () => ({ store: { snapshots: [], refs: new Map() } });
Config.prototype.commit = async () => {
  throw reached;
};
const accountId = "deep-1";
const subjectId = "acct/deep-1/pl:00000001";
const target = { entity: subjectId, account: accountId, subjectNumber: 1, kind: "root" };
const request = (attribute, value) => ({
  accountId,
  subjectId,
  commandId: "review-case",
  expectedPosition: 1,
  changes: { [attribute]: value },
});
async function outcome(call) {
  try {
    await call();
    return "admitted";
  } catch (error) {
    if (error === reached) return "admitted";
    if (!error.code) throw error;
    return error.code;
  }
}
for (const [attribute, reserved, playground] of [
  [":subject/note", false, true],
  [":subject/account", true, false],
  [":subject/member", true, false],
  [":tenant/x", true, false],
  [":_x/y", true, false],
  [":db/x", true, false],
  [":f/x", true, false],
  [":console/x", true, false],
  [":triplexfoo/x", true, false],
  [":subject/account-note", false, false],
  [":subject/membership", false, false],
  [":subject/name", false, false],
  [":subject/status", false, true],
  [":subject/role", false, true],
  [":subject/protected-code", false, false],
  [":subject/1", false, false],
]) {
  const value = attribute === ":subject/status" ? "Review" : "Review case";
  const calls = [
    () => demo.saveFacts(target, { [attribute]: value }),
    () => demo.correctPastValue(target, attribute, value, 1),
    () => demo.retireFact(target, attribute),
    () =>
      defineEntityType(demo, {
        name: "ReviewCase",
        attributes: [{ key: attribute, valueType: "text" }],
      }),
    () => inputFor("save", request(attribute, value)),
  ];
  const observed = await Promise.all(calls.map(outcome));
  assert.deepEqual(observed, [
    ...Array(3).fill(reserved ? "InvalidAttribute" : "admitted"),
    attribute === ":subject/1" || attribute.startsWith(":_")
      ? "InvalidInput"
      : reserved
        ? "Reserved"
        : "admitted",
    playground ? "admitted" : "InvalidInput",
  ]);
  assert.equal(isReservedAttribute(attribute), reserved);
  console.log(
    attribute,
    "save / correct / retire / define / playground:",
    observed.join(" / "),
    "| front-end reserved:",
    reserved,
  );
}
assert.equal(ownsAction("people"), false);
assert.equal(ownsAction("subjects"), true);
assert.equal(
  await outcome(() => inputFor("current", { accountId, personId: subjectId })),
  "InvalidInput",
);
assert.equal(
  await outcome(() => inputFor("save", request(":person/note", "Review case"))),
  "InvalidInput",
);
console.log(
  "Playground: old action unavailable; old subject input and old save key return InvalidInput",
);

const oldSnapshot = readFileSync(oldManifest);
assert.equal(createHash("sha256").update(oldSnapshot).digest("hex"), releasedManifestHash);
const { tier: releasedTier, version: releasedVersion } = JSON.parse(oldSnapshot);
assert.throws(() => parseSnapshot(oldSnapshot, releasedTier), {
  message: "Invalid or incompatible playground snapshot manifest",
});
const newSnapshot = parseSnapshot(readFileSync(newManifest), hostedSmokeTier);
assert.equal(newSnapshot.fixtureSha256, fixtureDigest());
console.log(
  `Released snapshot: ${releasedTier} v${releasedVersion} refused: Invalid or incompatible playground snapshot manifest`,
);
console.log(
  `Local snapshot: ${newSnapshot.tier} v${newSnapshot.version} manifest admitted for ${newSnapshot.fixtureSha256}`,
);
console.log(
  "Base playground fixture:",
  /^([a-f0-9]{64})/.exec(old("examples/playground/SHA256SUMS").toString())[1],
);

const scratch = mkdtempSync(join(evidence, "ready-"));
const handoff = join(scratch, "handoff.json");
const roster = [{ account: "example", namespace: "acct/example/", firstPerson: 0, people: 9 }];
writeFileSync(handoff, JSON.stringify({ scope: "test", roster }));
for (const [path, version, expectedRoster] of [
  ["lab/experiments/EXP-DX1/srv2/demo-up.sh", 1, roster],
  [
    "demo/server-up.sh",
    2,
    [{ account: "example", namespace: "acct/example/", firstSubject: 0, subjects: 9 }],
  ],
]) {
  const ready = join(scratch, "ready-" + version + ".json");
  const js =
    /node -e '(\n  const fs = require\("fs"\);\n  const \[file, handoff,[\s\S]+?fs\.writeFileSync\(file, JSON\.stringify\(ready,[^\n]+)'/.exec(
      read(path),
    )[1];
  const database = "s2-" + Buffer.from("test").toString("base64url");
  execFileSync(process.execPath, [
    "-e",
    js,
    ready,
    handoff,
    "1b",
    "review",
    database,
    "1",
    "2",
    "3",
    "skipped",
    "1",
    "",
    "0",
    "0",
    "{}",
    "{}",
    "",
    "{}",
    "{}",
  ]);
  const metadata = JSON.parse(readFileSync(ready, "utf8"));
  assert.equal(metadata.version, "triplex-demo-ready/" + version);
  assert.deepEqual(metadata.roster, expectedRoster);
  if (version === 1) {
    const result = spawnSync(
      process.execPath,
      [candidate("demo/server/local-connection.mjs"), ready, join(scratch, "connection.json")],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Error: The server is not ready on a working copy/);
    console.log(
      metadata.version,
      "local-connection exit",
      result.status,
      "Error: The server is not ready on a working copy",
    );
    writeFileSync(
      join(scratch, "connection-v1.json"),
      JSON.stringify({
        version: "triplex-demo-connection/1",
        scope: "test",
        database,
      }),
    );
    assert.throws(
      () => loadConnection(join(scratch, "connection-v1.json")),
      /Not a demo connection file/,
    );
    console.log("triplex-demo-connection/1 rejected by loadConnection");
  } else {
    console.log(metadata.version, "converts the sealed roster to firstSubject / subjects");
  }
}

// Each check above asserts a fresh result from this process against the pinned source.
demo.close();
console.log("Independent source checks completed");
