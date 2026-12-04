import { historyDefault } from "./history-default.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ConfigStore } from "@triplex-build/triplex/config";
import { Option } from "effect";
import { releaseAttributeKey } from "../../shared/console-attributes.ts";
import { DemoError } from "./errors.ts";
import { adaptExample } from "./query.ts";
import { configOf } from "./releases.ts";
import { Demo, loadConnection, type Connection, type Target } from "./store.ts";
import { byName, catalogue, errorOf, runTool, tools } from "./tools.ts";

test("Console advertises every writer and marks removal destructive", () => {
  const writers = new Set([
    "define_entity_type",
    "move_live",
    "create_entity",
    "save_facts",
    "correct_past_value",
    "retire_fact",
    "remove_on_request",
  ]);
  for (const tool of catalogue().tools) {
    assert.equal(tool.changes, writers.has(tool.name), tool.name);
    assert.equal(tool.annotations.readOnlyHint, !writers.has(tool.name), tool.name);
    assert.equal(tool.annotations.destructiveHint, tool.name === "remove_on_request", tool.name);
  }
  assert.deepEqual(
    tools.filter((tool) => tool.changes).map((tool) => tool.name),
    [...writers],
  );
});

test("query cursors continue at their original basis and refuse a different query or source", async () => {
  const root = "acct/example/pl:00000001";
  const validAt = Date.UTC(2020, 1, 11, 1, 2, 3);
  let head = 7;
  let reads = 0;
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { roster: [] },
    measure: (work: () => Promise<unknown>) => work(),
    head: async () => ({ position: head }),
    validNow: () => validAt,
    reader: {
      readDemandWorld: async (_scope: string, entity: string, basis: unknown) => {
        reads++;
        assert.equal(entity, root);
        assert.deepEqual(basis, { recordedPosition: 7, validAt });
        return {
          entities: 1,
          triples: ["first", "second"].map((value) => ({
            entityId: root,
            attribute: ":subject/note",
            value: { type: "string", value },
            validFrom: 0,
            validTo: Option.none(),
            entityType: Option.none(),
          })),
        };
      },
    },
  });
  const input = {
    query: {
      find: ["?note"],
      where: [["?subject", ":subject/note", "?note"]],
      orderBy: [{ variable: "?note", direction: "asc" }],
    },
    from: { subject: { root } },
    pageSize: 1,
  };
  const first = (await runTool("query", input, "console", demo)) as {
    bindings: unknown[];
    cursor: string;
  };
  assert.deepEqual(first.bindings, [{ "?note": "first" }]);
  assert.ok(first.cursor);
  head = 8;
  const next = await runTool(
    "query",
    {
      ...input,
      query: { where: input.query.where, orderBy: input.query.orderBy, find: input.query.find },
      cursor: first.cursor,
      basis: { position: 7, validAt: new Date(validAt).toISOString() },
    },
    "console",
    demo,
  );
  assert.deepEqual((next as { bindings: unknown[] }).bindings, [{ "?note": "second" }]);
  assert.equal((next as { position: number }).position, 7);

  const old = Buffer.from(JSON.stringify({ position: 7, validAt, offset: 1 })).toString(
    "base64url",
  );
  for (const different of [
    { ...input, cursor: old },
    { ...input, cursor: first.cursor, from: { subject: { root: root + "-other" } } },
    { ...input, cursor: first.cursor, basis: { position: 8, validAt } },
    { ...input, cursor: first.cursor, basis: { position: 7, validAt: validAt + 1 } },
    { ...input, cursor: first.cursor, basis: { recordedAt: validAt } },
    {
      ...input,
      cursor: first.cursor,
      query: { ...input.query, where: [["?subject", ":subject/name", "?note"]] },
    },
  ]) {
    await assert.rejects(
      runTool("query", different, "console", demo),
      (error) => errorOf(error).error.code === "InvalidCursor",
    );
  }
  assert.equal(reads, 2);
});

