import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);

const program = Effect.gen(function* () {
  const store = yield* Triples;
  const status = (basis: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) => {
      const value = facts[0]?.value;
      return value?.type === "string" ? value.value : "no value";
    });

  // First save: the status is Review from January 6.
  const first = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":person/status",
      value: string("Review"),
      validFrom: day(1, 6),
    },
  ]);
  yield* Effect.sleep("5 millis");

  // Second save, recorded later: Review ends on February 10 and Active starts.
  const [review] = yield* store.entity(subject, { validAt: day(2, 11) });
  if (!review) throw new Error("The status fact is missing");
  yield* store.transact([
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

  console.log("valid January 1:   ", yield* status({ validAt: day(1, 1) }));
  console.log("valid January 20:  ", yield* status({ validAt: day(1, 20) }));
  console.log("valid February 11: ", yield* status({ validAt: day(2, 11) }));
  console.log(
    "valid February 11, as recorded after the first save:",
    yield* status({ validAt: day(2, 11), recordedAt: first.instant }),
  );
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
