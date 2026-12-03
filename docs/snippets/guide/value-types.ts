import {
  EntityId,
  KvTriples,
  Triples,
  blob,
  boolean,
  datetime,
  integer,
  json,
  number,
  ref,
  string,
  type TripleValue,
} from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const fact = (attribute: string, value: TripleValue) =>
  ({ op: "assert", entityId: subject, attribute, value }) as const;

const program = Effect.gen(function* () {
  const store = yield* Triples;

  // #region save
  yield* store.transact([
    fact(":person/name", string("Vexari 03EWC01")),
    fact(":person/score", number(0.5)),
    fact(":person/badge-number", integer(9007199254740993n)),
    fact(":person/verified", boolean(true)),
    fact(":person/started-at", datetime(Date.UTC(2020, 0, 6))),
    fact(":person/account", ref(EntityId.make("acct/deep-1/directory"))),
    fact(":person/preferences", json({ shifts: ["day", "night"], remote: false })),
    fact(":person/form", blob("sha256-2f6a", "application/pdf", 48211, "form.pdf")),
  ]);
  const facts = yield* store.entity(subject);
  for (const { attribute, value } of facts) console.log(attribute, JSON.stringify(value));
  // #endregion save

  // #region refused
  const refused = (label: string, value: unknown) =>
    store.transact([fact(":person/example", value as TripleValue)]).pipe(
      Effect.flip,
      Effect.map((error) => console.log(label, "->", error._tag, error.message)),
    );
  yield* refused("not a number", { type: "number", value: Number.NaN });
  yield* refused("negative zero", { type: "number", value: -0 });
  yield* refused("integer as a JS number", { type: "integer", value: 5 });
  yield* refused("text with a NUL character", string("a\0b"));
  yield* refused("JSON with undefined", json({ note: undefined }));
  yield* refused("blob with a negative size", blob("sha256-2f6a", "application/pdf", -1));
  yield* refused("unknown type", { type: "decimal", value: "1.50" });
  // #endregion refused

  // #region integer
  try {
    integer(5 as never);
  } catch (error) {
    console.log(String(error));
  }
  try {
    integer("9223372036854775808");
  } catch (error) {
    console.log(String(error));
  }
  // #endregion integer
});

await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)));
