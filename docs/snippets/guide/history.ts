import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region saves
  for (const [index, text] of ["Log-1", "Log-2", "Log-3"].entries()) {
    const live = yield* store.entity(subject);
    yield* store.transact(
      [
        ...live.map((fact) => ({ op: "retract", id: fact.id }) as const),
        { op: "assert", entityId: subject, attribute: ":person/note", value: string(text) },
      ],
      { commandId: `note-${index + 1}`, actor: "docs" },
    );
  }
  const current = yield* store.entity(subject);
  console.log(current.map((fact) => (fact.value.type === "string" ? fact.value.value : "")));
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
      value: change.value?.type === "string" ? change.value.value : undefined,
    })),
  );
  // #endregion entry

  // #region page
  const first = yield* store.transactionsForEntity(subject, { limit: 2 });
  console.log({
    positions: first.transactions.map((save) => save.position),
    snapshotPosition: first.snapshotPosition,
    nextBeforePosition: first.nextBeforePosition,
  });
  // #endregion page

  // #region later
  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":person/status", value: string("Review") },
  ]);
  // #endregion later

  // #region next
  if (first.nextBeforePosition === undefined) throw new Error("Expected a second page");
  const second = yield* store.transactionsForEntity(subject, {
    limit: 2,
    snapshotPosition: first.snapshotPosition,
    beforePosition: first.nextBeforePosition,
  });
  console.log({
    positions: second.transactions.map((save) => save.position),
    nextBeforePosition: second.nextBeforePosition,
  });
  // #endregion next

  // #region rows
  for (const row of yield* store.history(subject)) {
    if (row.attribute !== ":person/note") continue;
    console.log(
      row.value.type === "string" ? row.value.value : row.value.type,
      Option.isSome(row.retractedAt) ? "(retracted)" : "(live)",
    );
  }
  // #endregion rows
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
