/**
 * Entity codec: application input to typed fact values, and live facts to entity documents.
 *
 * [EXP-R01] Why: moved verbatim from `packages/http/src/EntityCodec.ts` so the http REST surface,
 * the typed repository's ledger path and every projection fallback decode facts with one function
 * and raise the same shape errors (R9 section 5.2). Errors are core-neutral; http maps them to its
 * wire errors. Inspired by: packages/http/src/EntityCodec.ts@00a300d:1-234.
 * Rejected: a second decoder in the repository (documents and errors would drift between paths).
 */
import { Effect, Option, Result, Schema } from "effect";

import { EntityId } from "../Branded.js";
import * as CanonicalJson from "../content/CanonicalJson.js";
import * as TypeSchema from "../config/TypeSchema.js";
import type { Triple } from "../Triple.js";
import { integer, type IntegerValue, type ReadValue, type TripleValue } from "../Value.js";
import type { AttributeDescriptor, EntityDescriptor } from "./Descriptors.js";
import { EntityInputError, EntityShapeError } from "./Errors.js";

export interface EntityDocument {
  readonly id: string;
  readonly type: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

const requestError = (path: string, message: string) => new EntityInputError({ path, message });

const conflict = (entityId: string, path: string, message: string) =>
  new EntityShapeError({ entityId, path, message });

const valueSchema = (attribute: AttributeDescriptor): Schema.Codec<unknown, unknown> => {
  const compiled = TypeSchema.compile(attribute.type);
  const scalar =
    attribute.storage === "integer"
      ? compiled.annotate({
          description:
            "Exact signed 64-bit integer. The value is canonical decimal text from -9223372036854775808 through 9223372036854775807; JSON numbers and noncanonical spellings are rejected.",
        })
      : compiled;
  return attribute.cardinality === "many"
    ? (Schema.Array(scalar) as Schema.Codec<unknown, unknown>)
    : scalar;
};

// Reject undeclared keys in the schema itself: Effect 4 stable no longer
// applies parseOptions annotations, including inside HttpApi payloads.
const closedStruct = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.StructWithRest(Schema.Struct(fields), [
    Schema.Record(Schema.Union([Schema.String, Schema.Symbol]), Schema.Unknown),
  ]).check(Schema.isPropertyNames(Schema.Literals(Object.keys(fields))));

export const attributesSchema = (entity: EntityDescriptor): Schema.Codec<unknown, unknown> => {
  const fields = Object.fromEntries(
    entity.attributes.map((attribute) => [
      attribute.key,
      attribute.required ? valueSchema(attribute) : Schema.optional(valueSchema(attribute)),
    ]),
  ) as Schema.Struct.Fields;
  return closedStruct(fields).annotate({
    identifier: `${entity.entityType}Attributes`,
  }) as unknown as Schema.Codec<unknown, unknown>;
};

export const inputSchema = (entity: EntityDescriptor): Schema.Codec<unknown, unknown> =>
  closedStruct({ attributes: attributesSchema(entity) }).annotate({
    identifier: `${entity.entityType}Input`,
  }) as Schema.Codec<unknown, unknown>;

export const outputSchema = (entity: EntityDescriptor): Schema.Codec<unknown, unknown> =>
  Schema.Struct({
    id: Schema.String,
    type: Schema.Literal(entity.entityType),
    attributes: attributesSchema(entity),
  }).annotate({ identifier: entity.entityType }) as Schema.Codec<unknown, unknown>;

const normalize = (
  attribute: AttributeDescriptor,
  value: unknown,
  path: string,
): Effect.Effect<unknown, EntityInputError> =>
  TypeSchema.normalize(attribute.type, value).pipe(
    Effect.mapError((error) => requestError(path, error.message)),
    Effect.flatMap((normalized) =>
      attribute.storage === "ref"
        ? EntityId.decode(normalized as string).pipe(
            Effect.mapError((error) => requestError(path, error.message)),
          )
        : Effect.succeed(normalized),
    ),
  );

const tripleValue = (attribute: AttributeDescriptor, value: unknown): TripleValue => {
  switch (attribute.storage) {
    case "string":
      return { type: "string", value: value as string };
    case "number":
      return { type: "number", value: value as number };
    case "integer":
      return integer((value as IntegerValue).value);
    case "boolean":
      return { type: "boolean", value: value as boolean };
    case "datetime":
      return { type: "datetime", value: value as number };
    case "ref":
      return { type: "ref", value: EntityId.make(value as string) };
    case "json":
      return { type: "json", value };
  }
};

const canonical = (value: unknown): string =>
  CanonicalJson.encodeOrThrow(value as CanonicalJson.CanonicalValue);

export const decodeInput = (
  entity: EntityDescriptor,
  body: unknown,
): Effect.Effect<ReadonlyMap<AttributeDescriptor, ReadonlyArray<TripleValue>>, EntityInputError> =>
  Effect.gen(function* () {
    const parsed = yield* Schema.decodeUnknownEffect(inputSchema(entity))(body).pipe(
      Effect.mapError((error) => requestError("$", error.message)),
    );
    const record = (parsed as { readonly attributes: Readonly<Record<string, unknown>> })
      .attributes;
    const result = new Map<AttributeDescriptor, ReadonlyArray<TripleValue>>();
    for (const attribute of entity.attributes) {
      const raw = record[attribute.key];
      if (raw === undefined) continue;
      const values = attribute.cardinality === "many" ? (raw as readonly unknown[]) : [raw];
      if (attribute.required && values.length === 0) {
        return yield* requestError(
          `$.attributes[${JSON.stringify(attribute.key)}]`,
          "A required cardinality-many attribute must contain at least one value",
        );
      }
      const normalized = yield* Effect.forEach(values, (value, index) =>
        normalize(
          attribute,
          value,
          `$.attributes[${JSON.stringify(attribute.key)}]${attribute.cardinality === "many" ? `[${index}]` : ""}`,
        ),
      );
      const distinct = [...new Map(normalized.map((value) => [canonical(value), value])).entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, value]) => tripleValue(attribute, value));
      result.set(attribute, distinct);
    }
    if ([...result.values()].every((values) => values.length === 0)) {
      return yield* requestError(
        "$.attributes",
        "An entity must contain at least one application fact",
      );
    }
    return result;
  });

