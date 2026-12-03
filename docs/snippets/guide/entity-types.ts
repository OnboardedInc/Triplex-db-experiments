import { EntityId, KvTriples, Triples, type TransactOp } from "@triplex-build/triplex";
import {
  Attribute,
  ConfigStore,
  EntityType,
  GraphConstraint,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { Data, Effect, Layer } from "effect";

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

// #region rules
for (const rule of Review.constraints) console.log(rule.key);
// #endregion rules

// #region assertion
console.log(Review.outcome.assertion("pending"));
// @ts-expect-error "rejected" is not one of the listed values
Review.outcome.assertion("rejected");
// #endregion assertion

// #region names
try {
  Attribute.text("review_outcome");
} catch (error) {
  console.log(String(error));
}
try {
  EntityType.make("review", { attributes: {} });
} catch (error) {
  console.log(String(error));
}
// #endregion names

class NoLiveRelease extends Data.TaggedError("NoLiveRelease")<{}> {}

const review = (n: number) => EntityId.make(`acct/deep-1/review:0000000${n}`);
const violations = (error: { readonly _tag: string }) => {
  console.log(error._tag);
  if ("violations" in error) {
    for (const v of error.violations as ReadonlyArray<{ code: string; message: string }>) {
      console.log(v.code, "-", v.message);
    }
  }
};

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
    release.snapshot.id.slice(0, 13) + "...",
    release.transaction.position,
  );
  // #endregion release

  // #region release-facts
  const kinds = release.transaction.triples.map((fact) => fact.entityId.split("/")[2]);
  const counts: Record<string, number> = {};
  for (const kind of kinds) counts[kind!] = (counts[kind!] ?? 0) + 1;
  console.log(release.transaction.triples.length, counts);
  console.log(release.created.map((revision) => `${revision.kind} ${revision.key}`));
  // #endregion release-facts

  // #region refs
  console.log((yield* config.resolveRef("test"))?.label);
  console.log((yield* config.resolveRef("live"))?.label);
  // #endregion refs

  // #region live
  yield* config.setRef("live", release.snapshot.id);
  console.log((yield* config.resolveRef("live"))?.label);
  // #endregion live

  // #region save
  const saved = yield* store.transact(
    [
      {
        op: "assert",
        entityId: review(1),
        entityType: Review.entityType,
        ...Review.outcome.assertion("pending"),
      },
    ],
    {
      configSnapshot: release.snapshot.id,
      enforce: GraphConstraint.enforcement(Review.constraints),
    },
  );
  console.log(saved.position, saved.triples.length);
  // #endregion save

  // #region journal
  const entry = yield* store.transaction(saved.txId);
  const releases = (yield* config.load()).snapshots;
  const rulesUsed = releases.find((snapshot) => snapshot.id === entry?.configSnapshot);
  console.log(entry?.position, rulesUsed?.label);
  // #endregion journal

  // #region refused
  const incomplete = [
    {
      op: "assert",
      entityId: review(2),
      entityType: Review.entityType,
      ...Review.note.assertion("No outcome yet"),
    },
  ] as const;
  const refused = yield* Effect.flip(
    store.transact(incomplete, { enforce: GraphConstraint.enforcement(Review.constraints) }),
  );
  violations(refused);
  // #endregion refused

  // #region unenforced
  const unchecked = yield* store.transact(incomplete);
  console.log(unchecked.position, unchecked.triples.length);
  // #endregion unenforced

  // #region second-value
  const approve = {
    op: "assert",
    entityId: review(1),
    entityType: Review.entityType,
    ...Review.outcome.assertion("approved"),
  } as const;
  const twoOutcomes = yield* Effect.flip(
    store.transact([approve], { enforce: GraphConstraint.enforcement(Review.constraints) }),
  );
  violations(twoOutcomes);
  // #endregion second-value

  // #region replace
  const replaced = yield* store.transact(
    [{ op: "retract", id: saved.triples[0]!.id }, approve],
    {
      configSnapshot: release.snapshot.id,
      enforce: GraphConstraint.enforcement(Review.constraints),
    },
  );
  const outcome = (yield* store.entity(review(1))).map((fact) => fact.value.value);
  console.log(replaced.position, outcome);
  // #endregion replace

  // #region values
  const unlisted = yield* store.transact(
    [
      {
        op: "assert",
        entityId: review(3),
        entityType: Review.entityType,
        attribute: Review.outcome.key,
        value: { type: "string", value: "rejected" },
      },
    ],
    { enforce: GraphConstraint.enforcement(Review.constraints) },
  );
  console.log(unlisted.position, (yield* store.entity(review(3)))[0]?.value);
  // #endregion values

  // #region second
  const ReviewV2 = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Outcome, { required: true }),
      note: Attribute.use(Note),
      reviewer: Attribute.use(Attribute.text(":review/reviewer"), { required: true }),
    },
  });
  const next = yield* config.commit({
    label: "reviews-2",
    objects: yield* ReviewV2.nodes,
    ref: "test",
  });
  console.log(next.created.map((revision) => `${revision.kind} ${revision.key}`));
  console.log((yield* config.resolveRef("test"))?.label, (yield* config.resolveRef("live"))?.label);
  // #endregion second

  // #region diff
  const all = yield* config.load();
  for (const change of InMemoryConfigStore.changesBetween(all, release.snapshot, next.snapshot)) {
    console.log(change._tag, change.kind, change.key);
  }
  // #endregion diff

  // #region host
  const saveTyped = (operations: ReadonlyArray<TransactOp>) =>
    Effect.gen(function* () {
      const live = yield* config.resolveRef("live");
      if (live === undefined) return yield* new NoLiveRelease();
      const rules = yield* GraphConstraint.collect(live.root);
      return yield* store.transact(operations, {
        configSnapshot: live.id,
        enforce: GraphConstraint.enforcement(rules),
      });
    });
  // #endregion host

  // #region host-run
  const newReview = (n: number): ReadonlyArray<TransactOp> => [
    {
      op: "assert",
      entityId: review(n),
      entityType: "Review",
      ...ReviewV2.outcome.assertion("pending"),
    },
  ];
  console.log((yield* saveTyped(newReview(4))).position);

  yield* config.setRef("live", next.snapshot.id);
  violations(yield* Effect.flip(saveTyped(newReview(5))));

  yield* config.setRef("live", release.snapshot.id);
  console.log((yield* saveTyped(newReview(5))).position);
  // #endregion host-run

  // #region old-records
  yield* config.setRef("live", next.snapshot.id);
  const noted = yield* saveTyped([
    {
      op: "assert",
      entityId: review(1),
      entityType: "Review",
      ...ReviewV2.note.assertion("Checked twice"),
    },
  ]);
  console.log(noted.position);
  // #endregion old-records

  // #region audit
  const newRules = yield* GraphConstraint.collect(next.snapshot.root);
  for (const gap of yield* GraphConstraint.evaluate(store, newRules)) {
    console.log(gap.subject, gap.code, gap.attribute);
  }
  // #endregion audit

  // #region rollback
  yield* config.setRef("live", release.snapshot.id);
  console.log((yield* config.resolveRef("live"))?.label);
  const everyRelease = (yield* config.load()).snapshots;
  const labelOf = (id?: string) => everyRelease.find((snapshot) => snapshot.id === id)?.label;
  for (const n of [1, 4, 5]) {
    const journal = yield* store.transactionsForEntity(review(n));
    const saves = journal.transactions.map((save) => `${save.position}:${labelOf(save.configSnapshot)}`);
    console.log(review(n), saves.reverse().join(" "));
  }
  // #endregion rollback
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
