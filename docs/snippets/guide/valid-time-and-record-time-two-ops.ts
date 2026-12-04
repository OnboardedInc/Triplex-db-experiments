import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const status = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === ":subject/status")
        .map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );

  const first = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Review"),
      validFrom: day(1, 6),
    },
  ]);
  yield* Effect.sleep("5 millis");

  // #region two
  // Replace the value the way the last page did: withdraw the old fact
  // and add the new one, with no closed copy of Review.
  const [review] = first.triples;
  if (!review) throw new Error("The status fact is missing");
  yield* store.transact([
    { op: "retract", id: review.id },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Active"),
      validFrom: day(2, 10),
    },
  ]);
  console.log(yield* status({ validAt: day(1, 20) }));
  console.log(yield* status({ validAt: day(2, 11) }));
  console.log(yield* status({ validAt: day(1, 20), recordedAt: first.instant }));
  // #endregion two
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
