import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const date = (time: number) => new Date(time).toISOString().slice(0, 10);

// #region helpers
const status = (value: string, validFrom: number, validTo?: number) =>
  ({
    op: "assert",
    entityId: subject,
    attribute: ":person/status",
    value: string(value),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const read = (basis: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts.map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );

  // #region start
  const first = yield* store.transact([status("Review", day(1, 6))]);
  console.log(yield* read({ validAt: day(2, 5) }));
  // #endregion start
  yield* Effect.sleep("5 millis");

  // #region naive
  const naive = yield* store.transact([status("Active", day(2, 3))]);
  console.log(yield* read({ validAt: day(2, 5) }));
  // #endregion naive

  // #region undo
  const mistake = naive.triples[0];
  if (!mistake) throw new Error("The save added no fact");
  yield* store.transact([{ op: "retract", id: mistake.id }]);
  console.log(yield* read({ validAt: day(2, 5) }));
  // #endregion undo
  yield* Effect.sleep("5 millis");

  // #region correct
  const live = yield* store.entity(subject, { validAt: day(2, 5) });
  const old = live[0];
  if (!old) throw new Error("The status fact is missing");
  const correction = yield* store.transact(
    [
      { op: "retract", id: old.id },
      status("Review", day(1, 6), day(2, 3)),
      status("Active", day(2, 3)),
    ],
    {
      commandId: "correct-status-0001",
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: live.map((fact) => fact.id) },
      ],
    },
  );
  console.log({ facts: correction.triples.length, retracted: correction.retracted });
  // #endregion correct

  // #region after
  console.log(yield* read({ validAt: day(2, 5) }));
  console.log(yield* read({ validAt: day(1, 20) }));
  // #endregion after

  // #region before
  console.log(yield* read({ validAt: day(2, 5), recordedAt: first.instant }));
  // #endregion before

  // #region retire
  const current = yield* store.entity(subject, { validAt: day(3, 1) });
  const active = current[0];
  if (!active) throw new Error("The status fact is missing");
  yield* store.transact([
    { op: "retract", id: active.id },
    status("Active", active.validFrom, day(3, 1)),
  ]);
  console.log(yield* read({ validAt: day(3, 2) }));
  console.log(yield* read({ validAt: day(2, 20) }));
  // #endregion retire

  // #region history
  const rows = yield* store.history(subject);
  for (const row of rows) {
    console.log(
      row.value.type === "string" ? row.value.value : row.value.type,
      "valid",
      date(row.validFrom),
      "to",
      Option.match(row.validTo, { onNone: () => "open", onSome: date }),
      Option.isSome(row.retractedAt) ? "(retracted)" : "(live)",
    );
  }
  // #endregion history
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
