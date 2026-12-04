import {
  EntityId,
  KvTriples,
  Triples,
  string,
  type TransactionRecord,
} from "@triplex-build/triplex";
import { Effect, Option } from "effect";

// #region helpers
const subject = (n: number) => EntityId.make(`acct/deep-1/pl:0000000${n}`);
const short = (id: string) => id.slice(id.lastIndexOf("/") + 1);
const day = (month: number, date: number) => Date.UTC(2020, month - 1, date);
const status = (n: number, value: string, validFrom = day(1, 6), validTo?: number) =>
  ({
    op: "assert",
    entityId: subject(n),
    attribute: ":subject/status",
    value: string(value),
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
  }) as const;
// Assertion IDs are long and different on every run, so we print f1, f2, ... in the order we first see them.
const names = new Map<string, string>();
const label = (id: string) => {
  if (!names.has(id)) names.set(id, `f${names.size + 1}`);
  return names.get(id)!;
};
// #endregion helpers

// #region copy
// The other system: one row per stored fact, keyed by assertion ID, and the cursor it has read up to.
interface Row {
  readonly subject: string;
  readonly attribute: string;
  readonly value: string;
  readonly validFrom: number;
  readonly validTo?: number;
}
const copy = { rows: new Map<string, Row>(), cursor: 0 };

const apply = (entry: TransactionRecord) => {
  for (const change of entry.changes) {
    console.log("  ", entry.position, change.op, label(change.tripleId), short(change.entityId));
    switch (change.op) {
      case "assert":
        copy.rows.set(change.tripleId, {
          subject: change.entityId,
          attribute: change.attribute,
          value: change.value?.type === "string" ? change.value.value : String(change.value?.type),
          validFrom: change.validFrom ?? 0,
          ...(change.validTo === undefined ? {} : { validTo: change.validTo }),
        });
        break;
      case "retract": // The fact was withdrawn: it is history now, not a live fact.
      case "erase": // The value was removed on request: drop your copy of it too.
        copy.rows.delete(change.tripleId);
        break;
    }
  }
};
// #endregion copy

