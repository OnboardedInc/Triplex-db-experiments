import { EntityId, KvTriples, Triples, integer, type TemporalBasis } from "@triplex-build/triplex";
import {
  DeterministicIdGeneratorLive,
  KvBackend,
  RuntimeClock,
  TripleStoreRuntimeFromServicesLive,
  makeTestKvBackend,
} from "@triplex-build/triplex/internal";
import { Effect, Layer, Option } from "effect";

// #region clock
// The moment the store's clock shows. Every save is recorded at this moment,
// and a read with no validAt treats it as now.
let clock = Date.UTC(2020, 0, 6, 9);
const setClock = (time: number) => {
  clock = time;
};

// An in-memory store like KvTriples.layer, except that it reads `clock` instead
// of the computer's clock, and numbers its IDs in order so every run prints the same ones.
const storeWithClock = KvTriples.layerBackend.pipe(
  Layer.provide(Layer.sync(KvBackend, makeTestKvBackend)),
  Layer.provide(TripleStoreRuntimeFromServicesLive),
  Layer.provide(Layer.succeed(RuntimeClock, { now: Effect.sync(() => clock) })),
  Layer.provide(DeterministicIdGeneratorLive({ idSeed: "guide" })),
);
// #endregion clock

// #region helpers
const subject = EntityId.make("acct/deep-1/pl:00000001");
const rateAttribute = ":subject/hourly-rate-cents";

// A moment in 2020 (UTC) in milliseconds, and back again for printing.
const at = (month: number, date: number, hour = 0, minute = 0) =>
  Date.UTC(2020, month - 1, date, hour, minute);
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const moment = (time: number) => new Date(time).toISOString().slice(0, 16).replace("T", " ");
const dollars = (cents: string) => "$" + (Number(cents) / 100).toFixed(2);

