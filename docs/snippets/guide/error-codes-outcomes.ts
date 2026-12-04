import {
  EntityId,
  KvTriples,
  TransactionOutcomeUnknown,
  Triples,
  UnsupportedValueTypeError,
  WriteError,
  string,
} from "@triplex-build/triplex";
import { Data, Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const note = (text: string) =>
  ({ op: "assert", entityId: subject, attribute: ":subject/note", value: string(text) }) as const;

// #region outcome
type Outcome = "refused" | "already saved" | "look it up";

const outcomeOf = (error: { readonly _tag: string }): Outcome => {
  switch (error._tag) {
    case "InvalidTripleError":
    case "TransactionConflictError":
    case "ConstraintViolationError":
      return "refused";
    case "CommandAlreadyCommittedError":
      return "already saved";
    default:
      return "look it up";
  }
};
// #endregion outcome

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region classify
  const first = yield* store.transact([note("Form received")], { commandId: "note-0001" });
  const attempts = {
    "a NUL character in the note": store.transact([note("a\0b")]),
    "a precondition that does not hold": store.transact([note("Called back")], {
      preconditions: [{ _tag: "EntityState", entityId: subject, tripleIds: [] }],
    }),
    "the same command ID again": store.transact([note("Form received")], {
      commandId: "note-0001",
    }),
    "an empty command ID": store.transact([note("Form received")], { commandId: "" }),
  };
  for (const [label, attempt] of Object.entries(attempts)) {
    const error = yield* Effect.flip(attempt);
    console.log(`${label}: ${error._tag} -> ${outcomeOf(error)}`);
  }
  console.log("position:", first.position, "->", yield* store.currentPosition());
  // #endregion classify

  // #region unknown
  const lost = new TransactionOutcomeUnknown({
    operationId: "op-1",
    attemptId: "try-1",
    commandId: "note-0002",
  });
  console.log(lost._tag, lost.reason, lost.commandId);
  console.log(lost instanceof WriteError, outcomeOf(lost));
  // #endregion unknown

  // #region recipe
  class CommandReused extends Data.TaggedError("CommandReused")<{ readonly commandId: string }> {}

  // Save once, even when the reply is lost: look the command ID up before sending again,
  // and accept what you find only if it records this same change.
  const saveOnce = (
    text: string,
    commandId: string,
    firstTry = store.transact([note(text)], { commandId, correlationId: text }),
  ) =>
    firstTry.pipe(
      Effect.map((receipt) => ({ position: receipt.position, how: "saved" })),
      Effect.catch((error) =>
        Effect.gen(function* () {
          if (outcomeOf(error) === "refused") return yield* Effect.fail(error);
          const found = yield* store.transactionByCommand(commandId);
          if (!found) {
            const receipt = yield* store.transact([note(text)], { commandId, correlationId: text });
            return { position: receipt.position, how: "sent again" };
          }
          if (found.correlationId !== text) return yield* new CommandReused({ commandId });
          return { position: found.position, how: "found the earlier save" };
        }),
      ),
    );
  // #endregion recipe

  // #region recipe-runs
  const unknown = (commandId: string) =>
    new TransactionOutcomeUnknown({ operationId: commandId, attemptId: "try-1", commandId });

  // The save committed, then the reply was lost.
  const committedThenLost = store
    .transact([note("Form checked")], { commandId: "note-0003", correlationId: "Form checked" })
    .pipe(Effect.andThen(Effect.fail(unknown("note-0003"))));
  console.log(yield* saveOnce("Form checked", "note-0003", committedThenLost));
  console.log("position:", yield* store.currentPosition());

  // The connection failed before the save reached the store.
  const lostBeforeCommit = Effect.fail(unknown("note-0004"));
  console.log(yield* saveOnce("Form filed", "note-0004", lostBeforeCommit));
  console.log("position:", yield* store.currentPosition());

  // A different change sent by mistake with a command ID that is already used.
  const reused = yield* Effect.flip(saveOnce("Form rejected", "note-0003"));
  console.log(reused._tag, "position:", yield* store.currentPosition());
  // #endregion recipe-runs

  // #region by-reason
  // WriteError reasons that mean the save was refused and nothing was written.
  const definite = [
    "serialization-conflict",
    "save-too-large",
    "save-request-too-large",
    "commit-order",
    "unsupported-value-type",
  ];

  const outcomeByReason = (error: { readonly _tag: string; readonly reason?: string }): Outcome =>
    error._tag === "WriteError" && error.reason !== undefined && definite.includes(error.reason)
      ? "refused"
      : outcomeOf(error);
  // #endregion by-reason

  // #region by-reason-runs
  const writeErrors = {
    "no reason": yield* Effect.flip(store.transact([note("Form received")], { commandId: "" })),
    "unsupported-value-type": new UnsupportedValueTypeError("datomic", "bytes"),
    "outcome-unknown": unknown("note-0005"),
  };
  for (const [label, error] of Object.entries(writeErrors)) {
    console.log(`${label}: ${outcomeOf(error)} -> ${outcomeByReason(error)}`);
  }
  // #endregion by-reason-runs
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
