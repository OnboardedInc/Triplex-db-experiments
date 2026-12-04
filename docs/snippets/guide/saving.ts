import { EntityId, KvTriples, Triples, number, string } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

// #region helpers
const subject = EntityId.make("acct/deep-1/pl:00000001");

// An assert operation for subject 1 with a text value.
const fact = (attribute: string, value: string) =>
  ({ op: "assert", entityId: subject, attribute, value: string(value) }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region values
  // The current text values of one field of subject 1.
  const values = (attribute: string) =>
    Effect.map(store.entity(subject), (facts) =>
      facts
        .filter((item) => item.attribute === attribute)
        .map((item) => (item.value.type === "string" ? item.value.value : item.value.type)),
    );
  // #endregion values

  // #region save
  const receipt = yield* store.transact([
    fact(":subject/status", "Review"),
    fact(":subject/note", "Waiting for a form"),
  ]);
  console.log({
    txId: receipt.txId.slice(0, 4) + "...",
    position: receipt.position,
    facts: receipt.triples.length,
    retracted: receipt.retracted,
  });
  // #endregion save

  // #region receipt-fact
  const status = receipt.triples[0]!;
  console.log({
    id: status.id,
    attribute: status.attribute,
    sameSave: Option.getOrNull(status.txId) === receipt.txId,
    recordedAtIsInstant: status.recordedAt === receipt.instant,
    validFromIsInstant: status.validFrom === receipt.instant,
  });
  // #endregion receipt-fact

  // #region lookup-tx
  const record = yield* store.transaction(receipt.txId);
  console.log({
    position: record?.position,
    sameInstant: record?.instant === receipt.instant,
    changes: record?.changes.map((change) => `${change.op} ${change.attribute}`),
  });
  // #endregion lookup-tx

  // #region position
  const next = yield* store.transact([fact(":subject/role", "Crew")]);
  console.log(next.position, yield* store.currentPosition());
  // #endregion position

  // #region refused
  const refused = yield* Effect.flip(
    store.transact([
      fact(":subject/note", "Score added"),
      { op: "assert", entityId: subject, attribute: ":subject/score", value: number(0 / 0) },
    ]),
  );
  console.log(refused._tag, yield* store.currentPosition());
  // #endregion refused

  // #region empty
  const nothing = yield* store.transact([]);
  console.log(nothing.position, nothing.triples.length, nothing.retracted);
  // #endregion empty

  // #region separate
  yield* store.assert({
    entityId: subject,
    attribute: ":subject/first-name",
    value: string("Vexari"),
  });
  yield* store.assert({
    entityId: subject,
    attribute: ":subject/last-name",
    value: string("03EWC01"),
  });
  console.log(yield* store.currentPosition());
  // #endregion separate

  // #region journal
  const journal = yield* store.transactions({ after: 0 });
  for (const entry of journal.transactions) {
    console.log(
      entry.position,
      entry.changes.map((change) => change.attribute),
    );
  }
  // #endregion journal

  // #region twice
  yield* store.transact([fact(":subject/status", "Active")]);
  console.log(yield* values(":subject/status"));
  // #endregion twice

  // #region replace
  const before = yield* store.entity(subject);
  const statuses = before.filter((item) => item.attribute === ":subject/status");
  const replaced = yield* store.transact([
    ...statuses.map((item) => ({ op: "retract", id: item.id }) as const),
    fact(":subject/status", "Active"),
  ]);
  console.log({ facts: replaced.triples.length, retracted: replaced.retracted });
  console.log(yield* values(":subject/status"));
  // #endregion replace

  // #region kept
  const everything = yield* store.history(subject);
  for (const item of everything.filter((item) => item.attribute === ":subject/status")) {
    console.log(item.value.value, Option.isSome(item.retractedAt) ? "withdrawn" : "current");
  }
  // #endregion kept

  // #region pattern
  const swept = yield* store.transact([
    { op: "retract-pattern", pattern: { entityId: subject, attribute: ":subject/status" } },
    fact(":subject/status", "Review"),
  ]);
  console.log(swept.retracted, yield* values(":subject/status"));
  // #endregion pattern

  // #region retract-again
  const again = yield* store.transact([{ op: "retract", id: statuses[0]!.id }]);
  console.log({ position: again.position, retracted: again.retracted });
  // #endregion retract-again

  // #region command
  const save = store.transact([fact(":subject/note", "Form received")], {
    commandId: "note-0001",
    actor: "docs",
  });
  const first = yield* save;
  const repeat = yield* Effect.flip(save);
  console.log(first.position, repeat._tag);
  console.log(repeat.message);
  if (repeat._tag === "CommandAlreadyCommittedError") {
    console.log(repeat.transactionId === first.txId, yield* store.currentPosition());
  }
  // #endregion command

  // #region command-content
  const reused = yield* Effect.flip(
    store.transact([fact(":subject/note", "Form rejected")], { commandId: "note-0001" }),
  );
  const notes = yield* values(":subject/note");
  console.log(reused._tag, notes.includes("Form rejected"));
  // #endregion command-content

  // #region command-scope
  const elsewhere = yield* Effect.flip(
    store.transact(
      [
        {
          op: "assert",
          entityId: EntityId.make("acct/deep-1/pl:00000002"),
          attribute: ":subject/note",
          value: string("Form received"),
        },
      ],
      { commandId: "note-0001" },
    ),
  );
  console.log(elsewhere._tag, yield* store.currentPosition());
  // #endregion command-scope

  // #region lookup
  const found = yield* store.transactionByCommand("note-0001");
  console.log({
    position: found?.position,
    actor: found?.actor,
    sameSave: found?.txId === first.txId,
    changes: found?.changes.map((change) => `${change.op} ${change.attribute}`),
  });
  console.log(yield* store.transactionByCommand("note-9999"));
  // #endregion lookup

  // #region created-by
  console.log(Option.getOrNull(first.triples[0]!.createdBy));
  // #endregion created-by

  // #region correlation
  const intent = JSON.stringify({ subject, note: "Form checked" });
  const checked = yield* store.transact([fact(":subject/note", "Form checked")], {
    commandId: "note-0002",
    correlationId: intent,
  });
  const stored = yield* store.transactionByCommand("note-0002");
  console.log(checked.position, stored?.correlationId === intent);
  // #endregion correlation

  // #region command-empty
  const blank = yield* Effect.flip(
    store.transact([fact(":subject/note", "No ID")], { commandId: "" }),
  );
  console.log(blank._tag, "-", blank.message);
  // #endregion command-empty

  // #region editors-read
  // Opening the form keeps two things: the IDs of every fact still on record for the
  // subject, whatever its dates, for the precondition; then the current facts to show.
  const open = Effect.gen(function* () {
    const onRecord = (yield* store.history(subject))
      .filter((item) => Option.isNone(item.retractedAt))
      .map((item) => item.id);
    return { onRecord, facts: yield* store.entity(subject) };
  });
  // Ana and Ben open the same subject's form.
  const ana = yield* open;
  const ben = yield* open;
  const roleIn = (read: typeof ana) =>
    read.facts
      .filter((item) => item.attribute === ":subject/role")
      .map((item) => item.value.value);
  console.log(roleIn(ana), roleIn(ben), yield* store.currentPosition());
  // #endregion editors-read

  // #region save-role
  // The form's save: replace the role, on condition that the subject is exactly as `read` saw it.
  const saveRole = (read: typeof ana, role: string, commandId: string) =>
    store.transact(
      [
        ...read.facts
          .filter((item) => item.attribute === ":subject/role")
          .map((item) => ({ op: "retract", id: item.id }) as const),
        fact(":subject/role", role),
      ],
      {
        commandId,
        preconditions: [{ _tag: "EntityState", entityId: subject, tripleIds: read.onRecord }],
      },
    );
  // #endregion save-role

  // #region ben-saves
  const benSave = yield* saveRole(ben, "Senior crew", "role-0001");
  console.log(benSave.position, yield* values(":subject/role"));
  // #endregion ben-saves

  // #region stale
  const stale = yield* Effect.flip(saveRole(ana, "Lead", "role-0002"));
  console.log(stale._tag);
  console.log(stale.message);
  if (stale._tag === "TransactionConflictError") console.log(stale.entityId);
  console.log(yield* values(":subject/role"), yield* store.currentPosition());
  // #endregion stale

  // #region fresh
  const reread = yield* open;
  console.log(roleIn(reread));
  const guarded = yield* saveRole(reread, "Lead", "role-0002");
  console.log(guarded.position, yield* values(":subject/role"));
  // #endregion fresh

  // #region live
  const seen = (yield* store.entity(subject)).find((item) => item.attribute === ":subject/status")!;
  // Someone else changes the note, but not the status.
  yield* store.transact([fact(":subject/note", "Called back")]);
  const swap = yield* store.transact(
    [{ op: "retract", id: seen.id }, fact(":subject/status", "Active")],
    { preconditions: [{ _tag: "TripleLive", id: seen.id }] },
  );
  console.log(swap.position, yield* values(":subject/status"));
  // #endregion live

  // #region live-stale
  const late = yield* Effect.flip(
    store.transact([{ op: "retract", id: seen.id }, fact(":subject/status", "Review")], {
      preconditions: [{ _tag: "TripleLive", id: seen.id }],
    }),
  );
  console.log(late._tag);
  console.log(late.message.replace(seen.id, "<id>"));
  if (late._tag === "TransactionConflictError") console.log(late.tripleId === seen.id);
  console.log(yield* values(":subject/status"));
  // #endregion live-stale

  // #region live-missing
  const unpaired = yield* Effect.flip(
    store.transact([fact(":subject/status", "Review")], {
      preconditions: [{ _tag: "TripleLive", id: swap.triples[0]!.id }],
    }),
  );
  console.log(unpaired._tag, "-", unpaired.message.replace(swap.triples[0]!.id, "<id>"));
  // #endregion live-missing

  // #region reserved
  const reserved = yield* Effect.flip(store.transact([fact(":_tx/actor", "me")]));
  console.log(reserved._tag, "-", reserved.message);
  // #endregion reserved
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
