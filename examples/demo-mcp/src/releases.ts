// [DX-CON1] The five configuration tools: list_entity_types, describe_entity_type, define_entity_type, list_releases,
// move_live. Each reads Triplex's own records through config.ts (no scan) and answers in Triplex's terms: a type is
// config nodes in an immutable, content-addressed release; `test` and `live` are refs; rollback moves a ref.
// [DX-LBL1] Why: the Console creates versions with ConfigStore.commit and publishes them with setRef.
// Rejected: calling the ref change policy application (it does not calculate answers).
import type { WriteOptions } from "./store.ts";
import {
  Attribute,
  type ConfigNode,
  ConfigStore,
  EntityType,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { Effect } from "effect";
import { releaseAttributeKey } from "../../shared/console-attributes.ts";
import {
  compile,
  Config,
  constraintStatus,
  snapshotFor,
  SubjectType,
  valueTypeOf,
} from "./config.ts";
import { DemoError } from "./errors.ts";
import { isReservedAttribute, type Demo } from "./store.ts";

type Store = InMemoryConfigStore.InMemoryConfigStore;
type Snapshot = InMemoryConfigStore.ConfigSnapshot;

const configs = new WeakMap<Demo, Config>();
export function configOf(demo: Demo) {
  let c = configs.get(demo);
  if (!c) {
    c = new Config(
      demo.writer,
      demo.scope,
      demo.db,
      demo.layout,
      demo.connection.playground?.policyRun?.ref,
    );
    configs.set(demo, c);
  }
  return c;
}

export const LOADER_PREFIXES = new Set(["pl", "wk", "i9", "sec", "doc", "page", "directory"]);
export const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
export const VALUE_TYPES = [
  "text",
  "number",
  "integer",
  "int64",
  "boolean",
  "date",
  "instant",
  "enumOf",
  "ref",
] as const;
export type ValueType = (typeof VALUE_TYPES)[number];
export type AttributeInput = {
  key: string;
  valueType: ValueType;
  required?: boolean | undefined;
  cardinality?: "one" | "many" | undefined;
  unique?: boolean | undefined;
  refTarget?: string | undefined;
  enumValues?: string[] | undefined;
};

const releaseOf = (s: Snapshot | undefined) =>
  s ? { id: s.id, label: s.label, sequence: s.seq, parent: s.parentId } : null;
const topObjects = (s: Snapshot | undefined) => (s ? s.root.children.map((c) => c.node) : []);
const typeNamesOf = (s: Snapshot | undefined) =>
  new Set(
    topObjects(s)
      .filter((n) => n.kind === "entity-schema")
      .map((n) => n.key),
  );

async function describeTypes(store: Store, s: Snapshot) {
  const compiled = await compile(s);
  const consoleTypes = new Set([...typeNamesOf(s)].filter((n) => n !== "Subject"));
  return compiled.entities
    .map((e) => {
      const attributes = e.attributes.map((a) => {
        const v = valueTypeOf(a.type as never);
        return {
          key: a.key,
          valueType: v.valueType,
          required: a.required,
          cardinality: a.cardinality,
          unique: a.unique,
          ...(v.refTarget ? { refTarget: v.refTarget } : {}),
          ...(v.enumValues ? { enumValues: v.enumValues } : {}),
          storedAs: a.storage,
        };
      });
      const constraints = compiled.constraints
        .filter((r) => r.entityType === e.entityType)
        .map((r) => ({
          id: `${r.entityType}:${r.attribute}:${r._tag === "Required" ? "required" : r._tag === "Cardinality" ? "cardinality-" + r.max : r._tag === "Unique" ? "unique" : "reference-target-" + r.targetEntityType}`,
          kind: r._tag,
          attribute: r.attribute,
          status: constraintStatus(r, consoleTypes),
        }));
      const revisions = InMemoryConfigStore.historyOf(store, {
        kind: "entity-schema",
        key: e.entityType,
      }).map((rev) => ({
        sequence: rev.seq,
        revision: rev.id,
        release: store.snapshots.find((x) => x.revisionIds.includes(rev.id))?.label ?? null,
        change: rev.parentId ? "changed" : "added",
      }));
      return { name: e.entityType, attributes, constraints, revisions };
    })
    .sort((a, b) =>
      a.name === "Subject" ? -1 : b.name === "Subject" ? 1 : a.name.localeCompare(b.name),
    );
}

const subjectNote =
  "Subjects came from the bulk import, which did not tag them with a type, so they are listed by account and number. Subject exists so a new type can point at a real subject; the console does not create entities of type Subject.";

/** Per type, how many entities the console created (filled in by entities.ts once it exists). */
export let createdCounts: (
  demo: Demo,
  types: string[],
) => Promise<Record<string, Record<string, number>>> = async () => ({});
export const setCreatedCounts = (f: typeof createdCounts) => {
  createdCounts = f;
};

export const loadedSnapshot = (demo: Demo, store: Store) => {
  // [DX-CON4] Why: the account can run another policy after startup.
  // Rejected: identifying the loaded version by the account's current ref target.
  const id = demo.connection.playground?.policyRun?.versionId;
  return id ? InMemoryConfigStore.snapshotById(store, id) : undefined;
};

const subjectNoteFor = (demo: Demo) =>
  demo.connection.playground
    ? "No entity type is recorded on the example subjects’ facts. Browse those subjects by account and number."
    : subjectNote;

export function listEntityTypes(demo: Demo, ref: "live" | "test" = "live", includeLoaded = false) {
  return demo.measure(async (): Promise<Record<string, unknown> & { position: number }> => {
    const config = configOf(demo);
    const { store, discovery } = await config.load();
    const s =
      snapshotFor(store, ref) ??
      (includeLoaded && ref === "live" ? loadedSnapshot(demo, store) : undefined);
    const types = s ? await describeTypes(store, s) : [];
    const counts = await createdCounts(
      demo,
      types.map((t) => t.name).filter((t) => t !== "Subject"),
    );
    const { position } = await demo.head();
    return {
      ref,
      release: releaseOf(s),
      refs: {
        test: releaseOf(snapshotFor(store, "test")),
        live: releaseOf(snapshotFor(store, "live")),
      },
      types: types.map((t) => ({
        name: t.name,
        attributes: t.attributes.length,
        created:
          t.name === "Subject"
            ? null
            : Object.values(counts[t.name] ?? {}).reduce((n, x) => n + x, 0),
        createdByAccount: t.name === "Subject" ? null : (counts[t.name] ?? {}),
        ...(t.name === "Subject" ? { note: subjectNoteFor(demo) } : {}),
      })),
      ...(s
        ? {}
        : { note: `No configuration version on ${ref} yet. Define the first entity type.` }),
      configurationReads: discovery.reads,
      position,
    };
  });
}

export function describeEntityType(
  demo: Demo,
  name: string,
  ref: "live" | "test" = "live",
  includeLoaded = false,
) {
  return demo.measure(async (): Promise<Record<string, unknown> & { position: number }> => {
    const { store } = await configOf(demo).load();
    const s =
      snapshotFor(store, ref) ??
      (includeLoaded && ref === "live" ? loadedSnapshot(demo, store) : undefined);
    if (!s) throw new DemoError("NoRelease", `No configuration version on ${ref} yet`);
    const t = (await describeTypes(store, s)).find((x) => x.name === name);
    if (!t)
      throw new DemoError(
        "UnknownType",
        `${name} is not an entity type in version ${s.label} (${ref}). Types: ${[...typeNamesOf(s)].join(", ")}`,
      );
    const { position } = await demo.head();
    return {
      ref,
      release: releaseOf(s),
      ...(ref === "live" && !snapshotFor(store, ref) ? { loaded: true } : {}),
      type: t,
      ...(name === "Subject" ? { note: subjectNoteFor(demo) } : {}),
      uniqueness: demo.connection.playground
        ? "This playground does not enforce unique values."
        : "Uniqueness is declared in Triplex but not enforced on this engine: it needs an index by type, attribute and value (gap G4).",
      position,
    };
  });
}

function definition(a: AttributeInput): Attribute.AnyDefinition {
  switch (a.valueType) {
    case "text":
      return Attribute.text(a.key);
    case "number":
      return Attribute.number(a.key);
    case "integer":
      return Attribute.integer(a.key);
    case "int64":
      return Attribute.int64(a.key);
    case "boolean":
      return Attribute.boolean(a.key);
    case "date":
      return Attribute.date(a.key);
    case "instant":
      return Attribute.instant(a.key);
    case "enumOf":
      if (
        !a.enumValues?.length ||
        a.enumValues.length > 64 ||
        a.enumValues.some((v) => !v || v.length > 100)
      )
        throw new DemoError(
          "InvalidInput",
          `${a.key}: an enum needs 1 to 64 values of 1 to 100 characters`,
        );
      return Attribute.enumOf(a.key, a.enumValues);
    case "ref":
      if (!a.refTarget)
        throw new DemoError(
          "InvalidInput",
          `${a.key}: a reference needs refTarget, the entity type it points to`,
        );
      return Attribute.ref(a.key, { entityType: a.refTarget });
  }
}

/**
 * Key-order-independent JSON that also ignores absent fields, so a value type read back from storage (where an
 * undefined field is simply missing) compares equal to the same type built here. A different type still differs.
 */
export const canon = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canon).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canon((v as Record<string, unknown>)[k]))
          .join(",") +
        "}"
      : (JSON.stringify(v) ?? "null");