// #region queue
// Who is in Review today, answered from the copy alone.
const inReview = () => {
  const now = Date.now();
  return [...copy.rows.values()]
    .filter((row) => row.attribute === ":subject/status" && row.value === "Review")
    .filter((row) => row.validFrom <= now && (row.validTo === undefined || now < row.validTo))
    .map((row) => short(row.subject))
    .sort();
};
// #endregion queue

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region catch-up
  const catchUp = Effect.gen(function* () {
    for (;;) {
      const page = yield* store.transactions({ after: copy.cursor, limit: 100 });
      for (const entry of page.transactions) apply(entry);
      if (page.next === undefined) return;
      copy.cursor = page.next; // In a real copy, write this in the same transaction as the rows.
    }
  });
  // #endregion catch-up

  // #region in-step
  // Does the copy hold exactly the facts the store holds as live, for every subject we used?
  const inStep = Effect.gen(function* () {
    const stored = new Set<string>();
    for (const n of [1, 2, 3, 4]) {
      for (const fact of yield* store.history(subject(n))) {
        if (Option.isNone(fact.retractedAt)) stored.add(fact.id);
      }
    }
    return stored.size === copy.rows.size && [...stored].every((id) => copy.rows.has(id));
  });
  // #endregion in-step

  // #region seed
  yield* store.transact([status(1, "Review")], { commandId: "intake-1" });
  yield* store.transact([status(2, "Review")], { commandId: "intake-2" });
  yield* store.transact([status(3, "Active")], { commandId: "intake-3" });
  // #endregion seed

  // #region entry
  const [entry] = (yield* store.transactions({ after: 0, limit: 1 })).transactions;
  if (!entry) throw new Error("The feed is empty");
  const [change] = entry.changes;
  console.log(entry.position, entry.commandId, entry.changes.length);
  console.log(change?.op, change?.entityId, change?.attribute, change?.value, change?.validFrom);
  // #endregion entry

  // #region first-run
  console.log("first run");
  yield* catchUp;
  console.log("cursor", copy.cursor, "in review", inReview());
  // #endregion first-run

  // #region while-stopped
  const [two] = yield* store.entity(subject(2));
  if (!two) throw new Error("Subject 2 has no status");
  yield* store.transact([{ op: "retract", id: two.id }, status(2, "Active", day(2, 3))], {
    commandId: "review-done-2",
  });
  yield* store.transact([status(4, "Review", day(2, 3))], { commandId: "intake-4" });
  // #endregion while-stopped

  // #region resume
  console.log("resume from", copy.cursor);
  yield* catchUp;
  console.log("cursor", copy.cursor, "in review", inReview(), "in step", yield* inStep);
  // #endregion resume

  // #region crash
  const [three] = yield* store.entity(subject(3));
  if (!three) throw new Error("Subject 3 has no status");
  yield* store.transact([{ op: "retract", id: three.id }, status(3, "Review", day(2, 5))], {
    commandId: "reopen-3",
  });
  console.log("run that stops before saving its cursor");
  const page = yield* store.transactions({ after: copy.cursor });
  for (const entry of page.transactions) apply(entry);
  // The process stops here: the rows were written, the cursor was not.
  console.log("restart from", copy.cursor);
  yield* catchUp;
  console.log("rows", copy.rows.size, "in review", inReview(), "in step", yield* inStep);
  // #endregion crash

  // #region notify-naive
  // A notifier sends a message when a subject moves to Review. A message cannot be taken back.
  const isReview = (change: TransactionRecord["changes"][number]) =>
    change.op === "assert" && change.value?.type === "string" && change.value.value === "Review";
  let naive = 0;
  const reopen = yield* store.transactions({ after: 5 });
  for (const entry of reopen.transactions) naive += entry.changes.filter(isReview).length;
  for (const entry of reopen.transactions) naive += entry.changes.filter(isReview).length; // Same page, after a restart.
  console.log("messages sent", naive);
  // #endregion notify-naive

  // #region notify
  // Key each message by the commit and the subject, and remember the keys you have sent.
  const sent = new Set<string>();
  let messages = 0;
  const notify = (entry: TransactionRecord) => {
    for (const change of entry.changes.filter(isReview)) {
      const key = `${entry.txId}:${change.entityId}`;
      if (sent.has(key)) continue;
      sent.add(key);
      messages += 1;
    }
  };
  for (const entry of reopen.transactions) notify(entry);
  for (const entry of reopen.transactions) notify(entry); // Same page, after a restart.
  console.log("messages sent", messages);
  // #endregion notify

  // #region correction
  const [one] = yield* store.entity(subject(1));
  if (!one) throw new Error("Subject 1 has no status");
  yield* store.transact(
    [
      { op: "retract", id: one.id },
      status(1, "Review", day(1, 6), day(2, 3)),
      status(1, "Active", day(2, 3)),
    ],
    { commandId: "fix-1" },
  );
  yield* catchUp;
  for (const row of copy.rows.values()) {
    if (short(row.subject) !== "pl:00000001") continue;
    const to =
      row.validTo === undefined ? "open" : new Date(row.validTo).toISOString().slice(0, 10);
    console.log(row.value, new Date(row.validFrom).toISOString().slice(0, 10), to);
  }
  console.log("in review", inReview(), "in step", yield* inStep);
  // #endregion correction

  // #region on-a-date
  // The copy keeps valid intervals, so it can answer for any date, not only today.
  const statusOn = (n: number, date: number) =>
    [...copy.rows.values()]
      .filter((row) => row.subject === subject(n) && row.attribute === ":subject/status")
      .filter((row) => row.validFrom <= date && (row.validTo === undefined || date < row.validTo))
      .map((row) => row.value);
  console.log("2020-01-20", statusOn(1, day(1, 20)), "2020-03-01", statusOn(1, day(3, 1)));
  // #endregion on-a-date

  // #region notify-correction
  // A move into Review is a change in the answer for the date you care about (here, today):
  // not in Review before the commit, in Review after it. Replay the feed into a scratch copy
  // and compare each changed subject's answer before and after every commit.
  const scratch = new Map<string, Row>();
  const reviewToday = (entityId: string) => {
    const now = Date.now();
    return [...scratch.values()].some(
      (row) =>
        row.subject === entityId &&
        row.attribute === ":subject/status" &&
        row.value === "Review" &&
        row.validFrom <= now &&
        (row.validTo === undefined || now < row.validTo),
    );
  };
  for (const entry of (yield* store.transactions({ after: 0 })).transactions) {
    const changed = [...new Set(entry.changes.map((change) => change.entityId))];
    const before = new Map(changed.map((id) => [id, reviewToday(id)]));
    for (const change of entry.changes) {
      if (change.op !== "assert") scratch.delete(change.tripleId);
      else
        scratch.set(change.tripleId, {
          subject: change.entityId,
          attribute: change.attribute,
          value: change.value?.type === "string" ? change.value.value : String(change.value?.type),
          validFrom: change.validFrom ?? 0,
          ...(change.validTo === undefined ? {} : { validTo: change.validTo }),
        });
    }
    if (entry.position <= 5) continue;
    const loose = entry.changes.filter(isReview).length;
    const moved = changed.filter((id) => !before.get(id) && reviewToday(id)).length;
    console.log("commit", entry.position, "isReview", loose, "movedToReview", moved);
  }
  // #endregion notify-correction

  // #region retire
  const [four] = yield* store.entity(subject(4));
  if (!four) throw new Error("Subject 4 has no status");
  yield* store.transact([{ op: "retract", id: four.id }], { commandId: "withdraw-4" });
  yield* catchUp;
  console.log("in review", inReview(), "in step", yield* inStep);
  // #endregion retire

  // #region retry
  const retry = yield* Effect.flip(
    store.transact([status(4, "Review", day(2, 3))], { commandId: "intake-4" }),
  );
  console.log(retry._tag);
  const before = copy.cursor;
  yield* catchUp;
  console.log("cursor before", before, "after", copy.cursor);
  // #endregion retry

  // #region late
  // A second follower that starts today from 0, with the same two rules and no output.
  const late = new Set<string>();
  const all = yield* store.transactions({ after: 0, limit: 1000 });
  for (const entry of all.transactions) {
    for (const change of entry.changes) {
      if (change.op === "assert") late.add(change.tripleId);
      else late.delete(change.tripleId);
    }
  }
  const same = late.size === copy.rows.size && [...late].every((id) => copy.rows.has(id));
  console.log(
    "commits",
    all.transactions.length,
    "rows",
    late.size,
    "same rows as the first follower",
    same,
  );
  // #endregion late

  // #region empty-page
  const empty = yield* store.transactions({ after: copy.cursor });
  console.log(empty.transactions.length, empty.next);
  // #endregion empty-page

  // #region lost-cursor
  // The mistake: taking next from every page, with a default to keep the type checker quiet.
  const lost = empty.next ?? 0;
  const replay = yield* store.transactions({ after: lost });
  console.log(
    "entries returned",
    replay.transactions.length,
    "first",
    replay.transactions[0]?.position,
  );
  // #endregion lost-cursor

  // #region other-database
  const ahead = yield* store.transactions({ after: 500 });
  console.log(ahead.transactions.length, ahead.next, "head", yield* store.currentPosition());
  // #endregion other-database

  // #region bad-requests
  // A cursor read back from a database column can arrive as text: node-postgres returns bigint columns as strings.
  const storedCursor: unknown = "8";
  const text = yield* Effect.flip(store.transactions({ after: storedCursor as number }));
  console.log(text._tag, text.message);
  const fromColumn = Number(storedCursor);
  if (!Number.isSafeInteger(fromColumn) || fromColumn < 0)
    throw new Error(`The stored cursor ${String(storedCursor)} is not a position`);
  const fixed = yield* store.transactions({ after: fromColumn });
  console.log("after Number()", fixed.transactions.length, fixed.next);
  // #endregion bad-requests

  // #region keyed-by-field
  // The mistake: one row per subject and field, so a new assert overwrites and any retract deletes.
  const byField = new Map<string, string>();
  const applyByField = (entry: TransactionRecord) => {
    for (const change of entry.changes) {
      const key = `${short(change.entityId)} ${change.attribute}`;
      if (change.op === "assert" && change.value?.type === "string")
        byField.set(key, change.value.value);
      else byField.delete(key);
    }
  };
  for (const entry of (yield* store.transactions({ after: 0 })).transactions) applyByField(entry);
  console.log("keyed by field", [...byField.entries()]);
  // Subject 1 was never in Review after all: retire that past fact, and keep Active.
  const pastReview = (yield* store.history(subject(1))).find(
    (fact) =>
      Option.isNone(fact.retractedAt) &&
      fact.value.type === "string" &&
      fact.value.value === "Review",
  );
  if (!pastReview) throw new Error("Subject 1 has no past Review");
  yield* store.transact([{ op: "retract", id: pastReview.id }], { commandId: "drop-review-1" });
  for (const entry of (yield* store.transactions({ after: 8 })).transactions) applyByField(entry);
  console.log("keyed by field", [...byField.entries()]);
  yield* catchUp;
  console.log("keyed by assertion ID", statusOn(1, Date.now()), "in step", yield* inStep);
  // #endregion keyed-by-field
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
