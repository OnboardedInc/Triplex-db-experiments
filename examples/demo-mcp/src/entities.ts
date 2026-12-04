// [DX-CON1] Entities of the types a visitor defines: numbered within their type and account, created from the type's
// descriptor, listed by number, read with both intervals (DESIGN.md 5.4 to 5.6).
//   Entity ID   acct/<account>/<type in kebab case>:<8 digits>
//   Counter     acct/<account>/console/type/<Type>, one fact :console/next (exact integer)
//   Create      one transaction: the entity's facts with entityType set, and the counter replaced; the counter's and the
//               new entity's observed states are preconditions, so two creates cannot take one number (the loser
//               retries, at most three times); configSnapshot pins the release live points to.
// Why: this engine has no index from entity type to entities (G2); Triples.entityPage would scan. A page then costs one
// counter read and one read of the page's IDs at any size. Rejected: meta.enforce (it scans every entity of each
// constrained type, F4); value type, required and cardinality are checked before the write with Triplex's own
// EntityCodec.decodeInput instead, and uniqueness is stated as not enforced (G4).
import { randomUUID } from "node:crypto";
import { EntityId, TripleId, type TransactOp } from "@triplex-build/triplex";
import { EntityCodec, type Descriptors } from "@triplex-build/triplex/entity";
import type { TripleRow } from "@triplex-build/triplex/runtime";
import { Effect } from "effect";
import { compile, snapshotFor, tagOf } from "./config.ts";
import { directoryAttribute, directoryId } from "./playground-accounts.ts";
import { DemoError } from "./errors.ts";
import { loadedSnapshot, configOf, kebab, setCreatedCounts } from "./releases.ts";
import {
  accountOfId,
  currentActor,
  displayText,
  isConflict,
  parseInstant,
  parseValidInstant,
  receiptOf,
  staleSave,
  verifyReadback,
  type WriteOptions,
  type Connection,
  type Demo,
} from "./store.ts";

export type Basis = {
  validAt?: string | number | undefined;
  recordedAt?: string | number | undefined;
  position?: number | undefined;
};
const pad8 = (n: number) => String(n).padStart(8, "0");
const iso = (ms: number | null | undefined) =>
  ms === null || ms === undefined || !Number.isFinite(ms) ? null : new Date(ms).toISOString();

export function parseBasisInstant(value: string | number, name: string) {
  if (name === "validAt") return parseValidInstant(value, name);
  return parseInstant(
    typeof value === "string" && /^\d+\.\d+$/.test(value) ? Number(value) : value,
    name,
  );
}

// [DX-FIX1] Why: a comparison link and the entity read it opens use the same connection floor.
// Rejected: refusing comparisons before the seed marker, which can have historical facts.
export function recordTimeRangeError(connection: Connection, recordedAt: number) {
  const first = Number(connection.clocks?.["seedRecordedAt"] ?? NaN);
  if (!Number.isFinite(first) || recordedAt >= first) return;
  const last =
    connection.lastRecordedAtBringUp ?? Number(connection.clocks?.["lastRecordedAt"] ?? NaN);
  return new DemoError(
    "RecordTimeOutOfRange",
    `This database's record time runs from ${iso(first)} to ${iso(last)}. The loader ran its record clock about a year ahead.`,
  );
}

/** A basis resolved to what the gateway takes: an exact position (head when none given) or a record time, and a valid time. */
export async function resolveBasis(demo: Demo, basis: Basis = {}) {
  if (basis.position !== undefined && basis.recordedAt !== undefined)
    throw new DemoError("InvalidInput", "Give recordedAt or position, not both");
  const validAt =
    basis.validAt === undefined ? demo.validNow() : parseBasisInstant(basis.validAt, "validAt");
  if (basis.recordedAt !== undefined) {
    const recordedAt = parseBasisInstant(basis.recordedAt, "recordedAt");
    const outOfRange = recordTimeRangeError(demo.connection, recordedAt);
    if (outOfRange) throw outOfRange;
    return {
      wire: { recordedAt, validAt },
      words: `recorded at ${iso(recordedAt)}, valid ${basis.validAt === undefined ? "now" : iso(validAt)}`,
      latest: false,
      position: undefined as number | undefined,
    };
  }
  const head = (await demo.head()).position;
  const position = basis.position ?? head;
  if (position > head)
    throw new DemoError("InvalidInput", `Position ${position} is after the head ${head}`);
  return {
    wire: { recordedPosition: position, validAt },
    words: `${basis.position === undefined ? "recorded latest" : `recorded at position ${position}`}, valid ${basis.validAt === undefined ? "now" : iso(validAt)}`,
    latest: basis.position === undefined || position === head,
    position,
  };
}

