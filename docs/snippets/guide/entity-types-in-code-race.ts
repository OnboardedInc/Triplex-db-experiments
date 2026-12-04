import { KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, ConfigStore, EntityType } from "@triplex-build/triplex/config";
import { Effect, Layer } from "effect";

const Outcome = Attribute.enumOf(":review/outcome", ["pending", "approved"]);
const ReviewV1 = EntityType.make("Review", {
  attributes: { outcome: Attribute.use(Outcome, { required: true }) },
});
const ReviewV2 = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    note: Attribute.use(Attribute.text(":review/note")),
  },
});
const ReviewV3 = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    reviewer: Attribute.use(Attribute.text(":review/reviewer"), { required: true }),
  },
});

// #region race
// Every write to this in-memory store waits 20 ms first, so two publishes overlap.
const slowWrites = Layer.effect(
  Triples,
  Effect.gen(function* () {
    const inner = yield* Triples;
    return {
      ...inner,
      transact: (operations, options) =>
        Effect.sleep("20 millis").pipe(Effect.andThen(inner.transact(operations, options))),
    } as typeof inner;
  }),
).pipe(Layer.provide(KvTriples.layer));

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const v1 = yield* config.commit({ label: "reviews-1", objects: yield* ReviewV1.nodes });
  const v2 = yield* config.commit({ label: "reviews-2", objects: yield* ReviewV2.nodes });
  const v3 = yield* config.commit({ label: "reviews-3", objects: yield* ReviewV3.nodes });
  yield* config.setRef("live", v1.snapshot.id);

  const deploys = [v2.snapshot.id, v3.snapshot.id].map((id) =>
    config.setRef("live", id).pipe(
      Effect.map((published) => `published ${published.label}`),
      Effect.catchTag("TransactionConflictError", (error) => Effect.succeed(error._tag)),
    ),
  );
  for (const result of yield* Effect.all(deploys, { concurrency: 2 })) console.log(result);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
});
// #endregion race

await Effect.runPromise(
  session.pipe(Effect.provide(ConfigStore.layer.pipe(Layer.provideMerge(slowWrites)))),
);
