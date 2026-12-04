import { historyDefault } from "./history-default.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ConfigStore } from "@triplex-build/triplex/config";
import { Option } from "effect";
import { releaseAttributeKey } from "../../shared/console-attributes.ts";
import { registerPlaygroundAccount } from "./playground-accounts.ts";
import { DemoError } from "./errors.ts";
import { adaptExample } from "./query.ts";
import { configOf } from "./releases.ts";
import { Demo, loadConnection, type Connection, type Target } from "./store.ts";
import { byName, catalogue, errorOf, runTool, tools } from "./tools.ts";

test("Console advertises every writer and marks removal destructive", () => {
  const writers = new Set([
    "create_account",
    "define_entity_type",
    "move_live",
    "create_entity",
    "create_subject",
    "save_facts",
    "correct_past_value",
    "retire_fact",
    "remove_on_request",
  ]);
  for (const tool of catalogue().tools) {
    assert.equal(tool.changes, writers.has(tool.name), tool.name);
    assert.equal(tool.annotations.readOnlyHint, !writers.has(tool.name), tool.name);
    assert.equal(
      Object.hasOwn(tool.inputSchema.properties!, "expectedPosition"),
      writers.has(tool.name),
      tool.name,
    );
    assert.equal(
      tool.annotations.destructiveHint,
      ["save_facts", "correct_past_value", "retire_fact", "remove_on_request"].includes(tool.name),
      tool.name,
    );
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
    writeCut: async () => ({ position: 0, head: 0 }),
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

// [DX-CON5] Why: exercise dispatch and commit construction against an isolated, versioned row fixture.
// Rejected: testing only Zod (the storage domain and the time boundaries are checked later).
function workingPlayground() {
  const scope = '["triplex-scope-v1","test","test","console-unit",0]';
  const validAt = Date.UTC(2020, 1, 11);
  const url = "http://.:1";
  const demo = new Demo({
    version: "triplex-demo-connection/2",
    kind: "toy",
    playground: { validAt },
    database: "s2-" + Buffer.from(scope).toString("base64url"),
    scope,
    writeUrl: url,
    readUrl: url,
    workingCopy: true,
    recordsAtBringUp: 0,
    headAtBringUp: 0,
    physicalTAtBringUp: 0,
    sealed: { head: 0, physicalT: 0, records: 0 },
    roster: [],
    clocks: null,
    connectedAt: "",
  });
  type Row = Awaited<ReturnType<Demo["reader"]["rows"]>>[number];
  const all: Row[] = [];
  let position = 0;
  let directoryReads = 0;
  const rows: Demo["reader"]["rows"] = async (_db, raw) => {
    const { entityIds, basis, history, pattern } = raw as {
      entityIds: string[];
      basis?: { recordedPosition?: number; validAt?: number };
      history?: boolean;
      pattern?: { attribute: string };
    };
    const p = basis?.recordedPosition ?? position;
    const at = basis?.validAt;
    return all.filter(
      (r) =>
        entityIds.includes(r.entity_id) &&
        (!pattern || pattern.attribute === r.attribute) &&
        r.recorded_position <= p &&
        (history || r.retracted_position == null || r.retracted_position > p) &&
        (at === undefined || (r.valid_from <= at && (r.valid_to == null || at < r.valid_to))),
    );
  };
  const listIds: Demo["reader"]["listIds"] = async (db, request) => {
    const p = request.basis?.recordedPosition ?? position;
    if (request.account === "triplex") directoryReads++;
    const base = "acct/" + request.account + "/";
    const prefix = base + (request.prefix ?? "");
    const ids = [...new Set(all.filter((r) => r.recorded_position <= p).map((r) => r.entity_id))]
      .filter(
        (id) =>
          id.startsWith(prefix) &&
          (!request.after || id > request.after) &&
          (!request.shape || /^pl:\d{8}$/.test(id.slice(base.length))),
      )
      .sort((a, b) => (request.order === "desc" ? b.localeCompare(a) : a.localeCompare(b)))
      .slice(0, request.limit);
    return {
      database: db,
      account: request.account,
      position: p,
      t: String(p),
      head: position,
      validAt: null,
      trailingBy: 0,
      result: request.result ?? "ids",
      ids,
      count: ids.length,
      countExact: true,
      examined: ids.length,
      segmentsLoaded: 0,
      scanMicros: 0,
      stopped: "end",
      next: null,
    };
  };
  demo.reader.rows = demo.writer.rows = rows;
  demo.writer.erasureFrontier = async () => ({
    database: demo.db,
    protected: false,
    seq: 0,
    erased: {},
  });
  demo.reader.listIds = listIds;
  demo.writer.basis = async () => ({
    position: { t: "long", v: String(position) },
    t: { t: "long", v: String(position) },
    recordedAt: null,
    schemaHash: "",
  });
  demo.head = async () => ({ position, t: String(position) });
  const transact = async (
    ops: Parameters<Demo["transact"]>[0],
    meta: Parameters<Demo["transact"]>[1],
  ) => {
    assert.equal(meta.actor, "proof");
    assert(meta.commandId);
    for (const check of meta.preconditions ?? []) {
      assert.equal(check._tag, "EntityState");
      if (check._tag !== "EntityState") continue;
      const current = all.filter(
        (r) => r.entity_id === check.entityId && r.retracted_position == null,
      );
      if (
        current
          .map((r) => r.id)
          .sort()
          .join() !== [...check.tripleIds].sort().join()
      )
        throw new DemoError("TransactionConflictError", "Entity changed");
    }
    const p = ++position;
    for (const op of ops) {
      if (op.op === "retract") {
        const current = all.find((r) => r.id === op.id);
        assert(current);
        all.splice(all.indexOf(current), 1, { ...current, retracted_position: p, retracted_at: p });
        continue;
      }
      assert.equal(op.op, "assert");
      if (op.op !== "assert") continue;
      const v = op.value;
      all.push({
        id: String(all.length).padStart(26, "0"),
        entity_id: op.entityId,
        entity_type: op.entityType ?? null,
        attribute: op.attribute,
        value_type: v.type,
        value_string: ["string", "ref", "integer", "blob"].includes(v.type)
          ? String(v.value)
          : null,
        value_number: v.type === "number" ? v.value : null,
        value_boolean: v.type === "boolean" ? Number(v.value) : null,
        value_datetime: v.type === "datetime" ? v.value : null,
        value_json:
          v.type === "json"
            ? JSON.stringify(v.value)
            : v.type === "blob"
              ? JSON.stringify({
                  mimeType: v.mimeType,
                  size: v.size,
                  ...(v.filename ? { filename: v.filename } : {}),
                })
              : null,
        valid_from: op.validFrom ?? validAt,
        valid_to: op.validTo ?? null,
        recorded_at: p,
        recorded_position: p,
        retracted_at: null,
        retracted_position: null,
        tx_id: "tx-" + p,
        created_by: null,
        retract_tx_id: null,
        schema_version: null,
      });
    }
    return { txId: "tx-" + p, position: p, instant: p };
  };
  // The private commit path goes through the same gateway transaction as the public allocator.
  demo.transact = transact as unknown as Demo["transact"];
  const call = (name: string, input: object) =>
    runTool(name, input, "proof", demo) as Promise<Record<string, any>>;
  const refuses = (name: string, input: object, code: string) =>
    assert.rejects(call(name, input), (error) => errorOf(error).error.code === code);
  return { demo, all, call, refuses, validAt, directoryReads: () => directoryReads };
}

test("account and subject creation update the live directory and allocate distinct roots", async (t) => {
  const { demo, call, refuses, directoryReads } = workingPlayground();
  t.after(() => demo.close());
  const account = "new-team";
  for (const invalid of ["", "UPPER", "a/b", "-", "x".repeat(65)])
    await refuses("create_account", { account: invalid, name: "Field Team" }, "InvalidInput");
  await refuses("create_account", { account: "admin", name: "Field Team" }, "Reserved");
  await refuses("create_account", { account, name: " " }, "InvalidValue");
  await refuses("create_subject", { account, name: "One", status: "Active" }, "UnknownAccount");
  const created = await call("create_account", { account, name: "Field Team" });
  assert.equal(created["readbackMatches"], true);
  assert.equal(created["position"], created["receipt"].position);
  assert.equal(new URL(created["consoleUrl"]).pathname, "/accounts/" + account);
  await refuses("create_account", { account, name: "Duplicate" }, "AlreadyExists");
  assert.equal((await call("list_accounts", {}))["accounts"][0].subjects, 0);
  await refuses("create_subject", { account, name: "One", status: "" }, "InvalidValue");
  const results = await Promise.all(
    ["One", "Two"].map((name) => call("create_subject", { account, name, status: "Active" })),
  );
  assert.deepEqual(results.map((r) => r["subject"]).sort(), [1, 2]);
  for (const result of results) {
    assert.equal(result["readbackMatches"], true);
    assert.equal(result["account"], account);
    assert.equal(
      result["facts"].find((f: { attribute: string }) => f.attribute === ":subject/account").value,
      `acct/${account}/directory`,
    );
    assert.equal(
      new URL(result["consoleUrl"]).pathname,
      `/accounts/${account}/subjects/${result["subject"]}`,
    );
    assert.equal((await demo.target({ entity: result["subjectId"] })).account, account);
  }
  const before = directoryReads();
  await demo.withDirectory(async () => {
    await Promise.all([demo.account(account), demo.account(account)]);
    assert.equal(directoryReads(), before + 1);
  });
  assert.equal((await call("list_accounts", {}))["accounts"][0].subjects, 2);
  await refuses(
    "field_history",
    { account, subject: 3, kind: "root", attribute: ":subject/name" },
    "UnknownSubject",
  );
  const entity = `acct/${account}/directory`;
  const renamed = await call("save_facts", {
    entity,
    changes: { ":account/name": "Renamed Team" },
  });
  assert.equal(renamed["readbackMatches"], true);
  assert.equal((await call("list_accounts", {}))["accounts"][0].name, "Renamed Team");
  await call("retire_fact", { entity, attribute: ":account/name" });
  assert.deepEqual((await call("list_accounts", {}))["accounts"], []);
  await refuses("create_account", { account, name: "Reused ID" }, "AlreadyExists");
});

test("all eight tagged value types round trip, and wrong values leave the record unchanged", async (t) => {
  const { demo, call, refuses, all, validAt } = workingPlayground();
  t.after(() => demo.close());
  const account = "facts-team";
  await call("create_account", { account, name: "Field Team" });
  const { subjectId: entity } = await call("create_subject", {
    account,
    name: "One",
    status: "Active",
  });
  const related = `acct/${account}/directory`;
  const types = [
    ["string", "ready", 1],
    ["number", 1.25, "1.25"],
    ["integer", "9223372036854775807", "9223372036854775808"],
    ["boolean", false, 0],
    ["datetime", validAt, 8.65e15],
    ["ref", related, false],
    ["json", { list: [null, 1, false] }, { list: [-0] }],
    [
      "blob",
      { value: "file-digest", mimeType: "text/plain", size: 5, filename: "note.txt" },
      { value: "file-digest", mimeType: "text/plain", size: -1 },
    ],
  ] as const;
  for (const [type, good, bad] of types) {
    const tagged = (v: unknown) =>
      type === "blob" ? { type, ...(v as object) } : { type, value: v };
    const attribute = ":example/" + type;
    const before = all.length;
    await refuses("save_facts", { entity, changes: { [attribute]: tagged(bad) } }, "InvalidValue");
    assert.equal(all.length, before);
    const result = await call("save_facts", { entity, changes: { [attribute]: tagged(good) } });
    assert.equal(result["readbackMatches"], true, type);
    assert.deepEqual(result["readback"][attribute], [type === "blob" ? tagged(good) : good]);
  }
  await refuses(
    "save_facts",
    { entity, changes: { ":example/ref": { type: "ref", value: related + "-missing" } } },
    "UnknownReference",
  );
  for (const attribute of [":subject/account", ":subject/member"]) {
    await refuses("save_facts", { entity, changes: { [attribute]: "other" } }, "InvalidAttribute");
    await refuses("retire_fact", { entity, attribute }, "InvalidAttribute");
  }
});

test("dated saves and retirement preserve both time axes and existing call shapes", async (t) => {
  const { demo, call, refuses, all, validAt } = workingPlayground();
  t.after(() => demo.close());
  const account = "timeline-team";
  await call("create_account", { account, name: "Field Team" });
  const { subjectId: entity } = await call("create_subject", {
    account,
    name: "One",
    status: "Active",
  });
  const attribute = ":example/timeline";
  const timeline = { account, subject: 1, kind: "root" };
  const save = (value: string, validFrom?: number) =>
    call("save_facts", { ...timeline, changes: { [attribute]: value }, validFrom });
  const read = async (position: number, validAt: number) =>
    (
      await demo.reader.rows(demo.db, {
        entityIds: [entity],
        basis: { recordedPosition: position, validAt },
      })
    )
      .filter((row) => row.attribute === attribute)
      .map((row) => row.value_string);
  const past = await save("earlier", validAt - 4);
  assert.equal(past["readbackMatches"], true);
  const future = await save("future", validAt + 4);
  assert.equal(future["readbackMatches"], true);
  assert.deepEqual(await read(future["position"], validAt + 3), ["earlier"]);
  assert.deepEqual(await read(future["position"], validAt + 4), ["future"]);
  assert.deepEqual(await read(past["position"], validAt + 4), ["earlier"]);
  const before = all.length;
  await refuses(
    "save_facts",
    { entity, changes: { [attribute]: "overlap" }, validFrom: validAt - 1 },
    "Conflict",
  );
  await refuses(
    "save_facts",
    { entity, changes: { [attribute]: "duplicate" }, validFrom: validAt + 4 },
    "Conflict",
  );
  await refuses(
    "save_facts",
    { entity, changes: { [attribute]: "bad date" }, validFrom: 8.65e15 },
    "InvalidInput",
  );
  assert.equal(all.length, before);
  const closed = await call("retire_fact", { ...timeline, attribute, validTo: validAt - 2 });
  assert.equal(closed["retiredFromCurrent"], true);
  assert.deepEqual(await read(closed["position"], validAt - 3), ["earlier"]);
  assert.deepEqual(await read(closed["position"], validAt - 2), []);
  assert.deepEqual(await read(closed["position"], validAt + 4), ["future"]);
  const defaultSave = await save("today");
  assert.deepEqual(await read(defaultSave["position"], validAt), ["today"]);
  assert.deepEqual(await read(defaultSave["position"], validAt + 4), ["future"]);
  const laterClose = await call("retire_fact", { entity, attribute, validTo: validAt + 5 });
  assert.deepEqual(await read(laterClose["position"], validAt + 4), ["future"]);
  assert.deepEqual(await read(laterClose["position"], validAt + 5), []);
  const defaultClose = await call("retire_fact", { entity, attribute });
  assert.equal(defaultClose["retiredFromCurrent"], true);
  await refuses("retire_fact", { entity, attribute }, "NothingToRetire");
  const early = await call("save_facts", {
    entity,
    changes: { ":example/early": "Before the epoch" },
    validFrom: "1969-12-31",
  });
  const cut = new URL(early["consoleUrl"]).searchParams;
  assert.equal(Number(cut.get("validAtMs")), Date.parse("1969-12-31T00:00:00.000Z"));
  const linked = await call("read_entity", {
    entity,
    basis: { position: early["position"], validAt: Number(cut.get("validAtMs")) },
  });
  assert(
    linked["facts"].some(
      (fact: { attribute: string; value: unknown }) =>
        fact.attribute === ":example/early" && fact.value === "Before the epoch",
    ),
  );
});

test("SDK registration and ordinal resolution use the same ordinary account rules", async (t) => {
  const { demo, call, refuses, validAt } = workingPlayground();
  t.after(() => demo.close());
  for (const id of ["seed-one", "seed-two", "sdk-team"]) {
    await registerPlaygroundAccount(demo.transact.bind(demo), id, id, validAt, {
      commandId: "register-" + id,
      actor: "proof",
    });
  }
  demo.connection.roster.push(
    { account: "seed-one", namespace: "acct/seed-one/", firstSubject: 1, subjects: 0 },
    { account: "seed-two", namespace: "acct/seed-two/", firstSubject: 1, subjects: 0 },
  );
  assert.deepEqual(
    (await call("list_accounts", {}))["accounts"].map((r: { account: string }) => r.account),
    ["seed-one", "seed-two", "sdk-team"],
  );
  await call("retire_fact", { entity: "acct/seed-one/directory", attribute: ":account/name" });
  await assert.rejects(demo.account(1), (e) => errorOf(e).error.code === "UnknownAccount");
  assert.equal((await demo.account(2)).account, "seed-two");
  assert.equal((await demo.account("2")).account, "seed-two");
  await assert.rejects(demo.account(3), (e) => errorOf(e).error.code === "UnknownAccount");
  await refuses("create_account", { account: "playground-internal", name: "Internal" }, "Reserved");
  await refuses(
    "create_subject",
    { account: "playground-internal", name: "Internal", status: "Active" },
    "Reserved",
  );
  await refuses(
    "save_facts",
    { entity: "acct/playground-internal/load:00000001", changes: { ":example/note": "blocked" } },
    "Reserved",
  );
  assert.throws(() =>
    registerPlaygroundAccount(
      demo.transact.bind(demo),
      "playground-internal",
      "Internal",
      validAt,
      {},
    ),
  );
});

test("numeric account selectors cannot authorize literal write prefixes", async (t) => {
  const { demo, call, refuses, all } = workingPlayground();
  t.after(() => demo.close());
  await call("create_account", { account: "seed-one", name: "First Seed" });
  demo.connection.roster.push({
    account: "seed-one",
    namespace: "acct/seed-one/",
    firstSubject: 1,
    subjects: 1,
  });
  assert.equal((await demo.account("01")).account, "seed-one");
  const created = await call("create_subject", { account: "1", name: "One", status: "Active" });
  assert.equal(created["subjectId"], "acct/seed-one/pl:00000002");
  const length = all.length;
  for (const prefix of ["1", "01", "2"]) {
    const entity = `acct/${prefix}/pl:00000002`;
    await refuses("save_facts", { entity, changes: { ":example/note": "note" } }, "UnknownAccount");
    await refuses(
      "correct_past_value",
      { entity, attribute: ":example/note", value: "note", validFrom: 0 },
      "UnknownAccount",
    );
    await refuses("retire_fact", { entity, attribute: ":example/note" }, "UnknownAccount");
  }
  assert.equal(all.length, length);
});

test("receipt lookup rejects feed filters before reading the transaction", async (t) => {
  const { demo, refuses } = workingPlayground();
  t.after(() => demo.close());
  const lookup = t.mock.method(demo, "lookupReceipt");
  for (const filter of [
    { entity: "acct/seed-one/pl:00000001" },
    { actor: "assistant" },
    { after: 0 },
    { before: 2 },
    { limit: 20 },
    { waitMs: 0 },
    { summary: false },
  ])
    await refuses("change_feed", { commandId: "proof-command", ...filter }, "InvalidInput");
  assert.equal(lookup.mock.callCount(), 0);
});

test("references are confined to the record account and the requested cut", async (t) => {
  const { demo, call, refuses, validAt, all } = workingPlayground();
  t.after(() => demo.close());
  await call("create_account", { account: "north-team", name: "North" });
  await call("create_account", { account: "south-team", name: "South" });
  const { subjectId: entity } = await call("create_subject", {
    account: "north-team",
    name: "Root",
    status: "Active",
  });
  const size = all.length;
  await refuses(
    "save_facts",
    {
      entity,
      changes: { ":example/related": { type: "ref", value: "acct/south-team/directory" } },
    },
    "AccountMismatch",
  );
  await refuses(
    "save_facts",
    {
      entity,
      validFrom: validAt - 1,
      changes: { ":example/related": { type: "ref", value: "acct/north-team/directory" } },
    },
    "UnknownReference",
  );
  assert.equal(all.length, size);
});

test("fact writes compare the caller's position and keep receipts on failed reads", async (t) => {
  const { demo, call, refuses, all } = workingPlayground();
  t.after(() => demo.close());
  const { entity, position } = await call("create_account", {
    account: "stale-team",
    name: "Field Team",
  });
  const attribute = ":example/note";
  const first = await call("save_facts", {
    entity,
    changes: { [attribute]: "first" },
    expectedPosition: position,
  });
  const size = all.length;
  for (const [tool, input] of [
    ["save_facts", { changes: { [attribute]: "stale" } }],
    ["retire_fact", { attribute }],
    ["correct_past_value", { attribute, value: "stale", validFrom: "2020-01-01" }],
  ] as const)
    await refuses(tool, { ...input, entity, expectedPosition: position }, "StaleSave");
  assert.equal(all.length, size);
  // Keep directory resolution available to the write path while the committed cut read fails.
  const reader = demo.writer.rows.bind(demo.writer);
  demo.reader.rows = async (db, args) =>
    args["pattern"] ? reader(db, args) : Promise.reject(new Error("Post-commit read failed"));
  const saved = await call("save_facts", {
    entity,
    changes: { [attribute]: "second" },
    expectedPosition: first["position"],
    commandId: "receipt-proof",
  });
  assert.equal(saved["receipt"].commandId, "receipt-proof");
  assert(saved["receipt"].position > first["position"]);
  assert.deepEqual(saved["verification"], { status: "unavailable" });
});

test("field history keeps the erased marker instead of exposing an underlying value", async (t) => {
  const { demo, call, all } = workingPlayground();
  t.after(() => demo.close());
  const { entity } = await call("create_account", { account: "history-team", name: "History" });
  const attribute = ":example/protected";
  await call("save_facts", { entity, changes: { [attribute]: "Example value" } });
  const index = all.findIndex((r) => r.attribute === attribute);
  const marker = {
    type: "erased",
    valueType: "string",
    erasedAt: 10,
    erasureTxId: "proof-removal",
  };
  all[index] = {
    ...all[index]!,
    value_type: "erased",
    value_string: null,
    value_json: JSON.stringify(marker),
  };
  const history = await call("field_history", { entity, attribute });
  assert.deepEqual(
    history["rows"].map((r: { value: unknown }) => r.value),
    [marker],
  );
  assert(!JSON.stringify(history["rows"]).includes("Example value"));
});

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

test("playground catalogue pairs all 29 sentences with inputs under the same tool names", () => {
  const connection = {
    playground: { validAt: Date.UTC(2020, 1, 10), earlyAt: Date.UTC(2020, 0, 6) },
    roster: [{ account: "sample", namespace: "acct/sample/", firstSubject: 1, subjects: 16 }],
  } as Connection;
  const standard = catalogue().tools;
  const playground = catalogue(undefined, connection).tools;
  assert.equal(playground.length, 29);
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
