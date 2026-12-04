import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const note = (text: string) =>
  ({ op: "assert", entityId: subject, attribute: ":subject/note", value: string(text) }) as const;

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region flip
  const first = store.transact([note("Form received")], { commandId: "note-0001" });
  yield* first;
  const failure = yield* Effect.flip(first);
  console.log(failure._tag);
  console.log(failure.message.replace(/_tx\/\w+/, "_tx/..."));
  // #endregion flip

  // #region fields
  if (failure._tag === "CommandAlreadyCommittedError") {
    console.log(failure.commandId, failure.transactionId.slice(0, 4) + "...");
  }
  // #endregion fields

  // #region catch
  const position = yield* first.pipe(
    Effect.map((receipt) => receipt.position),
    Effect.catchTag("CommandAlreadyCommittedError", (error) =>
      Effect.map(store.transaction(error.transactionId), (original) => original?.position),
    ),
  );
  console.log(position);
  // #endregion catch

  // #region tags
  const answer = yield* store.transact([note("a\0b")]).pipe(
    Effect.map(() => "saved"),
    Effect.catchTags({
      InvalidTripleError: (error) => Effect.succeed(`fix the value: ${error.message}`),
      TransactionConflictError: () => Effect.succeed("read again"),
    }),
  );
  console.log(answer);
  // #endregion tags

  // #region wrong-tag
  const save = store.transact([note("Called back")]);
  // @ts-expect-error StaleSave is a playground API code. No SDK error has that tag.
  const wrong = Effect.catchTag(save, "StaleSave", () => Effect.succeed(0));
  // #endregion wrong-tag
  void wrong;

  // #region uncaught
  const exit = yield* Effect.exit(store.transact([note("a\0b")]));
  console.log(exit._tag);
  // #endregion uncaught
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
