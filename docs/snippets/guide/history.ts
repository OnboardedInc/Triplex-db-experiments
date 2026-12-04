import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const second = EntityId.make("acct/deep-1/pl:00000002");
const typo = EntityId.make("acct/deep-1/pl:1");
const text = (value: { type: string; value?: unknown } | undefined) =>
  value?.type === "string" ? String(value.value) : value?.type;

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region saves
  for (const [index, note] of ["Log-1", "Log-2", "Log-3"].entries()) {
    const live = yield* store.entity(subject);
    yield* store.transact(
      [
        ...live.map((fact) => ({ op: "retract", id: fact.id }) as const),
        { op: "assert", entityId: subject, attribute: ":subject/note", value: string(note) },
      ],
      { commandId: `note-${index + 1}`, actor: "docs" },
    );
  }
  const current = yield* store.entity(subject);
  console.log(current.map((fact) => text(fact.value)));
  // #endregion saves

  // #region journal
  const journal = yield* store.transactionsForEntity(subject);
  for (const save of journal.transactions) {
    console.log(save.position, save.commandId, save.actor);
  }
  // #endregion journal

  // #region entry
  const newest = journal.transactions[0];
  console.log(
    newest?.changes.map((change) => ({
      op: change.op,
      attribute: change.attribute,
      value: text(change.value),
    })),
  );
  // #endregion entry

  // #region source
  const commandOf = new Map(journal.transactions.map((save) => [save.txId, save.commandId]));
  for (const change of newest?.changes ?? []) {
    if (change.op !== "retract" || change.assertionTxId === undefined) continue;
    console.log({
      withdrawn: text(change.value),
      writtenBy: commandOf.get(change.assertionTxId),
      withdrawnBy: newest?.commandId,
    });
  }
  // #endregion source

  // #region lookup
  const withdrawn = newest?.changes.find((change) => change.op === "retract");
  if (withdrawn?.assertionTxId === undefined) throw new Error("Expected a withdrawn value");
  const writer = yield* store.transaction(withdrawn.assertionTxId);
  console.log({
    position: writer?.position,
    commandId: writer?.commandId,
    changes: writer?.changes.map((change) => `${change.op} ${text(change.value)}`),
  });
  // #endregion lookup

  // #region rows
  for (const row of yield* store.history(subject)) {
    if (row.attribute !== ":subject/note") continue;
    const storedBy = Option.map(row.txId, (id) => commandOf.get(id));
    const withdrawnBy = Option.map(row.retractTxId, (id) => commandOf.get(id));
    console.log(
      text(row.value),
      "stored by",
      Option.getOrElse(storedBy, () => "?"),
      Option.isSome(row.retractedAt)
        ? `withdrawn by ${Option.getOrElse(withdrawnBy, () => "?")}`
        : "live",
    );
  }
  // #endregion rows

  // #region shared
  const both = yield* store.transact(
    [
      { op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") },
      { op: "assert", entityId: second, attribute: ":subject/status", value: string("Review") },
    ],
    { commandId: "batch-review", actor: "docs" },
  );
  const firstJournal = yield* store.transactionsForEntity(subject);
  const secondJournal = yield* store.transactionsForEntity(second);
  console.log({
    position: both.position,
    newestForSubject1: firstJournal.transactions[0]?.position,
    newestForSubject2: secondJournal.transactions[0]?.position,
  });
  console.log(firstJournal.transactions[0]?.changes.map((change) => change.entityId));
  // #endregion shared

  // #region own
  const entry = firstJournal.transactions[0];
  const own = entry?.changes.filter((change) => change.entityId === subject) ?? [];
  console.log(own.length, "of", entry?.changes.length);
  // #endregion own

  // #region page
  const first = yield* store.transactionsForEntity(subject, { limit: 2 });
  console.log({
    positions: first.transactions.map((save) => save.position),
    snapshotPosition: first.snapshotPosition,
    nextBeforePosition: first.nextBeforePosition,
  });
  // #endregion page

  // #region later
  const later = yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/role", value: string("Crew") },
  ]);
  console.log(later.position);
  // #endregion later

  // #region next
  if (first.nextBeforePosition === undefined) throw new Error("Expected a second page");
  const page2 = yield* store.transactionsForEntity(subject, {
    limit: 2,
    snapshotPosition: first.snapshotPosition,
    beforePosition: first.nextBeforePosition,
  });
  console.log({
    positions: page2.transactions.map((save) => save.position),
    nextBeforePosition: page2.nextBeforePosition,
  });
  // #endregion next

  // #region fresh
  const fresh = yield* store.transactionsForEntity(subject, { limit: 2 });
  console.log(fresh.snapshotPosition);
  for (const save of fresh.transactions) {
    console.log(save.position, save.commandId, save.actor);
  }
  // #endregion fresh

  // #region limit
  const refused = yield* store.transactionsForEntity(subject, { limit: 5000 }).pipe(Effect.flip);
  console.log(refused._tag, refused.message);
  // #endregion limit

  // #region missing
  console.log(yield* store.transactionsForEntity(typo));
  // #endregion missing
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
