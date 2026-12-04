import { EntityId, KvTriples, Triples, integer, type TransactOp } from "@triplex-build/triplex";
import {
  Attribute,
  ConfigNode,
  ConfigStore,
  EntityType,
  EntityValidation,
  GraphConstraint,
  InMemoryConfigStore,
  TypeSchema,
} from "@triplex-build/triplex/config";
import { Data, Effect, Layer, Result, Schema } from "effect";

// #region attributes
const Outcome = Attribute.enumOf(":review/outcome", ["pending", "approved"]);
const Note = Attribute.text(":review/note");
// #endregion attributes

// #region constructors
const examples = [
  Attribute.assertion(Attribute.text(":review/note"), "Waiting for payroll"),
  Attribute.assertion(Attribute.number(":review/score"), 4.5),
  Attribute.assertion(Attribute.integer(":review/round"), 2),
  Attribute.assertion(Attribute.int64(":review/amount-cents"), integer(125000n)),
  Attribute.assertion(Attribute.boolean(":review/urgent"), true),
  Attribute.assertion(Attribute.date(":review/due-on"), "2026-01-31"),
  Attribute.assertion(Attribute.instant(":review/due-at"), new Date("2026-01-31T17:00:00Z")),
  Attribute.assertion(Outcome, "pending"),
];
for (const { attribute, value } of examples) console.log(attribute, JSON.stringify(value));
// #endregion constructors

// #region attribute-name
try {
  Attribute.text("review_outcome");
} catch (error) {
  console.log(String(error));
}
// #endregion attribute-name

// #region define
const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    note: Attribute.use(Note),
  },
});
console.log(Review.entityType, Object.keys(Review.attributes));
// #endregion define

// #region many
const TaggedReview = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    tag: Attribute.use(Attribute.text(":review/tag"), { cardinality: "many" }),
  },
});
for (const rule of TaggedReview.constraints) console.log(rule.key);
// #endregion many

// #region type-mistakes
const attempts = [
  () => EntityType.make("review", { attributes: {} }),
  () => EntityType.make("Review", { attributes: { schema: Attribute.use(Note) } }),
  () =>
    EntityType.make("Review", {
      attributes: { note: Attribute.use(Note), comment: Attribute.use(Note) },
    }),
];
for (const attempt of attempts) {
  try {
    attempt();
  } catch (error) {
    console.log(String(error));
  }
}
// #endregion type-mistakes

// #region assertion
console.log(Review.outcome.assertion("pending"));
// @ts-expect-error "rejected" is not one of the listed values
Review.outcome.assertion("rejected");
// @ts-expect-error Review has no attribute called "outcom"
Review.outcom?.assertion("pending");
// #endregion assertion

// #region handle
const { key, required, cardinality } = Review.outcome;
console.log(key, required, cardinality);
console.log(Review.note.key, Review.note.required, Review.note.cardinality);
// #endregion handle

// #region valid-from
console.log(Review.note.assertion("Waiting for payroll", { validFrom: Date.UTC(2026, 0, 5) }));
// #endregion valid-from

