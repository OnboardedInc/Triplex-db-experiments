import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const program = Effect.gen(function* () {
  const store = yield* Triples;

  // #region empty
  console.log("before:", yield* store.currentPosition(), yield* store.entity(subject));

  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") },
  ]);

  console.log("after:", yield* store.currentPosition(), (yield* store.entity(subject)).length);
  // #endregion empty
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
