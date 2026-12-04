import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const date = (time: number) => new Date(time).toISOString().slice(0, 10);
const statusFact = (value: string, validFrom: number, validTo?: number) =>
  ({
    op: "assert",
    entityId: subject,
    attribute: ":subject/status",
    value: string(value),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;

// The same two saves as the main example: Review from January 6, then Active from February 10.
const history = Effect.gen(function* () {
  const store = yield* Triples;
  yield* store.transact([statusFact("Review", day(1, 6))]);
  const [review] = yield* store.entity(subject, { validAt: day(1, 20) });
  if (!review) throw new Error("The status fact is missing");
  const second = yield* store.transact([
    { op: "retract", id: review.id },
    statusFact("Review", day(1, 6), day(2, 10)),
    statusFact("Active", day(2, 10)),
  ]);
  yield* Effect.sleep("5 millis");
  const status = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === ":subject/status")
        .map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );
  return { store, status, second };
});

// You and a colleague both read the fact that covers February 3, then you commit your correction first.
const twoReaders = Effect.gen(function* () {
  const { store, status } = yield* history;
  const [seen] = yield* store.entity(subject, { validAt: day(2, 3) });
  if (!seen) throw new Error("No status covers February 3");
  yield* store.transact(
    [
      { op: "retract", id: seen.id },
      statusFact("Review", day(1, 6), day(2, 3)),
      statusFact("Active", day(2, 3), day(2, 10)),
    ],
    { preconditions: [{ _tag: "TripleLive", id: seen.id }] },
  );
  return { store, status, seen };
});

const unguarded = Effect.gen(function* () {
  const { store, status, seen } = yield* twoReaders;
  // #region unguarded
  // The colleague's correction, prepared from the same read, with no precondition.
  const theirs = yield* store.transact([
    { op: "retract", id: seen.id },
    statusFact("Review", day(1, 6), day(2, 7)),
    statusFact("Active", day(2, 7), day(2, 10)),
  ]);
  console.log({ position: theirs.position, retracted: theirs.retracted });
  console.log(yield* status({ validAt: day(2, 5) }));
  // #endregion unguarded
});

const guarded = Effect.gen(function* () {
  const { store, status, seen } = yield* twoReaders;
  // #region guarded
  // The same correction, this time only if the fact it withdraws is still live.
  const refused = yield* Effect.flip(
    store.transact(
      [
        { op: "retract", id: seen.id },
        statusFact("Review", day(1, 6), day(2, 7)),
        statusFact("Active", day(2, 7), day(2, 10)),
      ],
      { preconditions: [{ _tag: "TripleLive", id: seen.id }] },
    ),
  );
  console.log(refused._tag);
  console.log(refused.message);
  console.log(yield* status({ validAt: day(2, 5) }));
  // #endregion guarded
});

const wholeSubject = Effect.gen(function* () {
  const { store } = yield* history;
  // #region whole-subject
  const [seen] = yield* store.entity(subject, { validAt: day(2, 3) });
  if (!seen) throw new Error("No status covers February 3");
  const everything = (yield* store.history(subject)).filter((fact) =>
    Option.isNone(fact.retractedAt),
  );

  // Someone adds a note to the subject before we save.
  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/note", value: string("Called") },
  ]);

  const correction = [
    { op: "retract", id: seen.id },
    statusFact("Review", day(1, 6), day(2, 3)),
    statusFact("Active", day(2, 3), day(2, 10)),
  ] as const;
  const strict = yield* Effect.flip(
    store.transact(correction, {
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: everything.map((fact) => fact.id) },
      ],
    }),
  );
  console.log("EntityState:", strict._tag);
  const narrow = yield* store.transact(correction, {
    preconditions: [{ _tag: "TripleLive", id: seen.id }],
  });
  console.log("TripleLive: committed at position", narrow.position);
  // #endregion whole-subject
});

