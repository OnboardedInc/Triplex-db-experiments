import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region first
  const subject = EntityId.make("acct/deep-1/pl:00000001");

  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":person/status", value: string("Review") },
  ]);

  const facts = yield* store.entity(subject);
  console.log(facts.length, facts[0]?.attribute, facts[0]?.value);
  // #endregion first

  // #region second
  yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":person/note",
      value: string("Waiting for a form"),
    },
  ]);

  for (const fact of yield* store.entity(subject)) {
    console.log(fact.attribute, "=", fact.value.type === "string" ? fact.value.value : fact.value);
  }
  // #endregion second

  // #region unknown
  const nobody = yield* store.entity(EntityId.make("acct/deep-1/pl:99999999"));
  console.log(nobody);
  // #endregion unknown

  // #region other
  const other = EntityId.make("acct/deep-1/pl:00000002");
  yield* store.transact([
    { op: "assert", entityId: other, attribute: ":person/status", value: string("Active") },
  ]);
  console.log((yield* store.entity(other)).length, (yield* store.entity(subject)).length);
  // #endregion other
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
