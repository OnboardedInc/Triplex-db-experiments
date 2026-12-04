// [DX-CON1] Triplex configuration on this engine without a scan (G1). Triplex's stock ConfigStore.layer runs unchanged
// over the write gateway; its five reads by entity type are bounded by the guard to entity IDs found by walking from
// the `test` and `live` refs: each ref's snapshot, the snapshots' parent chain, their revisions (and revision parents),
// the objects (snapshot roots, revision objects, every child) and each object's validUnder types.
// Console rules that keep the walk complete: every commit moves `test`; `test` is never moved back; only `live` is
// moved by hand; each new release's parent is the newest release (Triplex's own rule), so walking back from `test`
// reaches every release ever committed.
// Why: the stock load() scans every entity five times (hours at 1 billion records, no budget, a read permit held).
// The IDs are rebuilt from the database whenever a ref moves, so a restart or another process loses nothing.
// Rejected: the playground's IDs in process memory (lost on restart; wrong after another process commits).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { EntityId, TripleId, Triples, type TransactionMeta } from "@triplex-build/triplex";
import {
  Attribute,
  ConfigNode,
  ConfigStore,
  EntityType,
  InMemoryConfigStore,
} from "@triplex-build/triplex/config";
import { Descriptors } from "@triplex-build/triplex/entity";
import {
  Capabilities,
  QueryExecutor,
  Runtime,
  type TripleRow,
} from "@triplex-build/triplex/runtime";
import { makeDatomicQueryExecutor, traceScheduler } from "@triplex-build/triplex-datomic";
import { Effect, Layer, ManagedRuntime, Scheduler } from "effect";
import { DemoError } from "./errors.ts";
import {
  atProtectedConsoleCut,
  consoleStorage,
  isConflict,
  staleSave,
  type Demo,
  type WriteOptions,
} from "./store.ts";
import { configEntityTypes, type ConfigIds, type GuardedClient } from "./guard.ts";

const S = ConfigStore.System;
const id = ConfigStore.entityId;
type Store = InMemoryConfigStore.InMemoryConfigStore;
type Snapshot = InMemoryConfigStore.ConfigSnapshot;
type Rt = ManagedRuntime.ManagedRuntime<Triples | ConfigStore.ConfigStore, never>;

export const REFS = ["test", "live"] as const;

/** The starter type of the first release: the three attributes every loader-built root carries (DESIGN.md 5.2). */
export const SubjectType = EntityType.make("Subject", {
  attributes: {
    account: Attribute.use(Attribute.text(":subject/account"), { required: true }),
    member: Attribute.use(Attribute.text(":subject/member"), { required: true }),
    status: Attribute.use(Attribute.text(":placement/status")),
  },
});

const json = <A>(row: TripleRow | undefined) =>
  row?.value_json ? (JSON.parse(row.value_json) as A) : undefined;
const one = (rows: readonly TripleRow[], entity: string, attribute: string) =>
  rows
    .filter((r) => r.entity_id === entity && r.attribute === attribute)
    .sort((a, b) => b.recorded_at - a.recorded_at || b.id.localeCompare(a.id))[0];

export type Discovery = {
  refs: Partial<Record<string, string>> & { test?: string; live?: string };
  ids: ConfigIds;
  /** Batched entity reads this discovery made (0 when the refs had not moved). */
  reads: number;
  walked: boolean;
};

export const tagOf = (error: unknown): string | undefined =>
  (error as { _tag?: string })?._tag ?? (error as { cause?: { _tag?: string } })?.cause?._tag;

const configurationConflict = (write: WriteOptions) =>
  write.expectedPosition === undefined
    ? new DemoError(
        "ConfigurationMoved",
        "A version pointer changed. Read the versions before retrying.",
      )
    : staleSave();

const configWrite = new AsyncLocalStorage<{
  commandId: string;
  preconditions: NonNullable<TransactionMeta["preconditions"]>;
  transaction?: Awaited<ReturnType<Demo["transact"]>>;
}>();

export class Config {
  readonly client: GuardedClient;
  readonly db: string;
  private readonly scope: string;
  private readonly rt: Rt;
  private readonly loadedRef: string | undefined;
  private seen: Discovery | undefined;
  private known = {
    snapshots: new Map<
      string,
      { parentId: string | null; revisionIds: string[]; rootCid: string }
    >(),
    objects: new Set<string>(),
    types: new Set<string>(),
    revisions: new Set<string>(),
  };

