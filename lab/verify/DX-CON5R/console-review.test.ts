import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Demo } from "../../../examples/demo-mcp/src/store.ts";
import { errorOf, runTool } from "../../../examples/demo-mcp/src/tools.ts";

const validAt = Date.UTC(2020, 1, 11);

// [DX-CON5R] Why: run Console dispatch with a deterministic commit boundary.
// Rejected: replacing the launcher holder (it would change the lab's ownership rules).
function fixture(t: TestContext, beforeCommit: (count: number) => Promise<void> = async () => {}) {
  const scope = '["triplex-scope-v1","test","test","console-review",0]';
  const demo = new Demo({
    version: "triplex-demo-connection/2",
    kind: "toy",
    playground: { validAt },
    database: "s2-" + Buffer.from(scope).toString("base64url"),
    scope,
    writeUrl: "http://.:1",
    readUrl: "http://.:1",
    workingCopy: true,
    recordsAtBringUp: 0,
    headAtBringUp: 0,
    physicalTAtBringUp: 0,
    sealed: { head: 0, physicalT: 0, records: 0 },
    roster: [],
    clocks: null,
    connectedAt: "",
  });
  t.after(() => demo.close());
  type Row = Awaited<ReturnType<Demo["reader"]["rows"]>>[number];
  const facts: Row[] = [];
  let position = 0;
  let attempts = 0;
  const rows: Demo["reader"]["rows"] = async (_db, { entityIds, basis, pattern, history }) =>
    facts.filter((row) => {
      const p = basis?.recordedPosition ?? position;
      const at = basis?.validAt;
      return (
        entityIds?.includes(row.entity_id) &&
        (pattern?.attribute === undefined || row.attribute === pattern.attribute) &&
        row.recorded_position <= p &&
        (history || row.retracted_position === null || row.retracted_position > p) &&
        (at === undefined || (row.valid_from <= at && (row.valid_to === null || at < row.valid_to)))
      );
    });
  demo.reader.rows = demo.writer.rows = rows;
  demo.writer.erasureFrontier = async () => ({
    database: demo.db,
    protected: false,
    seq: 0,
    erased: {},
  });
  demo.writer.basis = async () => ({
    position: { t: "long", v: String(position) },
    t: { t: "long", v: String(position) },
    recordedAt: null,
    schemaHash: "",
  });
  demo.head = async () => ({ position, t: String(position) });
  demo.reader.listIds = async (db, request) => {
    const p = request.basis?.recordedPosition ?? position;
    const base = `acct/${request.account}/`;
    const ids = [
      ...new Set(facts.filter((row) => row.recorded_position <= p).map((row) => row.entity_id)),
    ]
      .filter((id) => id.startsWith(base + (request.prefix ?? "")))
      .filter((id) => !request.shape || /^pl:\d{8}$/.test(id.slice(base.length)))
      .sort();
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
  const commit: Demo["transact"] = async (ops, meta) => {
    await beforeCommit(++attempts);
    for (const check of meta.preconditions ?? []) {
      assert.equal(check._tag, "EntityState");
      if (check._tag !== "EntityState") continue;
      const ids = facts
        .filter((row) => row.entity_id === check.entityId && row.retracted_position === null)
        .map((row) => row.id)
        .sort();
      if (ids.join() !== [...check.tripleIds].sort().join())
        throw Object.assign(new Error("Record changed"), { _tag: "TransactionConflictError" });
    }
    const p = ++position;
    for (const op of ops) {
      if (op.op === "retract") {
        const row = facts.find((row) => row.id === op.id);
        assert(row);
        row.retracted_position = row.retracted_at = p;
        continue;
      }
      assert.equal(op.op, "assert");
      if (op.op !== "assert") continue;
      const value = op.value;
      facts.push({
        id: String(facts.length).padStart(26, "0"),
        entity_id: op.entityId,
        entity_type: op.entityType ?? null,
        attribute: op.attribute,
        value_type: value.type,
        value_string: ["string", "ref", "integer"].includes(value.type)
          ? String(value.value)
          : null,
        value_number: value.type === "number" ? value.value : null,
        value_boolean: value.type === "boolean" ? Number(value.value) : null,
        value_datetime: value.type === "datetime" ? value.value : null,
        value_json: null,
        valid_from: op.validFrom ?? validAt,
        valid_to: op.validTo ?? null,
        recorded_position: p,
        recorded_at: p,
        retracted_at: null,
        retracted_position: null,
        tx_id: `review-${p}`,
        created_by: null,
        retract_tx_id: null,
        schema_version: null,
      });
    }
    return { txId: `review-${p}`, position: p, instant: p } as Awaited<
      ReturnType<Demo["transact"]>
    >;
  };
  demo.transact = commit;
  return {
    demo,
    facts,
    attempts: () => attempts,
    call: (name: string, input: object) =>
      runTool(name, input, "proof", demo) as Promise<Record<string, any>>,
  };
}

test("simultaneous account creation keeps one directory, one entry and one receipt", async (t) => {
  const bothArrived = Promise.withResolvers<void>();
  const { call, facts, attempts } = fixture(t, async (count) => {
    if (count === 2) bothArrived.resolve();
    await bothArrived.promise;
  });
  const account = "review-team";
  const results = await Promise.allSettled(
    ["First team", "Second team"].map((name) => call("create_account", { account, name })),
  );
  assert.equal(attempts(), 2);
  const successes = results.filter((r) => r.status === "fulfilled");
  const refusals = results.filter((r) => r.status === "rejected");
  assert.equal(successes.length, 1);
  assert.equal(refusals.length, 1);
  assert.equal(errorOf(refusals[0]!.reason).error.code, "AlreadyExists");
  const [{ value: winner }] = successes;
  assert.equal(winner!.receipt.txId, "review-1");
  assert.equal(winner!.readbackMatches, true);
  assert.equal(facts.length, 2);
  assert(facts.every((row) => row.recorded_position === winner!.receipt.position));
  const roster = await call("list_accounts", {});
  assert.equal(roster.position, winner!.receipt.position);
  assert.deepEqual(
    roster.accounts.map(({ name, subjects }: { name: string; subjects: number }) => [
      name,
      subjects,
    ]),
    [[winner!.name, 0]],
  );
});

test("the allocator exposes the last eight-digit number and refuses an exhausted range", async (t) => {
  const { demo } = fixture(t);
  assert.equal(await demo.nextSubjectNumber("review-team", 99_999_999), 99_999_999);
  await assert.rejects(
    demo.nextSubjectNumber("review-team", 100_000_000),
    /no free subject numbers/,
  );
});

test("a dated write link retains the exact valid cut before the epoch", async (t) => {
  const { call } = fixture(t);
  const account = "review-team";
  await call("create_account", { account, name: "Field Team" });
  const { subjectId: entity } = await call("create_subject", {
    account,
    name: "First",
    status: "Active",
  });
  const result = await call("save_facts", {
    entity,
    changes: { ":example/note": "A dated observation" },
    validFrom: -1.25,
  });
  const params = new URL(result.consoleUrl).searchParams;
  const linked = params.has("validAtMs")
    ? Number(params.get("validAtMs"))
    : Date.parse(params.get("valid")!);
  assert.equal(result.readBasis.validAt, -1.25);
  assert.equal(linked, result.readBasis.validAt);
});

test("a datetime with an explicit offset round trips as the same instant", async (t) => {
  const { call } = fixture(t);
  const account = "review-team";
  const { entity } = await call("create_account", { account, name: "Field Team" });
  const result = await call("save_facts", {
    entity,
    changes: {
      ":example/instant": { type: "datetime", value: "2020-02-11T07:30:25.123+05:30" },
    },
  });
  assert.deepEqual(result.readback[":example/instant"], [Date.UTC(2020, 1, 11, 2, 0, 25, 123)]);
  assert.equal(result.readbackMatches, true);
  assert.equal(result.receipt.position, result.readBasis.recordedPosition);
});

test("a committed account still returns its receipt when read-back is unavailable", async (t) => {
  const { demo, call, facts } = fixture(t);
  demo.reader.rows = async () => {
    throw new Error("Fixture read peer unavailable");
  };
  const result = await call("create_account", { account: "review-team", name: "Field Team" }).catch(
    (error: Error) => ({ readBackError: error.message, receipt: undefined }),
  );
  assert.equal(facts.length, 2);
  assert.equal(result.receipt?.txId, "review-1", JSON.stringify(result));
});