class NoLiveVersion extends Data.TaggedError("NoLiveVersion")<{}> {}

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
  const labelOf = (id: string | undefined) =>
    config.load().pipe(Effect.map((state) => state.snapshots.find((s) => s.id === id)?.label));

  // #region nodes
  const objects = yield* Review.nodes;
  for (const node of objects) console.log(node.kind, node.key);
  // #endregion nodes

  // #region commit
  const first = yield* config.commit({ label: "reviews-1", objects, ref: "test" });
  console.log(
    first.snapshot.label,
    first.snapshot.id.slice(0, 13) + "...",
    first.transaction.position,
  );
  console.log((yield* config.resolveRef("test"))?.label, (yield* config.resolveRef("live"))?.label);
  // #endregion commit

  // #region save-typed
  const saveTyped = (operations: ReadonlyArray<TransactOp>) =>
    Effect.gen(function* () {
      const live = yield* config.resolveRef("live");
      if (live === undefined) return yield* new NoLiveVersion();
      const rules = yield* GraphConstraint.collect(live.root);
      return yield* store.transact(operations, {
        configSnapshot: live.id,
        enforce: GraphConstraint.enforcement(rules),
      });
    });
  // #endregion save-typed

  // #region no-live
  const firstReview: ReadonlyArray<TransactOp> = [
    {
      op: "assert",
      entityId: review(1),
      entityType: Review.entityType,
      ...Review.outcome.assertion("pending"),
    },
  ];
  const tooEarly = yield* Effect.flip(saveTyped(firstReview));
  console.log(tooEarly._tag, (yield* store.entity(review(1))).length);
  // #endregion no-live

  // #region publish
  const published = yield* config.setRef("live", first.snapshot.id);
  console.log(published.label, (yield* config.resolveRef("live"))?.label);
  // #endregion publish

  // #region save-run
  const saved = yield* saveTyped(firstReview);
  const entry = yield* store.transaction(saved.txId);
  console.log(
    saved.position,
    entry?.configSnapshot === first.snapshot.id,
    yield* labelOf(entry?.configSnapshot),
  );
  // #endregion save-run

  // #region refused
  const noteOnly = (n: number): ReadonlyArray<TransactOp> => [
    {
      op: "assert",
      entityId: review(n),
      entityType: Review.entityType,
      ...Review.note.assertion("No outcome yet"),
    },
  ];
  const refusal = yield* Effect.flip(saveTyped(noteOnly(2)));
  violations(refusal);
  if (refusal._tag === "ConstraintViolationError") {
    const { constraintKey, subject, path } = refusal.violations[0]!;
    console.log({ constraintKey, subject, path });
  }
  console.log((yield* store.entity(review(2))).length);
  // #endregion refused

  // #region second-value
  const approve = {
    op: "assert",
    entityId: review(1),
    entityType: Review.entityType,
    ...Review.outcome.assertion("approved"),
  } as const;
  violations(yield* Effect.flip(saveTyped([approve])));
  // #endregion second-value

  // #region replace
  const replaced = yield* saveTyped([{ op: "retract", id: saved.triples[0]!.id }, approve]);
  const outcome = (yield* store.entity(review(1))).map((fact) => fact.value.value);
  console.log(replaced.position, outcome);
  // #endregion replace

  // #region untyped
  const untyped = yield* saveTyped([
    { op: "assert", entityId: review(3), ...Review.note.assertion("No outcome yet") },
  ]);
  console.log(untyped.position);
  // #endregion untyped

  // #region unlisted
  const unlisted = yield* saveTyped([
    {
      op: "assert",
      entityId: review(4),
      entityType: Review.entityType,
      attribute: Review.outcome.key,
      value: { type: "string", value: "rejected" },
    },
  ]);
  console.log(unlisted.position, (yield* store.entity(review(4)))[0]?.value);
  // #endregion unlisted

  // #region decode
  const decodeReview = Schema.decodeUnknownResult(TypeSchema.compile(Review.schema));
  const bodies: ReadonlyArray<unknown> = [
    { ":review/outcome": "approved", ":review/note": "Checked twice" },
    { ":review/outcome": "rejected" },
    { ":review/note": "No outcome yet" },
    { ":review/outcome": "approved", ":review/outcom": "approved" },
  ];
  for (const body of bodies) {
    const checked = decodeReview(body);
    console.log(
      Result.isSuccess(checked) ? "accepted" : checked.failure.message.replace(/\n\s+/, " "),
    );
  }
  // #endregion decode

  // #region revalidate
  const validation = yield* EntityValidation.EntityValidation;
  const run = yield* validation.revalidate({ ref: "live" });
  for (const result of run.results) {
    for (const v of result.violations) console.log(result.subject, v.code, v.path, v.message);
  }
  console.log({
    checked: run.results.length,
    factsUpTo: run.sourcePosition,
    storedAt: run.transaction?.position,
  });
  // #endregion revalidate

  // #region pin-only
  const pinned = yield* store.transact(noteOnly(5), { configSnapshot: first.snapshot.id });
  const pinnedEntry = yield* store.transaction(pinned.txId);
  console.log(pinned.position, yield* labelOf(pinnedEntry?.configSnapshot));
  // #endregion pin-only

  // #region v2
  const Reviewer = Attribute.text(":review/reviewer");
  const ReviewV2 = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Outcome, { required: true }),
      note: Attribute.use(Note),
      reviewer: Attribute.use(Reviewer, { required: true }),
    },
  });
  // #endregion v2

  // #region create-version
  const createVersion = (label: string, objects: ReadonlyArray<ConfigNode.ConfigNode>) =>
    Effect.gen(function* () {
      const state = yield* config.load();
      const preview = yield* InMemoryConfigStore.commit(state, { label, objects });
      const test = InMemoryConfigStore.resolveRef(state, "test");
      if (test !== undefined && test.rootCid === preview.snapshot.rootCid) {
        console.log(`unchanged: test already holds these definitions as ${test.label}`);
        return test;
      }
      const created = yield* config.commit({ label, objects, ref: "test" });
      const live = InMemoryConfigStore.resolveRef(state, "live");
      if (live !== undefined) {
        for (const change of InMemoryConfigStore.changesBetween(
          created.store,
          live,
          created.snapshot,
        )) {
          console.log(change._tag, change.kind, change.key);
        }
      }
      return created.snapshot;
    });
  // #endregion create-version

  // #region create-run
  const second = yield* createVersion("reviews-2", yield* ReviewV2.nodes);
  console.log((yield* config.resolveRef("test"))?.label, (yield* config.resolveRef("live"))?.label);
  yield* createVersion("reviews-2-again", yield* ReviewV2.nodes);
  // #endregion create-run

  // #region diff
  const live = (yield* config.resolveRef("live"))!;
  for (const change of ConfigNode.diff(live.root, second.root)) {
    if (change.path !== "config") console.log(change._tag, change.path);
  }
  // #endregion diff

  // #region audit
  const newRules = yield* GraphConstraint.collect(second.root);
  for (const gap of yield* GraphConstraint.evaluate(store, newRules)) {
    console.log(gap.subject, gap.code, gap.attribute);
  }
  // #endregion audit

  // #region publish-next
  yield* config.setRef("live", second.id);
  const newReview = (n: number): ReadonlyArray<TransactOp> => [
    {
      op: "assert",
      entityId: review(n),
      entityType: ReviewV2.entityType,
      ...ReviewV2.outcome.assertion("pending"),
    },
  ];
  violations(yield* Effect.flip(saveTyped(newReview(6))));
  // #endregion publish-next

  // #region old-records
  const noted = yield* saveTyped([
    {
      op: "assert",
      entityId: review(1),
      entityType: ReviewV2.entityType,
      ...ReviewV2.note.assertion("Checked twice"),
    },
  ]);
  console.log(noted.position);
  // #endregion old-records

  // #region rollback
  const versions = (yield* config.load()).snapshots;
  const previous = versions.find((version) => version.label === "reviews-1")!;
  yield* config.setRef("live", previous.id);
  console.log((yield* config.resolveRef("live"))?.label);
  console.log((yield* saveTyped(newReview(6))).position);
  // #endregion rollback

  // #region journal
  for (const n of [1, 6]) {
    const journal = yield* store.transactionsForEntity(review(n));
    const saves: string[] = [];
    for (const save of journal.transactions) {
      saves.push(`${save.position}:${yield* labelOf(save.configSnapshot)}`);
    }
    console.log(review(n), saves.reverse().join(" "));
  }
  // #endregion journal
});

const layer = EntityValidation.layer.pipe(
  Layer.provideMerge(ConfigStore.layer),
  Layer.provideMerge(KvTriples.layer),
);
await Effect.runPromise(session.pipe(Effect.provide(layer)));
