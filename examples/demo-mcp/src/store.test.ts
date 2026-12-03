import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { releaseAttributeKey } from "../../shared/console-attributes.ts";
import { DemoError } from "./errors.ts";
import { adaptExample } from "./query.ts";
import { Demo, loadConnection, type Connection, type Target } from "./store.ts";

test("release attribute names start with a letter after the slash", () => {
  assert.equal(releaseAttributeKey.test(":subject/note"), true);
  assert.equal(releaseAttributeKey.test(":subject/1"), false);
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
