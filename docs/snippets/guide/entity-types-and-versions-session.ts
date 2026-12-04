import { EntityId, KvTriples, Triples, type TransactOp } from "@triplex-build/triplex";
import {
  Attribute,
  ConfigStore,
  EntityType,
  GraphConstraint,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { Effect, Layer } from "effect";

// #region attributes
const Outcome = Attribute.enumOf(":review/outcome", ["pending", "approved"]);
const Note = Attribute.text(":review/note");
console.log(Note.key, Note.type);
console.log(Outcome.key, Outcome.type);
// #endregion attributes

// #region same-content
const Reordered = Attribute.enumOf(":review/outcome", ["approved", "pending"]);
const [written, reordered] = Effect.runSync(Effect.all([Outcome.node, Reordered.node]));
console.log(written.cid.slice(0, 15) + "...", reordered.cid.slice(0, 15) + "...");
console.log(written.cid === reordered.cid);
// #endregion same-content

// #region type
const Review = EntityType.make("Review", {
  attributes: {
    outcome: Attribute.use(Outcome, { required: true }),
    note: Attribute.use(Note),
  },
});
for (const rule of Review.constraints) console.log(rule.key);
// #endregion type

// #region shared
const Appeal = EntityType.make("Appeal", {
  attributes: { note: Attribute.use(Note, { required: true }) },
});
for (const rule of Appeal.constraints) console.log(rule.key);
// #endregion shared

const review = (n: number) => EntityId.make(`acct/deep-1/review:${String(n).padStart(8, "0")}`);
const fact = (n: number, attribute: string, value: string): TransactOp => ({
  op: "assert",
  entityId: review(n),
  entityType: "Review",
  attribute,
  value: { type: "string", value },
});

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;
  const store = yield* Triples;
  const changesAt = (position: number) =>
    store
      .transactions({ after: position - 1, limit: 1 })
      .pipe(Effect.map((page) => page.transactions[0]!.changes));

  // #region before-any-version
  const first = yield* store.transact([
    fact(1, ":review/outcome", "pending"),
    fact(1, ":review/note", "Waiting on documents"),
  ]);
  const second = yield* store.transact([fact(2, ":review/note", "No outcome yet")]);
  const versions = (yield* config.load()).snapshots.length;
  console.log(first.position, second.position, versions);
  // #endregion before-any-version

  // #region create
  const v1 = yield* config.commit({
    label: "reviews-1",
    objects: yield* Review.nodes,
    ref: "test",
  });
  console.log(v1.snapshot.label, v1.snapshot.id.slice(0, 15) + "...");
  console.log(v1.transaction.position, v1.transaction.triples.length);
  // #endregion create

  // #region create-records
  const prefixes: Record<string, number> = {};
  for (const written of v1.transaction.triples) {
    const prefix = written.entityId.split("/").slice(0, 3).join("/");
    prefixes[prefix] = (prefixes[prefix] ?? 0) + 1;
  }
  console.log(prefixes);
  // #endregion create-records

  // #region create-again
  const loaded = yield* config.load();
  const again = yield* InMemoryConfigStore.commit(loaded, {
    label: "reviews-1",
    objects: yield* Review.nodes,
  });
  console.log("same ID:", again.snapshot.id === v1.snapshot.id);
  console.log("same definitions:", again.snapshot.rootCid === v1.snapshot.rootCid);
  console.log("new revisions:", again.created.length);
  console.log("versions stored:", loaded.snapshots.length);
  // #endregion create-again

  // #region duplicate-key
  const both = [...(yield* Review.nodes), ...(yield* Appeal.nodes)];
  const clash = yield* Effect.flip(config.commit({ label: "reviews-and-appeals", objects: both }));
  console.log(clash._tag);
  console.log(clash.message);
  console.log((yield* config.load()).snapshots.map((version) => version.label));
  // #endregion duplicate-key

  // #region refs
  console.log("test:", (yield* config.resolveRef("test"))?.label);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  // #endregion refs

  // #region publish
  yield* config.setRef("live", v1.snapshot.id);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  for (const change of yield* changesAt(4)) console.log(change.op, change.attribute);
  // #endregion publish

  // #region publish-typo
  const typed = "sha256-2c7a" as typeof v1.snapshot.id;
  const typo = yield* Effect.flip(config.setRef("live", typed));
  console.log(typo._tag);
  console.log(typo.message);
  // #endregion publish-typo

  // #region create-v2
  const ReviewV2 = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Outcome, { required: true }),
      note: Attribute.use(Note),
      reviewer: Attribute.use(Attribute.text(":review/reviewer"), { required: true }),
    },
  });
  const v2 = yield* config.commit({
    label: "reviews-2",
    objects: yield* ReviewV2.nodes,
    ref: "test",
  });
  console.log(
    v2.transaction.position,
    v2.created.map((r) => `${r.kind} ${r.key}`),
  );
  console.log("test:", (yield* config.resolveRef("test"))?.label);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  // #endregion create-v2

  // #region compare
  const all = yield* config.load();
  for (const change of InMemoryConfigStore.changesBetween(all, v1.snapshot, v2.snapshot)) {
    console.log(change._tag, change.kind, change.key);
  }
  // #endregion compare

  // #region evaluate
  for (const version of [v1.snapshot, v2.snapshot]) {
    const rules = yield* GraphConstraint.collect(version.root);
    const gaps = yield* GraphConstraint.evaluate(store, rules);
    console.log(version.label);
    for (const gap of gaps) console.log(" ", gap.subject, gap.code, gap.attribute);
  }
  // #endregion evaluate

  // #region publish-v2
  yield* config.setRef("live", v2.snapshot.id);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  for (const change of yield* changesAt(6)) console.log(change.op, change.attribute);
  // #endregion publish-v2

  // #region save-records
  const live = (yield* config.resolveRef("live"))!;
  const third = yield* store.transact(
    [fact(3, ":review/outcome", "pending"), fact(3, ":review/reviewer", "Dana")],
    { configSnapshot: live.id },
  );
  const entry = yield* store.transaction(third.txId);
  const recorded = (yield* config.snapshotById(entry!.configSnapshot as typeof live.id))?.label;
  console.log(third.position, entry?.configSnapshot?.slice(0, 15) + "...", recorded);
  // #endregion save-records

  // #region save-label
  const fourth = yield* store.transact([fact(4, ":review/outcome", "pending")], {
    configSnapshot: "reviews-2",
  });
  const labelled = yield* store.transaction(fourth.txId);
  console.log(fourth.position, labelled?.configSnapshot);
  console.log(yield* config.snapshotById(labelled!.configSnapshot as typeof live.id));
  // #endregion save-label

  // #region publish-again
  const many: TransactOp[] = [];
  for (let n = 5; n < 505; n++) many.push(fact(n, ":review/outcome", "pending"));
  const bulk = yield* store.transact(many, { configSnapshot: live.id });
  console.log(bulk.position, bulk.triples.length);

  yield* config.setRef("live", v1.snapshot.id);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  for (const change of yield* changesAt(10)) console.log(change.op, change.attribute);
  // #endregion publish-again

  // #region journal
  const latest = (yield* config.resolveRef("live"))!;
  yield* store.transact([fact(505, ":review/outcome", "approved")], {
    configSnapshot: latest.id,
  });
  const recordedAs = (id?: string) =>
    id === undefined
      ? "no version"
      : (all.snapshots.find((version) => version.id === id)?.label ?? `"${id}", not a version ID`);
  const page = yield* store.transactions({ after: 0, limit: 20 });
  for (const save of page.transactions) {
    const subjects = new Set(save.changes.map((change) => change.entityId));
    const touched = [...subjects][0]!;
    if (touched.startsWith("_triplex/")) continue;
    const who = subjects.size === 1 ? touched : `${subjects.size} reviews`;
    console.log(save.position, who, recordedAs(save.configSnapshot));
  }
  // #endregion journal

  // #region unchanged
  const now = yield* store.entity(review(1));
  for (const kept of now) {
    const original = first.triples.find((saved) => saved.id === kept.id);
    console.log(kept.attribute, kept.value.value, original ? `saved at ${first.position}` : "new");
  }
  console.log((yield* config.load()).snapshots.map((version) => version.label));
  // #endregion unchanged

  // #region retype
  const ReviewV3 = EntityType.make("Review", {
    attributes: {
      outcome: Attribute.use(Outcome, { required: true }),
      note: Attribute.use(Attribute.number(":review/note")),
    },
  });
  const v3 = yield* config.commit({ label: "reviews-3", objects: yield* ReviewV3.nodes });
  const note = (yield* store.entity(review(1))).find((kept) => kept.attribute === ":review/note");
  console.log(v3.snapshot.label, note?.value);
  // #endregion retype
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