export function defineEntityType(
  demo: Demo,
  input: {
    name: string;
    attributes: AttributeInput[];
    label?: string | undefined;
    moveLive?: boolean | undefined;
  } & WriteOptions,
) {
  demo.requireWorkingCopy();
  return demo.measure(() => defineOnce(demo, input));
}

async function defineOnce(
  demo: Demo,
  input: {
    name: string;
    attributes: AttributeInput[];
    label?: string | undefined;
    moveLive?: boolean | undefined;
  } & WriteOptions,
): Promise<Record<string, unknown> & { position: number }> {
  {
    const { name } = input;
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || name.length > 64)
      throw new DemoError(
        "InvalidInput",
        "An entity type name is PascalCase, such as Review or VehicleCheck",
      );
    if (name === "Subject")
      throw new DemoError(
        "Reserved",
        "Subject is the starter type; its definition follows the loader's data",
      );
    if (LOADER_PREFIXES.has(kebab(name)))
      throw new DemoError(
        "Reserved",
        `${name} would number its entities like the loader's ${kebab(name)} entities`,
      );
    if (!input.attributes.length || input.attributes.length > 40)
      throw new DemoError("InvalidInput", "A type has 1 to 40 attributes");
    const config = configOf(demo);
    const { head: observedPosition } = await demo.writeCut(input.expectedPosition);
    const { store } = await config.load();
    const base = snapshotFor(store, "test") ?? store.snapshots[store.snapshots.length - 1];
    const live = snapshotFor(store, "live");
    const existing = topObjects(base);
    // Subject is always known: the first release adds the starter type (below) when the store has none yet.
    const known = new Set([...typeNamesOf(base), name, "Subject"]);
    const keys = new Set<string>();
    const uses: Record<
      string,
      Attribute.Use<Attribute.AnyDefinition, boolean, "one" | "many">
    > = {};
    for (const a of input.attributes) {
      if (!releaseAttributeKey.test(a.key))
        throw new DemoError(
          "InvalidInput",
          `${a.key}: an attribute key is a lowercase keyword such as :review/outcome`,
        );
      if (isReservedAttribute(a.key))
        throw new DemoError(
          "Reserved",
          `${a.key}: :subject/account, :subject/member and attributes beginning :_, :tenant/, :triplex, :f/, :db/ or :console/ are reserved`,
        );
      if (keys.has(a.key)) throw new DemoError("InvalidInput", `${a.key} appears twice`);
      keys.add(a.key);
      if (a.valueType === "ref" && !known.has(a.refTarget ?? ""))
        throw new DemoError(
          "UnknownType",
          `${a.key}: refTarget ${a.refTarget} is not a type in the version (${[...known].join(", ")})`,
        );
      const def = definition(a);
      const prior = existing.find((n) => n.kind === Attribute.KIND && n.key === a.key);
      if (prior && canon((prior.attrs as { valueType: unknown }).valueType) !== canon(def.type))
        throw new DemoError(
          "AttributeTypeFixed",
          `${a.key} already exists with another value type; in Triplex the attribute owns its type. Add a new attribute key.`,
        );
      const alias = "a" + keys.size + "_" + a.key.slice(1).replace(/[^a-z0-9]+/g, "_");
      uses[alias] = Attribute.use(def, {
        required: a.required ?? false,
        cardinality: a.cardinality ?? "one",
        unique: a.unique ?? false,
      }) as never;
    }
    const type = EntityType.make(name, { attributes: uses });
    const nodes = await Effect.runPromise(type.nodes);
    const subject = existing.some((n) => n.kind === "entity-schema" && n.key === "Subject")
      ? []
      : await Effect.runPromise(SubjectType.nodes);
    const slot = (n: ConfigNode.ConfigNode) => n.kind + "\u0000" + n.key;
    const replacing = new Set([...nodes, ...subject].map(slot));
    const objects = [...existing.filter((n) => !replacing.has(slot(n))), ...subject, ...nodes];
    const label = input.label?.trim() || `${kebab(name)}-${(base?.seq ?? 0) + 1}`;
    if (label.length > 80)
      throw new DemoError("InvalidInput", "A version label has at most 80 characters");
    const committed = await config.commit(
      label,
      objects,
      snapshotFor(store, "test")?.id ?? null,
      input,
      input.moveLive !== false,
      observedPosition,
    );
    const after = committed.store;
    const changes = base ? InMemoryConfigStore.changesBetween(after, base, committed.snapshot) : [];
    const objectsSummary = base
      ? {
          added: changes.filter((c) => c._tag === "ObjectAdded").map((c) => `${c.kind} ${c.key}`),
          changed: changes
            .filter((c) => c._tag === "ObjectChanged")
            .map((c) => `${c.kind} ${c.key}`),
          removed: changes
            .filter((c) => c._tag === "ObjectRemoved")
            .map((c) => `${c.kind} ${c.key}`),
          unchanged: objects.length - changes.filter((c) => c._tag !== "ObjectRemoved").length,
        }
      : { added: objects.map((n) => `${n.kind} ${n.key}`), changed: [], removed: [], unchanged: 0 };
    const receipt = committed.receipt;
    let liveReceipt: Awaited<ReturnType<Config["moveLive"]>>["receipt"] | null = null;
    let publishError: string | undefined;
    if (input.moveLive !== false) {
      try {
        liveReceipt = (
          await config.moveLive(
            committed.snapshot.id,
            { expectedPosition: input.expectedPosition },
            observedPosition,
          )
        ).receipt;
      } catch (error) {
        publishError = error instanceof DemoError ? error.code : "Unavailable";
      }
    }
    return {
      type: name,
      release: releaseOf(committed.snapshot),
      basedOn: releaseOf(base),
      objects: objectsSummary,
      refs: {
        test: releaseOf(committed.snapshot),
        live: releaseOf(liveReceipt ? committed.snapshot : live),
        liveBefore: releaseOf(live),
      },
      receipt,
      liveReceipt,
      ...(publishError ? { publishError } : {}),
      note:
        "One transaction created the version and updated test. " +
        (liveReceipt
          ? "A second transaction published the version."
          : "The published version stayed the same."),
      position: liveReceipt?.position ?? receipt.position,
    };
  }
}

