import { EntityId, KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, ConfigStore, EntityType, GraphConstraint } from "@triplex-build/triplex/config";
import { Effect, Layer } from "effect";

// #region define
const Outcome = Attribute.enumOf(":review/outcome", ["pending", "approved"]);
const Note = Attribute.text(":review/note");

const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    note: Attribute.use(Note),
  },
});
console.log(Review.entityType, Object.keys(Review.attributes));
// #endregion define

// #region assertion
console.log(Review.outcome.assertion("pending"));
// @ts-expect-error "rejected" is not one of the listed values
Review.outcome.assertion("rejected");
// #endregion assertion

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const store = yield* Triples;

  // #region release
  const release = yield* config.commit({
    label: "reviews-1",
    objects: yield* Review.nodes,
    ref: "test",
  });
  console.log(
    release.snapshot.label,
    release.snapshot.id.slice(0, 7) + "...",
    release.transaction.position,
  );
  // #endregion release

  // #region refs
  console.log((yield* config.resolveRef("test"))?.label);
  console.log((yield* config.resolveRef("live"))?.label);
  // #endregion refs

  // #region live
  yield* config.setRef("live", release.snapshot.id);
  console.log((yield* config.resolveRef("live"))?.label);
  // #endregion live

  // #region save
  const review = EntityId.make("acct/deep-1/review:00000001");
  const saved = yield* store.transact(
    [
      {
        op: "assert",
        entityId: review,
        entityType: Review.entityType,
        ...Review.outcome.assertion("pending"),
      },
    ],
    {
      commandId: "review-0001",
      configSnapshot: release.snapshot.id,
      enforce: GraphConstraint.enforcement(Review.constraints),
    },
  );
  console.log(saved.position, saved.triples.length);
  // #endregion save

  // #region refused
  const incomplete = [
    {
      op: "assert",
      entityId: EntityId.make("acct/deep-1/review:00000002"),
      entityType: Review.entityType,
      ...Review.note.assertion("No outcome yet"),
    },
  ] as const;
  const refused = yield* Effect.flip(
    store.transact(incomplete, { enforce: GraphConstraint.enforcement(Review.constraints) }),
  );
  console.log(refused._tag);
  if (refused._tag === "ConstraintViolationError") {
    for (const violation of refused.violations) console.log(violation.code, "-", violation.message);
  }
  // #endregion refused

  // #region unenforced
  const unchecked = yield* store.transact(incomplete);
  console.log(unchecked.position, unchecked.triples.length);
  // #endregion unenforced

  // #region second
  const ReviewV2 = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Outcome, { required: true }),
      note: Attribute.use(Note),
      reviewer: Attribute.use(Attribute.text(":review/reviewer")),
    },
  });
  const next = yield* config.commit({
    label: "reviews-2",
    objects: yield* ReviewV2.nodes,
    ref: "test",
  });
  console.log((yield* config.resolveRef("test"))?.label, (yield* config.resolveRef("live"))?.label);
  // #endregion second

  // #region rollback
  yield* config.setRef("live", next.snapshot.id);
  console.log((yield* config.resolveRef("live"))?.label);
  yield* config.setRef("live", release.snapshot.id);
  console.log((yield* config.resolveRef("live"))?.label);
  console.log((yield* store.entity(review)).length);
  // #endregion rollback
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
