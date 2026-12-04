import {
  EntityId,
  KvTriples,
  Triples,
  datetime,
  integer,
  string,
  type DatalogQuery,
} from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
// Midnight UTC on a day in 2020, in milliseconds, and the reverse for printing.
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const date = (time: number) => new Date(time).toISOString().slice(0, 10);

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region setup
  const saved = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Review"),
      validFrom: day(1, 6),
    },
  ]);
  console.log(saved.position);
  // #endregion setup

  // #region decide
  const statusQuery: DatalogQuery = {
    find: ["?status"],
    where: [[subject, ":subject/status", "?status"]],
  };
  const read = yield* store.queryAll(statusQuery, {
    basis: { validAt: day(2, 3) },
    includeBasis: true,
  });
  if (read.basis === undefined) throw new Error("Asked for the basis but got none");
  const held = read.results.some((row) => row["?status"] === "Review");
  const decision = {
    outcome: held ? "hold start" : "clear",
    position: read.basis.recordedPosition,
    validAt: read.basis.validAt,
  };
  console.log(decision.outcome, decision.position, date(decision.validAt));
  // #endregion decide

  // #region record
  const decisionId = EntityId.make("acct/deep-1/pl:00000001/decision:1");
  const recordDecision = () =>
    store.transact(
      [
        {
          op: "assert",
          entityId: decisionId,
          attribute: ":decision/outcome",
          value: string(decision.outcome),
        },
        {
          op: "assert",
          entityId: decisionId,
          attribute: ":decision/read-position",
          value: integer(String(decision.position)),
        },
        {
          op: "assert",
          entityId: decisionId,
          attribute: ":decision/valid-at",
          value: datetime(decision.validAt),
        },
      ],
      { actor: "start-date-check", commandId: "start-check:00000001:2020-02-03" },
    );
  const recorded = yield* recordDecision();
  console.log(recorded.position);
  // #endregion record

  // #region retry
  // The check stopped before it saw the receipt, and runs again with the same command ID.
  const retried = yield* Effect.flip(recordDecision());
  console.log(retried._tag, yield* store.currentPosition());
  // #endregion retry

  // #region stale
  const before = yield* store.currentPosition();
  // Another part of the application saves at exactly the wrong moment.
  yield* store.transact([
    { op: "retract-pattern", pattern: { entityId: subject, attribute: ":subject/status" } },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Active"),
      validFrom: day(2, 10),
    },
  ]);
  const after = yield* store.queryAll(statusQuery, {
    basis: { validAt: day(2, 11) },
    includeBasis: true,
  });
  console.log(before, after.basis?.recordedPosition, after.results.map((row) => row["?status"]));
  // #endregion stale
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
