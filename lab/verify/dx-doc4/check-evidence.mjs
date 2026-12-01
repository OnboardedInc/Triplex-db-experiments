import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// [DX-DOC4] Why: compare the saved examples and tool lists with the same run's source, slot and save.
// Rejected: counting successful HTTP statuses alone (they can return an empty subject).
const [evidence, head, fixtureHash] = process.argv.slice(2);
assert(
  evidence && /^[a-f0-9]{40}$/.test(head) && /^[a-f0-9]{64}$/.test(fixtureHash),
  "Pass the evidence directory, source commit and fixture SHA-256",
);
const text = (path) => readFileSync(join(evidence, path), "utf8");
const json = (path) => JSON.parse(text(path));
const live = json("live-2/docs-live.json");
const roundtrip = json("live-2/roundtrip.json");
const { calls } = live;
const empty = { ps: [], volume: [], network: [], image: [] };
const attribute = ":person/note";
const subject = "person:deep-1:0000001";
const note = (rows) => rows.find((row) => row.attribute === attribute)?.value;
const hasStatus = (name, status) => assert.equal(calls[name]?.status, status, name);

assert.equal(live.head, head);
assert.equal(roundtrip.head, head);
assert.equal(roundtrip.sha256, fixtureHash);
assert.equal(calls.accounts.body.fixtureSha256, fixtureHash);
assert.equal(live.prefix, roundtrip.prefix);
assert.match(roundtrip.slot, /^s[123]$/);
const startup = text("live-2/start.txt");
assert(startup.includes('"stack":"' + live.prefix + '"'));
assert(startup.includes("Triplex playground: " + live.api));
assert(startup.includes("Triplex Console: " + live.consoleUrl));
assert.match(text("live-2/stop.txt"), /Stopped the playground and removed its database\./);
assert.deepEqual(roundtrip.cleanup, empty);

const actions = calls.openapi.paths.map((path) => path.slice("/api/".length)).sort();
assert.equal(actions.length, 13);
assert.deepEqual(
  actions,
  calls["mcp-http-tools/list"].body.result.tools.map(({ name }) => name).sort(),
);
assert.deepEqual(actions, calls["mcp-playground-stdio"].tools.toSorted());
for (const action of actions) hasStatus(action, 200);
assert.equal(calls.openapi.version, "3.1.0");
assert.equal(calls.people.body.records[0].id, subject);
assert.deepEqual(
  [calls.current.body.position, note(calls.current.body.records)],
  [89, "Log-11a2vw8"],
);
assert.deepEqual(
  [calls.earlier.body.position, note(calls.earlier.body.records)],
  [46, "Log-0sbyl5n"],
);
assert.equal(calls.history.body.records.length, 6);
assert.equal(calls.history.body.records[0].position, 85);

const { receipt } = calls.save.body;
assert.equal(receipt.commandId, "docs-note-1");
assert.equal(receipt.position, 90);
assert(
  receipt.recordedAt >= roundtrip.readyEpoch * 1000 &&
    receipt.recordedAt < (roundtrip.stopEpoch + 1) * 1000,
);
assert.deepEqual(calls["save-repeat"].input, calls.save.input);
assert.equal(calls["save-repeat"].body.duplicate, true);
assert.deepEqual(calls["save-repeat"].body.receipt, receipt);
assert.equal(calls.feed.input.fromT, calls["feed-start"].body.nextT);
assert.equal(calls["feed-next"].input.fromT, calls.feed.body.nextT);
assert.deepEqual(
  calls.feed.body.records.flatMap((row) => row.commandIds ?? []),
  ["playground-save:docs-note-1"],
);
assert.deepEqual(calls["feed-next"].body.records, []);
assert.deepEqual(calls.publish.body.records, [
  { personId: subject, status: "Active", decision: "Clear" },
]);
assert.equal(calls.release.body.progress.written, 16);
assert.equal(calls.release.body.progress.state, "complete");
assert.equal(calls.erase.body.originalPosition, 1);
assert.equal(calls.erase.body.position, 2);
assert.equal(calls.erase.body.records[0].value.type, "erased");
assert.deepEqual(calls.native.body.records, [
  [
    { t: "string", v: subject },
    { t: "string", v: "person:deep-1:0000002" },
  ],
]);

