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
// #endregion define

const program = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const store = yield* Triples;

  // #region release
  const release = yield* config.commit({
    label: "reviews-1",
    objects: yield* Review.nodes,
    ref: "test",
  });
  yield* config.setRef("live", release.snapshot.id);
  const live = yield* config.resolveRef("live");
  console.log({
    label: live?.label,
    id: release.snapshot.id.slice(0, 7) + "...",
    position: release.transaction.position,
  });
  // #endregion release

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
  console.log({ position: saved.position, facts: saved.triples.length });
  // #endregion save

  // #region refused
  const refused = yield* Effect.flip(
    store.transact(
      [
        {
          op: "assert",
          entityId: EntityId.make("acct/deep-1/review:00000002"),
          entityType: Review.entityType,
          ...Review.note.assertion("No outcome yet"),
        },
      ],
      { enforce: GraphConstraint.enforcement(Review.constraints) },
    ),
  );
  console.log(refused._tag);
  if (refused._tag === "ConstraintViolationError") {
    for (const violation of refused.violations) {
      console.log({
        code: violation.code,
        attribute: violation.attribute,
        message: violation.message,
      });
    }
  }
  // #endregion refused
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(program.pipe(Effect.provide(layer)));
