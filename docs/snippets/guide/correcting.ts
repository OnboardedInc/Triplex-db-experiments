import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

// #region helpers
const subject = EntityId.make("acct/deep-1/pl:00000001");

// Midnight UTC on a day in 2020, in milliseconds, and back again for printing.
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const date = (time: number) => new Date(time).toISOString().slice(0, 10);

// An assert operation for subject 1's status, valid from one day and, if given, up to another.
const statusFact = (value: string, validFrom: number, validTo?: number) =>
  ({
    op: "assert",
    entityId: subject,
    attribute: ":subject/status",
    value: string(value),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region reader
  // The subject's status values, read at the basis we pass in.
  const status = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === ":subject/status")
        .map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );
  // #endregion reader

  // #region start
  yield* store.transact([statusFact("Review", day(1, 6))]);
  const [review] = yield* store.entity(subject, { validAt: day(1, 20) });
  if (!review) throw new Error("The status fact is missing");
  const second = yield* store.transact([
    { op: "retract", id: review.id },
    statusFact("Review", day(1, 6), day(2, 10)),
    statusFact("Active", day(2, 10)),
  ]);
  console.log(yield* status({ validAt: day(2, 1) }));
  console.log(yield* status({ validAt: day(2, 5) }));
  console.log(yield* status({ validAt: day(2, 11) }));
  // #endregion start
  yield* Effect.sleep("5 millis");

  // #region naive
  const naive = yield* store.transact([statusFact("Active", day(2, 3))]);
  console.log(yield* status({ validAt: day(2, 5) }));
  console.log(yield* status({ validAt: day(2, 11) }));
  // #endregion naive
  yield* Effect.sleep("5 millis");

  // #region undo
  const mistake = naive.triples[0];
  if (!mistake) throw new Error("The save added no fact");
  const undo = yield* store.transact([{ op: "retract", id: mistake.id }]);
  console.log({ position: undo.position, retracted: undo.retracted });
  console.log(yield* status({ validAt: day(2, 5) }));
  // #endregion undo
  yield* Effect.sleep("5 millis");

  // #region find
  const [wrong] = yield* store.entity(subject, { validAt: day(2, 3) });
  if (!wrong) throw new Error("No status covers February 3");
  console.log(
    wrong.value.type === "string" ? wrong.value.value : wrong.value.type,
    "valid",
    date(wrong.validFrom),
    "to",
    Option.match(wrong.validTo, { onNone: () => "open", onSome: date }),
  );
  // #endregion find

  // #region correct
  const correction = yield* store.transact(
    [
      { op: "retract", id: wrong.id },
      statusFact("Review", wrong.validFrom, day(2, 3)),
      statusFact("Active", day(2, 3), Option.getOrUndefined(wrong.validTo)),
    ],
    {
      commandId: "correct-status-2020-02-03",
      preconditions: [{ _tag: "TripleLive", id: wrong.id }],
    },
  );
  console.log({
    position: correction.position,
    facts: correction.triples.length,
    retracted: correction.retracted,
  });
  // #endregion correct

  // #region after
  console.log(yield* status({ validAt: day(2, 1) }));
  console.log(yield* status({ validAt: day(2, 5) }));
  console.log(yield* status({ validAt: day(2, 11) }));
  // #endregion after

  // #region seam
  for (const validAt of [day(2, 10) - 1, day(2, 10)]) {
    const [fact] = yield* store.entity(subject, { validAt });
    if (!fact) continue;
    console.log(
      new Date(validAt).toISOString(),
      "is covered by the fact valid",
      date(fact.validFrom),
      "to",
      Option.match(fact.validTo, { onNone: () => "open", onSome: date }),
    );
  }
  // #endregion seam

  // #region before
  for (const [name, receipt] of [
    ["the second save", second],
    ["the mistaken save", naive],
    ["the undo", undo],
    ["the correction", correction],
  ] as const) {
    const values = yield* status({ validAt: day(2, 5), recordedAt: receipt.instant });
    console.log(`February 5, as recorded after ${name}:`, values);
  }
  // #endregion before
  yield* Effect.sleep("5 millis");

  // #region retire
  const [active] = yield* store.entity(subject, { validAt: day(3, 1) });
  if (!active) throw new Error("No status covers March 1");
  const retirement = yield* store.transact(
    [
      { op: "retract", id: active.id },
      statusFact("Active", active.validFrom, day(3, 1)),
    ],
    {
      commandId: "retire-status-2020-03-01",
      preconditions: [{ _tag: "TripleLive", id: active.id }],
    },
  );
  console.log({ position: retirement.position, retracted: retirement.retracted });
  console.log(yield* status({ validAt: day(2, 20) }));
  console.log(yield* status({ validAt: day(3, 2) }));
  console.log(yield* status());
  // #endregion retire

  // #region history
  const { transactions } = yield* store.transactionsForEntity(subject);
  const positionOf = new Map<string, number>(transactions.map((tx) => [tx.txId, tx.position]));
  const at = (txId: Option.Option<string>) =>
    Option.match(txId, { onNone: () => "-", onSome: (id) => String(positionOf.get(id)) });
  const rows = [...(yield* store.history(subject))].sort((a, b) => a.recordedAt - b.recordedAt);
  for (const row of rows) {
    console.log(
      row.value.type === "string" ? row.value.value : row.value.type,
      date(row.validFrom),
      "to",
      Option.match(row.validTo, { onNone: () => "open      ", onSome: date }),
      "| added at",
      at(row.txId),
      "| withdrawn at",
      at(row.retractTxId),
    );
  }
  // #endregion history
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
