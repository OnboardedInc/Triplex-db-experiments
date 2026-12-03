import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region two
  const inDeep = EntityId.make("acct/deep-1/pl:00000001");
  const inWide = EntityId.make("acct/wide-2/pl:00000001");

  const deep = yield* store.transact([
    { op: "assert", entityId: inDeep, attribute: ":person/status", value: string("Review") },
  ]);
  const wide = yield* store.transact([
    { op: "assert", entityId: inWide, attribute: ":person/status", value: string("Active") },
  ]);
  console.log(deep.position, wide.position);
  // #endregion two

  // #region read
  const value = (id: EntityId) =>
    Effect.map(store.entity(id), (facts) => facts.map((fact) => fact.value));
  console.log(yield* value(inDeep));
  console.log(yield* value(inWide));
  // #endregion read

  // #region unchecked
  const made = yield* store.transact([
    {
      op: "assert",
      entityId: EntityId.make("acct/no-such-account/pl:00000001"),
      attribute: ":person/status",
      value: string("Review"),
    },
  ]);
  console.log(made.position);
  // #endregion unchecked
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
