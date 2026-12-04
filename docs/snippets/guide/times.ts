import { EntityId, KvTriples, Triples, string, type TemporalBasis } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

// #region helpers
// Midnight UTC on a day in 2020, in milliseconds.
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
// The reverse, for printing: milliseconds to "2020-01-06".
const date = (time: number) => new Date(time).toISOString().slice(0, 10);
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region reader
  // The subject's status values, read at the basis we pass in.
  const status = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === ":subject/status")
        .map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );
  // #endregion reader

  // #region first
  const first = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Review"),
      validFrom: day(1, 6),
    },
  ]);
  console.log(yield* status({ validAt: day(1, 20) }));
  console.log(yield* status({ validAt: day(1, 1) }));
  // #endregion first

  // #region fields
  const [review] = yield* store.entity(subject, { validAt: day(1, 20) });
  if (!review) throw new Error("The status fact is missing");
  console.log("validFrom", date(review.validFrom));
  console.log("validTo  ", Option.getOrNull(review.validTo));
  console.log("recorded by this save", review.recordedAt === first.instant);
  // #endregion fields

  // #region late
  console.log(yield* status({ validAt: day(1, 20), recordedAt: first.instant }));
  console.log(yield* status({ validAt: day(1, 20), recordedAt: first.instant - 1 }));
  // #endregion late
  yield* Effect.sleep("5 millis");

  // #region second
  const second = yield* store.transact([
    { op: "retract", id: review.id },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Review"),
      validFrom: day(1, 6),
      validTo: day(2, 10),
    },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/status",
      value: string("Active"),
      validFrom: day(2, 10),
    },
  ]);
  console.log(first.position, second.position);
  // #endregion second

  // #region valid
  console.log(yield* status({ validAt: day(1, 20) }));
  console.log(yield* status({ validAt: day(2, 10) - 1 }));
  console.log(yield* status({ validAt: day(2, 10) }));
  console.log(yield* status());
  // #endregion valid

  // #region recorded
  console.log(yield* status({ validAt: day(2, 11), recordedAt: first.instant }));
  console.log(yield* status({ validAt: day(2, 11), recordedAt: second.instant }));
  // #endregion recorded

  // #region grid
  for (const [name, receipt] of [
    ["save 1", first],
    ["save 2", second],
  ] as const) {
    for (const validAt of [day(1, 20), day(2, 11)]) {
      const values = yield* status({ validAt, recordedAt: receipt.instant });
      console.log(`recorded at ${name}, valid on ${date(validAt)}:`, values);
    }
  }
  // #endregion grid

  // #region intervals
  // Name a record time after the save that wrote it.
  const save = (time: number) => (time === first.instant ? "save 1" : "save 2");
  const facts = (yield* store.history(subject))
    .filter((fact) => fact.attribute === ":subject/status")
    .toSorted((a, b) => a.recordedAt - b.recordedAt || a.validFrom - b.validFrom);
  for (const fact of facts) {
    const value = fact.value.type === "string" ? fact.value.value : fact.value.type;
    const validTo = Option.match(fact.validTo, { onNone: () => "no end", onSome: date });
    const withdrawn = Option.match(fact.retractedAt, {
      onNone: () => "not withdrawn",
      onSome: (time) => `withdrawn by ${save(time)}`,
    });
    console.log(
      value.padEnd(7),
      `valid ${date(fact.validFrom)} to ${validTo.padEnd(10)}`,
      `| recorded by ${save(fact.recordedAt)}, ${withdrawn}`,
    );
  }
  // #endregion intervals

  // #region today
  console.log(yield* status({ recordedAt: first.instant }));
  console.log(yield* status({ recordedAt: second.instant }));
  // #endregion today

  // #region default
  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/note", value: string("Form received") },
  ]);
  const notes = (basis?: TemporalBasis) =>
    Effect.map(
      store.entity(subject, basis),
      (facts) => facts.filter((fact) => fact.attribute === ":subject/note").length,
    );
  console.log(yield* notes());
  console.log(yield* notes({ validAt: day(2, 11) }));
  // #endregion default

  // #region seconds
  console.log(yield* status({ validAt: day(2, 11) / 1000 }));
  console.log(date(day(2, 11) / 1000));
  // #endregion seconds

  // #region scheduled
  const nextWeek = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const role = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === ":subject/role")
        .map((fact) => (fact.value.type === "string" ? fact.value.value : fact.value.type)),
    );
  const plan = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/role",
      value: string("Crew"),
      validFrom: day(1, 6),
      validTo: nextWeek,
    },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/role",
      value: string("Lead"),
      validFrom: nextWeek,
    },
  ]);
  console.log(yield* role());
  console.log(yield* role({ validAt: nextWeek }));
  // #endregion scheduled
  yield* Effect.sleep("5 millis");

  // #region cancel
  // The plan changes: the subject stays Crew. Withdraw both planned facts
  // and save Crew again with no end.
  const cancel = yield* store.transact([
    ...plan.triples.map((fact) => ({ op: "retract" as const, id: fact.id })),
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/role",
      value: string("Crew"),
      validFrom: day(1, 6),
    },
  ]);
  console.log({ position: cancel.position, retracted: cancel.retracted });
  console.log(yield* role({ validAt: nextWeek }));
  console.log(yield* role({ validAt: nextWeek, recordedAt: plan.instant }));
  // #endregion cancel

  // #region backwards
  const backwards = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/phase",
      value: string("Training"),
      validFrom: day(3, 1),
      validTo: day(2, 1),
    },
  ]);
  const phases = (facts: readonly { attribute: string }[]) =>
    facts.filter((fact) => fact.attribute === ":subject/phase").length;
  console.log("saved at position", backwards.position);
  console.log(
    "visible on February 15:",
    phases(yield* store.entity(subject, { validAt: day(2, 15) })),
  );
  console.log(
    "visible on March 15:   ",
    phases(yield* store.entity(subject, { validAt: day(3, 15) })),
  );
  console.log("rows in history:       ", phases(yield* store.history(subject)));
  // #endregion backwards
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
