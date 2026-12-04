import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region first
  const subject = EntityId.make("acct/deep-1/pl:00000001");

  yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") },
  ]);

  const facts = yield* store.entity(subject);
  console.log(facts.length, facts[0]?.attribute, facts[0]?.value);
  // #endregion first

  // #region shape
  const status = facts[0]!;
  console.log(status.id, status.entityId);
  console.log(Option.getOrNull(status.validTo), status.validFrom === status.recordedAt);
  console.log(Object.keys(status).join(" "));
  const { createdBy, retractedAt, retractTxId, entityType, schemaVersion } = status;
  console.log(
    [createdBy, retractedAt, retractTxId, entityType, schemaVersion].map((field) =>
      Option.isNone<unknown>(field),
    ),
  );
  // #endregion shape

  // #region second
  yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/note",
      value: string("Waiting for a form"),
    },
  ]);

  for (const fact of yield* store.entity(subject)) {
    console.log(fact.attribute, "=", fact.value.type === "string" ? fact.value.value : fact.value);
  }
  // #endregion second

  // #region valid-from
  yield* store.transact([
    {
      op: "assert",
      entityId: subject,
      attribute: ":subject/role",
      value: string("Crew-11n2gnj"),
      validFrom: Date.UTC(2020, 0, 6),
    },
  ]);

  const role = (yield* store.entity(subject)).find((fact) => fact.attribute === ":subject/role")!;
  console.log(new Date(role.validFrom).toISOString(), role.recordedAt > role.validFrom);
  // #endregion valid-from

  // #region other
  const other = EntityId.make("acct/deep-1/pl:00000002");
  yield* store.transact([
    { op: "assert", entityId: other, attribute: ":subject/status", value: string("Active") },
  ]);
  console.log((yield* store.entity(other)).length, (yield* store.entity(subject)).length);
  // #endregion other

  // #region entities
  const missing = EntityId.make("acct/deep-1/pl:00000003");
  const many = yield* store.entities([other, missing, subject]);
  console.log(many.map((records) => records.length));
  // #endregion entities

  // #region typo
  yield* store.transact([
    { op: "assert", entityId: other, attribute: ":subject/stauts", value: string("Review") },
  ]);

  const saved = yield* store.entity(other);
  console.log(saved.map((fact) => fact.attribute));
  console.log(
    saved.filter((fact) => fact.attribute === ":subject/status").map((fact) => fact.value.value),
  );
  // #endregion typo

  // #region unknown
  const nobody = yield* store.entity(EntityId.make("acct/deep-1/pl:99999999"));
  console.log(nobody);
  // #endregion unknown
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
