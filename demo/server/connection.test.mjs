import assert from "node:assert/strict";
import test from "node:test";
import { connectionFromReady, readReady } from "./connection.mjs";

// The SRV2 readiness reproduction emitted these fields with the old roster keys.
const readyV1 = {
  version: "triplex-demo-ready/1",
  kind: "1b",
  prefix: "review",
  database: "s2-dGVzdA",
  scope: "test",
  writePort: 0,
  readPort: 0,
  workingCopy: true,
  head: 1,
  physicalT: 2,
  recordsAtBringUp: 3,
  sealed: {},
  roster: [{ account: "example", namespace: "acct/example/", firstPerson: 0, people: 9 }],
  clocks: null,
  loaderPositionRows: true,
  memory: {},
  pinnedReads: {},
  questionRoutes: {},
  workingCopyMadeAt: null,
  freshCopy: true,
  scorecardCheck: "skipped",
  startedAt: new Date(0).toISOString(),
  stepSeconds: {},
};
const newRoster = [
  { account: "example", namespace: "acct/example/", firstSubject: 0, subjects: 9 },
];
const readyV2 = { ...readyV1, version: "triplex-demo-ready/2", roster: newRoster };

for (const ready of [readyV1, readyV2]) {
  test(`converts ${ready.version} to a v2 Console connection`, () => {
    const adapted = readReady(JSON.stringify(ready));
    const connection = connectionFromReady(
      adapted,
      "http://127.0.0.1:3001",
      "http://127.0.0.1:3002",
    );
    assert.deepEqual(connection.roster, newRoster);
    assert.equal(connection.version, "triplex-demo-connection/2");
    assert.equal(connection.subjectAttributeNamespace, "person");
    assert.equal(connection.database, ready.database);
    assert.equal(connection.scope, ready.scope);
    assert.equal(connection.headAtBringUp, ready.head);
    assert.equal(connection.physicalTAtBringUp, ready.physicalT);
    assert.equal(connection.recordsAtBringUp, ready.recordsAtBringUp);
    assert.equal(connection.loaderPositionRows, true);
    assert.equal(connection.readyAt, ready.startedAt);
  });
}

test("rejects data that does not match its readiness version", () => {
  assert.throws(
    () => readReady(JSON.stringify({ ...readyV2, roster: readyV1.roster })),
    /Invalid subject roster/,
  );
});