// An assert operation for the subject's hourly rate, in cents.
const rateFact = (cents: string, validFrom: number, validTo?: number) =>
  ({
    op: "assert",
    entityId: subject,
    attribute: rateAttribute,
    value: integer(cents),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;
// #endregion helpers

// The start of every example on the page: the hire on January 6 and five payroll runs.
const start = Effect.gen(function* () {
  const store = yield* Triples;

  // #region reader
  // The subject's hourly rate, read at the basis we pass in.
  const rate = (basis?: TemporalBasis) =>
    Effect.map(store.entity(subject, basis), (facts) =>
      facts
        .filter((fact) => fact.attribute === rateAttribute)
        .map((fact) =>
          fact.value.type === "integer" ? dollars(fact.value.value) : fact.value.type,
        ),
    );
  // #endregion reader

  // #region hire
  setClock(at(1, 6, 9));
  const hired = yield* store.transact([rateFact("2000", at(1, 6))]);
  console.log("recorded", moment(hired.instant), "at position", hired.position);
  console.log(yield* rate());
  // #endregion hire

  // #region payroll
  // Payroll runs at noon on the 15th and on the last day of each month.
  const payrollRuns = [at(2, 15, 12), at(2, 29, 12), at(3, 15, 12), at(3, 31, 12), at(4, 15, 12)];
  for (const run of payrollRuns) {
    setClock(run);
    console.log("payroll on", day(run), "pays", yield* rate());
  }
  // #endregion payroll

  // #region back-pay
  // For every pay run: the read payroll made at the time, made again (valid then, as recorded then),
  // next to the same date read with everything recorded since.
  const payCheck = Effect.gen(function* () {
    for (const run of payrollRuns) {
      const paid = yield* rate({ validAt: run, recordedAt: run });
      const owed = yield* rate({ validAt: run });
      const line = `${day(run)} paid ${paid.join()} owed ${owed.join()}`;
      console.log(paid.join() === owed.join() ? line : line + " re-run");
    }
  });
  // #endregion back-pay

  setClock(at(4, 20, 10, 30));
  return { store, rate, payCheck };
});

// The correction, as one function so that the examples further down can send it again.
const correct = (commandId: string) =>
  Effect.gen(function* () {
    const store = yield* Triples;
    // #region correction
    const [onFile] = yield* store.entity(subject, { validAt: at(3, 1) });
    if (!onFile) throw new Error("No rate covers March 1");
    const correction = yield* store.transact(
      [
        { op: "retract", id: onFile.id },
        rateFact("2000", onFile.validFrom, at(3, 1)),
        rateFact("2200", at(3, 1), Option.getOrUndefined(onFile.validTo)),
      ],
      { commandId, preconditions: [{ _tag: "TripleLive", id: onFile.id }] },
    );
    // #endregion correction
    return correction;
  });

const main = Effect.gen(function* () {
  const { store, rate, payCheck } = yield* start;

  // #region amendment
  setClock(at(4, 20, 10, 30));
  const correction = yield* correct("rate-amendment-2020-03-01");
  console.log("recorded", moment(correction.instant), "at position", correction.position);
  console.log({ facts: correction.triples.length, retracted: correction.retracted });
  // #endregion amendment

  setClock(at(5, 1, 9));

  // #region now
  console.log(yield* rate());
  // #endregion now

  // #region april-now
  console.log(yield* rate({ validAt: at(4, 15) }));
  // #endregion april-now

  // #region april-then
  const aprilPayroll = at(4, 15, 12);
  console.log(yield* rate({ validAt: at(4, 15), recordedAt: aprilPayroll }));
  // #endregion april-then

  // #region march-then
  console.log(yield* rate({ validAt: at(3, 10), recordedAt: aprilPayroll }));
  console.log(yield* rate({ validAt: at(3, 10) }));
  // #endregion march-then

  // #region before-march
  console.log(yield* rate({ validAt: at(2, 14) }));
  console.log(yield* rate({ validAt: at(2, 14), recordedAt: aprilPayroll }));
  // #endregion before-march

  yield* payCheck;

  // #region rows
  const rows = [...(yield* store.history(subject))]
    .filter((row) => row.attribute === rateAttribute)
    .sort((a, b) => a.recordedAt - b.recordedAt || a.validFrom - b.validFrom);
  for (const row of rows) {
    console.log(
      row.value.type === "integer" ? dollars(row.value.value) : row.value.type,
      "valid",
      day(row.validFrom),
      "to",
      Option.match(row.validTo, { onNone: () => "open      ", onSome: day }),
      "| recorded",
      day(row.recordedAt),
      "| withdrawn",
      Option.match(row.retractedAt, { onNone: () => "-", onSome: day }),
    );
  }
  // #endregion rows

  // #region midnight
  console.log(yield* rate({ validAt: at(3, 10), recordedAt: at(4, 20) }));
  console.log(yield* rate({ validAt: at(3, 10), recordedAt: at(4, 21) - 1 }));
  console.log(yield* rate({ validAt: at(3, 10), recordedAt: correction.instant }));
  // #endregion midnight
});

// A correction that withdraws the old rate and adds the new one, but never puts the old rate back.
const putBack = Effect.gen(function* () {
  const { store, rate } = yield* start;
  // #region put-back
  const [onFile] = yield* store.entity(subject, { validAt: at(3, 1) });
  if (!onFile) throw new Error("No rate covers March 1");
  yield* store.transact([{ op: "retract", id: onFile.id }, rateFact("2200", at(3, 1))]);
  setClock(at(5, 1, 9));
  console.log(yield* rate({ validAt: at(3, 10) }));
  console.log(yield* rate({ validAt: at(2, 14) }));
  // #endregion put-back
  // #region put-back-recover
  console.log(yield* rate({ validAt: at(2, 14), recordedAt: at(4, 15, 12) }));
  // #endregion put-back-recover
  // #region put-back-repair
  yield* store.transact([rateFact("2000", at(1, 6), at(3, 1))]);
  console.log(yield* rate({ validAt: at(2, 14) }), yield* rate({ validAt: at(3, 10) }));
  // February 14 as on file on April 25, between the mistaken save and the repair.
  console.log(yield* rate({ validAt: at(2, 14), recordedAt: at(4, 25) }));
  // #endregion put-back-repair
});

// A second amendment on May 5 moves the raise earlier, to February 20.
const revised = Effect.gen(function* () {
  const { store, payCheck } = yield* start;
  yield* correct("rate-amendment-2020-03-01");
  // #region revised
  setClock(at(5, 5, 14));
  const [onFile] = yield* store.entity(subject, { validAt: at(2, 20) });
  if (!onFile) throw new Error("No rate covers February 20");
  yield* store.transact(
    [
      { op: "retract", id: onFile.id },
      rateFact("2000", onFile.validFrom, at(2, 20)),
      rateFact("2200", at(2, 20), Option.getOrUndefined(onFile.validTo)),
    ],
    {
      commandId: "rate-amendment-2020-02-20",
      preconditions: [{ _tag: "TripleLive", id: onFile.id }],
    },
  );
  yield* payCheck;
  // #endregion revised
});

// The same amendment is processed twice, as when an intake job retries after a lost reply.
const twice = Effect.gen(function* () {
  const { store, rate } = yield* start;
  yield* correct("rate-amendment-2020-03-01");
  setClock(at(4, 22, 14));
  // #region twice
  const repeat = yield* Effect.flip(correct("rate-amendment-2020-03-01"));
  console.log(repeat._tag);
  console.log(repeat.message);
  // #endregion twice
  // #region twice-receipt
  const original = yield* store.transactionByCommand("rate-amendment-2020-03-01");
  if (!original) throw new Error("No save has this command ID");
  console.log("position", original.position, "recorded", moment(original.instant));
  // #endregion twice-receipt
  // #region twice-other-id
  const copy = yield* correct("upload-2020-04-22-0007");
  console.log(
    "committed at position",
    copy.position,
    "withdrew",
    copy.retracted,
    "added",
    copy.triples.length,
  );
  console.log(yield* rate({ validAt: at(3, 10) }));
  const stored = (yield* store.history(subject)).filter((row) => row.attribute === rateAttribute);
  console.log("rate rows stored:", stored.length);
  // #endregion twice-other-id
});

// A record time given as a Date instead of milliseconds.
const dateObject = Effect.gen(function* () {
  const { rate } = yield* start;
  // #region date
  const payday = new Date("2020-04-15T12:00:00Z");
  const answer = yield* rate({
    validAt: at(4, 15),
    // @ts-expect-error: recordedAt takes milliseconds, not a Date
    recordedAt: payday,
  }).pipe(Effect.catch((error) => Effect.succeed(`caught ${error._tag}`)));
  console.log(answer);
  // #endregion date
});

const examples = { "put-back": putBack, revised, twice, date: dateObject } as const;
const chosen =
  process.argv[2] === undefined ? main : examples[process.argv[2] as keyof typeof examples];
if (!chosen) throw new Error(`Choose one of: ${Object.keys(examples).join(", ")}`);
await Effect.runPromise(chosen.pipe(Effect.provide(storeWithClock))).catch((error: unknown) =>
  console.log(String(error)),
);