  constructor(
    client: GuardedClient,
    scope: string,
    db: string,
    layout: "legacy" | "lean" = "lean",
    loadedRef?: string,
  ) {
    this.client = client;
    this.db = db;
    this.scope = scope;
    this.loadedRef = loadedRef;
    const definition = Runtime.define({
      name: "datomic",
      storage: consoleStorage(client, scope, { layout, serverRecordTime: true }),
      queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(client, scope)),
    });
    const triplex = definition.layer({ scope: scope as never, capabilities: Capabilities.none });
    // [DX-CON5] Why: bind the caller's ref state and capture the SDK acknowledgement.
    // Rejected: a post-commit ref read (it can fail or identify a later publisher).
    const guarded = Layer.effect(
      Triples,
      Effect.map(Triples, (service) => ({
        ...service,
        transact: (ops, meta) => {
          const write = configWrite.getStore();
          if (!write) return service.transact(ops, meta);
          return service
            .transact(ops, {
              ...meta,
              commandId: write.commandId,
              preconditions: [...(meta?.preconditions ?? []), ...write.preconditions],
            })
            .pipe(
              Effect.tap((transaction) =>
                Effect.sync(() => {
                  write.transaction = transaction;
                }),
              ),
            );
        },
      })),
    ).pipe(Layer.provide(triplex));
    this.rt = ManagedRuntime.make(
      Layer.merge(triplex, ConfigStore.layer.pipe(Layer.provide(guarded))),
    ) as Rt;
  }

  close() {
    void this.rt.dispose();
  }

  /**
   * One configuration operation at a time per process. Why: a discovery fills the shared ID cache level by level, and a
   * concurrent load could otherwise run with a snapshot whose objects are not yet in the bound (seen on the toy as
   * CorruptConfigStoreError "snapshot references a missing node" under concurrent creates). Rejected: a per-call cache.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  run<A, E>(effect: Effect.Effect<A, E, Triples | ConfigStore.ConfigStore>) {
    return this.rt.runPromise(effect, {
      scheduler: traceScheduler(new Scheduler.MixedScheduler()),
    });
  }

  private async read(entityIds: readonly string[]) {
    if (!entityIds.length) return [];
    return this.client.rows(this.db, { entityIds: [...new Set(entityIds)] });
  }

  /** The refs' targets, then (only when one moved) the walk. Every read names its entity IDs. */
  discover(force = false): Promise<Discovery> {
    return this.exclusive(() => this.discoverNow(force));
  }
  private async discoverNow(force = false): Promise<Discovery> {
    // [DX-CON4] Why: discover the playground version at its own ref. Rejected: writing live or test on startup (it changes the fixture and implies publication).
    const names = this.loadedRef ? [...REFS, this.loadedRef] : REFS;
    const refRows = await this.read(names.map((r) => id.ref(r)));
    const refs: Discovery["refs"] = {};
    for (const r of names) {
      const target = one(refRows, id.ref(r), S.attribute.target)?.value_string;
      if (target) refs[r] = target;
    }
    if (!force && this.seen && JSON.stringify(this.seen.refs) === JSON.stringify(refs))
      return { ...this.seen, reads: 1, walked: false };
    let reads = 1;
    const k = this.known;
    // Snapshots: from each ref's target back through parentId, one batched read per level; known ones end the walk.
    let level = [...new Set(Object.values(refs))].filter(
      (e): e is string => e !== undefined && !k.snapshots.has(e),
    );
    while (level.length) {
      const rows = await this.read(level);
      reads++;
      const next: string[] = [];
      for (const e of level) {
        const record = json<{
          id: string;
          parentId: string | null;
          revisionIds: string[];
          rootCid: string;
        }>(one(rows, e, S.attribute.data));
        if (!record)
          throw new DemoError(
            "CorruptConfiguration",
            `The configuration record ${e} has no snapshot data`,
          );
        k.snapshots.set(e, {
          parentId: record.parentId,
          revisionIds: record.revisionIds,
          rootCid: record.rootCid,
        });
        if (record.parentId && !k.snapshots.has(id.snapshot(record.parentId)))
          next.push(id.snapshot(record.parentId));
      }
      level = [...new Set(next)];
    }
    // Revisions, with their own parent chains (every revision belongs to some release, so this adds nothing new
    // when the rules above hold; it is cheap insurance).
    const objectsToRead = new Set<string>();
    let revisions: string[] = [...k.snapshots.values()]
      .flatMap((s) => s.revisionIds.map((r) => id.revision(r)))
      .filter((e) => !k.revisions.has(e));
    for (const s of k.snapshots.values())
      if (!k.objects.has(id.object(s.rootCid))) objectsToRead.add(id.object(s.rootCid));
    while (revisions.length) {
      const rows = await this.read(revisions);
      reads++;
      const next: string[] = [];
      for (const e of revisions) {
        const rev = json<{ cid: string; parentId: string | null }>(one(rows, e, S.attribute.data));
        if (!rev)
          throw new DemoError(
            "CorruptConfiguration",
            `The configuration record ${e} has no revision data`,
          );
        k.revisions.add(e);
        if (!k.objects.has(id.object(rev.cid))) objectsToRead.add(id.object(rev.cid));
        if (rev.parentId && !k.revisions.has(id.revision(rev.parentId)))
          next.push(id.revision(rev.parentId));
      }
      revisions = [...new Set(next)];
    }
    // Objects and their children, level by level; each object's validUnder names its types. Objects are immutable
    // except that a later release can add a validUnder type to an existing one, so every known object is read again.
    let objects = [...new Set([...k.objects, ...objectsToRead])];
    const typesToRead = new Set<string>();
    while (objects.length) {
      const rows = await this.read(objects);
      reads++;
      const next: string[] = [];
      for (const e of objects) {
        const body = json<{ children?: { cid: string }[] }>(one(rows, e, S.attribute.data));
        if (!body)
          throw new DemoError(
            "CorruptConfiguration",
            `The configuration record ${e} has no object data`,
          );
        k.objects.add(e);
        for (const c of body.children ?? [])
          if (!k.objects.has(id.object(c.cid))) next.push(id.object(c.cid));
        for (const r of rows)
          if (
            r.entity_id === e &&
            r.attribute === S.attribute.validUnder &&
            r.value_string &&
            !k.types.has(id.type(r.value_string))
          )
            typesToRead.add(id.type(r.value_string));
      }
      objects = [...new Set(next)].filter((e) => !objects.includes(e) && !k.objects.has(e));
    }
    if (typesToRead.size) {
      const rows = await this.read([...typesToRead]);
      reads++;
      for (const e of typesToRead) {
        if (!one(rows, e, S.attribute.data))
          throw new DemoError(
            "CorruptConfiguration",
            `The configuration record ${e} has no type data`,
          );
        k.types.add(e);
      }
    }
    const ids: ConfigIds = {
      "triplex.config-object": [...k.objects].sort(),
      "triplex.config-type": [...k.types].sort(),
      "triplex.config-revision": [...k.revisions].sort(),
      "triplex.config-snapshot": [...k.snapshots.keys()].sort(),
      "triplex.config-ref": names.filter((r) => refs[r]).map((r) => id.ref(r)),
    };
    this.client.configIds = ids;
    this.seen = { refs, ids, reads, walked: true };
    return this.seen;
  }

  /** Triplex's stock load(), its five by-type reads bounded to the discovered IDs. */
  load(): Promise<{ store: Store; discovery: Discovery }> {
    return this.exclusive(async () => {
      const discovery = await this.discoverNow();
      const store = await this.run(Effect.flatMap(ConfigStore.ConfigStore, (s) => s.load()));
      return { store, discovery };
    });
  }

  private async write<A>(
    label: string,
    refs: readonly ("live" | "test")[],
    write: WriteOptions,
    observedPosition: number | undefined,
    work: () => Promise<A>,
  ) {
    const commandId = write.commandId ?? `console:${label}:${randomUUID()}`;
    const head = Number((await this.client.basis(this.db)).position.v);
    const expected = write.expectedPosition ?? observedPosition ?? head;
    if (!Number.isSafeInteger(expected) || expected < 0 || expected > head)
      throw new DemoError(
        "InvalidInput",
        "expectedPosition must name a committed position at or before the head",
      );
    const ids = refs.map((ref) => id.ref(ref));
    const read = (recordedPosition: number) =>
      this.client.rows(this.db, { entityIds: ids, basis: { recordedPosition } });
    const rows = await read(expected);
    const idsAt = (facts: readonly TripleRow[], entity: string) =>
      facts
        .filter((r) => r.entity_id === entity)
        .map((r) => r.id)
        .sort();
    if (expected !== head) {
      const current = await read(head);
      if (
        ids.some(
          (entity) =>
            JSON.stringify(idsAt(rows, entity)) !== JSON.stringify(idsAt(current, entity)),
        )
      )
        throw configurationConflict(write);
    }
    const frontier = await this.client.erasureFrontier(this.db);
    // [DX-CON5] Why: an empty ref is a state that the first publisher must hold through commit.
    // Rejected: guarding only an existing ref's triple (two first publishers can observe its absence).
    const preconditions: NonNullable<TransactionMeta["preconditions"]> = frontier.protected
      ? []
      : ids.map((entity) => ({
          _tag: "EntityState",
          entityId: EntityId.make(entity),
          tripleIds: idsAt(rows, entity).map((triple) => TripleId.make(triple)),
        }));
    const context: NonNullable<ReturnType<typeof configWrite.getStore>> = {
      commandId,
      preconditions,
    };
    try {
      const save = () => configWrite.run(context, work);
      const result = frontier.protected
        ? await atProtectedConsoleCut(this.db, this.scope, head, frontier.seq, save)
        : await save();
      if (!context.transaction)
        throw new DemoError("Inconsistent", "No configuration receipt was acknowledged");
      return {
        result,
        receipt: {
          commandId,
          txId: context.transaction.txId,
          position: context.transaction.position,
          recordedAt: new Date(context.transaction.instant).toISOString(),
          actor: "triplex/config-store",
        },
      };
    } catch (error) {
      if (isConflict(error)) throw configurationConflict(write);
      throw error;
    }
  }

  /** Commit a version and move test. */
  commit(
    label: string,
    objects: readonly ConfigNode.ConfigNode[],
    basedOn?: string | null,
    write: WriteOptions = {},
    publish = false,
    observedPosition?: number,
  ) {
    return this.exclusive(async () => {
      for (let attempt = 0; ; attempt++) {
        const d = await this.discoverNow(attempt > 0);
        if (
          basedOn !== undefined &&
          (d.refs.test ?? null) !== (basedOn === null ? null : id.snapshot(basedOn))
        )
          throw configurationConflict(write);
        try {
          const { result, receipt } = await this.write(
            "version",
            publish ? ["test", "live"] : ["test"],
            write,
            observedPosition,
            () =>
              this.run(
                Effect.flatMap(ConfigStore.ConfigStore, (s) =>
                  s.commit({ label, objects, ref: "test" }),
                ),
              ),
          );
          return { ...result, receipt };
        } catch (error) {
          if (attempt === 0 && tagOf(error) === "CorruptConfigStoreError") continue;
          throw error;
        }
      }
    });
  }

  /** Publish live and return the transaction captured on acknowledgement. */
  moveLive(snapshotId: string, write: WriteOptions = {}, observedPosition?: number) {
    return this.exclusive(async () => {
      await this.discoverNow();
      const { result: snapshot, receipt } = await this.write(
        "publish",
        ["live"],
        write,
        observedPosition,
        () =>
          this.run(
            Effect.flatMap(ConfigStore.ConfigStore, (s) => s.setRef("live", snapshotId as never)),
          ),
      );
      return { snapshot, receipt };
    });
  }
}

