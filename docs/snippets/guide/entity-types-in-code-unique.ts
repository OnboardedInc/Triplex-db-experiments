import { EntityId, KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, EntityType, GraphConstraint } from "@triplex-build/triplex/config";
import { Effect } from "effect";

// #region unique
const Badge = EntityType.make("Badge", {
  attributes: {
    code: Attribute.use(Attribute.text(":badge/code"), { required: true, unique: true }),
  },
});
for (const rule of Badge.constraints) console.log(rule.key);

const enforce = GraphConstraint.enforcement(Badge.constraints);
const badge = (n: number) =>
  [
    {
      op: "assert",
      entityId: EntityId.make(`acct/deep-1/badge:0000000${n}`),
      entityType: Badge.entityType,
      ...Badge.code.assertion("B-100"),
    },
  ] as const;

const session = Effect.gen(function* () {
  const store = yield* Triples;
  console.log((yield* store.transact(badge(1), { enforce })).position);
  const taken = yield* Effect.flip(store.transact(badge(2), { enforce }));
  if (taken._tag === "ConstraintViolationError") {
    for (const v of taken.violations) console.log(v.code, "-", v.message);
  }
});
// #endregion unique

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