test("record-time cursors and tool links retain exact fractional cuts", async () => {
  const root = "acct/example/pl:00000001";
  const recordedAt = 1578268800000.5;
  const validAt = 1578268800000.75;
  let reads = 0;
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { roster: [] },
    head: async () => ({ position: 7 }),
    reader: {
      readDemandWorld: async (_scope: string, entity: string, cut: unknown) => {
        reads++;
        assert.equal(entity, root);
        assert.deepEqual(cut, { recordedAt, validAt });
        return {
          entities: 1,
          triples: ["first", "second"].map((value) => ({
            id: value,
            entityId: root,
            attribute: ":subject/note",
            value: { type: "string", value },
            validFrom: 0,
            validTo: Option.none(),
            entityType: Option.none(),
            recordedAt: 0,
          })),
        };
      },
    },
  });
  const input = {
    query: {
      find: ["?note"],
      where: [["?subject", ":subject/note", "?note"]],
      orderBy: [{ variable: "?note", direction: "asc" }],
    },
    from: { subject: { root } },
    pageSize: 1,
    basis: { recordedAt, validAt },
  };
  const first = (await runTool("query", input, "console", demo)) as { cursor: string };
  assert.ok(first.cursor);
  const next = await runTool(
    "query",
    { ...input, cursor: first.cursor, basis: { recordedAt: String(recordedAt) } },
    "console",
    demo,
  );
  assert.deepEqual((next as { bindings: unknown[] }).bindings, [{ "?note": "second" }]);
  for (const basis of [
    { recordedAt: recordedAt + 0.25 },
    { validAt: Math.floor(validAt) },
    { position: 7 },
  ]) {
    await assert.rejects(
      runTool("query", { ...input, cursor: first.cursor, basis }, "console", demo),
      (error) => errorOf(error).error.code === "InvalidCursor",
    );
  }
  assert.equal(reads, 2);

  const reply = (await runTool("read_subject", { root, basis: input.basis }, "console", demo)) as {
    consoleUrl: string;
  };
  assert.deepEqual(Object.fromEntries(new URL(reply.consoleUrl).searchParams), {
    asSubject: "1",
    recordedAtMs: String(recordedAt),
    validAtMs: String(validAt),
  });
  const path = byName.get("correct_past_value")!.route(
    { attribute: ":subject/note" },
    {
      entity: root,
      believedBasis: { recordedPosition: 98, validAt },
      readBasis: { recordedPosition: 99, validAt },
    },
    demo,
  );
  assert.ok(path);
  const url = new URL(path, "https://example.invalid");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    recorded: "98",
    validAtMs: String(validAt),
    tab: "time",
    atMs: String(validAt),
    believed: "98",
    comparisonPosition: "99",
    asSubject: "0",
    attribute: ":subject/note",
  });
});

test("version attribute names start with a letter after the slash", () => {
  assert.equal(releaseAttributeKey.test(":subject/note"), true);
  assert.equal(releaseAttributeKey.test(":subject/1"), false);
});

test("a comparison before the Console's seed-clock floor keeps its answer without a link", async () => {
  const root = "acct/example/pl:00000001";
  const attribute = ":subject/note";
  const cuts: unknown[] = [];
  let rowReads = 0;
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { roster: [], clocks: { seedRecordedAt: 1000, lastRecordedAt: 1200 } },
    head: async () => ({ position: 7 }),
    validNow: () => 1100,
    reader: {
      readDemandWorld: async (_scope: string, entity: string, cut: unknown) => {
        assert.equal(entity, root);
        cuts.push(cut);
        return {
          entities: 1,
          triples: [
            {
              entityId: root,
              attribute,
              value: { type: "string", value: "Seeded value" },
              validFrom: 0,
              validTo: Option.none(),
              recordedAt: 998,
            },
          ],
        };
      },
      rows: async () => {
        rowReads++;
        return [];
      },
    },
  });
  const older = { root, at: 999, attribute };
  for (const request of [older, { ...older, recordedAt: 999 }]) {
    const reply = await runTool("read_subject_at", request, "console", demo);
    assert.equal(Object.hasOwn(reply, "consoleUrl"), false);
    assert.deepEqual((reply as { believedBasis: unknown }).believedBasis, {
      recordedAt: 999,
      validAt: 999,
    });
    assert.equal(
      (reply as { believedThen: { value: string }[] }).believedThen[0]?.value,
      "Seeded value",
    );
  }
  assert.equal(cuts.length, 6);
  assert.deepEqual(cuts[2], { recordedAt: 999, validAt: 999 });
  assert.deepEqual(cuts[5], cuts[2]);

  await assert.rejects(
    runTool(
      "read_entity",
      { entity: root, basis: { recordedAt: 999, validAt: 999 } },
      "console",
      demo,
    ),
    (error) => errorOf(error).error.code === "RecordTimeOutOfRange",
  );
  assert.equal(rowReads, 0);
  const atFloor = (await runTool(
    "read_subject_at",
    { ...older, recordedAt: 1000 },
    "console",
    demo,
  )) as {
    consoleUrl: string;
  };
  const linked = new URL(atFloor.consoleUrl).searchParams;
  assert.equal(linked.get("recordedAtMs"), "1000");
  assert.equal(linked.get("validAtMs"), "999");
  await runTool(
    "read_entity",
    {
      entity: root,
      basis: {
        recordedAt: Number(linked.get("recordedAtMs")),
        validAt: Number(linked.get("validAtMs")),
      },
    },
    "console",
    demo,
  );
  assert.equal(rowReads, 1);
  const pinned = (await runTool("read_subject_at", { ...older, position: 7 }, "console", demo)) as {
    consoleUrl: string;
  };
  assert.equal(new URL(pinned.consoleUrl).searchParams.get("recorded"), "7");
});

