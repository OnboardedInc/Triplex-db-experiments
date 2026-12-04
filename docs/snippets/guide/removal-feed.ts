import {
  EntityId,
  KvTriples,
  Triples,
  string,
  type TransactionChange,
} from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

// #region cache
// A copy of current values that another part of your system keeps, by assertion ID.
const copy = new Map<string, string>();

const apply = (change: TransactionChange) => {
  switch (change.op) {
    case "assert":
      copy.set(change.tripleId, change.value?.type === "string" ? change.value.value : "?");
      return;
    case "retract":
      copy.delete(change.tripleId);
      return;
    case "erase":
      copy.delete(change.tripleId);
      return;
    default: {
      const unhandled: never = change.op;
      return unhandled;
    }
  }
};
// #endregion cache

// #region forgot
const applyWithoutErase = (change: TransactionChange) => {
  switch (change.op) {
    case "assert":
    case "retract":
      return;
    default: {
      // @ts-expect-error Type '"erase"' is not assignable to type 'never'.
      const unhandled: never = change.op;
      return unhandled;
    }
  }
};
// #endregion forgot
void applyWithoutErase;

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region run
  const saved = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/national-id",
      value: string("AB-123-456"),
    },
  ]);
  const journal = yield* store.transactions({ after: 0 });
  for (const entry of journal.transactions) entry.changes.forEach(apply);
  console.log("after the save:", [...copy.values()]);

  // A removal's change, in the shape the Datomic store delivers it. The in-memory store has no removal.
  const [id] = saved.triples.map((t) => t.id);
  if (id === undefined) throw new Error("Expected one fact");
  apply({
    op: "erase",
    tripleId: id,
    entityId: subject,
    attribute: ":subject/national-id",
    erasureSeq: 1,
  });
  console.log("after the removal:", [...copy.values()]);
  // #endregion run
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
