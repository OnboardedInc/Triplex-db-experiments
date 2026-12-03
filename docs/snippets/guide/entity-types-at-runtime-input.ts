import { Attribute, EntityType } from "@triplex-build/triplex/config";

// #region input
// The shape a form or an API request would send: plain JSON, no TypeScript types.
export interface AttributeInput {
  readonly key: string;
  readonly valueType: "text" | "number" | "boolean" | "date" | "enumOf";
  readonly required?: boolean;
  readonly many?: boolean;
  readonly enumValues?: ReadonlyArray<string>;
}
export interface TypeInput {
  readonly name: string;
  readonly attributes: ReadonlyArray<AttributeInput>;
}

const definitionOf = (a: AttributeInput): Attribute.AnyDefinition => {
  switch (a.valueType) {
    case "text":
      return Attribute.text(a.key);
    case "number":
      return Attribute.number(a.key);
    case "boolean":
      return Attribute.boolean(a.key);
    case "date":
      return Attribute.date(a.key);
    case "enumOf":
      return Attribute.enumOf(a.key, a.enumValues ?? []);
  }
};

// Build an entity type from that JSON while the program runs.
export const typeFromInput = (input: TypeInput) => {
  const uses: Record<string, Attribute.Use<Attribute.AnyDefinition>> = {};
  input.attributes.forEach((a, i) => {
    uses[`a${i}`] = Attribute.use(definitionOf(a), {
      required: a.required ?? false,
      cardinality: a.many ? "many" : "one",
    });
  });
  return EntityType.make(input.name, { attributes: uses });
};
// #endregion input

// #region certification
export const certification: TypeInput = {
  name: "Certification",
  attributes: [
    { key: ":certification/name", valueType: "text", required: true },
    {
      key: ":certification/status",
      valueType: "enumOf",
      enumValues: ["pending", "valid", "expired"],
      required: true,
    },
    { key: ":certification/expires", valueType: "date" },
  ],
};
// #endregion certification
