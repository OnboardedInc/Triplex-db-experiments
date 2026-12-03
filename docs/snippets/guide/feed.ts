import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const store = yield* Triples;
  for (const number of [1, 2, 3]) {
    yield* store.transact(
      [
        {
          op: "assert",
          entityId: EntityId.make(`acct/deep-1/pl:0000000${number}`),
          attribute: ":person/status",
          value: string("Review"),
        },
      ],
      { commandId: `intake-${number}` },
    );
  }

  // #region poll
  let after = 0;
  for (;;) {
    const page = yield* store.transactions({ after, limit: 2 });
    for (const save of page.transactions) {
      console.log(
        save.position,
        save.commandId,
        save.changes.map((change) => change.entityId),
      );
    }
    if (page.next === undefined) break;
    after = page.next; // Store this with your own work.
  }
  console.log("resume after", after);
  // #endregion poll
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
