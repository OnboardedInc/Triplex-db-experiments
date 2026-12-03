import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const fact = (attribute: string, value: string) =>
  ({ op: "assert", entityId: subject, attribute, value: string(value) }) as const;

const program = Effect.gen(function* () {
  const store = yield* Triples;

  // #region save
  const receipt = yield* store.transact(
    [fact(":person/status", "Review"), fact(":person/note", "Waiting for a form")],
    { commandId: "intake-0001", actor: "docs" },
  );
  console.log({
    txId: receipt.txId.slice(0, 4) + "...",
    position: receipt.position,
    facts: receipt.triples.length,
    retracted: receipt.retracted,
  });
  // #endregion save

  // #region replace
  const before = yield* store.entity(subject);
  const status = before.find((item) => item.attribute === ":person/status");
  if (!status) throw new Error("The status fact is missing");
  const change = store.transact(
    [{ op: "retract", id: status.id }, fact(":person/status", "Active")],
    {
      commandId: "approve-0001",
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: before.map((item) => item.id) },
      ],
    },
  );
  const second = yield* change;
  console.log({
    position: second.position,
    facts: second.triples.length,
    retracted: second.retracted,
  });
  // #endregion replace

  // #region duplicate
  const duplicate = yield* Effect.flip(change);
  console.log(duplicate._tag);
  const original = yield* store.transactionByCommand("approve-0001");
  console.log({ position: original?.position, sameSave: original?.txId === second.txId });
  // #endregion duplicate

  // #region stale
  const stale = yield* Effect.flip(
    store.transact([fact(":person/note", "Form received")], {
      commandId: "note-0001",
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: before.map((item) => item.id) },
      ],
    }),
  );
  console.log(stale._tag, "-", stale.message);
  console.log("position:", yield* store.currentPosition());
  // #endregion stale
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
