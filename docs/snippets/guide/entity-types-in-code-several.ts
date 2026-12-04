import { KvTriples } from "@triplex-build/triplex";
import {
  Attribute,
  type ConfigNode,
  ConfigStore,
  EntityType,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { Data, Effect, Layer } from "effect";

// #region types
const Note = Attribute.text(":review/note");
const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Attribute.enumOf(":review/outcome", ["pending", "approved"]), {
      required: true,
    }),
    note: Attribute.use(Note),
  },
});
const Appeal = EntityType.make("Appeal", {
  attributes: {
    reason: Attribute.use(Attribute.text(":appeal/reason"), { required: true }),
    note: Attribute.use(Note),
  },
});
// #endregion types

// #region definitions
class DefinedTwice extends Data.TaggedError("DefinedTwice")<{ readonly message: string }> {}
type Definable = { readonly entityType: string; readonly nodes: typeof Review.nodes };
const definitions = (...types: ReadonlyArray<Definable>) =>
  Effect.gen(function* () {
    const bySlot = new Map<string, ConfigNode.ConfigNode>();
    for (const type of types) {
      for (const node of yield* type.nodes) {
        const slot = `${node.kind} ${node.key}`;
        const earlier = bySlot.get(slot);
        if (earlier !== undefined && earlier.cid !== node.cid) {
          return yield* new DefinedTwice({
            message: `${slot} is defined twice with different contents`,
          });
        }
        bySlot.set(slot, node);
      }
    }
    return [...bySlot.values()];
  });
// #endregion definitions

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;

  // #region both
  const first = yield* config.commit({
    label: "reviews-1",
    objects: yield* definitions(Review, Appeal),
    ref: "test",
  });
  console.log(first.snapshot.label, first.transaction.position);
  console.log(first.created.map((revision) => `${revision.kind} ${revision.key}`));
  // #endregion both

  // #region conflict
  const NumericNote = EntityType.make("Comment", {
    attributes: { note: Attribute.use(Attribute.number(":review/note")) },
  });
  const clash = yield* Effect.flip(definitions(Review, NumericNote));
  console.log(clash._tag);
  console.log(clash.message);
  // #endregion conflict

  // #region partial
  const ReasonCode = Attribute.enumOf(":appeal/reason-code", ["pay", "schedule", "other"]);
  const AppealV2 = EntityType.make("Appeal", {
    attributes: {
      reason: Attribute.use(Attribute.text(":appeal/reason"), { required: true }),
      code: Attribute.use(ReasonCode),
      note: Attribute.use(Note),
    },
  });
  const partial = yield* config.commit({
    label: "appeals-2",
    objects: yield* AppealV2.nodes,
    ref: "test",
  });
  const state = yield* config.load();
  for (const change of InMemoryConfigStore.changesBetween(
    state,
    first.snapshot,
    partial.snapshot,
  )) {
    console.log(change._tag, change.kind, change.key);
  }
  // #endregion partial

  // #region complete
  const complete = yield* config.commit({
    label: "appeals-2b",
    objects: yield* definitions(Review, AppealV2),
    ref: "test",
  });
  const after = yield* config.load();
  for (const change of InMemoryConfigStore.changesBetween(
    after,
    first.snapshot,
    complete.snapshot,
  )) {
    console.log(change._tag, change.kind, change.key);
  }
  // #endregion complete

  // #region dangling
  const Reviewer = EntityType.make("Reviewer", {
    attributes: { name: Attribute.use(Attribute.text(":reviewer/name"), { required: true }) },
  });
  const AssignedReview = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Attribute.enumOf(":review/outcome", ["pending", "approved"]), {
        required: true,
      }),
      reviewer: Attribute.use(Attribute.ref(":review/reviewer", Reviewer), { required: true }),
    },
  });
  console.log(AssignedReview.constraints.map((rule) => rule.key).at(-1));
  const missing = yield* Effect.flip(
    config.commit({ label: "assigned-1", objects: yield* definitions(AssignedReview, AppealV2) }),
  );
  console.log(missing._tag);
  console.log(missing.message);
  const assigned = yield* config.commit({
    label: "assigned-1",
    objects: yield* definitions(AssignedReview, Reviewer, AppealV2),
    ref: "test",
  });
  console.log(assigned.snapshot.label, assigned.transaction.position);
  // #endregion dangling
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
