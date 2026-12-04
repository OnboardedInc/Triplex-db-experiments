import {
  EntityId,
  KvTriples,
  Triples,
  WriteError,
  string,
  type TransactOp,
} from "@triplex-build/triplex";
import { Effect } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region two
  const inDeep = EntityId.make("acct/deep-1/pl:00000001");
  const inWide = EntityId.make("acct/wide-2/pl:00000001");

  const deep = yield* store.transact([
    { op: "assert", entityId: inDeep, attribute: ":subject/status", value: string("Review") },
  ]);
  const wide = yield* store.transact([
    { op: "assert", entityId: inWide, attribute: ":subject/status", value: string("Active") },
  ]);
  console.log(deep.position, wide.position);
  // #endregion two

  // #region read
  const value = (id: EntityId) =>
    Effect.map(store.entity(id), (facts) => facts.map((fact) => fact.value));
  console.log(yield* value(inDeep));
  console.log(yield* value(inWide));
  // #endregion read

  // #region together
  const both = yield* store.transact([
    { op: "assert", entityId: inDeep, attribute: ":subject/note", value: string("Checked") },
    { op: "assert", entityId: inWide, attribute: ":subject/note", value: string("Checked") },
  ]);
  console.log(
    both.position,
    both.triples.map((fact) => fact.entityId),
  );
  // #endregion together

  // #region busy
  // We read deep-1's subject, then a save in wide-2 moves the shared position.
  const seen = yield* store.entity(inDeep);
  const elsewhere = yield* store.transact([
    { op: "assert", entityId: inWide, attribute: ":subject/note", value: string("Called back") },
  ]);

  // A save to deep-1 that requires the subject to be exactly as we read it.
  const asRead = {
    preconditions: [
      { _tag: "EntityState" as const, entityId: inDeep, tripleIds: seen.map((fact) => fact.id) },
    ],
  };
  const mine = yield* store.transact(
    [{ op: "assert", entityId: inDeep, attribute: ":subject/role", value: string("Lead") }],
    asRead,
  );
  console.log(seen.length, elsewhere.position, mine.position);
  // #endregion busy

  // #region busy-again
  const again = yield* Effect.flip(
    store.transact(
      [{ op: "assert", entityId: inDeep, attribute: ":subject/role", value: string("Crew") }],
      asRead,
    ),
  );
  console.log(again._tag);
  // #endregion busy-again

  // #region unchecked
  const made = yield* store.transact([
    {
      op: "assert",
      entityId: EntityId.make("acct/no-such-account/pl:00000001"),
      attribute: ":subject/status",
      value: string("Review"),
    },
  ]);
  console.log(made.position);
  // #endregion unchecked

  // #region query
  const everyone = yield* store.query({
    find: ["?subject", "?status"],
    where: [["?subject", ":subject/status", "?status"]],
  });
  console.log(everyone.results);
  // #endregion query

  // #region reserved
  const reserved = yield* Effect.flip(
    store.transact([
      {
        op: "assert",
        entityId: EntityId.make("_triplex/accounts"),
        attribute: ":account/name",
        value: string("Quorvex 1"),
      },
    ]),
  );
  console.log(reserved._tag, "-", reserved.message);
  // #endregion reserved

  // #region guard
  // The account an ID belongs to, or undefined when the ID names none.
  const accountOf = (id: string) => /^acct\/([A-Za-z0-9_-]{1,64})\//.exec(id)?.[1];

  // The record an operation writes to. A retract names only an assertion ID,
  // so we look that assertion up. A pattern could match any account: refuse it.
  const recordOf = (op: TransactOp) =>
    op.op === "assert"
      ? Effect.succeed<string>(op.entityId)
      : op.op === "retract"
        ? Effect.map(store.get(op.id), (fact) => fact?.entityId ?? `assertion ${op.id}`)
        : Effect.succeed("a retract by pattern");

  // Your host calls this instead of store.transact.
  const saveFor = (caller: { account: string }, operations: readonly TransactOp[]) =>
    Effect.gen(function* () {
      for (const op of operations) {
        const record = yield* recordOf(op);
        if (accountOf(record) !== caller.account)
          return yield* new WriteError({
            message: `${record} is not in account ${caller.account}`,
          });
      }
      return yield* store.transact(operations);
    });

  const caller = { account: "deep-1" };
  const note = (id: string): TransactOp => ({
    op: "assert",
    entityId: EntityId.make(id),
    attribute: ":subject/note",
    value: string("From the host"),
  });

  const ok = yield* saveFor(caller, [note("acct/deep-1/pl:00000002")]);
  console.log("saved at", ok.position);

  for (const id of ["acct/wide-2/pl:00000002", "pl:00000002"]) {
    const refused = yield* Effect.flip(saveFor(caller, [note(id)]));
    console.log(refused.message);
  }
  // #endregion guard

  // #region retract
  // The assertion ID of wide-2's status, the fact we saved at position 2.
  const facts = yield* store.entity(inWide);
  const status = facts.find((fact) => fact.attribute === ":subject/status")!;
  const refused = yield* Effect.flip(saveFor(caller, [{ op: "retract", id: status.id }]));
  console.log(refused.message);

  // A retract by pattern: every current :subject/status fact, in every account.
  const byPattern = yield* Effect.flip(
    saveFor(caller, [{ op: "retract-pattern", pattern: { attribute: ":subject/status" } }]),
  );
  console.log(byPattern.message);
  // #endregion retract

  // #region read-guard
  // Your host calls this instead of store.entity.
  const readFor = (caller: { account: string }, id: string) =>
    accountOf(id) === caller.account
      ? store.entity(EntityId.make(id))
      : Effect.fail(new Error(`${id} is not in account ${caller.account}`));

  const own = yield* readFor(caller, "acct/deep-1/pl:00000001");
  console.log(own.map((fact) => fact.attribute));
  const other = yield* Effect.flip(readFor(caller, "acct/wide-2/pl:00000001"));
  console.log(other.message);
  // #endregion read-guard
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