export function rowValue(r: TripleRow): unknown {
  switch (r.value_type) {
    case "string":
    case "ref":
      return r.value_string;
    case "integer":
      return r.value_string ?? (r.value_number === null ? null : String(r.value_number));
    case "number":
      return r.value_number;
    case "boolean":
      return r.value_boolean === null ? null : r.value_boolean === 1;
    case "datetime":
      return r.value_datetime === null ? null : iso(r.value_datetime);
    case "json":
      return r.value_json === null ? null : JSON.parse(r.value_json);
    default:
      return r.value_string ?? r.value_number ?? r.value_json;
  }
}
export const factOf = (r: TripleRow) => ({
  entity: r.entity_id,
  attribute: r.attribute,
  value: rowValue(r),
  type: r.value_type,
  validFrom: iso(r.valid_from),
  validTo: iso(r.valid_to),
  recordedAt: iso(r.recorded_at),
  position: r.recorded_position,
  ...(r.retracted_at !== null
    ? { retractedAt: iso(r.retracted_at), retractedPosition: r.retracted_position }
    : {}),
  entityType: r.entity_type,
  id: r.id,
  txId: r.tx_id,
});

// ---- entity IDs ---------------------------------------------------------------------------------------------------

export const counterId = (account: string, type: string) => `acct/${account}/console/type/${type}`;
export const entityIdFor = (account: string, type: string, n: number) =>
  `acct/${account}/${kebab(type)}:${pad8(n)}`;
export function parseEntity(entity: string) {
  const m = /^acct\/([A-Za-z0-9_-]{1,64})\/([a-z0-9-]+):(\d{8})$/.exec(entity);
  return m ? { account: m[1]!, prefix: m[2]!, number: Number(m[3]) } : undefined;
}

async function liveType(demo: Demo, typeName: string, readExampleSubject = false) {
  const { store } = await configOf(demo).load();
  const live =
    (readExampleSubject ? loadedSnapshot(demo, store) : undefined) ?? snapshotFor(store, "live");
  if (!live)
    throw new DemoError(
      "NoRelease",
      "No published configuration version yet. Define an entity type first.",
    );
  const compiled = await compile(live);
  const descriptor = compiled.entities.find((e) => e.entityType === typeName);
  if (!descriptor)
    throw new DemoError(
      "UnknownType",
      `${typeName} is not an entity type in the published configuration version ${live.label} (${compiled.entities.map((e) => e.entityType).join(", ")})`,
    );
  if (typeName === "Subject" && !readExampleSubject)
    throw new DemoError(
      "Reserved",
      demo.connection.playground
        ? "Use create_subject to add a numbered playground subject"
        : "The console does not create entities of type Subject; loader-built subjects are found by account and number",
    );
  return { live, descriptor, store };
}

async function counter(
  demo: Demo,
  account: string,
  type: string,
  position?: number,
  head?: number,
) {
  const id = counterId(account, type);
  const cut = position ?? (await demo.writeCut()).position;
  const { rows, guards } = await demo.entityStates([id], cut, head);
  const live = rows.filter((r) => r.attribute === ":console/next");
  const next = live.length ? Number(rowValue(live[0]!)) : 0;
  return { id, rows, next, guards };
}

/** Entities created per type and account: one request for the counters of every type in every account. */
export async function createdCounts(demo: Demo, types: string[]) {
  if (!types.length) return {};
  const accounts = (await demo.accountDirectory()).map((r) => r.account);
  if (!accounts.length) return {};
  const ids = types.flatMap((t) => accounts.map((a) => counterId(a, t)));
  const rows = await demo.reader.rows(demo.db, {
    entityIds: ids,
    basis: { recordedPosition: (await demo.head()).position, validAt: Date.now() },
  });
  const out: Record<string, Record<string, number>> = {};
  for (const t of types) {
    out[t] = {};
    for (const a of accounts) {
      const r = rows.find(
        (x) => x.entity_id === counterId(a, t) && x.attribute === ":console/next",
      );
      if (r) out[t]![a] = Number(rowValue(r));
    }
  }
  return out;
}
setCreatedCounts(createdCounts);