export function listReleases(
  demo: Demo,
  limit = 20,
  compare?: [string, string],
  includePublicationHistory = false,
) {
  return demo.measure(async (): Promise<Record<string, unknown> & { position: number }> => {
    const { store } = await configOf(demo).load();
    let difference: unknown;
    if (compare) {
      const [a, b] = compare.map((id) => InMemoryConfigStore.snapshotById(store, id));
      if (!a || !b) throw new DemoError("UnknownRelease", "Give two version IDs from this list");
      difference = InMemoryConfigStore.changesBetween(store, a, b).map((c) => ({
        change:
          c._tag === "ObjectAdded" ? "added" : c._tag === "ObjectRemoved" ? "removed" : "changed",
        kind: c.kind,
        key: c.key,
      }));
    }
    const { position } = await demo.head();
    const liveRef = ConfigStore.entityId.ref("live");
    const targetAttribute = ConfigStore.System.attribute.target;
    // [DX-LBL1] Why: only stored live-ref targets prove publication. Rejected: using version order (test-only versions can be skipped).
    const history = includePublicationHistory
      ? await demo.reader
          .rows(demo.db, {
            entityIds: [liveRef],
            history: true,
            basis: { recordedPosition: position, validAt: demo.validNow() },
          })
          .catch(() => [])
      : [];
    const published = new Set(
      history
        .filter((row) => row.entity_id === liveRef && row.attribute === targetAttribute)
        .map((row) => row.value_string),
    );
    const loaded = loadedSnapshot(demo, store);
    const refsOf = (id: string) => ["test", "live"].filter((r) => store.refs.get(r) === id);
    const releases = [...store.snapshots]
      .reverse()
      .slice(0, limit)
      .map((s) => ({
        id: s.id,
        label: s.label,
        sequence: s.seq,
        parent: s.parentId,
        objects: s.root.children.length,
        types: [...typeNamesOf(s)],
        refs: refsOf(s.id),
        ...(published.has(ConfigStore.entityId.snapshot(s.id)) ? { wasPublished: true } : {}),
      }));
    return {
      refs: {
        test: releaseOf(snapshotFor(store, "test")),
        live: releaseOf(snapshotFor(store, "live")),
      },
      releases,
      ...(loaded
        ? { loaded: releaseOf(loaded), policyRun: demo.connection.playground?.policyRun }
        : {}),
      total: store.snapshots.length,
      ...(compare ? { compared: compare, difference } : {}),
      position,
    };
  });
}

export function moveLive(demo: Demo, snapshotId: string, write: WriteOptions = {}) {
  demo.requireWorkingCopy();
  return demo.measure(async (): Promise<Record<string, unknown> & { position: number }> => {
    const config = configOf(demo);
    const { position, head } = await demo.writeCut(write.expectedPosition);
    if (write.expectedPosition !== undefined) {
      await demo.entityStates([ConfigStore.entityId.ref("live")], position, head);
    }
    const { store } = await config.load();
    const target = InMemoryConfigStore.snapshotById(store, snapshotId);
    if (!target)
      throw new DemoError("UnknownRelease", `No version ${snapshotId}. See list_releases.`);
    const before = snapshotFor(store, "live");
    if (before?.id === target.id)
      throw new DemoError("AlreadyLive", `${target.label} is already the published version`);
    const { receipt } = await config.moveLive(target.id, write, head);
    return {
      receipt,
      before: releaseOf(before),
      after: releaseOf(target),
      typesBefore: [...typeNamesOf(before)],
      typesAfter: [...typeNamesOf(target)],
      note: "New typed saves use the published version. Publishing calculates nothing.",
      position: receipt.position,
    };
  });
}
