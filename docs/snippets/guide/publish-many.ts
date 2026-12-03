import { EntityId, KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, EntityType, GraphConstraint } from "@triplex-build/triplex/config";
import { Effect } from "effect";

// #region many
const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Attribute.enumOf(":review/outcome", ["pending", "approved"]), {
      required: true,
    }),
    tag: Attribute.use(Attribute.text(":review/tag"), { cardinality: "many" }),
  },
});
for (const rule of Review.constraints) console.log(rule.key);
// #endregion many

const session = Effect.gen(function* () {
  const store = yield* Triples;
  // #region many-save
  const review = EntityId.make("acct/deep-1/review:00000001");
  const saved = yield* store.transact(
    [
      {
        op: "assert",
        entityId: review,
        entityType: "Review",
        ...Review.outcome.assertion("pending"),
      },
      { op: "assert", entityId: review, entityType: "Review", ...Review.tag.assertion("payroll") },
      { op: "assert", entityId: review, entityType: "Review", ...Review.tag.assertion("urgent") },
    ],
    { enforce: GraphConstraint.enforcement(Review.constraints) },
  );
  console.log(
    saved.position,
    saved.triples.map((fact) => fact.value.value),
  );
  // #endregion many-save
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