// ---- typed values ---------------------------------------------------------------------------------------------------

type Raw = string | number | boolean | null;
/** Values as a visitor writes them, keyed by attribute, through Triplex's own input decoder for the type. */
async function decode(
  descriptor: Descriptors.EntityDescriptor,
  attributes: Record<string, Raw | Raw[]>,
) {
  const unknown = Object.keys(attributes).filter(
    (k) => !descriptor.attributes.some((a) => a.key === k),
  );
  if (unknown.length)
    throw new DemoError(
      "InvalidInput",
      `${descriptor.entityType} has no attribute ${unknown.join(", ")}`,
    );
  for (const [k, v] of Object.entries(attributes)) {
    const list = Array.isArray(v) ? v : [v];
    if (list.length > 64) throw new DemoError("InvalidInput", `${k}: at most 64 values`);
    for (const x of list)
      if (typeof x === "string" && x.length > 500)
        throw new DemoError("InvalidInput", `${k}: text values have at most 500 characters`);
  }
  // The decoder takes int64 values in Triplex's tagged form; the console takes digits and tags them.
  const body: Record<string, unknown> = {};
  for (const a of descriptor.attributes) {
    if (!(a.key in attributes)) continue;
    const v = attributes[a.key];
    const tag = (x: Raw) =>
      ((a.type as { prim?: string }).prim === "int64" ||
        (a.type as { item?: { prim?: string } }).item?.prim === "int64") &&
      (typeof x === "string" || typeof x === "number")
        ? { type: "integer", value: String(x) }
        : x;
    body[a.key] = Array.isArray(v) ? v.map(tag) : tag(v as Raw);
  }
  const decoded = await Effect.runPromise(
    EntityCodec.decodeInput(descriptor, { attributes: body }).pipe(
      Effect.mapError(
        (e) => new DemoError("InvalidInput", (e as { message?: string }).message ?? String(e)),
      ),
    ),
  ).catch((e: unknown) => {
    throw e instanceof DemoError
      ? e
      : new DemoError("InvalidInput", String((e as { message?: string }).message ?? e));
  });
  return decoded;
}

function referenceType(a: Descriptors.AttributeDescriptor) {
  const type = a.type as { kind?: string; item?: { kind?: string } };
  return type.kind ?? type.item?.kind ?? "";
}

async function checkReferences(
  demo: Demo,
  account: string,
  position: number,
  at: number,
  values: ReadonlyMap<Descriptors.AttributeDescriptor, readonly { type: string; value: unknown }[]>,
) {
  const targets = [...values].flatMap(([a, list]) =>
    list
      .filter((v) => v.type === "ref")
      .map((v) => ({
        attribute: a.key,
        entity: String(v.value),
        type: referenceType(a),
      })),
  );
  const rows = await demo.referenceRows(
    account,
    targets.map((r) => r.entity),
    position,
    at,
  );
  return targets.map((t) => {
    if (
      t.type !== "Subject" &&
      !rows.some((r) => r.entity_id === t.entity && r.entity_type === t.type)
    )
      throw new DemoError(
        "ReferenceTargetMismatch",
        `${t.entity} is not a ${t.type} at the requested cut`,
      );
    return {
      ...t,
      checked:
        t.type === "Subject"
          ? demo.connection.playground
            ? "The reference exists at the requested cut. Its Subject type is not checked."
            : "exists at the requested cut (the bulk import did not tag its type)"
          : `holds ${t.type} facts at the requested cut`,
    };
  });
}

// ---- the tools -----------------------------------------------------------------------------------------------------

export function createEntity(
  demo: Demo,
  input: {
    type: string;
    account: string | number;
    attributes: Record<string, Raw | Raw[]>;
    validFrom?: string | number | undefined;
  } & WriteOptions,
) {
  return createNumbered(demo, input);
}

