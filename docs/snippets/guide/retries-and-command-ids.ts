import { createHash } from "node:crypto";
import { EntityId, KvTriples, Triples, string, type TransactOp } from "@triplex-build/triplex";
import { Data, Effect } from "effect";

// #region helpers
const subject = EntityId.make("acct/deep-1/pl:00000001");

// An assert operation for subject 1 with a text value.
const fact = (attribute: string, value: string) =>
  ({ op: "assert", entityId: subject, attribute, value: string(value) }) as const;

// The form submission our handler saves: a status and a note, in one save.
const form = [fact(":subject/status", "Review"), fact(":subject/note", "Form received")];

// The current text values of one field of subject 1.
const values = (attribute: string) =>
  Effect.flatMap(Triples, (store) =>
    Effect.map(store.entity(subject), (facts) =>
      facts
        .filter((item) => item.attribute === attribute)
        .map((item) => (item.value.type === "string" ? item.value.value : item.value.type)),
    ),
  );
// #endregion helpers

// #region lost-reply
// Stands in for a network that loses the reply: the save runs and commits,
// and then the caller gets a timeout instead of the receipt.
class Timeout extends Data.TaggedError("Timeout")<{}> {}
const replyLost = <A, E, R>(save: Effect.Effect<A, E, R>) =>
  Effect.andThen(save, Effect.fail(new Timeout()));
// #endregion lost-reply

