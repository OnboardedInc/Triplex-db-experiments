import { EntityId, KvTriples, Triples, ref, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const program = Effect.gen(function* () {
  const store = yield* Triples;

  // One save with three facts about one subject.
  yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/name",
      value: string("Vexari 03EWC01"),
    },
    { op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") },
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/account",
      value: ref(EntityId.make("acct/deep-1/directory")),
    },
  ]);

  // Read the subject's current facts.
  const facts = yield* store.entity(subject);
  return facts.map((fact) => ({ attribute: fact.attribute, value: fact.value }));
});

const facts = await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
for (const fact of facts) console.log(JSON.stringify(fact));