export function createSubject(
  demo: Demo,
  input: { account: string | number; name: string; status: string } & WriteOptions,
) {
  demo.requirePlayground();
  return createNumbered(demo, input);
}

// [DX-CON5] Why: subjects already use pl: roots without type tags or a published version.
// Rejected: a second allocator or sending subject creation through the custom type codec.
function createNumbered(
  demo: Demo,
  input: Parameters<typeof createEntity>[1] | Parameters<typeof createSubject>[1],
) {
  demo.requireWorkingCopy();
  return demo.measure(async (): Promise<Record<string, unknown> & { position: number }> => {
    const account = (await demo.account(input.account)).account;
    const custom = "type" in input ? input : undefined;
    const subject = "name" in input ? input : undefined;
    const type = custom?.type ?? "Subject";
    if (custom && Object.keys(custom.attributes).length > 20)
      throw new DemoError("InvalidInput", "At most 20 attributes per save");
    const configuration = custom ? await liveType(demo, type) : undefined;
    const values =
      configuration && custom
        ? await decode(configuration.descriptor, custom.attributes)
        : undefined;
    const validNow = demo.validNow();
    const validFrom =
      custom?.validFrom === undefined
        ? subject
          ? validNow
          : Date.now()
        : parseValidInstant(custom.validFrom, "validFrom");
    const commandId = input.commandId ?? `console:create:${randomUUID()}`;
    const facts = subject
      ? ([
          {
            attribute: ":subject/name",
            value: { type: "string", value: displayText(subject.name, "Name") },
          },
          {
            attribute: ":subject/status",
            value: { type: "string", value: displayText(subject.status, "Status") },
          },
          // The playground's shared working-copy client does not send a named account claim.
          {
            attribute: ":subject/account",
            value: { type: "ref", value: `acct/${account}/directory` },
          },
        ] as const)
      : [...values!].flatMap(([a, list]) => list.map((value) => ({ attribute: a.key, value })));
    // One process never races itself for a number: creates of one type in one account queue here. Another process's
    // create is caught by the counter precondition and retried (at most three times).
    const key = counterId(account, type);
    const previous = queues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((ok) => (release = ok));
    const tail = previous.then(() => mine);
    queues.set(key, tail);
    await previous;
    try {
      return await attemptCreate();
    } finally {
      release();
      if (queues.get(key) === tail) queues.delete(key);
    }
    async function attemptCreate(): Promise<Record<string, unknown> & { position: number }> {
      let attempt = 0;
      for (;;) {
        attempt++;
        const { position, head } = await demo.writeCut(input.expectedPosition);
        const c = await counter(demo, account, type, position, head);
        const directory = demo.connection.playground
          ? await demo.entityStates([directoryId(account)], position, head)
          : undefined;
        if (
          directory &&
          !directory.rows.some(
            (row) =>
              row.attribute === directoryAttribute &&
              row.value_type === "string" &&
              row.valid_from <= validNow &&
              (row.valid_to === null || validNow < row.valid_to),
          )
        )
          throw new DemoError(
            "UnknownAccount",
            "This account has no directory at the requested cut",
          );
        const references =
          configuration && values
            ? await checkReferences(demo, account, position, validFrom, values as never)
            : [];
        const referenceIds = [...new Set(references.map((r) => r.entity))].filter(
          (id) => !directory || id !== directoryId(account),
        );
        const referenceGuards = referenceIds.length
          ? (await demo.entityStates(referenceIds, position, head)).guards
          : [];
        const number = subject
          ? await demo.nextSubjectNumber(account, c.next || undefined)
          : c.next;
        const entity = subject
          ? `acct/${account}/pl:${pad8(number)}`
          : entityIdFor(account, type, number);
        const ops: TransactOp[] = facts.map(({ attribute, value }) => ({
          op: "assert",
          entityId: EntityId.make(entity),
          ...(custom ? { entityType: type } : {}),
          attribute,
          value: value as never,
          validFrom,
        }));
        for (const r of c.rows.filter((x) => x.attribute === ":console/next"))
          ops.push({ op: "retract", id: TripleId.make(r.id) });
        ops.push({
          op: "assert",
          entityId: EntityId.make(c.id),
          attribute: ":console/next",
          value: { type: "integer", value: String(number + 1) } as never,
        });
        try {
          const result = await demo.guardedTransact(
            ops,
            {
              commandId,
              actor: currentActor(),
              ...(configuration ? { configSnapshot: configuration.live.id } : {}),
              preconditions: [
                ...c.guards,
                ...(directory?.guards ?? []),
                ...referenceGuards,
                { _tag: "EntityState", entityId: EntityId.make(entity), tripleIds: [] },
              ],
            },
            head,
          );
          const readBasis = {
            recordedPosition: result.position,
            validAt: subject ? validFrom : Math.max(validFrom, Date.now()) + 1,
          };
          const verified = await verifyReadback(async () => {
            const readRows = await demo.reader.rows(demo.db, {
              entityIds: [entity],
              basis: readBasis,
              basisWaitMs: 2000,
            });
            const written = ops
              .filter(
                (o): o is Extract<TransactOp, { op: "assert" }> =>
                  o.op === "assert" && o.entityId === entity,
              )
              .map((o) => `${o.attribute}=${o.value.type}:${JSON.stringify(o.value.value)}`)
              .sort();
            const back = readRows
              .map(
                (r) =>
                  `${r.attribute}=${r.value_type}:${JSON.stringify(r.value_type === "datetime" ? r.value_datetime : rowValue(r))}`,
              )
              .sort();
            return {
              facts: readRows.map(factOf),
              readbackMatches:
                JSON.stringify(written) === JSON.stringify(back) &&
                readRows.every((r) => (custom ? r.entity_type === type : r.entity_type == null)),
            };
          });
          return {
            type,
            account,
            entity,
            number,
            ...(subject ? { subject: number, subjectId: entity } : {}),
            ...(configuration
              ? { release: { id: configuration.live.id, label: configuration.live.label } }
              : {}),
            ...verified,
            references,
            receipt: { ...receiptOf(result, commandId, configuration?.live.id), attempts: attempt },
            ...(subject ? { readBasis } : {}),
            uniqueness: "not checked on this engine (gap G4)",
            position: result.position,
          };
        } catch (error) {
          const tag = tagOf(error);
          const conflict = isConflict(error);
          if (conflict && input.expectedPosition !== undefined) throw staleSave();
          if (conflict && attempt < 3) continue;
          if (tag === "CommandAlreadyCommittedError")
            throw new DemoError(
              "CommandAlreadyCommitted",
              `Command ${commandId} was already committed: ${String((error as { message?: string }).message ?? "")}`,
            );
          if (conflict)
            throw new DemoError(
              "Conflict",
              "Another change reached this counter first three times. Try again.",
            );
          throw error;
        }
      }
    }
  });
}
const queues = new Map<string, Promise<void>>();

