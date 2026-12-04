import { EntityId, KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, ConfigStore, EntityType, GraphConstraint } from "@triplex-build/triplex/config";
import { Effect, Layer } from "effect";

// #region types
const Reviewer = EntityType.make("Reviewer", {
  attributes: {
    name: Attribute.use(Attribute.text(":reviewer/name"), { required: true }),
  },
});
const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Attribute.enumOf(":review/outcome", ["pending", "approved"]), {
      required: true,
    }),
    reviewer: Attribute.use(Attribute.ref(":review/reviewer", Reviewer), { required: true }),
  },
});
for (const rule of Review.constraints) console.log(rule.key);
// #endregion types

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const store = yield* Triples;

  // #region dangling
  const missing = yield* Effect.flip(
    config.commit({ label: "reviews-3", objects: yield* Review.nodes, ref: "test" }),
  );
  console.log(missing._tag);
  console.log(missing.message);
  // #endregion dangling

  // #region both
  const release = yield* config.commit({
    label: "reviews-3",
    objects: [...(yield* Reviewer.nodes), ...(yield* Review.nodes)],
    ref: "test",
  });
  console.log(release.snapshot.label, release.transaction.position);
  // #endregion both

  const enforce = GraphConstraint.enforcement([...Review.constraints, ...Reviewer.constraints]);
  const review = EntityId.make("acct/deep-1/review:00000001");
  const ana = EntityId.make("acct/deep-1/reviewer:00000001");
  const reviewFacts = [
    {
      op: "assert",
      entityId: review,
      entityType: "Review",
      ...Review.outcome.assertion("pending"),
    },
    { op: "assert", entityId: review, entityType: "Review", ...Review.reviewer.assertion(ana) },
  ] as const;

  // #region dangling-save
  const nobody = yield* Effect.flip(store.transact(reviewFacts, { enforce }));
  if (nobody._tag === "ConstraintViolationError") {
    for (const v of nobody.violations) console.log(v.code, "-", v.message);
  }
  // #endregion dangling-save

  // #region together
  const saved = yield* store.transact(
    [
      { op: "assert", entityId: ana, entityType: "Reviewer", ...Reviewer.name.assertion("Ana") },
      ...reviewFacts,
    ],
    { configSnapshot: release.snapshot.id, enforce },
  );
  console.log(saved.position, saved.triples.length);
  // #endregion together
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
