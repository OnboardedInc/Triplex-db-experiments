import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const text = (value: { type: string; value?: unknown }) =>
  value.type === "string" ? String(value.value) : value.type;

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region withdraw
  const saved = yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/protected-code",
      value: string("AB-123-456"),
    },
  ]);
  const [fact] = saved.triples;
  if (fact === undefined) throw new Error("Expected one fact");
  yield* store.transact([{ op: "retract", id: fact.id }]);

  const now = yield* store.entity(subject);
  const then = yield* store.entity(subject, { recordedAt: saved.instant });
  const rows = yield* store.history(subject);
  console.log(
    "current:",
    now.map((f) => text(f.value)),
  );
  console.log(
    "as recorded then:",
    then.map((f) => text(f.value)),
  );
  console.log(
    "history:",
    rows.map((f) => text(f.value)),
  );
  // #endregion withdraw
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
