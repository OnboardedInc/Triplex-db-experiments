import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect, Option } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const fact = (attribute: string, value: string) =>
  ({ op: "assert", entityId: subject, attribute, value: string(value) }) as const;

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region history
  // The attributes this example's host would declare as protected.
  const protectedFields = [":subject/national-id", ":subject/home-address"];

  // Save three fields, fix a typo in the ID number, then withdraw the address.
  const first = yield* store.transact([
    fact(":subject/name", "Avery Example"),
    fact(":subject/national-id", "AB-123-465"),
    fact(":subject/home-address", "12 Example Road"),
  ]);
  const [, typo, address] = first.triples;
  if (typo === undefined || address === undefined) throw new Error("Expected three facts");
  yield* store.transact([
    { op: "retract", id: typo.id },
    fact(":subject/national-id", "AB-123-456"),
  ]);
  yield* store.transact([{ op: "retract", id: address.id }]);

  const rows = yield* store.history(subject);
  for (const row of rows) {
    console.log(
      row.attribute.padEnd(21),
      (row.value.type === "string" ? row.value.value : row.value.type).padEnd(16),
      Option.isSome(row.retractedAt) ? "withdrawn" : "current  ",
      protectedFields.includes(row.attribute) ? "protected" : "not protected",
    );
  }
  // #endregion history
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