test("move_live accepts either version ID spelling or matching IDs", async (t) => {
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { workingCopy: true },
    scope: '["triplex-scope-v1","test","test","test",0]',
    writer: { cacheOptions: {}, rowObservers: new Set() },
  });
  // An empty store proves which ID reached the real version lookup without needing a gateway.
  const config = configOf(demo);
  t.mock.method(config, "load", async () => ({ store: { snapshots: [] } }));
  for (const input of [
    { snapshotId: "sha256-original" },
    { versionId: "sha256-preferred" },
    { versionId: "sha256-matching", snapshotId: "sha256-matching" },
  ]) {
    const id = input.versionId ?? input.snapshotId;
    await assert.rejects(runTool("move_live", input, "console", demo), (error) => {
      assert.deepEqual(errorOf(error), {
        error: { code: "UnknownRelease", message: `No version ${id}. See list_releases.` },
      });
      return true;
    });
  }
});

test("move_live refuses missing or conflicting version IDs before reading configuration", async () => {
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: {},
    requireWorkingCopy: () => assert.fail("Invalid IDs reached the version lookup"),
  });
  for (const input of [{}, { versionId: "sha256-first", snapshotId: "sha256-second" }]) {
    await assert.rejects(
      runTool("move_live", input, "console", demo),
      (error) => errorOf(error).error.code === "InvalidInput",
    );
  }
});

test("list_releases marks only versions recorded in the live pointer's history", async (t) => {
  const live = ConfigStore.entityId.ref("live");
  const target = ConfigStore.System.attribute.target;
  const row = (versionId: string, entity = live) => ({
    entity_id: entity,
    attribute: target,
    value_string: ConfigStore.entityId.snapshot(versionId),
  });
  const reader = {
    rows: t.mock.fn(async (db: string, input: unknown) => {
      assert.equal(db, "test-db");
      assert.deepEqual(input, {
        entityIds: [live],
        history: true,
        basis: { recordedPosition: 7, validAt: 11 },
      });
      return [row("A"), row("C"), row("B", ConfigStore.entityId.ref("test"))];
    }),
  };
  const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: {},
    db: "test-db",
    scope: '["triplex-scope-v1","test","test","test",0]',
    writer: { cacheOptions: {}, rowObservers: new Set() },
    reader,
    head: async () => ({ position: 7 }),
    validNow: () => 11,
  });
  const snapshots = ["A", "B", "C"].map((id, seq) => ({
    id,
    seq,
    label: id,
    root: { children: [] },
    parentId: null,
  }));
  const store = { snapshots, refs: new Map([["live", "C"]]) };
  t.mock.method(configOf(demo), "load", async () => ({ store }));
  const versions = async (input: Record<string, unknown>) => {
    const result = (await runTool("list_releases", input, "console", demo)) as {
      releases: { id: string; wasPublished?: true }[];
    };
    return result.releases.map((version) => [version.id, version.wasPublished ?? null]);
  };
  const generic = [
    ["C", null],
    ["B", null],
    ["A", null],
  ];
  assert.deepEqual(await versions({}), generic);
  assert.equal(reader.rows.mock.callCount(), 0);
  assert.deepEqual(await versions({ includePublicationHistory: true }), [
    ["C", true],
    ["B", null],
    ["A", true],
  ]);
  t.mock.method(reader, "rows", async () => {
    throw new Error("History unavailable");
  });
  assert.deepEqual(await versions({ includePublicationHistory: true }), generic);
});

const placementExample = {
  from: "store",
  query: {
    find: ["?placement"],
    where: [["acct/account-003/pl:00050000", ":subject/placement", "?placement"]],
  },
};

test("question examples use the connected layout's placement attribute", () => {
  assert.deepEqual(adaptExample(placementExample, "example", 1, 5, 9, "archive").query.where, [
    ["acct/example/pl:00000001", ":archive/placement", "?placement"],
  ]);
  assert.deepEqual(adaptExample(placementExample, "example", 1, 5, 9).query.where, [
    ["acct/example/pl:00000001", ":subject/placement", "?placement"],
  ]);
});