// ---- reading a release as types -------------------------------------------------------------------------------------

export function snapshotFor(store: Store, ref: "live" | "test"): Snapshot | undefined {
  return InMemoryConfigStore.resolveRef(store, ref);
}

export function valueTypeOf(t: {
  _tag: string;
  prim?: string;
  values?: string[];
  kind?: string;
  item?: unknown;
}): { valueType: string; enumValues?: string[]; refTarget?: string; many?: boolean } {
  if (t._tag === "List") return { ...valueTypeOf(t.item as never), many: true };
  if (t._tag === "Prim") return { valueType: t.prim! };
  if (t._tag === "Enum") return { valueType: "enumOf", enumValues: t.values! };
  if (t._tag === "Ref") return { valueType: "ref", refTarget: t.kind! };
  return { valueType: t._tag };
}

export async function compile(snapshot: Snapshot) {
  return Effect.runPromise(Descriptors.compile(snapshot));
}

export function constraintStatus(
  rule: { _tag: string; targetEntityType?: string },
  consoleTypes: ReadonlySet<string>,
) {
  if (rule._tag === "Unique")
    return "Not enforced on this engine (needs an index by type, attribute and value, gap G4)";
  if (rule._tag === "ReferenceTarget")
    return rule.targetEntityType === "Subject" || !consoleTypes.has(rule.targetEntityType ?? "")
      ? "Not checked: loader-built subjects carry no entity type"
      : "Checked before each write: the target must hold current facts of that type";
  return "Checked before each write";
}

export const configTypeNames = configEntityTypes;