const withdrawOnly = Effect.gen(function* () {
  const { store, status, second } = yield* history;
  // #region withdraw-only
  const [active] = yield* store.entity(subject, { validAt: day(3, 1) });
  if (!active) throw new Error("No status covers March 1");
  yield* store.transact([{ op: "retract", id: active.id }]);
  console.log(yield* status({ validAt: day(2, 20) }));
  console.log(yield* status({ validAt: day(3, 2) }));
  // #endregion withdraw-only

  // #region withdraw-recover
  console.log(yield* status({ validAt: day(2, 20), recordedAt: second.instant }));
  // #endregion withdraw-recover
  yield* Effect.sleep("5 millis");

  // #region withdraw-repair
  // Put back the stretch the withdrawal lost: Active from February 10 up to March 1.
  const repair = yield* store.transact([statusFact("Active", active.validFrom, day(3, 1))]);
  console.log({ position: repair.position, facts: repair.triples.length });
  console.log(yield* status({ validAt: day(2, 20) }));
  console.log(yield* status({ validAt: day(3, 2) }));
  // #endregion withdraw-repair
});

// We learn the subject was on Hold from February 3 to February 20, which crosses February 10.
const crossingShort = Effect.gen(function* () {
  const { store, status } = yield* history;
  // #region crossing-short
  // The same shape as before: replace only the fact that covers February 3.
  const [covering] = yield* store.entity(subject, { validAt: day(2, 3) });
  if (!covering) throw new Error("No status covers February 3");
  yield* store.transact(
    [
      { op: "retract", id: covering.id },
      statusFact("Review", covering.validFrom, day(2, 3)),
      statusFact("Hold", day(2, 3), Option.getOrUndefined(covering.validTo)),
    ],
    { preconditions: [{ _tag: "TripleLive", id: covering.id }] },
  );
  for (const [label, validAt] of [
    ["February 5 ", day(2, 5)],
    ["February 15", day(2, 15)],
  ] as const) {
    console.log(label, yield* status({ validAt }));
  }
  // #endregion crossing-short
});

const crossing = Effect.gen(function* () {
  const { store, status } = yield* history;
  // #region crossing-find
  // Every live status fact whose interval overlaps February 3 to February 20.
  const from = day(2, 3);
  const to = day(2, 20);
  const overlapping = (yield* store.history(subject))
    .filter(
      (fact) =>
        fact.attribute === ":subject/status" &&
        Option.isNone(fact.retractedAt) &&
        fact.validFrom < to &&
        Option.match(fact.validTo, { onNone: () => true, onSome: (end) => end > from }),
    )
    .sort((a, b) => a.validFrom - b.validFrom);
  for (const fact of overlapping) {
    const end = Option.match(fact.validTo, { onNone: () => "open", onSome: date });
    const value = fact.value.type === "string" ? fact.value.value : fact.value.type;
    console.log(value, "valid", date(fact.validFrom), "to", end);
  }
  // #endregion crossing-find

  // #region crossing-correct
  const [first, last] = overlapping;
  if (!first || !last) throw new Error("Expected two facts to overlap the stretch");
  const correction = yield* store.transact(
    [
      { op: "retract", id: first.id },
      { op: "retract", id: last.id },
      statusFact("Review", first.validFrom, from),
      statusFact("Hold", from, to),
      statusFact("Active", to, Option.getOrUndefined(last.validTo)),
    ],
    {
      preconditions: [
        { _tag: "TripleLive", id: first.id },
        { _tag: "TripleLive", id: last.id },
      ],
    },
  );
  console.log({
    position: correction.position,
    facts: correction.triples.length,
    retracted: correction.retracted,
  });
  for (const [label, validAt] of [
    ["February 1 ", day(2, 1)],
    ["February 5 ", day(2, 5)],
    ["February 15", day(2, 15)],
    ["February 25", day(2, 25)],
  ] as const) {
    console.log(label, yield* status({ validAt }));
  }
  // #endregion crossing-correct
});

