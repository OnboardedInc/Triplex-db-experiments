import { EntityId, Triples } from "@triplex-build/triplex";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const store = yield* Triples;
  return yield* store.entity(EntityId.make("acct/deep-1/pl:00000001"));
});

// The provide step is missing. TypeScript reports this line, and the comment
// below lets the file run anyway so that you can see the runtime error too.
// @ts-expect-error: nothing supplies the Triples service
const facts = await Effect.runPromise(program);
console.log(facts);
