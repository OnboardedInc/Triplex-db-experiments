import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const save = (number: number, status: string) =>
    store.transact(
      [
        {
          op: "assert",
          entityId: EntityId.make(`acct/deep-1/pl:0000000${number}`),
          attribute: ":person/status",
          value: string(status),
        },
      ],
      { commandId: `intake-${number}` },
    );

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
  yield* save(4, "Review");
  const later = yield* store.transactions({ after: second.next ?? 0 });
  console.log(
    later.transactions.map((entry) => entry.commandId),
    "next:",
    later.next,
  );
  // #endregion later

  // #region restart
  const again = yield* store.transactions({ after: 0 });
  console.log(again.transactions.map((entry) => entry.position));
  // #endregion restart

  // #region loop
  let cursor = later.next ?? 0;
  yield* save(5, "Active");
  for (;;) {
    const batch = yield* store.transactions({ after: cursor, limit: 2 });
    for (const entry of batch.transactions) console.log("apply", entry.position);
    if (batch.next === undefined) break;
    cursor = batch.next; // Store this together with the work you did for the batch.
  }
  console.log("resume after", cursor);
  // #endregion loop
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
