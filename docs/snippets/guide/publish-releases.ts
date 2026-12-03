import { EntityId, KvTriples, Triples } from "@triplex-build/triplex";
import { Attribute, ConfigStore, EntityType, GraphConstraint } from "@triplex-build/triplex/config";
import { Effect, Layer } from "effect";

const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Attribute.enumOf(":review/outcome", ["pending", "approved"]), {
      required: true,
    }),
    note: Attribute.use(Attribute.text(":review/note")),
  },
});
const enforce = GraphConstraint.enforcement(Review.constraints);
const review = (n: number) => EntityId.make(`acct/deep-1/review:0000000${n}`);

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const store = yield* Triples;
  const first = yield* config.commit({
    label: "reviews-1",
    objects: yield* Review.nodes,
    ref: "test",
  });

  // #region same-content
  const again = yield* config.commit({ label: "reviews-1b", objects: yield* Review.nodes });
  console.log(again.transaction.triples.length, again.created.length);
  console.log(
    again.snapshot.rootCid === first.snapshot.rootCid,
    again.snapshot.id === first.snapshot.id,
  );
  // #endregion same-content

  // #region chain
  const releases = (yield* config.load()).snapshots;
  for (const release of releases) {
    const parent = releases.find((candidate) => candidate.id === release.parentId);
    console.log(release.label, "parent:", parent?.label ?? null);
  }
  // #endregion chain

  // #region own-ref
  yield* config.setRef("staging", again.snapshot.id);
  console.log((yield* config.resolveRef("staging"))?.label);
  // #endregion own-ref

  // #region unknown-ref
  const typo = "sha256-23a4" as typeof first.snapshot.id;
  const nowhere = yield* Effect.flip(config.setRef("live", typo));
  console.log(nowhere._tag);
  console.log(nowhere.message);
  // #endregion unknown-ref

  // #region untyped
  const noteOnly = (entityType?: string) => [
    {
      op: "assert" as const,
      entityId: review(9),
      ...(entityType ? { entityType } : {}),
      ...Review.note.assertion("No outcome yet"),
    },
  ];
  const typed = yield* Effect.flip(store.transact(noteOnly("Review"), { enforce }));
  console.log(typed._tag);
  const untyped = yield* store.transact(noteOnly(), { enforce });
  console.log(untyped.position);
  // #endregion untyped

  // #region retract-required
  const saved = yield* store.transact(
    [
      {
        op: "assert",
        entityId: review(1),
        entityType: "Review",
        ...Review.outcome.assertion("pending"),
      },
      {
        op: "assert",
        entityId: review(1),
        entityType: "Review",
        ...Review.note.assertion("First pass"),
      },
    ],
    { enforce },
  );
  const outcomeFact = saved.triples.find((fact) => fact.attribute === Review.outcome.key)!;
  const emptied = yield* Effect.flip(
    store.transact([{ op: "retract", id: outcomeFact.id }], { enforce }),
  );
  if (emptied._tag === "ConstraintViolationError")
    for (const v of emptied.violations) console.log(v.code, "-", v.message);
  // #endregion retract-required

  // #region retract-all
  const gone = yield* store.transact(
    saved.triples.map((fact) => ({ op: "retract" as const, id: fact.id })),
    { enforce },
  );
  console.log(gone.position, gone.retracted);
  // #endregion retract-all
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