// The correction is sent a second time, as a retry after a lost reply would send it.
const twice = Effect.gen(function* () {
  const { store } = yield* history;
  const [seen] = yield* store.entity(subject, { validAt: day(2, 3) });
  if (!seen) throw new Error("No status covers February 3");
  // #region twice
  const correction = [
    { op: "retract", id: seen.id },
    statusFact("Review", day(1, 6), day(2, 3)),
    statusFact("Active", day(2, 3), day(2, 10)),
  ] as const;
  const guard = { preconditions: [{ _tag: "TripleLive", id: seen.id }] } as const;
  const first = yield* store.transact(correction, {
    ...guard,
    commandId: "correct-status-2020-02-03",
  });
  console.log("first attempt: committed at position", first.position);

  const sameCommand = yield* Effect.flip(
    store.transact(correction, { ...guard, commandId: "correct-status-2020-02-03" }),
  );
  console.log("same command ID:", sameCommand._tag);

  const newCommand = yield* Effect.flip(
    store.transact(correction, { ...guard, commandId: "correct-status-2020-02-03-again" }),
  );
  console.log("new command ID: ", newCommand._tag);
  // #endregion twice
});

// A TripleLive precondition on a save that withdraws nothing.
const unmatched = Effect.gen(function* () {
  const { store } = yield* history;
  // #region unmatched
  // Add a note, but only if the Active fact is still live.
  const [active] = yield* store.entity(subject, { validAt: day(2, 11) });
  if (!active) throw new Error("No status covers February 11");
  const refused = yield* Effect.flip(
    store.transact(
      [{ op: "assert", entityId: subject, attribute: ":subject/note", value: string("Approved") }],
      { preconditions: [{ _tag: "TripleLive", id: active.id }] },
    ),
  );
  console.log(refused._tag);
  console.log(refused.message.replace(active.id, "<id of the Active fact>"));
  // #endregion unmatched

  // #region unmatched-fix
  // The same save, guarded by the subject's whole set of live facts instead.
  const live = (yield* store.history(subject)).filter((fact) => Option.isNone(fact.retractedAt));
  const saved = yield* store.transact(
    [{ op: "assert", entityId: subject, attribute: ":subject/note", value: string("Approved") }],
    {
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: live.map((fact) => fact.id) },
      ],
    },
  );
  console.log({ position: saved.position, facts: saved.triples.length });
  // #endregion unmatched-fix
});

// A retired status that starts again later.
const restart = Effect.gen(function* () {
  const { store, status } = yield* history;
  const [active] = yield* store.entity(subject, { validAt: day(3, 1) });
  if (!active) throw new Error("No status covers March 1");
  yield* store.transact(
    [{ op: "retract", id: active.id }, statusFact("Active", active.validFrom, day(3, 1))],
    { preconditions: [{ _tag: "TripleLive", id: active.id }] },
  );
  // #region restart
  // The subject's onboarding opens again on April 1. Nothing is withdrawn: this is a new fact.
  const reopened = yield* store.transact([statusFact("Active", day(4, 1))]);
  console.log({ position: reopened.position, retracted: reopened.retracted });
  for (const [label, validAt] of [
    ["February 20", day(2, 20)],
    ["March 15   ", day(3, 15)],
    ["April 2    ", day(4, 2)],
  ] as const) {
    console.log(label, yield* status({ validAt }));
  }
  // #endregion restart
});

// Run one example by name, for example `... corrections-and-retirements-cases.ts guarded`.
const examples = {
  unguarded,
  guarded,
  twice,
  "whole-subject": wholeSubject,
  unmatched,
  "crossing-short": crossingShort,
  crossing,
  restart,
  "withdraw-only": withdrawOnly,
};
const chosen = examples[process.argv[2] as keyof typeof examples];
if (!chosen) throw new Error(`Name one of: ${Object.keys(examples).join(", ")}`);
await Effect.runPromise(chosen.pipe(Effect.provide(KvTriples.layer)));
