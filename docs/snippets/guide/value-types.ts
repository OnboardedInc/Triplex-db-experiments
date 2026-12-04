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
  type ReadValue,
  type TripleValue,
} from "@triplex-build/triplex";
import { Effect } from "effect";
import { createHash } from "node:crypto";

const subject = EntityId.make("acct/deep-1/pl:00000001");
const second = EntityId.make("acct/deep-1/pl:00000002");
const third = EntityId.make("acct/deep-1/pl:00000003");
const directory = EntityId.make("acct/deep-1/directory");

// Section markers go to stderr so that the captured output of each region stays exactly as printed on the page.
const mark = (region: string) => console.error(`# ${region}`);

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region helpers
  const fact = (attribute: string, value: TripleValue, entityId = subject) =>
    ({ op: "assert", entityId, attribute, value }) as const;

  const show = (attribute: string, entityId = subject) =>
    Effect.map(store.entity(entityId), (facts) => {
      for (const item of facts) {
        if (item.attribute === attribute) console.log(JSON.stringify(item.value));
      }
    });
  // #endregion helpers

  mark("string");
  // #region string
  console.log(string("Review"));
  yield* store.transact([fact(":subject/status", string("Review"))]);
  yield* show(":subject/status");
  // #endregion string

  mark("text-exact");
  // #region text-exact
  for (const status of ["Review", "review", "Review "]) {
    const found = yield* store.match({ attribute: ":subject/status", value: string(status) });
    console.log(JSON.stringify(status), found.length);
  }
  // #endregion text-exact

  mark("text-normalize");
  // #region text-normalize
  const composed: string = "Jos\u00e9";
  const decomposed: string = "Jose\u0301";
  console.log(composed, decomposed, composed === decomposed);
  yield* store.transact([fact(":subject/first-name", string(composed))]);
  for (const name of [decomposed, decomposed.normalize("NFC")]) {
    const found = yield* store.match({ attribute: ":subject/first-name", value: string(name) });
    console.log(name.length, "characters ->", found.length, "found");
  }
  // #endregion text-normalize

  mark("same-five");
  // #region same-five
  yield* store.transact([
    fact(":subject/badge", string("5")),
    fact(":subject/badge", integer(5n), second),
  ]);
  const badges = yield* store.match({ attribute: ":subject/badge", value: integer(5n) });
  console.log(badges.map((item) => item.entityId));
  // #endregion same-five

  mark("no-column-type");
  // #region no-column-type
  yield* store.transact([fact(":subject/score", number(0.5))]);
  yield* store.transact([fact(":subject/score", string("half"), second)]);
  for (const item of yield* store.match({ attribute: ":subject/score" })) {
    console.log(item.entityId, JSON.stringify(item.value));
  }
  // #endregion no-column-type

  mark("attempt");
  // #region attempt
  const attempt = (label: string, value: TripleValue) =>
    store.transact([fact(":subject/example", value, third)]).pipe(
      Effect.match({
        onSuccess: () => console.log(label, "-> saved"),
        onFailure: (error) => console.log(label, "->", error._tag),
      }),
    );
  // #endregion attempt

  mark("text-limit");
  // #region text-limit
  yield* attempt("1,048,576 letters a", string("a".repeat(1_048_576)));
  yield* attempt("1,048,577 letters a", string("a".repeat(1_048_577)));
  yield* attempt("524,289 letters é", string("é".repeat(524_289)));
  yield* attempt("an emoji", string("😀"));
  yield* attempt("a NUL character", string("a\0b"));
  yield* attempt("half of an emoji", string("😀".slice(0, 1)));
  // #endregion text-limit

  mark("number");
  // #region number
  yield* show(":subject/score");
  console.log(0.1 + 0.2);
  // #endregion number

  mark("number-average");
  // #region number-average
  const scores: number[] = [];
  const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  console.log(average);
  yield* attempt("average of no scores", number(average));
  // #endregion number-average

  mark("number-edges");
  // #region number-edges
  yield* attempt("1 / 0", number(1 / 0));
  yield* attempt("Math.round(-0.4)", number(Math.round(-0.4)));
  yield* attempt("Number.MAX_VALUE", number(Number.MAX_VALUE));
  // #endregion number-edges

  mark("precision");
  // #region precision
  console.log(9007199254740993);
  console.log(9007199254740993n);
  // #endregion precision

  mark("integer");
  // #region integer
  yield* store.transact([fact(":subject/badge-number", integer(9007199254740993n))]);
  yield* show(":subject/badge-number");
  // #endregion integer

  mark("integer-arithmetic");
  // #region integer-arithmetic
  const [badgeNumber] = (yield* store.entity(subject)).filter(
    (item) => item.attribute === ":subject/badge-number",
  );
  if (badgeNumber?.value.type === "integer") {
    console.log(BigInt(badgeNumber.value.value) + 1n);
  }
  // #endregion integer-arithmetic

  mark("integer-refused");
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

  mark("integer-text");
  // #region integer-text
  console.log(integer("007"), integer("+42"));
  yield* attempt("007 from a request body", JSON.parse('{"type":"integer","value":"007"}'));
  // #endregion integer-text

  mark("money");
  // #region money
  yield* store.transact([fact(":subject/hourly-rate-cents", integer(1999n))]);
  yield* show(":subject/hourly-rate-cents");
  // #endregion money

  mark("boolean");
  // #region boolean
  yield* store.transact([fact(":subject/verified", boolean(true))]);
  yield* show(":subject/verified");
  yield* attempt('"true" from a request body', JSON.parse('{"type":"boolean","value":"true"}'));
  // #endregion boolean

  mark("boolean-absent");
  // #region boolean-absent
  yield* store.transact([fact(":subject/verified", boolean(false), second)]);
  for (const id of [subject, second, third]) {
    const answers = (yield* store.entity(id)).filter(
      (item) => item.attribute === ":subject/verified",
    );
    console.log(
      id,
      answers.map((item) => item.value.value),
    );
  }
  yield* attempt("null from a request body", JSON.parse('{"type":"boolean","value":null}'));
  // #endregion boolean-absent

  mark("datetime");
  // #region datetime
  yield* store.transact([fact(":subject/started-at", datetime(new Date("2020-01-06T09:30:00Z")))]);
  yield* show(":subject/started-at");
  // #endregion datetime

  mark("datetime-read");
  // #region datetime-read
  const [startedAt] = (yield* store.entity(subject)).filter(
    (item) => item.attribute === ":subject/started-at",
  );
  if (startedAt?.value.type === "datetime") {
    console.log(new Date(startedAt.value.value).toISOString());
  }
  // #endregion datetime-read

  mark("datetime-1969");
  // #region datetime-1969
  const landing = datetime(new Date("1969-07-20T20:17:00Z"));
  console.log(landing);
  yield* attempt("July 20, 1969", landing);
  // #endregion datetime-1969

  mark("datetime-invalid");
  // #region datetime-invalid
  const typed = new Date("next Tuesday");
  console.log(typed.getTime());
  yield* attempt("next Tuesday", datetime(typed));
  // #endregion datetime-invalid

  mark("calendar-date");
  // #region calendar-date
  const startDate = datetime(new Date("2020-01-06"));
  console.log(startDate.value);
  const shown = (timeZone: string) =>
    new Date(startDate.value).toLocaleDateString("en-US", { timeZone, dateStyle: "long" });
  console.log(shown("UTC"), "|", shown("America/Los_Angeles"));
  // #endregion calendar-date

  mark("ref");
  // #region ref
  yield* store.transact([
    fact(":account/name", string("Quorvex 1"), directory),
    fact(":subject/account", ref(directory)),
    fact(":subject/account-text", string("acct/deep-1/directory")),
  ]);
  yield* show(":subject/account");
  yield* show(":subject/account-text");
  // #endregion ref

  mark("reach");
  // #region reach
  const whole = yield* store.reach(subject);
  console.log(
    whole.triples.map((item) => item.attribute).filter((name) => name.startsWith(":account/")),
  );
  // #endregion reach

  mark("ref-missing");
  // #region ref-missing
  yield* attempt("a ref to pl:99999999", ref(EntityId.make("acct/deep-1/pl:99999999")));
  yield* attempt("a ref with an empty ID", JSON.parse('{"type":"ref","value":""}'));
  try {
    ref(EntityId.make(""));
  } catch (error) {
    console.log('EntityId.make("") ->', String(error));
  }
  // #endregion ref-missing

  mark("json");
  // #region json
  yield* store.transact([
    fact(":subject/preferences", json({ shifts: ["day", "night"], remote: false })),
  ]);
  yield* show(":subject/preferences");
  // #endregion json

  mark("json-undefined");
  // #region json-undefined
  const preferences = { shifts: ["day"], remote: undefined };
  console.log(JSON.stringify(preferences));
  yield* attempt("remote: undefined", json(preferences));
  // #endregion json-undefined

  mark("json-date");
  // #region json-date
  yield* attempt("a Date inside JSON", json({ signedAt: new Date("2020-01-06T09:30:00Z") }));
  yield* attempt("the same instant as text", json({ signedAt: "2020-01-06T09:30:00.000Z" }));
  // #endregion json-date

  mark("json-or-facts");
  // #region json-or-facts
  yield* store.transact([
    fact(":subject/shift", string("day")),
    fact(":subject/shift", string("night")),
  ]);
  const night = string("night");
  const bySubject = (found: readonly { entityId: string }[]) => found.map((item) => item.entityId);
  console.log(bySubject(yield* store.match({ attribute: ":subject/shift", value: night })));
  console.log(bySubject(yield* store.match({ attribute: ":subject/preferences", value: night })));
  // #endregion json-or-facts

  mark("blob");
  // #region blob
  yield* store.transact([
    fact(":subject/form", blob("sha256-2f6a", "application/pdf", 48211, "form.pdf")),
  ]);
  yield* show(":subject/form");
  // #endregion blob

  mark("blob-edges");
  // #region blob-edges
  yield* attempt("an empty file", blob("sha256-e3b0", "text/plain", 0));
  yield* attempt("any text as the hash", blob("not-a-hash", "text/plain", 12));
  yield* attempt("a size of 1.5 bytes", blob("sha256-e3b0", "text/plain", 1.5));
  // #endregion blob-edges

  mark("blob-hash");
  // #region blob-hash
  const hashOf = (bytes: Uint8Array) =>
    `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
  const upload = new TextEncoder().encode("signed form, page 1");
  yield* store.transact([
    fact(":subject/signed-form", blob(hashOf(upload), "text/plain", upload.length, "signed.txt")),
  ]);

  // Later: is the file we hold the one the subject had?
  const [signed] = (yield* store.entity(subject)).filter(
    (item) => item.attribute === ":subject/signed-form",
  );
  if (signed?.value.type === "blob") {
    const held = new TextEncoder().encode("signed form, page 2");
    console.log(signed.value.size, hashOf(upload) === signed.value.value);
    console.log(held.length, hashOf(held) === signed.value.value);
  }
  // #endregion blob-hash

  mark("describe");
  // #region describe
  const describe = (value: ReadValue): string => {
    switch (value.type) {
      case "string":
        return `text: ${value.value}`;
      case "number":
        return `number: ${value.value}`;
      case "integer":
        return `integer: ${BigInt(value.value)}`;
      case "boolean":
        return value.value ? "yes" : "no";
      case "datetime":
        return `instant: ${new Date(value.value).toISOString()}`;
      case "ref":
        return `link to ${value.value}`;
      case "json":
        return `JSON: ${JSON.stringify(value.value)}`;
      case "blob":
        return `file ${value.filename ?? value.value}, ${value.size} bytes`;
      case "erased":
        return `removed on request (was ${value.valueType})`;
    }
  };

  for (const item of yield* store.entity(subject)) {
    console.log(item.attribute.padEnd(26), describe(item.value));
  }
  // #endregion describe

  mark("whole-save");
  // #region whole-save
  const refused = yield* Effect.flip(
    store.transact([
      fact(":subject/nickname", string("Vex")),
      fact(":subject/code", string("a\0b")),
    ]),
  );
  console.log(refused._tag, "|", refused.message);
  if (refused._tag === "InvalidTripleError") console.log(refused.value);
  const facts = yield* store.entity(subject);
  console.log(facts.some((item) => item.attribute === ":subject/nickname"));
  // #endregion whole-save
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