const decodeStoredValue = (
  entityId: string,
  attribute: AttributeDescriptor,
  value: ReadValue,
): unknown => {
  // [DX-REL3] Why: stored facts can contain a removal marker, which the existing storage check rejects.
  // Rejected: widening writable TripleValue (the marker is read-only).
  if (value.type !== attribute.storage) {
    throw conflict(
      entityId,
      `$.attributes[${JSON.stringify(attribute.key)}]`,
      `Stored ${value.type} value is incompatible with configured ${attribute.storage} storage`,
    );
  }
  const raw = value.type === "integer" ? value : value.value;
  if (attribute.storage === "ref" && typeof raw === "string" && raw.length === 0) {
    throw conflict(
      entityId,
      `$.attributes[${JSON.stringify(attribute.key)}]`,
      "Stored reference is not a valid entity ID",
    );
  }
  const decoded = Schema.decodeUnknownResult(TypeSchema.compile(attribute.type))(raw);
  if (Result.isFailure(decoded)) {
    throw conflict(
      entityId,
      `$.attributes[${JSON.stringify(attribute.key)}]`,
      `Stored value does not satisfy the configured type: ${decoded.failure.message}`,
    );
  }
  return decoded.success;
};

/** Materialize only declared attributes and reject ambiguous or incompatible stored state. */
export const encodeEntity = (
  entity: EntityDescriptor,
  facts: readonly Triple[],
): Effect.Effect<EntityDocument, EntityShapeError> =>
  Effect.try({
    try: () => {
      const entityId = facts[0]?.entityId ?? "";
      const memberships = new Set(
        facts.flatMap((fact) => (Option.isSome(fact.entityType) ? [fact.entityType.value] : [])),
      );
      if (!memberships.has(entity.entityType)) {
        throw conflict(entityId, "$.type", `Entity is not a ${entity.entityType}`);
      }
      if ([...memberships].some((membership) => membership !== entity.entityType)) {
        throw conflict(entityId, "$.type", "Mixed entity-type membership is not supported");
      }
      const attributes: Record<string, unknown> = {};
      for (const descriptor of entity.attributes) {
        const values = facts
          .filter((fact) => fact.attribute === descriptor.key)
          .map((fact) => decodeStoredValue(entityId, descriptor, fact.value));
        const distinct = [...new Map(values.map((value) => [canonical(value), value])).entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, value]) => value);
        if (descriptor.cardinality === "one" && distinct.length > 1) {
          throw conflict(
            entityId,
            `$.attributes[${JSON.stringify(descriptor.key)}]`,
            "A scalar attribute has multiple distinct live values",
          );
        }
        if (descriptor.required && distinct.length === 0) {
          throw conflict(
            entityId,
            `$.attributes[${JSON.stringify(descriptor.key)}]`,
            "A required attribute is missing",
          );
        }
        if (distinct.length > 0) {
          attributes[descriptor.key] = descriptor.cardinality === "many" ? distinct : distinct[0];
        }
      }
      return { id: entityId, type: entity.entityType, attributes };
    },
    catch: (error) =>
      error instanceof EntityShapeError
        ? error
        : conflict(facts[0]?.entityId ?? "", "$", String(error)),
  });
