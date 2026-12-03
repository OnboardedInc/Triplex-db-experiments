import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const program = Effect.gen(function* () {
  const store = yield* Triples;

  // Three saves that each replace the note.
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

  // #region page
  const first = yield* store.transactionsForEntity(subject, { limit: 2 });
  console.log({
    positions: first.transactions.map((save) => save.position),
    snapshotPosition: first.snapshotPosition,
    nextBeforePosition: first.nextBeforePosition,
  });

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
  // #endregion page

  // #region entry
  const newest = first.transactions[0];
  console.log({
    position: newest?.position,
    commandId: newest?.commandId,
    actor: newest?.actor,
    changes: newest?.changes.map((change) => ({
      op: change.op,
      attribute: change.attribute,
      value: change.value?.type === "string" ? change.value.value : undefined,
    })),
  });
  // #endregion entry
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