const consoleTools = calls["console-catalogue"].body.tools.map(({ name }) => name).sort();
assert.equal(consoleTools.length, 27);
assert.deepEqual(consoleTools, calls["mcp-console-stdio"].tools.toSorted());
const routeOff = new Set([
  "list_kinds",
  "describe_kind",
  "indexed_attributes",
  "list_ids",
  "ask_across_subjects",
]);
for (const name of consoleTools) {
  if (name === "move_live") continue;
  hasStatus(name === "read_entity" ? "console-direct-read" : name, routeOff.has(name) ? 400 : 200);
  if (routeOff.has(name)) assert.equal(calls[name].body.error.code, "RouteOff");
}
assert.equal(calls.remove_on_request.body.done, false);
assert.equal(calls["console-numbered-read"].input.entity, "acct/deep-1/pl:00000001");
assert.deepEqual(calls["console-numbered-read"].body.subject.facts, []);
assert.equal(calls["console-direct-read"].body.entity, subject);
assert.equal(note(calls["console-direct-read"].body.facts), "Docs note");
assert.deepEqual(calls.query.body.bindings, [{ "?note": "Docs note" }]);
assert.equal(calls.save_facts.body.readbackMatches, true);
assert(
  calls.change_feed.body.transactions.some(
    ({ commandId, position }) =>
      commandId === calls.save_facts.body.receipt.commandId &&
      position === calls.save_facts.body.receipt.position,
  ),
);
assert.match(calls["claude-mcp-get"], /Status: ✔ Connected/);
assert.equal(note(calls["mcp-console-stdio"].results[0].data.facts), "MCP docs note");
assert.equal(calls["mcp-console-stdio"].results[1].data.readbackMatches, true);
assert.equal(note(calls["final-console-read"].body.facts), "Console MCP docs note");

const partial = text("partial-wrapper.log");
assert.equal(partial.split("\n")[0], head);
assert.match(partial, /^exit=0$/m);
const stack = (path) => /^\{"stack":"([^"]+)"/m.exec(text(path))?.[1];
const prefix = stack("partial/start.txt");
assert(prefix && prefix !== live.prefix);
assert.equal(prefix, stack("partial/restart.txt"));
assert.equal(json("partial/duplicate-port.json").status, 1);
assert.match(json("partial/duplicate-port.json").stderr, /Use a different port for each listener/);
assert.equal(json("partial/busy-port.json").status, 1);
assert.match(json("partial/busy-port.json").stderr, /EADDRINUSE/);
const beforeStop = json("partial/readiness-before-stop.json");
assert.deepEqual(beforeStop.readiness, { status: 503, body: { ready: false } });
assert.equal(beforeStop.action.status, 503);
assert.equal(beforeStop.action.body.error.code, "Starting");
for (const path of ["partial-stop", "restart-stop"]) {
  const stopped = json("partial/" + path + ".json");
  assert.equal(stopped.status, 0);
  assert.match(stopped.stdout, /Stopped the playground and removed its database\./);
}
assert.deepEqual(json("partial/post-partial-stop.json"), empty);
assert.deepEqual(json("partial/post-cli-stop.json"), empty);
assert.deepEqual(json("partial/restart-readiness.json"), { status: 200, body: { ready: true } });
assert.equal(note(json("partial/read_subject.json").body.facts), "Log-11a2vw8");
const moved = json("partial/move_live.json");
assert.equal(moved.status, 200);
assert.equal(moved.body.after.id, json("partial/list_releases.json").body.refs.test.id);

console.log(
  "Verified the live examples, tool lists, refused Console routes and startup recovery evidence.",
);
