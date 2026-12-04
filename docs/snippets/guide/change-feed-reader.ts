import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = (number: number) => EntityId.make(`acct/deep-1/pl:0000000${number}`);

const session = Effect.gen(function* () {
  const store = yield* Triples;
  for (const number of [1, 2, 3, 4, 5]) {
    yield* store.transact(
      [
        {
          op: "assert",
          entityId: subject(number),
          attribute: ":subject/status",
          value: string("Review"),
        },
      ],
      { commandId: `intake-${number}` },
    );
  }

  // #region catch-up
  // The reader's stored cursor. A new reader starts at 0.
  let cursor = 0;
  for (;;) {
    const page = yield* store.transactions({ after: cursor, limit: 2 });
    const positions = page.transactions.map((entry) => entry.position);
    if (page.next === undefined) {
      console.log("after", cursor, "->", positions, "up to date");
      break;
    }
    // Apply the page here, then store page.next in the same write.
    console.log("after", cursor, "->", positions, "store", page.next);
    cursor = page.next;
  }
  // #endregion catch-up

  // #region in-memory-wait
  const started = Date.now();
  const waited = yield* store.transactions({ after: cursor, waitMs: 50_000 });
  console.log(
    waited.transactions.length,
    "entries, returned at once:",
    Date.now() - started < 1_000,
  );
  // #endregion in-memory-wait
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
