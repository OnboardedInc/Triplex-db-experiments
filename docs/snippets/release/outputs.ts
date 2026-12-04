import assert from "node:assert/strict";
import { EntityId, KvTriples, Triples, type DatalogQuery } from "@triplex-build/triplex";
import { Attribute, EntityType } from "@triplex-build/triplex/config";
import { Effect } from "effect";

const Subject = EntityType.make("PlaygroundSubject", {
  attributes: {
    note: Attribute.use(Attribute.text(":subject/note")),
    status: Attribute.use(Attribute.text(":subject/status"), { required: true }),
  },
});
const subject = EntityId.make("acct/deep-1/pl:00000001");
const validAt = Date.UTC(2020, 1, 11);
const { note, status } = Subject.attributes;
const query: DatalogQuery = {
  find: ["?field", "?value"],
  where: [[subject, "?field", "?value"]],
  orderBy: [{ variable: "?field", direction: "asc" }],
};
const read = { basis: { validAt }, includeBasis: true, pageSize: 1 };

const example = Effect.gen(function* () {
  const store = yield* Triples;
  const seed = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      entityType: Subject.entityType,
      ...note.assertion("Synthetic walkthrough", { validFrom: validAt }),
    },
    {
      op: "assert",
      entityId: subject,
      entityType: Subject.entityType,
      ...status.assertion("Active", { validFrom: validAt }),
    },
  ]);
  // [DX-DOC3] Why: keep the earlier read at its original commit.
  // Rejected: using a timestamp (two commits can have the same time).
  const earlierPage = yield* store.query(query, read);
  const earlierCursor = earlierPage.nextCursor;
  assert(earlierCursor);
  assert.equal(earlierPage.basis?.recordedPosition, seed.position);

  const commandId = "docs-status";
  const priorStatus = seed.triples.find((fact) => fact.attribute === status.key);
  assert(priorStatus);
  const saveCommand = store.transact(
    [
      { op: "retract", id: priorStatus.id },
      {
        op: "assert",
        entityId: subject,
        entityType: Subject.entityType,
        ...status.assertion("Review", { validFrom: validAt }),
      },
    ],
    {
      commandId,
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: seed.triples.map((fact) => fact.id) },
      ],
    },
  );
  const save = yield* saveCommand;
  const duplicate = yield* Effect.flip(saveCommand);
  assert.equal(duplicate._tag, "CommandAlreadyCommittedError");
  const receipt = yield* store.transactionByCommand(commandId);
  assert(receipt);
  assert.equal(receipt.txId, save.txId);
  assert.equal(receipt.position, save.position);

  const current = yield* store.queryAll(query, read);
  const earlier = yield* store.query(query, { ...read, cursor: earlierCursor });
  assert.equal(current.basis?.recordedPosition, receipt.position);
  assert.equal(earlier.basis?.recordedPosition, seed.position);
  assert.deepEqual(earlier.results, [{ "?field": status.key, "?value": "Active" }]);
  const currentStatus = current.results.find((row) => row["?field"] === status.key)?.["?value"];
  const earlierStatus = earlier.results[0]?.["?value"];
  assert.equal(currentStatus, "Review");

  return { receiptPosition: receipt.position, current: currentStatus, earlier: earlierStatus };
});

const result = await Effect.runPromise(example.pipe(Effect.provide(KvTriples.layer)));
console.log(JSON.stringify(result));
