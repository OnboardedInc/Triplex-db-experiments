import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

// #region helpers
const subject = (number: number) => EntityId.make(`acct/deep-1/pl:0000000${number}`);

// An assert operation that sets one subject's status.
const status = (number: number, value: string) =>
  ({
    op: "assert",
    entityId: subject(number),
    attribute: ":subject/status",
    value: string(value),
  }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const save = (number: number, value: string) =>
    store.transact([status(number, value)], { commandId: `intake-${number}`, actor: "intake" });

  // #region saves
  yield* save(1, "Review");
  yield* save(2, "Review");
  yield* save(3, "Active");
  // #endregion saves

  // #region first
  const first = yield* store.transactions({ after: 0, limit: 2 });
  for (const entry of first.transactions) {
    console.log(
      entry.position,
      entry.commandId,
      entry.changes.map((change) => change.entityId),
    );
  }
  console.log("next:", first.next);
  // #endregion first

  // #region second
  const second = yield* store.transactions({ after: first.next ?? 0, limit: 2 });
  console.log(
    second.transactions.map((entry) => entry.position),
    "next:",
    second.next,
  );
  // #endregion second

  // #region empty
  const empty = yield* store.transactions({ after: second.next ?? 0 });
  console.log(empty.transactions.length, "next:", empty.next);
  // #endregion empty

  // #region later
  const fourth = yield* save(4, "Review");
  const later = yield* store.transactions({ after: second.next ?? 0 });
  console.log(
    later.transactions.map((entry) => entry.commandId),
    "next:",
    later.next,
  );
  // #endregion later

  // #region entry
  const [entry] = later.transactions;
  if (!entry) throw new Error("The page is empty");
  console.log({
    position: entry.position,
    commandId: entry.commandId,
    actor: entry.actor,
    sameSaveAsReceipt: entry.txId === fourth.txId,
    sameRecordTime: entry.instant === fourth.instant,
  });
  for (const change of entry.changes) {
    console.log({
      op: change.op,
      entityId: change.entityId,
      attribute: change.attribute,
      value: change.value,
    });
  }
  // #endregion entry

  // #region replace
  const [review] = yield* store.entity(subject(1));
  if (!review) throw new Error("Subject 1 has no status");
  yield* store.transact([{ op: "retract", id: review.id }, status(1, "Active")], {
    commandId: "activate-1",
  });
  const replaced = yield* store.transactions({ after: later.next ?? 0 });
  for (const change of replaced.transactions[0]?.changes ?? []) {
    console.log(change.op, change.entityId, change.value);
  }
  console.log("next:", replaced.next);
  // #endregion replace

  // #region together
  yield* store.transact([status(6, "Review"), status(7, "Review")], { commandId: "intake-6-7" });
  const together = yield* store.transactions({ after: replaced.next ?? 0 });
  for (const saved of together.transactions) {
    console.log(
      saved.position,
      saved.commandId,
      saved.changes.map((change) => change.entityId),
    );
  }
  // #endregion together

  // #region refused
  const cursor = together.next ?? 0;
  // `review` is the fact we read before the replacement above, so this save is out of date.
  const stale = yield* Effect.flip(
    store.transact([{ op: "retract", id: review.id }, status(1, "Review")], {
      preconditions: [{ _tag: "TripleLive", id: review.id }],
    }),
  );
  console.log(stale._tag);
  const afterRefusal = yield* store.transactions({ after: cursor });
  console.log(afterRefusal.transactions.length, yield* store.currentPosition());
  // #endregion refused

  // #region repeat
  const repeat = yield* Effect.flip(save(2, "Review"));
  console.log(repeat._tag);
  const everything = yield* store.transactions({ after: 0 });
  console.log(everything.transactions.filter((saved) => saved.commandId === "intake-2").length);
  // #endregion repeat

  // #region restart
  const again = yield* store.transactions({ after: 0 });
  console.log(again.transactions.map((saved) => saved.position));
  // #endregion restart

  // #region idempotent
  // The reader's own state: the last position it applied. In a real reader this lives in
  // the same database as the work it describes, and is updated in the same write.
  let applied = 0;
  const apply = (saved: { readonly position: number }) => {
    if (saved.position <= applied) return "skip";
    applied = saved.position;
    return "apply";
  };
  const firstRun = (yield* store.transactions({ after: 0 })).transactions.map(apply);
  console.log(firstRun.join(" "));
  const replay = (yield* store.transactions({ after: 0 })).transactions.map(apply);
  console.log(replay.join(" "));
  // #endregion idempotent

  // #region loop
  yield* save(5, "Active");
  let next = cursor;
  for (;;) {
    const page = yield* store.transactions({ after: next, limit: 2 });
    for (const saved of page.transactions) console.log("apply", saved.position, saved.commandId);
    if (page.next === undefined) break;
    next = page.next; // Store this in the same write as the work you did for the page.
  }
  console.log("resume after", next);
  // #endregion loop

  // #region clock
  const byClock = yield* store.transactions({ after: Date.now() });
  console.log(byClock.transactions.length, "next:", byClock.next);
  console.log("current position:", yield* store.currentPosition());
  // #endregion clock

  // #region limits
  const tooMany = yield* Effect.flip(store.transactions({ after: 0, limit: 5_000 }));
  console.log(tooMany._tag, "-", tooMany.message);
  const negative = yield* Effect.flip(store.transactions({ after: -1 }));
  console.log(negative._tag, "-", negative.message);
  // #endregion limits
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
