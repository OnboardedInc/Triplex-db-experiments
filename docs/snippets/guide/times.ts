import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

// #region helpers
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const status = (basis: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((item) => item.attribute === ":person/status")
        .map((item) => (item.value.type === "string" ? item.value.value : item.value.type)),
    );

  // #region first
  const first = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":person/status",
      value: string("Review"),
      validFrom: day(1, 6),
    },
  ]);
  console.log(yield* status({ validAt: day(1, 20) }));
  console.log(yield* status({ validAt: day(1, 1) }));
  // #endregion first
  yield* Effect.sleep("5 millis");

  // #region open
  const [review] = yield* store.entity(subject, { validAt: day(1, 20) });
  console.log(review?.validFrom === day(1, 6), review && Option.isNone(review.validTo));
  // #endregion open

  // #region second
  if (!review) throw new Error("The status fact is missing");
  const second = yield* store.transact([
    { op: "retract", id: review.id },
    {
      op: "assert",
      entityId: subject,
      attribute: ":person/status",
      value: string("Review"),
      validFrom: day(1, 6),
      validTo: day(2, 10),
    },
    {
      op: "assert",
      entityId: subject,
      attribute: ":person/status",
      value: string("Active"),
      validFrom: day(2, 10),
    },
  ]);
  console.log(first.position, second.position);
  // #endregion second

  // #region valid
  console.log(yield* status({ validAt: day(1, 20) }));
  console.log(yield* status({ validAt: day(2, 9) }));
  console.log(yield* status({ validAt: day(2, 10) }));
  console.log(yield* status({ validAt: day(2, 11) }));
  // #endregion valid

  // #region recorded
  console.log(yield* status({ validAt: day(2, 11), recordedAt: first.instant }));
  console.log(yield* status({ validAt: day(2, 11), recordedAt: second.instant }));
  // #endregion recorded

  // #region default
  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":person/note", value: string("Form received") },
  ]);
  const notes = (basis?: TemporalBasis) =>
    Effect.map(
      store.entity(subject, basis),
      (facts) => facts.filter((item) => item.attribute === ":person/note").length,
    );
  console.log(yield* notes());
  console.log(yield* notes({ validAt: day(2, 11) }));
  // #endregion default
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
