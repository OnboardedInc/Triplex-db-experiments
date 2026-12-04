import { EntityId, KvTriples, ReadValue, Triples, string } from "@triplex-build/triplex";
import { Effect, Schema } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

// #region show
const show = (value: ReadValue): string => {
  if (value.type === "erased") {
    const when = new Date(value.erasedAt).toISOString();
    return `removed ${value.valueType} value (removed ${when} by ${value.erasureTxId})`;
  }
  return value.type === "string" ? value.value : `${value.type} value`;
};

const marker: ReadValue = {
  type: "erased",
  valueType: "string",
  erasedAt: Date.UTC(2026, 11, 3, 9, 30),
  erasureTxId: "_tx/erase-5ae9d1a2-4da6-48e3-b52e-75eaca0f1d2e",
};

console.log(show(string("AB-123-456")));
console.log(show(marker));
// #endregion show

// #region strict
const isReadValue = Schema.is(ReadValue);
console.log(isReadValue(marker));
console.log(isReadValue({ ...marker, value: "AB-123-456" }));
// #endregion strict

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region write
  const refused = yield* Effect.flip(
    store.transact([
      {
        op: "assert",
        entityId: subject,
        attribute: ":subject/protected-code",
        // @ts-expect-error A marker is a read value. It is not a value you can save.
        value: marker,
      },
    ]),
  );
  console.log(refused._tag);
  // #endregion write
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
