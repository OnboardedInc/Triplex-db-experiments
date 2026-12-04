import { KvTriples } from "@triplex-build/triplex";
import {
  ConfigStore,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { ConfigApi } from "@triplex-build/triplex-http";
import { Effect, Layer } from "effect";

import {
  certification,
  typeFromInput,
} from "./entity-types-at-runtime-input.ts";

// #region build
const Certification = typeFromInput(certification);
console.log(Certification.entityType);
for (const rule of Certification.constraints) console.log(rule.key);
// #endregion build

// #region bad-name
const refusal = (input: Parameters<typeof typeFromInput>[0]) => {
  try {
    typeFromInput(input);
    return "accepted";
  } catch (error) {
    return String(error);
  }
};
console.log(refusal({ ...certification, name: "certification" }));
console.log(
  refusal({
    name: "Certification",
    attributes: [{ key: "certification name", valueType: "text" }],
  }),
);
// #endregion bad-name

// #region loose-names
console.log(
  refusal({
    name: "Certification",
    attributes: [
      { key: ":certification/issued_on", valueType: "date" },
      { key: ":subject/account", valueType: "text" },
    ],
  }),
);
// #endregion loose-names

const session = Effect.gen(function* () {
  const config = yield* ConfigStore.ConfigStore;

  // #region create
  const v1 = yield* config.commit({
    label: "certifications-1",
    objects: yield* Certification.nodes,
    ref: "test",
  });
  console.log(
    v1.snapshot.label,
    v1.snapshot.id.slice(0, 15) + "...",
    v1.transaction.position,
  );
  console.log("test:", (yield* config.resolveRef("test"))?.label);
  console.log("live:", (yield* config.resolveRef("live"))?.label);
  // #endregion create

  // #region read-back
  const stored = yield* config.load();
  const onTest = InMemoryConfigStore.resolveRef(stored, "test")!;
  const described = yield* ConfigApi.compile(onTest);
  for (const entity of described.entities) {
    console.log(entity.entityType, entity.collection);
    for (const a of entity.attributes) {
      const type = a.type as { prim?: string; values?: ReadonlyArray<string> };
      console.log(
        " ",
        a.key,
        type.prim ?? `one of ${type.values?.join(", ")}`,
        a.required,
      );
    }
  }
  // #endregion read-back

  // #region next
  const v2Type = typeFromInput({
    ...certification,
    attributes: [
      ...certification.attributes,
      { key: ":certification/issuer", valueType: "text" },
    ],
  });
  const v2 = yield* config.commit({
    label: "certifications-2",
    objects: yield* v2Type.nodes,
    ref: "test",
  });
  console.log(v2.created.map((revision) => `${revision.kind} ${revision.key}`));
  const all = yield* config.load();
  for (const change of InMemoryConfigStore.changesBetween(
    all,
    v1.snapshot,
    v2.snapshot,
  )) {
    console.log(change._tag, change.kind, change.key);
  }
  console.log("test:", (yield* config.resolveRef("test"))?.label);
  // #endregion next
});

const layer = ConfigStore.layer.pipe(Layer.provideMerge(KvTriples.layer));
await Effect.runPromise(session.pipe(Effect.provide(layer)));