const withoutCommandIds = Effect.gen(function* () {
  const store = yield* Triples;

  // #region no-id
  const lost = yield* Effect.flip(replyLost(store.transact(form)));
  console.log(lost._tag);
  const retry = yield* store.transact(form);
  console.log(retry.position, yield* values(":subject/note"));
  // #endregion no-id

  // #region no-id-journal
  const journal = yield* store.transactions({ after: 0 });
  for (const entry of journal.transactions) {
    console.log(
      entry.position,
      entry.changes.map((change) => change.attribute),
    );
  }
  // #endregion no-id-journal

  // #region new-id-per-attempt
  // The mistake: a fresh command ID made inside the code that sends.
  const sendNote = () =>
    store.transact([fact(":subject/note", "Called back")], {
      commandId: `note-${crypto.randomUUID()}`,
    });
  yield* Effect.flip(replyLost(sendNote()));
  const resent = yield* sendNote();
  console.log(resent.position, yield* values(":subject/note"));
  // #endregion new-id-per-attempt
});

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region with-id
  const send = store.transact(form, { commandId: "form-7f3a", actor: "form-handler" });
  const lost = yield* Effect.flip(replyLost(send));
  console.log(lost._tag);
  const retry = yield* Effect.flip(send);
  console.log(retry._tag);
  console.log(retry.message);
  console.log(yield* values(":subject/note"), yield* store.currentPosition());
  // #endregion with-id

  // #region save-once
  // Sends a save under a command ID. When that command already committed,
  // it returns the first save's receipt instead of failing.
  const saveOnce = (operations: readonly TransactOp[], commandId: string) =>
    store.transact(operations, { commandId, actor: "form-handler" }).pipe(
      Effect.map((receipt) => ({
        txId: receipt.txId,
        position: receipt.position,
        duplicate: false,
      })),
      Effect.catchTag("CommandAlreadyCommittedError", (refused) =>
        Effect.map(store.transaction(refused.transactionId), (first) => ({
          txId: first!.txId,
          position: first!.position,
          duplicate: true,
        })),
      ),
    );
  // #endregion save-once

  // #region save-once-run
  console.log(yield* saveOnce(form, "form-7f3a"));
  // #endregion save-once-run

  // #region never-sent
  const checked = [fact(":subject/note", "Form checked")];
  // This time the request fails before it reaches the store.
  const neverSent = yield* Effect.flip(
    Effect.andThen(Effect.fail(new Timeout()), saveOnce(checked, "form-8b21")),
  );
  console.log(neverSent._tag, yield* store.transactionByCommand("form-8b21"));
  console.log(yield* saveOnce(checked, "form-8b21"));
  console.log(yield* saveOnce(checked, "form-8b21"));
  // #endregion never-sent

  // #region lookup
  const entry = yield* store.transactionByCommand("form-7f3a");
  console.log({
    position: entry?.position,
    actor: entry?.actor,
    commandId: entry?.commandId,
    changes: entry?.changes.map((change) => `${change.op} ${change.attribute}`),
  });
  console.log(yield* store.transactionByCommand("form-0000"));
  // #endregion lookup

  // #region different-body
  const rejected = [fact(":subject/status", "Review"), fact(":subject/note", "Form rejected")];
  console.log(yield* saveOnce(rejected, "form-7f3a"));
  console.log(yield* values(":subject/note"));
  // #endregion different-body

  // #region fingerprint
  class CommandReused extends Data.TaggedError("CommandReused")<{ message: string }> {}

  // A fingerprint of the change itself: the same operations give the same text.
  const fingerprint = (operations: readonly TransactOp[]) =>
    createHash("sha256").update(JSON.stringify(operations)).digest("hex");

  const saveOnceChecked = (operations: readonly TransactOp[], commandId: string) => {
    const intent = fingerprint(operations);
    return store
      .transact(operations, { commandId, correlationId: intent, actor: "form-handler" })
      .pipe(
        Effect.map((receipt) => ({ position: receipt.position, duplicate: false })),
        Effect.catchTag("CommandAlreadyCommittedError", (refused) =>
          Effect.flatMap(store.transaction(refused.transactionId), (first) =>
            first?.correlationId === intent
              ? Effect.succeed({ position: first.position, duplicate: true })
              : Effect.fail(
                  new CommandReused({
                    message: `Command ${commandId} already belongs to a different change`,
                  }),
                ),
          ),
        ),
      );
  };
  // #endregion fingerprint

  // #region fingerprint-run
  const approved = [fact(":subject/note", "Form approved")];
  console.log(yield* saveOnceChecked(approved, "form-9c40"));
  console.log(yield* saveOnceChecked(approved, "form-9c40"));
  const reused = yield* Effect.flip(saveOnceChecked(rejected, "form-9c40"));
  console.log(reused._tag, "-", reused.message);
  // #endregion fingerprint-run

  // #region fingerprint-rebuilt
  // The note carries the time the operations were built.
  const stamped = () => [fact(":subject/note", `Form approved at ${new Date().toISOString()}`)];
  const firstAttempt = stamped();
  console.log(yield* saveOnceChecked(firstAttempt, "form-b7e2"));
  yield* Effect.sleep("10 millis"); // the retry goes out a moment later
  // The mistake: the retry builds the operations again.
  const rebuilt = yield* Effect.flip(saveOnceChecked(stamped(), "form-b7e2"));
  console.log(rebuilt._tag);
  // The fix: resend the operations that the first attempt sent.
  console.log(yield* saveOnceChecked(firstAttempt, "form-b7e2"));
  // #endregion fingerprint-rebuilt

  // #region double-click
  const before = yield* store.currentPosition();
  const click = store
    .transact([fact(":subject/note", "Clicked twice")], { commandId: "form-d1c2" })
    .pipe(
      Effect.map((receipt) => `committed at ${receipt.position}`),
      Effect.catchTag("CommandAlreadyCommittedError", (refused) => Effect.succeed(refused._tag)),
    );
  console.log(yield* Effect.all([click, click], { concurrency: "unbounded" }));
  console.log(before, "->", yield* store.currentPosition());
  // #endregion double-click

  // #region stale-retry
  const read = yield* store.entity(subject);
  const edit = [
    ...read
      .filter((item) => item.attribute === ":subject/note")
      .map((item) => ({ op: "retract", id: item.id }) as const),
    fact(":subject/note", "Form approved by the reviewer"),
  ];
  const guarded = (commandId: string) =>
    store.transact(edit, {
      commandId,
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: read.map((item) => item.id) },
      ],
    });
  yield* Effect.flip(replyLost(guarded("form-e5f6")));
  // Someone else changes the role before the retry goes out.
  yield* store.transact([fact(":subject/role", "Lead")]);
  const resend = yield* Effect.flip(guarded("form-e5f6"));
  console.log(resend._tag);
  if (resend._tag === "CommandAlreadyCommittedError") {
    const first = yield* store.transaction(resend.transactionId);
    console.log(first?.position, yield* values(":subject/note"));
  }
  // #endregion stale-retry

  // #region stale-new
  const another = yield* Effect.flip(guarded("form-f7a8"));
  console.log(another._tag);
  console.log(another.message);
  // #endregion stale-new

  // #region long-after
  const busy = EntityId.make("acct/deep-1/pl:00000003");
  for (let i = 0; i < 1000; i++) {
    yield* store.transact([
      { op: "assert", entityId: busy, attribute: ":subject/note", value: string(`Log-${i}`) },
    ]);
  }
  console.log(yield* store.currentPosition(), yield* saveOnce(form, "form-7f3a"));
  // #endregion long-after

  // #region other-subject
  const second = EntityId.make("acct/deep-1/pl:00000002");
  const elsewhere = yield* Effect.flip(
    store.transact(
      [
        {
          op: "assert",
          entityId: second,
          attribute: ":subject/note",
          value: string("Form received"),
        },
      ],
      { commandId: "form-7f3a" },
    ),
  );
  console.log(elsewhere._tag);
  // #endregion other-subject
});

await Effect.runPromise(withoutCommandIds.pipe(Effect.provide(KvTriples.layer)));
await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));

// #region new-store
const newStore = Effect.gen(function* () {
  const store = yield* Triples;
  const receipt = yield* store.transact(form, { commandId: "form-7f3a" });
  console.log(receipt.position);
});

// A store of its own: KvTriples.layer makes a new, empty one.
await Effect.runPromise(newStore.pipe(Effect.provide(KvTriples.layer)));
// #endregion new-store
