import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const fact = (attribute: string, value: string) =>
  ({ op: "assert", entityId: subject, attribute, value: string(value) }) as const;

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const current = (attribute: string) =>
    Effect.map(store.entity(subject), (facts) =>
      facts
        .filter((item) => item.attribute === attribute)
        .map((item) => (item.value.type === "string" ? item.value.value : item.value.type)),
    );

  // #region save
  const receipt = yield* store.transact([
    fact(":person/status", "Review"),
    fact(":person/note", "Waiting for a form"),
  ]);
  console.log({
    txId: receipt.txId.slice(0, 4) + "...",
    position: receipt.position,
    facts: receipt.triples.length,
    retracted: receipt.retracted,
  });
  // #endregion save

  // #region position
  const next = yield* store.transact([fact(":person/role", "Crew")]);
  console.log(next.position, yield* store.currentPosition());
  // #endregion position

  // #region separate
  yield* store.assert({
    entityId: subject,
    attribute: ":person/first-name",
    value: string("Vexari"),
  });
  yield* store.assert({
    entityId: subject,
    attribute: ":person/last-name",
    value: string("03EWC01"),
  });
  console.log(yield* store.currentPosition());
  // #endregion separate

  // #region twice
  yield* store.transact([fact(":person/status", "Active")]);
  console.log(yield* current(":person/status"));
  // #endregion twice

  // #region replace
  const before = yield* store.entity(subject);
  const statuses = before.filter((item) => item.attribute === ":person/status");
  const replaced = yield* store.transact([
    ...statuses.map((item) => ({ op: "retract", id: item.id }) as const),
    fact(":person/status", "Active"),
  ]);
  console.log({ facts: replaced.triples.length, retracted: replaced.retracted });
  console.log(yield* current(":person/status"));
  // #endregion replace

  // #region command
  const save = store.transact([fact(":person/note", "Form received")], {
    commandId: "note-0001",
    actor: "docs",
  });
  const first = yield* save;
  const again = yield* Effect.flip(save);
  console.log(first.position, again._tag);
  // #endregion command

  // #region lookup
  const found = yield* store.transactionByCommand("note-0001");
  console.log({
    position: found?.position,
    actor: found?.actor,
    sameSave: found?.txId === first.txId,
  });
  console.log(yield* store.transactionByCommand("note-9999"));
  // #endregion lookup

  // #region stale
  const stale = yield* Effect.flip(
    store.transact([fact(":person/role", "Lead")], {
      commandId: "role-0001",
      preconditions: [
        { _tag: "EntityState", entityId: subject, tripleIds: before.map((item) => item.id) },
      ],
    }),
  );
  console.log(stale._tag);
  console.log(stale.message);
  console.log(yield* current(":person/role"));
  // #endregion stale

  // #region fresh
  const now = yield* store.entity(subject);
  const guarded = yield* store.transact([fact(":person/nickname", "Vex")], {
    commandId: "nickname-0001",
    preconditions: [
      { _tag: "EntityState", entityId: subject, tripleIds: now.map((item) => item.id) },
    ],
  });
  console.log(guarded.position);
  // #endregion fresh
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