export function listEntities(
  demo: Demo,
  input: {
    type: string;
    account: string | number;
    from?: number | undefined;
    count?: number | undefined;
    basis?: Basis | undefined;
  },
) {
  return demo.measure(async () => {
    const account = (await demo.account(input.account)).account;
    const { descriptor } = await liveType(
      demo,
      input.type,
      Boolean(demo.connection.playground && input.type === "Subject"),
    );
    const c = await counter(demo, account, input.type);
    const from = Math.max(0, input.from ?? 0);
    const count = Math.min(50, Math.max(1, input.count ?? 20));
    const ids: string[] = [];
    for (let n = from; n < Math.min(c.next, from + count); n++)
      ids.push(entityIdFor(account, input.type, n));
    const b = await resolveBasis(demo, input.basis);
    const rows = ids.length
      ? await demo.reader.rows(demo.db, { entityIds: ids, basis: b.wire, basisWaitMs: 2000 })
      : [];
    return {
      type: input.type,
      account,
      created: c.next,
      columns: descriptor.attributes.map((a) => a.key),
      entities: ids.map((entity, i) => {
        const own = rows.filter((r) => r.entity_id === entity);
        const attributes: Record<string, unknown[]> = {};
        for (const r of own) (attributes[r.attribute] ??= []).push(rowValue(r));
        return {
          number: from + i,
          entity,
          attributes,
          recordedAt: iso(Math.max(0, ...own.map((r) => r.recorded_at))) || null,
          present: own.length > 0,
        };
      }),
      page: { from, count: ids.length, of: c.next },
      basis: b.words,
      readBasis: b.wire,
      note: demo.connection.playground
        ? "Only records saved with this entity type are listed."
        : "Listed by entity number. This engine has no index by entity type (gap G2).",
      position: b.position ?? (await demo.head()).position,
    };
  });
}

