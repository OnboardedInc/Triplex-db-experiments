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
const directory = EntityId.make("acct/deep-1/directory");

// #region helpers
const fact = (attribute: string, value: TripleValue, entityId = subject) =>
  ({ op: "assert", entityId, attribute, value }) as const;
// #endregion helpers

const session = Effect.gen(function* () {
  const store = yield* Triples;
  const read = (attribute: string) =>
    Effect.map(store.entity(subject), (facts) =>
      console.log(JSON.stringify(facts.find((item) => item.attribute === attribute)?.value)),
    );

  // #region string
  console.log(string("Review"));
  yield* store.transact([fact(":person/status", string("Review"))]);
  yield* read(":person/status");
  // #endregion string

  // #region number
  yield* store.transact([fact(":person/score", number(0.5))]);
  yield* read(":person/score");
  // #endregion number

  // #region precision
  console.log(9007199254740993);
  console.log(9007199254740993n);
  // #endregion precision

  // #region integer
  yield* store.transact([fact(":person/badge-number", integer(9007199254740993n))]);
  yield* read(":person/badge-number");
  // #endregion integer

  // #region integer-refused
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
  // #endregion integer-refused

  // #region boolean
  yield* store.transact([
    fact(":person/verified", boolean(true)),
    fact(":person/started-at", datetime(new Date("2020-01-06T00:00:00Z"))),
  ]);
  yield* read(":person/verified");
  yield* read(":person/started-at");
  // #endregion boolean

  // #region ref
  yield* store.transact([
    fact(":account/name", string("Quorvex 1"), directory),
    fact(":person/account", ref(directory)),
    fact(":person/account-text", string("acct/deep-1/directory")),
  ]);
  yield* read(":person/account");
  yield* read(":person/account-text");
  // #endregion ref

  // #region reach
  const whole = yield* store.reach(subject);
  console.log(
    whole.triples.map((item) => item.attribute).filter((name) => name.startsWith(":account/")),
  );
  // #endregion reach

  // #region json
  yield* store.transact([
    fact(":person/preferences", json({ shifts: ["day", "night"], remote: false })),
    fact(":person/form", blob("sha256-2f6a", "application/pdf", 48211, "form.pdf")),
  ]);
  yield* read(":person/preferences");
  yield* read(":person/form");
  // #endregion json

  // #region refused
  const refused = yield* Effect.flip(
    store.transact([fact(":person/score", { type: "number", value: Number.NaN })]),
  );
  console.log(refused._tag, "-", refused.message);
  // #endregion refused

  // #region whole-save
  const mixed = yield* Effect.flip(
    store.transact([fact(":person/nickname", string("Vex")), fact(":person/code", string("a\0b"))]),
  );
  console.log(mixed._tag);
  yield* read(":person/nickname");
  // #endregion whole-save

  // #region more-refused
  const attempt = (label: string, value: unknown) =>
    store.transact([fact(":person/example", value as TripleValue)]).pipe(
      Effect.flip,
      Effect.map((error) => console.log(label, "->", error._tag)),
    );
  yield* attempt("negative zero", { type: "number", value: -0 });
  yield* attempt("integer as a JS number", { type: "integer", value: 5 });
  yield* attempt("JSON with undefined", json({ note: undefined }));
  yield* attempt("blob with a negative size", blob("sha256-2f6a", "application/pdf", -1));
  yield* attempt("a type that does not exist", { type: "decimal", value: "1.50" });
  // #endregion more-refused
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
