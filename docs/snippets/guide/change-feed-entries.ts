import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

// #region helpers
const subject = (number: number) => EntityId.make(`acct/deep-1/pl:0000000${number}`);
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const date = (time?: number) =>
  time === undefined ? "open" : new Date(time).toISOString().slice(0, 10);

// An assert operation that sets one subject's status, valid from one date and, if given, up to another.
const status = (number: number, value: string, validFrom: number, validTo?: number) =>
  ({
    op: "assert",
    entityId: subject(number),
    attribute: ":subject/status",
    value: string(value),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region backdated
  yield* store.transact([status(1, "Review", day(1, 6))]);
  yield* store.transact([status(2, "Review", day(1, 20))]);

  // Months later: subject 1 really became Active on February 3, 2020. Correct the record.
  const [review] = yield* store.entity(subject(1), { validAt: day(1, 10) });
  if (!review) throw new Error("Subject 1 has no status");
  yield* store.transact([
    { op: "retract", id: review.id },
    status(1, "Review", day(1, 6), day(2, 3)),
    status(1, "Active", day(2, 3)),
  ]);

  const page = yield* store.transactions({ after: 2 });
  for (const entry of page.transactions) {
    for (const change of entry.changes) {
      const value = change.value?.type === "string" ? change.value.value : "";
      console.log(
        entry.position,
        change.op,
        value,
        date(change.validFrom),
        "to",
        date(change.validTo),
      );
    }
  }
  // #endregion backdated

  // #region fact-id
  const [active] = yield* store.entity(subject(1), { validAt: day(3, 1) });
  const added = page.transactions[0]?.changes.at(-1);
  console.log(active?.id === added?.tripleId);
  // #endregion fact-id

  // #region retire
  const [mistake] = yield* store.entity(subject(2), { validAt: day(2, 1) });
  if (!mistake) throw new Error("Subject 2 has no status");
  yield* store.transact([{ op: "retract", id: mistake.id }]);
  const retired = yield* store.transactions({ after: page.next ?? 0 });
  for (const entry of retired.transactions) {
    console.log(
      entry.position,
      entry.changes.map((change) => `${change.op} ${change.entityId}`),
    );
  }
  console.log("subject 2 now:", (yield* store.entity(subject(2))).length, "facts");
  // #endregion retire
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