export function readEntity(
  demo: Demo,
  input: {
    entity: string;
    basis?: Basis | undefined;
    asSubject?: boolean | undefined;
    history?: boolean | undefined;
  },
) {
  return demo.measure(async () => {
    const entity = input.entity.trim();
    if (!entity || entity.length > 300) throw new DemoError("InvalidInput", "Give an entity ID");
    const b = await resolveBasis(demo, input.basis);
    const rows = await demo.reader.rows(demo.db, {
      entityIds: [entity],
      basis: b.wire,
      basisWaitMs: 2000,
    });
    const type = rows.find((r) => r.entity_type)?.entity_type ?? null;
    const parsed = parseEntity(entity);
    let reach: unknown;
    if (input.asSubject) {
      const world = await demo.reader.readDemandWorld(demo.scope, entity, b.wire);
      if (!world)
        throw new DemoError(
          "ReadDeclined",
          "The read gateway declined this subject read; try again",
        );
      reach = {
        root: entity,
        entities: world.entities,
        factCount: world.triples.length,
        facts: world.triples.map((t) => ({
          entity: t.entityId,
          attribute: t.attribute,
          value: typeof t.value.value === "bigint" ? String(t.value.value) : t.value.value,
          type: t.value.type,
          validFrom: iso(t.validFrom),
          validTo: t.validTo._tag === "Some" ? iso(t.validTo.value) : null,
          recordedAt: iso(t.recordedAt),
          id: t.id,
        })),
      };
    }
    return {
      entity,
      entityType: type ?? "untyped",
      ...(type
        ? {}
        : {
            kindFromId: parsed?.prefix ?? null,
            note: demo.connection.playground
              ? "No entity type is recorded on these facts."
              : "This record came from the bulk import, which did not tag records with a type; its ID prefix identifies the record family, such as task, profile or file.",
          }),
      account: accountOfId(entity),
      number: parsed?.number ?? null,
      factCount: rows.length,
      facts: rows.map(factOf).sort((x, y) => x.attribute.localeCompare(y.attribute)),
      ...(input.asSubject ? { subject: reach } : {}),
      basis: b.words,
      readBasis: b.wire,
      position: b.position ?? (await demo.head()).position,
    };
  });
}

/**
 * Typed values for a change to one entity (save_facts, correct_past_value with entity): when the entity holds facts of
 * a type in the live release, its values are decoded by that type's descriptor (only the attributes given, none
 * required) and the write pins the live release; otherwise undefined, and the change is text on an untyped entity.
 */
export async function typingFor(
  demo: Demo,
  entity: string,
  changes: Record<string, Raw | Raw[]>,
): Promise<
  | {
      values: Map<string, readonly { type: string; value: unknown }[]>;
      configSnapshot: string;
      entityType: string;
      referenceTypes?: ReadonlyMap<string, string>;
    }
  | undefined
> {
  const rows = await demo.writer.rows(demo.db, { entityIds: [entity] });
  const entityType = rows.find((r) => r.entity_type)?.entity_type;
  if (!entityType || entityType.startsWith("triplex.")) return undefined;
  const { live, descriptor } = await liveType(demo, entityType);
  if (!Object.keys(changes).length)
    return { values: new Map(), configSnapshot: live.id, entityType };
  const partial = {
    ...descriptor,
    attributes: descriptor.attributes
      .filter((a) => a.key in changes)
      .map((a) => ({ ...a, required: false })),
  };
  const decoded = await decode(partial, changes);
  const values = new Map<string, readonly { type: string; value: unknown }[]>();
  for (const [a, list] of decoded) values.set(a.key, list as never);
  return {
    values,
    configSnapshot: live.id,
    entityType,
    referenceTypes: new Map(partial.attributes.map((a) => [a.key, referenceType(a)])),
  };
}