test("existing and newly converted v2 archive connections read the same placement", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "triplex-console-connection-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const scope = JSON.stringify(["triplex-scope-v1", "review", "review", "review", 0]);
  const previous: Connection = {
    version: "triplex-demo-connection/2",
    kind: "1b",
    database: "s2-" + Buffer.from(scope).toString("base64url"),
    scope,
    writeUrl: "http://127.0.0.1:0",
    readUrl: "http://127.0.0.1:0",
    workingCopy: true,
    recordsAtBringUp: 9,
    headAtBringUp: 7,
    physicalTAtBringUp: 7,
    sealed: { head: 7, physicalT: 7, records: 9 },
    roster: [{ account: "example", namespace: "acct/example/", firstSubject: 0, subjects: 1 }],
    clocks: null,
    connectedAt: new Date(0).toISOString(),
  };
  const current = { ...previous, subjectAttributeNamespace: "person" };
  const root = "acct/example/pl:00000000";
  const attribute = ":person/placement";

  for (const [name, shape] of [
    ["previous", previous],
    ["current", current],
  ] as const) {
    const file = join(directory, `${name}.json`);
    await writeFile(file, JSON.stringify(shape));
    const connection = loadConnection(file);
    const demo = Object.assign(Object.create(Demo.prototype) as Demo, {
      connection,
      db: connection.database,
      head: async () => ({ position: 7 }),
      reader: {
        rows: async (
          db: string,
          input: { entityIds: string[]; basis: { recordedPosition: number } },
        ) => {
          assert.equal(db, connection.database);
          assert.deepEqual(input.entityIds, [root]);
          assert.equal(input.basis.recordedPosition, 7);
          return [{ entity_id: root, attribute, recorded_at: 0 }];
        },
      },
    });
    const answer = await demo.findSubjects("example", 0, 1);
    assert.equal(answer.subjects[0]?.placements, 1, name);
    assert.deepEqual(
      adaptExample(placementExample, "example", 0, 7, 1, connection.subjectAttributeNamespace).query
        .where,
      [[root, attribute, "?placement"]],
      name,
    );
  }
});

const target: Target = {
  entity: "acct/deep-1/pl:00000001",
  account: "deep-1",
  subjectNumber: 1,
  kind: "root",
};
const reachedRead = new Error("Reached the first gateway read after attribute validation");

function demoBeforeFirstRead(): Demo {
  return Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { workingCopy: true },
    liveRows: () => {
      throw reachedRead;
    },
  });
}

for (const attribute of [":subject/note", ":subject/account-note", ":subject/membership"]) {
  test(`admits ${attribute} to the write path`, async () => {
    await assert.rejects(
      demoBeforeFirstRead().saveFacts(target, { [attribute]: "test" }),
      (error) => error === reachedRead,
    );
  });
}

for (const attribute of [
  ":subject/account",
  ":subject/member",
  ":tenant/x",
  ":_x/y",
  ":db/x",
  ":f/x",
  ":console/x",
  ":triplex-example/x",
]) {
  test(`refuses ${attribute} before reading or writing`, async () => {
    await assert.rejects(
      demoBeforeFirstRead().saveFacts(target, { [attribute]: "test" }),
      (error) => error instanceof DemoError && error.code === "InvalidAttribute",
    );
  });
}

test("history defaults to a different saved value and a date within its earlier interval", () => {
  const row = (
    attribute: string,
    value: string,
    from: number,
    to: number | null,
    position: number,
    retracted_at: number | null = null,
  ) => ({
    attribute,
    value_string: value,
    valid_from: from,
    valid_to: to,
    recorded_position: position,
    retracted_at,
  });
  const rows = [
    row(":field/a", "same", 0, 10, 3),
    row(":field/a", "same", 10, null, 3),
    row(":field/b", "old", 4, 14, 4),
    row(":field/b", "new", 14, null, 4),
    row(":field/c", "replaced", 4, null, 1, 14),
  ];
  assert.deepEqual(historyDefault(rows, 20), { attribute: ":field/b", validAt: 9, position: 3 });
  assert.equal(historyDefault(rows, 9), undefined);
});

test("playground catalogue pairs all 27 sentences with inputs under the same tool names", () => {
  const connection = {
    playground: { validAt: Date.UTC(2020, 1, 10), earlyAt: Date.UTC(2020, 0, 6) },
    roster: [{ account: "sample", namespace: "acct/sample/", firstSubject: 1, subjects: 16 }],
  } as Connection;
  const standard = catalogue().tools;
  const playground = catalogue(undefined, connection).tools;
  assert.equal(playground.length, 27);
  assert.deepEqual(
    playground.map((t) => t.name),
    standard.map((t) => t.name),
  );
  for (const t of playground) {
    assert.ok(t.exampleInput, t.name);
    assert.equal(t.sentences.length, 1, t.name);
    assert.doesNotMatch(t.sentences[0]!, /account-003|50000|sealed head/);
  }
});
