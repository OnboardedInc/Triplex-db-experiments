// [DX-DEMO1, DX-CON1] The local functions behind every tool of the catalogue (tools.ts), which the MCP server and the
// console's server both run. Each one talks to the remote gateways
// through the SSH forwards that demo/connect.sh opened, and returns its answer with the time the gateway itself took,
// the round trip from this machine, and the database position it read or wrote at.
// Why: one implementation for the assistant, the console and the scripted proofs, so all of them show the same numbers.
// Rejected: a second HTTP API (the gateways are the API) and the playground service (bound to its own fixture and stack).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  EntityId,
  TripleId,
  Triples,
  TransactionConflictError,
  WriteError,
  integer,
  type TransactOp,
  type TransactionMeta,
  type TransactionRecord,
  type Triple,
  type TripleValue,
} from "@triplex-build/triplex";
import {
  Capabilities,
  DatabaseScope,
  QueryExecutor,
  Runtime,
  StorageAdapter,
  decodeValueColumns,
  decodeReadValueColumns,
  invalidValue,
  ValueDomains,
} from "@triplex-build/triplex/runtime";
import {
  DatomicClient,
  makeDatomicQueryExecutor,
  makeDatomicStorageAdapter,
  acceptLoaderPositionRows,
  listIdsPage,
  requireDatomicSourcePosition,
  withDatomicErasureSequence,
  ReadAtLeast,
  traceScheduler,
  type DatomicRequestSample,
  type DatomicIdListRequest,
} from "@triplex-build/triplex-datomic";
import { Effect, Layer, ManagedRuntime, Scheduler } from "effect";
import { subjectAttribute } from "../../shared/console-attributes.ts";
import {
  directoryAttribute,
  directoryId,
  directoryEntryId,
  directoryEntry,
  discoveryAccount,
  registerPlaygroundAccount,
  reservedPlaygroundAccount,
  validPlaygroundAccount,
} from "./playground-accounts.ts";
import { historyDefault } from "./history-default.ts";
import { DemoError } from "./errors.ts";
import { GuardedClient } from "./guard.ts";

export const stateFile = () =>
  process.env["TRIPLEX_DEMO_STATE"] ?? join(homedir(), ".triplex-demo", "connection.json");

export type Connection = {
  version: "triplex-demo-connection/2";
  kind: "1b" | "toy";
  playground?: {
    validAt: number;
    earlyAt?: number;
    policyRun?: {
      ref: string;
      versionId: string;
      label: string;
      account: string;
      position: number;
      written: number;
      total: number;
      state: string;
    };
    actionUrl?: string;
    removalExample?: { account: string; subject: number; subjectId: string; position?: number };
  };
  unavailableTools?: Record<string, string>;
  subjectAttributeNamespace?: string;
  database: string;
  scope: string;
  writeUrl: string;
  readUrl: string;
  workingCopy: boolean;
  recordsAtBringUp: number;
  headAtBringUp: number;
  physicalTAtBringUp: number;
  sealed: { head: number; physicalT: number; records: number };
  roster: {
    account: string;
    namespace: string;
    firstSubject: number;
    subjects: number;
    recordsPerSubject?: number;
  }[];
  clocks: Record<string, unknown> | null;
  /** Latest record time a fresh peer read at bring-up (the database's own record clock). */
  lastRecordedAtBringUp?: number | null;
  /** The database was aged by AGE1's loader, which wrote journal position rows in the test fixture's form. */
  loaderPositionRows?: boolean;
  /** The server's launch settings (demo/server/profile.mjs --summary) and when its working copy was made. */
  memory?: Record<string, unknown> | null;
  workingCopyMadeAt?: string | null;
  readyAt?: string | null;
  connectedAt: string;
};

export function loadConnection(file = stateFile()): Connection {
  const c = JSON.parse(readFileSync(file, "utf8")) as Connection;
  if (c.version !== "triplex-demo-connection/2" || !/^s2-[A-Za-z0-9_-]+$/.test(c.database))
    throw new Error(`Not a demo connection file: ${file}. Run demo/connect.sh first.`);
  if ("s2-" + Buffer.from(c.scope).toString("base64url") !== c.database)
    throw new Error("Connection file scope and database differ");
  // [DX-SUBJ1] Why: saved v2 files predate the namespace and already identify playground databases.
  // Rejected: requiring a reconnect (a Console-only restart reuses the saved connection).
  c.subjectAttributeNamespace ??= c.playground ? "subject" : "person";
  return c;
}

export { DemoError };

export type Timing = {
  /** Sum of the gateways' own handling time for every request this answer needed (x-tx2-gateway-micros). */
  serverMs: number | null;
  /** Wall time on this machine, including the SSH tunnel both ways. */
  roundTripMs: number;
  requests: number;
  calls: { route: string; status: number; serverMs: number | null; roundTripMs: number }[];
};
export type Answer<T> = T & { position: number; timing: Timing };

const samples = new AsyncLocalStorage<DatomicRequestSample[]>();
/**
 * [DX-CON1] Who is calling: "assistant" for the MCP server, "console" for the web app, "proof" for scripted checks.
 * Why: every change is one attributed transaction, and the actor must say which surface made it, without threading a
 * parameter through every function. Rejected: one fixed actor ("demo"), which the Journal could not tell apart.
 */
export type Actor = "assistant" | "console" | "proof" | "demo";
export const caller = new AsyncLocalStorage<{ actor: Actor }>();
export const currentActor = (): Actor => caller.getStore()?.actor ?? "demo";
const observe = (sample: DatomicRequestSample) => samples.getStore()?.push(sample);
const round = (n: number) => Math.round(n * 100) / 100;
const SEED_VALID_FROM = 1_700_000_000_000;

type Store = ManagedRuntime.ManagedRuntime<Triples, never>;
const protectedCut = new AsyncLocalStorage<{ scope: string; head: number }>();

export function atProtectedConsoleCut<A>(
  database: string,
  scope: string,
  head: number,
  sequence: number,
  work: () => A,
): A {
  return withDatomicErasureSequence(
    sequence,
    () => protectedCut.run({ scope, head }, work),
    false,
    database,
  );
}

export function consoleStorage(
  client: DatomicClient,
  scope: string,
  options: Parameters<typeof makeDatomicStorageAdapter>[2],
) {
  const adapter = makeDatomicStorageAdapter(client, scope, options);
  return Layer.succeed(StorageAdapter, {
    ...adapter,
    withTransaction: (effect, options) => {
      const cut = protectedCut.getStore();
      if (cut?.scope !== scope) return adapter.withTransaction(effect, options);
      // [DX-CON5] Why: seal the checked source before staging with the SDK's ID prefetch.
      // Rejected: EntityState inside a sealed save (the peer refuses staged row previews).
      const guard = requireDatomicSourcePosition(scope, cut.head).pipe(
        Effect.mapError(
          ({ message }) =>
            new WriteError({ message, cause: new TransactionConflictError({ message }) }),
        ),
      );
      return adapter.withTransaction(Effect.andThen(guard, effect), {
        ...options,
        replaySafe: false,
      });
    },
  });
}

function store(
  client: DatomicClient,
  scope: DatabaseScope,
  layout: "lean" | "legacy",
  readAtLeast?: ReadAtLeast,
): Store {
  const definition = Runtime.define({
    name: "datomic",
    storage: consoleStorage(client, scope, {
      layout,
      serverRecordTime: true,
      ...(readAtLeast ? { readAtLeast } : {}),
    }),
    queries: Layer.succeed(
      QueryExecutor,
      makeDatomicQueryExecutor(client, scope, readAtLeast ? { readAtLeast } : {}),
    ),
  });
  return ManagedRuntime.make(definition.layer({ scope, capabilities: Capabilities.none })) as Store;
}

const compatibilityNote =
  "The bulk loader that built this database wrote one field of each save's journal (the position row) in a non-standard form; the demo reads it with a named compatibility rule (acceptLoaderPositionRows), off in the product's default reader.";
const pad8 = (n: number) => String(n).padStart(8, "0");
const maxSubjectNumber = 99_999_999;
const subjectPrefix = { prefix: "pl:", shape: "pl:{8 digits}" } as const;
type AccountDirectory = {
  account: string;
  namespace: string;
  firstSubject: number;
  name?: string;
};
type DirectoryCut = { accounts: readonly AccountDirectory[]; position: number; t: string };
type RosterCut = {
  accounts: readonly (AccountDirectory & { subjects: number; lastSubject?: number | null })[];
  position: number;
};

export const accountOfId = (entity: string) =>
  /^acct\/([A-Za-z0-9_-]{1,64})\//.exec(entity)?.[1] ?? null;
export const parseSubjectRoot = (entity: string) => {
  const account = accountOfId(entity);
  const number = /^acct\/[^/]+\/pl:(\d{8})$/.exec(entity)?.[1];
  return account && number ? { account, subject: Number(number) } : undefined;
};

export async function playgroundIdPage(
  reader: DatomicClient,
  db: string,
  position: number,
  request: DatomicIdListRequest,
) {
  const page = await listIdsPage(reader, db, {
    ...request,
    ...(request.cursor ? {} : { basis: { recordedPosition: position } }),
    basisWaitMs: 2000,
    bounds: { entries: 100_000, ms: 1000 },
  });
  if (page.database !== db || page.position !== position)
    throw new DemoError("Inconsistent", "The playground ID list answered at another cut");
  return page;
}

// [DX-CON5] Why: one Console-owned ID range discovers new directories through the account-local ID
// route. Starting IDs support existing snapshots. Rejected: a database scan or a Triplex system write.
export async function playgroundDirectories(
  reader: DatomicClient,
  db: string,
  position: number,
  validAt: number,
  startingAccounts: readonly string[],
): Promise<AccountDirectory[]> {
  const seed = startingAccounts.filter((a) => !reservedPlaygroundAccount(a));
  const accounts = new Set(seed);
  let cursor: string | undefined;
  do {
    const page = await playgroundIdPage(reader, db, position, {
      account: discoveryAccount,
      prefix: directoryEntry,
      limit: 1000,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const entry of page.ids ?? []) {
      const account = entry.slice(directoryEntryId("").length);
      if (
        entry.startsWith(directoryEntryId("")) &&
        validPlaygroundAccount(account) &&
        !reservedPlaygroundAccount(account)
      )
        accounts.add(account);
    }
    cursor = page.next ?? undefined;
  } while (cursor !== undefined);
  const ordered = [...seed, ...[...accounts].filter((a) => !seed.includes(a)).sort()];
  const result: AccountDirectory[] = [];
  for (let offset = 0; offset < ordered.length; offset += 100) {
    const batch = ordered.slice(offset, offset + 100);
    const rows = await reader.rows(db, {
      entityIds: batch.map(directoryId),
      pattern: { attribute: directoryAttribute },
      basis: { recordedPosition: position, validAt },
      basisWaitMs: 2000,
    });
    for (const account of batch) {
      const name = rows.find(
        (row) =>
          row.entity_id === directoryId(account) &&
          row.attribute === directoryAttribute &&
          row.value_type === "string",
      )?.value_string;
      if (name !== undefined && name !== null)
        result.push({ account, namespace: `acct/${account}/`, firstSubject: 1, name });
    }
  }
  return result;
}

export async function playgroundSubjectCount(
  reader: DatomicClient,
  db: string,
  position: number,
  account: string,
) {
  let cursor: string | undefined;
  for (;;) {
    const page = await playgroundIdPage(reader, db, position, {
      ...subjectPrefix,
      account,
      result: "count",
      ...(cursor === undefined ? {} : { cursor }),
    });
    if (page.next === null) {
      if (page.countExact !== true || page.count === undefined)
        throw new DemoError("Inconsistent", "The playground did not return an exact subject count");
      return page.count;
    }
    cursor = page.next;
  }
}

export type EntityKind = "root" | "profile" | "task";
export const entityKinds: readonly EntityKind[] = ["root", "profile", "task"];
const protectedAttribute = /^:(_|tenant\/|triplex|f\/|db\/|console\/)/;
// [DX-SUBJ1] Why: account and member identify a subject, while fields such as note are editable.
// Rejected: reserving the entire subject namespace (it also prevents ordinary playground edits).
export function isReservedAttribute(attribute: string) {
  return (
    attribute === ":subject/account" ||
    attribute === ":subject/member" ||
    protectedAttribute.test(attribute)
  );
}
const attributePattern = /^:[a-z][a-z0-9-]*\/[a-z0-9-]+$/;

export function plainValue(v: { type: string; value: unknown }) {
  return typeof v.value === "bigint" ? String(v.value) : v.value;
}
const iso = (ms: number | null | undefined) =>
  ms === null || ms === undefined || !Number.isFinite(ms) ? null : new Date(ms).toISOString();

export type ReadCut = { validAt: number; recordedPosition?: number; recordedAt?: number };

export function parseInstant(input: string | number, name: string): number {
  const ms =
    typeof input === "number" ? input : /^\d+$/.test(input) ? Number(input) : Date.parse(input);
  if (!Number.isFinite(ms) || ms < 0)
    throw new DemoError("InvalidInput", `${name} must be an ISO date or epoch milliseconds`);
  return ms;
}

export function parseValidInstant(input: string | number, name: string) {
  const numeric = typeof input === "number" || /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(input);
  if (!numeric && typeof input === "string") {
    const parts =
      /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?:[:](\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2}))?$/.exec(
        input,
      );
    if (!parts || /[1-9]/.test(parts[7]?.slice(3) ?? ""))
      throw new DemoError(
        "InvalidInput",
        `${name} needs an ISO date or zoned date-time. Use numeric milliseconds for sub-millisecond precision.`,
      );
    const calendar = new Date(0);
    calendar.setUTCFullYear(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
    if (
      calendar.getUTCMonth() !== Number(parts[2]) - 1 ||
      calendar.getUTCDate() !== Number(parts[3]) ||
      Number(parts[4] ?? 0) > 23 ||
      Number(parts[5] ?? 0) > 59 ||
      Number(parts[6] ?? 0) > 59
    )
      throw new DemoError("InvalidInput", `${name} is outside the calendar range`);
  }
  const at = numeric ? Number(input) : Date.parse(String(input));
  if (!Number.isFinite(at) || Math.abs(at) > 8.64e15)
    throw new DemoError(
      "InvalidInput",
      `${name} must be an ISO date or epoch milliseconds in date range`,
    );
  return at;
}

export function displayText(value: string, field: string) {
  const text = value.trim();
  if (
    !text.length ||
    text.length > 500 ||
    invalidValue({ type: "string", value: text }, ValueDomains.datomic)
  )
    throw new DemoError("InvalidValue", `${field} must be text of 1 to 500 characters`);
  return text;
}

export type WriteOptions = {
  expectedPosition?: number | undefined;
  commandId?: string | undefined;
};

export const isConflict = (error: unknown) =>
  [
    (error as { _tag?: string })?._tag,
    (error as { cause?: { _tag?: string } })?.cause?._tag,
  ].includes("TransactionConflictError") ||
  (error as { reason?: string })?.reason === "serialization-conflict";
export const staleSave = () =>
  new DemoError(
    "StaleSave",
    "The record changed after expectedPosition. Read it again before saving.",
  );

export function receiptOf(
  result: { txId: unknown; position: number; instant: number },
  commandId: string,
  configSnapshot?: string,
) {
  return {
    commandId,
    txId: result.txId,
    position: result.position,
    recordedAt: iso(result.instant),
    actor: currentActor(),
    ...(configSnapshot ? { configSnapshot } : {}),
  };
}

// [DX-CON5] Why: read-back observes a committed cut and can fail separately.
// Rejected: surfacing a failed post-commit read as if the write had been refused.
export async function verifyReadback<T extends { readbackMatches: boolean }>(
  work: () => Promise<T>,
) {
  try {
    const result = await work();
    return {
      ...result,
      verification: { status: result.readbackMatches ? "verified" : "mismatch" },
    };
  } catch {
    return { readbackMatches: false, verification: { status: "unavailable" } };
  }
}

export class Demo {
  readonly connection: Connection;
  readonly writer: GuardedClient;
  readonly reader: GuardedClient;
  readonly db: string;
  readonly scope: DatabaseScope;
  private readonly writeStore: Store;
  private readonly readStore: Store;
  private readonly directoryRequest = new AsyncLocalStorage<{
    snapshot?: Promise<DirectoryCut>;
    roster?: Promise<RosterCut>;
  }>();
  /**
   * [DX-INT3] Read after this process's own writes: the position of the latest commit the write gateway acknowledged to
   * this process (any save, creation or release), which every unpinned read on the read gateway asks for at least
   * (RD4's `ReadAtLeast`; the gateway waits on its own peer up to 2 s, or refuses with AtLeastTimeout).
   * Why: on the toy a plain read sent straight after a save was answered before it 9 times in 150, so "create, then
   * show it" and "change, then read back" could show the old state. Rejected: a sync with the transactor on each read.
   */
  readonly readFloor = new ReadAtLeast(0, { waitMs: 2000 });

  constructor(connection = loadConnection()) {
    this.connection = connection;
    this.db = connection.database;
    // An explicit, named reader option, on only for a database built by the AGE1 bulk loader (see loaderPositionRows.ts).
    acceptLoaderPositionRows(connection.loaderPositionRows === true);
    const [tag, env, tenant, database, generation] = JSON.parse(connection.scope) as [
      string,
      string,
      string,
      string,
      number,
    ];
    if (tag !== "triplex-scope-v1") throw new Error("Unknown scope format");
    this.scope = DatabaseScope.make({ env, tenant, database, generation });
    // [DX-CON1] Both clients go through the guard: no read without an entity ID is ever sent.
    this.writer = new GuardedClient(connection.writeUrl, 60_000);
    this.reader = new GuardedClient(connection.readUrl, 60_000);
    this.writer.onRequest = this.reader.onRequest = observe;
    this.writer.onAcknowledged = (db, position) => {
      if (db === this.db) this.readFloor.raise(position);
    };
    this.writeStore = store(this.writer, this.scope, this.layout);
    this.readStore = store(this.reader, this.scope, this.layout, this.readFloor);
  }

  get layout() {
    return "lean" as const;
  }
  validNow() {
    return this.connection.playground?.validAt ?? Date.now();
  }

  close() {
    void this.writeStore.dispose();
    void this.readStore.dispose();
    this.writer.close();
    this.reader.close();
  }

  private run<A, E>(on: Store, effect: Effect.Effect<A, E, Triples>) {
    return on.runPromise(effect, { scheduler: traceScheduler(new Scheduler.MixedScheduler()) });
  }

  /** A plain transaction through the write gateway (used by the toy loader only). */
  transact(ops: TransactOp[], meta: TransactionMeta) {
    return this.run(
      this.writeStore,
      Effect.flatMap(Triples, (s) => s.transact(ops, meta)),
    );
  }

  async guardedTransact(
    ops: TransactOp[],
    meta: TransactionMeta,
    head: number,
    frontier?: Awaited<ReturnType<DatomicClient["erasureFrontier"]>>,
  ) {
    const removal = frontier ?? (await this.writer.erasureFrontier(this.db));
    if (!removal.protected) return this.transact(ops, meta);
    // The entity checks have already been evaluated at the pinned head. Sealed scopes use the
    // SDK's whole-scope source guard to hold that head through commit and retain the live-ID tests.
    return atProtectedConsoleCut(this.db, this.scope, head, removal.seq, () =>
      this.transact(ops, {
        ...meta,
        preconditions: [
          ...(meta.preconditions ?? []).filter((check) => check._tag === "TripleLive"),
          ...ops.flatMap((op) =>
            op.op === "retract" ? [{ _tag: "TripleLive" as const, id: op.id }] : [],
          ),
        ],
      }),
    );
  }

  /** [DX-CON1] Any Triples operation through the read gateway (journal pages, entity transactions). */
  read<A, E>(effect: Effect.Effect<A, E, Triples>) {
    return this.run(this.readStore, effect);
  }

  /** Run one tool's work and attach its timing. */
  async measure<T extends object>(
    work: () => Promise<T & { position: number }>,
  ): Promise<Answer<T>> {
    const list: DatomicRequestSample[] = [];
    const start = performance.now();
    const value = await samples.run(list, work);
    const roundTripMs = performance.now() - start;
    const server = list.map((s) =>
      Number.isFinite(s.gatewayMicros) ? s.gatewayMicros / 1000 : null,
    );
    const known = server.filter((x): x is number => x !== null);
    return {
      ...value,
      timing: {
        serverMs: known.length ? round(known.reduce((a, b) => a + b, 0)) : null,
        roundTripMs: round(roundTripMs),
        requests: list.length,
        calls: list.map((s, i) => ({
          route: s.path.replace(this.db, "{db}").replace(/\?.*$/, ""),
          status: s.status,
          serverMs: server[i] === null ? null : round(server[i]!),
          roundTripMs: round(s.finished - s.started),
        })),
      },
    };
  }

  // ---- identity helpers ----------------------------------------------------------------------------------------

  withDirectory<T>(work: () => Promise<T>) {
    return this.connection.playground ? this.directoryRequest.run({}, work) : work();
  }

  private directories() {
    const load = async () => {
      // [DX-CON5] Why: the Console and its MCP server can be separate processes.
      // Rejected: a per-process receipt floor as the sole source of freshness for the roster.
      const cut = await this.writer.basis(this.db, this.readFloor.request());
      const position = Number(cut.position.v);
      const accounts = await playgroundDirectories(
        this.reader,
        this.db,
        position,
        this.validNow(),
        this.connection.roster.map((r) => r.account),
      );
      return { accounts, position, t: String(cut.t.v) };
    };
    const request = this.directoryRequest.getStore();
    return request ? (request.snapshot ??= load()) : load();
  }

  async roster(): Promise<RosterCut> {
    if (!this.connection.playground)
      return {
        accounts: this.connection.roster,
        position: (await this.head()).position,
      };
    const load = async () => {
      const { accounts, position } = await this.directories();
      // The peer grants only a bounded number of ID scans. Keep one active per request.
      const roster = [];
      for (const account of accounts) {
        const subjects = await playgroundSubjectCount(
          this.reader,
          this.db,
          position,
          account.account,
        );
        const endpoints = [];
        if (subjects)
          for (const order of ["asc", "desc"] as const) {
            let cursor: string | undefined;
            do {
              const page = await playgroundIdPage(this.reader, this.db, position, {
                ...subjectPrefix,
                account: account.account,
                limit: 1,
                order,
                ...(cursor === undefined ? {} : { cursor }),
              });
              const found = page.ids?.[0] && parseSubjectRoot(page.ids[0]);
              if (found) {
                endpoints.push(found.subject);
                break;
              }
              cursor = page.next ?? undefined;
            } while (cursor !== undefined);
          }
        if (subjects && endpoints.length !== 2)
          throw new DemoError(
            "Inconsistent",
            "The subject count and range disagree at the requested cut",
          );
        const recordsPerSubject = this.connection.roster.find(
          (r) => r.account === account.account,
        )?.recordsPerSubject;
        roster.push({
          ...account,
          subjects,
          firstSubject: endpoints[0] ?? 1,
          lastSubject: endpoints[1] ?? null,
          ...(recordsPerSubject === undefined ? {} : { recordsPerSubject }),
        });
      }
      return { accounts: roster, position };
    };
    const request = this.directoryRequest.getStore();
    return request ? (request.roster ??= load()) : load();
  }

  async accountDirectory() {
    return this.connection.playground
      ? (await this.directories()).accounts
      : this.connection.roster;
  }

  async account(input: string | number) {
    const roster = await this.accountDirectory();
    if (typeof input === "string" && reservedPlaygroundAccount(input))
      throw new DemoError("Reserved", "This account ID is reserved");
    // [DX-CON5] Why: retiring a seed directory must leave its ordinal vacant.
    // Rejected: indexing the filtered live roster, which can move an existing selector.
    const ordinal = typeof input === "number" || /^\d+$/.test(input);
    const seed = ordinal ? this.connection.roster[Number(input) - 1]?.account : undefined;
    const found =
      (this.connection.playground && typeof input === "string"
        ? roster.find((r) => r.account === input)
        : undefined) ?? roster.find((r) => r.account === (ordinal ? seed : input));
    if (!found)
      throw new DemoError(
        "UnknownAccount",
        `Choose one of ${roster.map((r) => r.account).join(", ")} (${this.connection.playground ? "numeric ordinals select seeded accounts only" : `or 1 to ${roster.length}`})`,
      );
    return found;
  }

  async subjectIds(accountInput: string | number, subjectNumber: number) {
    const account = await this.account(accountInput);
    const seeded = this.connection.roster.find((r) => r.account === account.account);
    if (
      !Number.isSafeInteger(subjectNumber) ||
      subjectNumber < (this.connection.playground ? 1 : account.firstSubject) ||
      subjectNumber > maxSubjectNumber ||
      (!this.connection.playground &&
        (!seeded || subjectNumber >= seeded.firstSubject + seeded.subjects))
    )
      throw new DemoError(
        "UnknownSubject",
        `${account.account} does not have subject ${subjectNumber}`,
      );
    if (
      this.connection.playground &&
      (!seeded || subjectNumber >= seeded.firstSubject + seeded.subjects)
    ) {
      const { position } = await this.directories();
      const id = account.namespace + "pl:" + pad8(subjectNumber);
      const rows = await this.reader.rows(this.db, {
        entityIds: [id],
        basis: { recordedPosition: position },
        basisWaitMs: 2000,
      });
      if (!rows.length)
        throw new DemoError(
          "UnknownSubject",
          `${account.account} does not have subject ${subjectNumber}`,
        );
    }
    return this.subjectRecords(account, subjectNumber);
  }

  async nextSubjectNumber(account: string, counter: number | undefined) {
    const seeded = this.connection.roster.find((r) => r.account === account);
    const first = counter ?? (seeded ? seeded.firstSubject + seeded.subjects : 1);
    const { position } = await this.head();
    for (let number = first; number <= maxSubjectNumber; number++) {
      const id = `acct/${account}/pl:${pad8(number)}`;
      const page = await playgroundIdPage(this.reader, this.db, position, {
        ...subjectPrefix,
        account,
        prefix: "pl:" + pad8(number),
        limit: 1,
      });
      if (page.stopped === "end" && !page.ids?.length) return number;
      if (!page.ids?.includes(id))
        throw new DemoError("Inconsistent", "The subject ID check did not complete");
    }
    throw new DemoError("InvalidInput", "The account has no free subject numbers left");
  }

  private subjectRecords(account: AccountDirectory, subjectNumber: number) {
    const ns = account.namespace;
    // [DX-BLD1] Why: match the generated fixture's keys at the same gateways.
    // Rejected: copying fixtures into the separate lab toy or rewriting their IDs.
    if (this.connection.playground) {
      const root = `${ns}pl:${pad8(subjectNumber)}`;
      const seeded = this.connection.roster.find((r) => r.account === account.account);
      const hasOwnedTask =
        seeded &&
        subjectNumber < seeded.firstSubject + seeded.subjects &&
        !account.account.startsWith("wide-");
      return {
        account: account.account,
        subjectNumber,
        root,
        profile: root,
        task: hasOwnedTask ? root + "/placement:1/task:1" : root,
      };
    }
    return {
      account: account.account,
      subjectNumber,
      root: `${ns}pl:${pad8(subjectNumber)}`,
      profile: `${ns}wk:${pad8(subjectNumber)}`,
      task: `${ns}i9:${pad8(subjectNumber)}`,
    };
  }

  async entity(accountInput: string | number, subjectNumber: number, kind: EntityKind = "task") {
    const p = await this.subjectIds(accountInput, subjectNumber);
    return {
      ...p,
      kind,
      entity: kind === "root" ? p.root : kind === "profile" ? p.profile : p.task,
    };
  }

  /** The read gateway's head, at or after every commit this process has had acknowledged (readFloor). */
  async head() {
    const basis = await this.reader.basis(this.db, this.readFloor.request());
    return { position: Number(basis.position.v), t: String(basis.t.v) };
  }

  requireWorkingCopy() {
    if (!this.connection.workingCopy)
      throw new DemoError(
        "NotAWorkingCopy",
        "This connection is not marked as a demo working copy; changes are refused",
      );
  }

  requirePlayground() {
    this.requireWorkingCopy();
    if (!this.connection.playground)
      throw new DemoError("Unavailable", "This tool is available in the playground");
  }

  createAccount(account: string, displayName: string, write: WriteOptions = {}) {
    this.requirePlayground();
    return this.measure(async () => {
      if (reservedPlaygroundAccount(account))
        throw new DemoError("Reserved", "Choose a different account ID");
      if (!validPlaygroundAccount(account))
        throw new DemoError(
          "InvalidInput",
          "Use 1 to 64 lowercase letters, digits or hyphens, including a letter",
        );
      const name = displayText(displayName, "Name");
      const entity = directoryId(account);
      const entry = directoryEntryId(account);
      const { position, head } = await this.writeCut(write.expectedPosition);
      const existing = await this.writer.rows(this.db, {
        entityIds: [entity, entry],
        history: true,
      });
      if (existing.length) {
        if (
          write.expectedPosition !== undefined &&
          existing.every((r) => r.recorded_position > position)
        )
          throw staleSave();
        throw new DemoError("AlreadyExists", `Account ${account} already exists`);
      }
      let cursor: string | undefined;
      do {
        const page = await playgroundIdPage(this.reader, this.db, head, {
          account,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        });
        if (page.ids?.length)
          throw new DemoError("AlreadyExists", "This account ID already has records");
        cursor = page.next ?? undefined;
      } while (cursor !== undefined);
      const at = this.validNow();
      const commandId = write.commandId ?? `demo:account:${randomUUID()}`;
      let result;
      try {
        result = await registerPlaygroundAccount(
          (ops, meta) => this.guardedTransact(ops, meta, head),
          account,
          name,
          at,
          { commandId, actor: currentActor() },
        );
      } catch (error) {
        if (isConflict(error)) {
          if (write.expectedPosition !== undefined) throw staleSave();
          throw new DemoError("AlreadyExists", `Account ${account} already exists`);
        }
        throw error;
      }
      const receipt = receiptOf(result, commandId);
      return {
        account,
        name,
        entity,
        receipt,
        position: receipt.position,
        ...(await verifyReadback(async () => {
          const { readback, types } = await this.readBack(
            entity,
            [directoryAttribute],
            receipt.position,
            at,
          );
          return {
            readback,
            readbackMatches:
              isDeepStrictEqual(types[directoryAttribute], ["string"]) &&
              isDeepStrictEqual(readback[directoryAttribute], [name]),
          };
        })),
      };
    });
  }

  private async world(root: string, basis: ReadCut) {
    const world = await this.reader.readDemandWorld(this.scope, root, basis);
    if (!world)
      throw new DemoError("ReadDeclined", "The read gateway declined this subject read; try again");
    return world;
  }

  private static facts(triples: readonly Triple[], ns: string) {
    return triples
      .map((t) => ({
        entity: t.entityId.startsWith(ns) ? t.entityId.slice(ns.length) : t.entityId,
        attribute: t.attribute,
        value: plainValue(t.value as { type: string; value: unknown }),
        type: t.value.type,
        validFrom: iso(t.validFrom),
        validTo: t.validTo._tag === "Some" ? iso(t.validTo.value) : null,
        recordedAt: iso(t.recordedAt),
        id: t.id,
      }))
      .sort((a, b) => a.entity.localeCompare(b.entity) || a.attribute.localeCompare(b.attribute));
  }

  // ---- looking ---------------------------------------------------------------------------------------------------

  summary() {
    return this.measure(async () => {
      const c = this.connection;
      const { position, t } = c.playground ? await this.directories() : await this.head();
      const roster = c.playground ? (await this.roster()).accounts : c.roster;
      const subjects = roster.reduce((n, r) => n + r.subjects, 0);
      return {
        kind: c.playground
          ? "the local playground database"
          : c.kind === "1b"
            ? "the sealed 1 billion record database (working copy)"
            : "the toy database (working copy)",
        database: c.database,
        accounts: roster.length,
        subjects,
        subjectsAre: c.playground
          ? "Example worker records grouped by account"
          : "worker records: in this test data each subject is one worker with a profile, placements, tasks, subtasks and files",
        recordsAtBringUp: c.recordsAtBringUp,
        recordsAtSeal: c.sealed.records,
        sealedHead: c.sealed.head,
        headAtBringUp: c.headAtBringUp,
        head: position,
        nativeT: t,
        transactionsSinceSeal: position - c.sealed.head,
        recordTimeRange: {
          first: iso(Number(c.clocks?.["seedRecordedAt"] ?? NaN)),
          lastAtBringUp: iso(
            c.lastRecordedAtBringUp ?? Number(c.clocks?.["lastRecordedAt"] ?? NaN),
          ),
          note: c.playground
            ? "Record time is when each save was recorded."
            : "Record time is the store's own clock. The aging loader ran it about a year ahead of wall time; dates for the 'believed then' view must fall inside this range. New saves are recorded after the last one.",
        },
        compatibility: c.loaderPositionRows ? compatibilityNote : null,
        workingCopy: c.workingCopy,
        ...(c.playground?.removalExample ? { removalExample: c.playground.removalExample } : {}),
        workingCopyMadeAt: c.workingCopyMadeAt ?? null,
        serverReadyAt: c.readyAt ?? null,
        memory: c.memory ?? null,
        note: c.playground
          ? "The fact count is from when the playground loaded."
          : "Records are Datomic datoms counted by a fresh peer at bring-up (db-stats). Each save after that adds a few dozen.",
        position,
      };
    });
  }

  /**
   * The accounts and their subject counts come from the sealed handoff's roster, which bring-up checked against the live
   * database (head, record count and the AGE1 scorecard's membership rows). That costs one basis call. The optional live
   * check reads each account's directory entity as well (at 1 billion about 220 ms cold: ten entities in ten cold segments).
   */
  listAccounts(checkDirectories = false) {
    return this.measure(async () => {
      if (this.connection.playground) {
        const { accounts, position } = await this.roster();
        return {
          source: "live account directory records and subject IDs",
          accounts: accounts.map((r) => ({
            ...r,
            subjectNumbers: r.subjects ? `${r.firstSubject} to ${r.lastSubject}` : "",
            ...(checkDirectories ? { directoryFound: true } : {}),
          })),
          position,
        };
      }
      const directory = (r: Connection["roster"][number]) => r.namespace + "directory";
      const directories = this.connection.roster.map(directory);
      const { position } = await this.head();
      const rows = checkDirectories
        ? await this.reader.rows(this.db, {
            entityIds: directories,
            basis: { recordedPosition: position, validAt: this.validNow() },
          })
        : undefined;
      return {
        source: this.connection.playground
          ? checkDirectories
            ? "Playground accounts, with directories checked at this position"
            : "Accounts loaded in the playground"
          : checkDirectories
            ? "the sealed roster, with each account's directory entity read live at this position"
            : "the sealed roster checked at bring-up (pass checkDirectories to read each account's directory entity live)",
        accounts: this.connection.roster.map((r) => ({
          account: r.account,
          namespace: r.namespace,
          subjects: r.subjects,
          ...(r.recordsPerSubject === undefined ? {} : { recordsPerSubject: r.recordsPerSubject }),
          subjectNumbers: `${r.firstSubject} to ${r.firstSubject + r.subjects - 1}`,
          ...(rows
            ? {
                directoryFound: rows.some(
                  (x) =>
                    x.entity_id === directory(r) &&
                    (this.connection.playground
                      ? x.attribute === ":account/name"
                      : x.value_string === r.account),
                ),
              }
            : {}),
        })),
        position,
      };
    });
  }

  /** Subjects by number: the subject ids are derived from the account and the subject number, then read live. */
  findSubjects(accountInput: string | number, from: number, count: number) {
    return this.measure(async () => {
      const account = await this.account(accountInput);
      const chosen = [];
      const position = this.connection.playground
        ? (await this.directories()).position
        : (await this.head()).position;
      if (this.connection.playground) {
        const start = Math.max(1, from);
        const after = account.namespace + "pl:" + pad8(start - 1);
        let cursor: string | undefined;
        do {
          const page = await playgroundIdPage(this.reader, this.db, position, {
            ...subjectPrefix,
            account: account.account,
            limit: count,
            ...(cursor === undefined ? { after } : { cursor }),
          });
          for (const id of page.ids ?? []) {
            const parsed = parseSubjectRoot(id);
            if (parsed && parsed.subject < start + count)
              chosen.push(this.subjectRecords(account, parsed.subject));
          }
          if (page.stopped === "limit") break;
          cursor = page.next ?? undefined;
        } while (cursor !== undefined && chosen.length < count);
      } else {
        const fixed = this.connection.roster.find((r) => r.account === account.account)!;
        const last = Math.min(fixed.firstSubject + fixed.subjects, from + count);
        for (let m = Math.max(from, fixed.firstSubject); m < last; m++)
          chosen.push(this.subjectRecords(fixed, m));
      }
      const rows = chosen.length
        ? await this.reader.rows(this.db, {
            entityIds: chosen.map((p) => p.root),
            basis: { recordedPosition: position, validAt: this.validNow() },
            basisWaitMs: 2000,
          })
        : [];
      const placement = subjectAttribute("placement", this.connection.subjectAttributeNamespace);
      return {
        account: account.account,
        subjects: chosen.map((p) => {
          const own = rows.filter((r) => r.entity_id === p.root);
          const one = (a: string) => own.find((r) => r.attribute === a);
          return {
            subject: p.subjectNumber,
            subjectId: p.root,
            status:
              one(this.connection.playground ? ":subject/status" : ":placement/status")
                ?.value_string ?? null,
            placements: own.filter((r) => r.attribute === placement).length,
            lastRecordedAt: iso(Math.max(...own.map((r) => r.recorded_at))),
          };
        }),
        lookup:
          "by account and subject number (the store's subject key); protected values are never looked up by value",
        position,
      };
    });
  }

  /** [DX-CON1] A subject by account and number, or by its root entity ID (any entity can be read as a subject). */
  async subjectOf(input: {
    account?: string | number | undefined;
    subject?: number | undefined;
    root?: string | undefined;
  }) {
    if (input.root !== undefined) {
      if (input.subject !== undefined)
        throw new DemoError("InvalidInput", "Give root, or account and subject, not both");
      const root = input.root.trim();
      if (!root || root.length > 300) throw new DemoError("InvalidInput", "Give a root entity ID");
      const account = this.connection.playground
        ? accountOfId(root)
        : (this.connection.roster.find((x) => root.startsWith(x.namespace))?.account ?? null);
      const n = /\/pl:(\d{8})$/.exec(root);
      return {
        root,
        account,
        subjectNumber: n && account ? Number(n[1]) : null,
        ns: account ? `acct/${account}/` : "",
      };
    }
    if (input.account === undefined || input.subject === undefined)
      throw new DemoError("InvalidInput", "Give account and subject, or root");
    const p = await this.subjectIds(input.account, input.subject);
    return {
      root: p.root,
      account: p.account,
      subjectNumber: p.subjectNumber,
      ns: `acct/${p.account}/`,
    };
  }

  readSubject(
    input: {
      account?: string | number | undefined;
      subject?: number | undefined;
      root?: string | undefined;
    },
    attribute?: string,
    basis?: {
      wire: ReadCut;
      words: string;
      position?: number | undefined;
    },
  ) {
    return this.measure(async () => {
      const p = await this.subjectOf(input);
      const position =
        basis?.position ??
        (basis?.wire.recordedAt !== undefined ? undefined : (await this.head()).position);
      const readBasis = basis?.wire ?? { recordedPosition: position!, validAt: this.validNow() };
      const world = await this.world(p.root, readBasis);
      const ns = p.ns;
      const facts = Demo.facts(world.triples, ns).filter(
        (f) => !attribute || f.attribute === attribute,
      );
      return {
        account: p.account,
        subject: p.subjectNumber,
        subjectId: p.root,
        entities: world.entities,
        factCount: world.triples.length,
        facts,
        ...(basis ? { basis: basis.words } : {}),
        readBasis,
        position: position ?? (await this.head()).position,
      };
    });
  }

  /** Both time axes at one instant: what is now believed true then, and what was believed then. */
  readSubjectAt(
    input: {
      account?: string | number | undefined;
      subject?: number | undefined;
      root?: string | undefined;
    },
    at: string | number,
    attribute?: string,
    recordedAt?: string | number,
    believedPosition?: number,
  ) {
    return this.measure(async () => {
      const when = parseValidInstant(at, "at");
      const known = recordedAt === undefined ? when : parseInstant(recordedAt, "recordedAt");
      const p = await this.subjectOf(input);
      const ns = p.ns;
      const { position } = await this.head();
      const now = this.validNow();
      const believedBasis =
        believedPosition === undefined
          ? { recordedAt: known, validAt: when }
          : { recordedPosition: believedPosition, validAt: when };
      const [current, trueThen, believedThen] = await Promise.all([
        this.world(p.root, { recordedPosition: position, validAt: now }),
        this.world(p.root, { recordedPosition: position, validAt: when }),
        this.world(p.root, believedBasis),
      ]);
      const keep = (f: { attribute: string }) => !attribute || f.attribute === attribute;
      const views = {
        current: Demo.facts(current.triples, ns).filter(keep),
        trueThenAsKnownNow: Demo.facts(trueThen.triples, ns).filter(keep),
        believedThen: Demo.facts(believedThen.triples, ns).filter(keep),
      };
      const key = (f: { entity: string; attribute: string }) => f.entity + " " + f.attribute;
      const maps = Object.fromEntries(
        Object.keys(views).map((k) => [k, new Map<string, unknown[]>()]),
      ) as Record<keyof typeof views, Map<string, unknown[]>>;
      for (const [k, list] of Object.entries(views) as [keyof typeof views, typeof views.current][])
        for (const f of list) maps[k].set(key(f), [...(maps[k].get(key(f)) ?? []), f.value]);
      const keys = [...new Set(Object.values(maps).flatMap((m) => [...m.keys()]))].sort();
      const differences = keys
        .map((k) => ({
          fact: k,
          current: maps.current.get(k) ?? null,
          trueThenAsKnownNow: maps.trueThenAsKnownNow.get(k) ?? null,
          believedThen: maps.believedThen.get(k) ?? null,
        }))
        .filter(
          (d) =>
            JSON.stringify(d.current) !== JSON.stringify(d.trueThenAsKnownNow) ||
            JSON.stringify(d.trueThenAsKnownNow) !== JSON.stringify(d.believedThen),
        );
      return {
        account: p.account,
        subject: p.subjectNumber,
        subjectId: p.root,
        at: iso(when),
        readBasis: { recordedPosition: position, validAt: now },
        believedBasis,
        believedAsRecordedAt:
          believedPosition === undefined ? iso(known) : `position ${believedPosition}`,
        counts: {
          current: views.current.length,
          trueThenAsKnownNow: views.trueThenAsKnownNow.length,
          believedThen: views.believedThen.length,
        },
        differences,
        ...(attribute ? views : {}),
        position,
      };
    });
  }

  /**
   * Every stored row of one field of one entity, including retired ones, with both time axes. The gateway answers a
   * history read from the entity's whole stored history (every attribute, every row ever written, and for each retired
   * row the position and clock of the transaction that retired it); it filters to one attribute only afterwards. So the
   * cost follows how often the entity was saved, not the size of the database: entityHistoryRows says how many rows it read.
   */
  fieldHistory(t: Target, attribute: string, limit = 40, basis?: ReadCut, chooseChanged = false) {
    return this.measure(async () => {
      const e = { entity: t.entity, account: t.account, subjectNumber: t.subjectNumber };
      const position = basis?.recordedPosition ?? (await this.head()).position;
      const readBasis = basis ?? { recordedPosition: position, validAt: this.validNow() };
      const rows = await this.reader.rows(this.db, {
        entityIds: [e.entity],
        history: true,
        basis: readBasis,
      });
      const comparison = chooseChanged ? historyDefault(rows, readBasis.validAt) : undefined;
      const field = comparison?.attribute ?? attribute;
      const entries = rows
        .filter((r) => r.attribute === field)
        .map((r) => ({
          value: readValue(r),
          type: r.value_type,
          validFrom: iso(r.valid_from),
          validTo: iso(r.valid_to),
          recordedAt: iso(r.recorded_at),
          recordedPosition: r.recorded_position,
          retiredAt: iso(r.retracted_at),
          retiredPosition: r.retracted_position,
          live: r.retracted_at === null,
          id: r.id,
        }))
        .sort(
          (a, b) =>
            a.recordedPosition - b.recordedPosition ||
            (a.validFrom ?? "").localeCompare(b.validFrom ?? ""),
        );
      const shown = Math.max(1, Math.min(limit, 2000));
      return {
        account: e.account,
        subject: e.subjectNumber,
        entity: e.entity,
        attribute: field,
        ...(comparison ? { comparison } : {}),
        totalRows: entries.length,
        rowsAfterFirst: Math.max(0, entries.length - 1),
        // [DX-CON4] Why: count the first save and retractions in the playground caption.
        // Rejected: changing savesOfThisField, which existing callers read as later saves.
        ...(this.connection.playground
          ? {
              fieldSaveCount: new Set(
                entries.flatMap((row) =>
                  row.retiredPosition == null
                    ? [row.recordedPosition]
                    : [row.recordedPosition, row.retiredPosition],
                ),
              ).size,
            }
          : {}),
        savesOfThisField: Math.max(0, new Set(entries.map((r) => r.recordedPosition)).size - 1),
        rowsAfterFirstNote: this.connection.playground
          ? "A save can add a row ending the old value and another row starting the new value."
          : "one per loader save of this field; a demo save adds two (the old value closed at the save, and the new value)",
        entityHistoryRows: rows.length,
        rowsShown:
          entries.length > shown
            ? `the newest ${shown} of ${entries.length}`
            : `all ${entries.length}`,
        rows: entries.slice(-shown),
        ...(entries.length > shown ? { first: entries[0] } : {}),
        readBasis,
        position,
      };
    });
  }

  /**
   * The journal after a position, filtered to one account's entities when an account is given. [DX-CON1] Also: one
   * entity's transactions newest first (entity), one actor's (actor, filtered here after reading), a long poll for the
   * Journal's Live switch (waitMs), and "who changed since" (summary): the subjects changed after a position with their
   * counts, reading at most 10 pages of 1,000 transactions and saying so when it stops.
   */
  changeFeed(o: {
    after?: number | undefined;
    account?: string | number | undefined;
    limit?: number | undefined;
    entity?: string | undefined;
    actor?: string | undefined;
    summary?: boolean | undefined;
    waitMs?: number | undefined;
    before?: number | undefined;
  }) {
    return this.measure(async () => {
      const limit = Math.min(o.limit ?? 20, o.summary ? 1000 : 200);
      const { position } = await this.head();
      const account = o.account === undefined ? undefined : await this.account(o.account);
      const ns = account?.namespace;
      const fmt = (tx: TransactionRecord) => ({
        position: tx.position,
        txId: tx.txId,
        recordedAt: iso(tx.instant),
        commandId: tx.commandId ?? null,
        actor: tx.actor ?? null,
        configSnapshot: tx.configSnapshot ?? null,
        changes: tx.changes
          .filter((c) => !ns || c.entityId.startsWith(ns))
          .map((c) => ({
            op: c.op,
            entity: c.entityId,
            attribute: c.attribute,
            value: c.value ? plainValue(c.value as { type: string; value: unknown }) : null,
            validFrom: iso(c.validFrom),
            validTo: iso(c.validTo),
          })),
        totalChanges: tx.changes.length,
      });
      const keep = (tx: ReturnType<typeof fmt>) =>
        (!ns || tx.changes.length > 0) && (!o.actor || tx.actor === o.actor);
      const compat = this.connection.loaderPositionRows ? { compatibility: compatibilityNote } : {};
      // [DX-CON1] The gateway's /transactions page walks the position index from after+1 and keeps only journals inside
      // (after, head]. The bulk loader's saves carry position rows in its own form (G11): they sit in that range but never
      // pass, so a page that asks for more transactions than exist after `after`, or starts below the sealed head, walks
      // all of them while holding the gateway's single journal permit. So every page here starts at or after the sealed
      // head of a loader-built database and asks for at most head - after transactions; a long poll asks for one.
      // Rejected: the gateway's entity-transactions route on the lean layout, which reads every transaction (G13).
      const floor = this.connection.loaderPositionRows ? this.connection.sealed.head : 0;
      const pageAfter = (after: number, want: number, waitMs?: number) => {
        const from = Math.max(after, floor);
        const n = waitMs ? 1 : Math.min(want, position - from);
        if (n <= 0)
          return Promise.resolve({
            transactions: [] as TransactionRecord[],
            next: undefined as number | undefined,
            from,
          });
        return this.run(
          this.readStore,
          Effect.flatMap(Triples, (s) =>
            s.transactions({ after: from, limit: n, ...(waitMs ? { waitMs } : {}) }),
          ),
        ).then((page) => ({ transactions: page.transactions, next: page.next, from }));
      };
      const floorNote = floor
        ? {
            searched: `positions after ${floor}, the sealed head: the loader's saves before it are not read by the console (their journal rows are in the loader's own form, gap G11)`,
          }
        : {};
      if (o.entity !== undefined) {
        // An entity's journal: the transactions since the sealed head that changed it, newest first, in pages of 1,000.
        const before = Math.min(o.before ?? position + 1, position + 1);
        const found: TransactionRecord[] = [];
        let cursor = floor,
          pages = 0;
        while (cursor < before - 1 && pages < 10) {
          const page = await pageAfter(cursor, Math.min(1000, before - 1 - cursor));
          pages++;
          for (const tx of page.transactions)
            if (tx.position < before && tx.changes.some((c) => c.entityId === o.entity))
              found.push(tx);
          if (!page.transactions.length) break;
          cursor = page.transactions[page.transactions.length - 1]!.position;
        }
        const newest = found.sort((a, b) => b.position - a.position);
        const shown = newest.slice(0, limit);
        return {
          entity: o.entity,
          order: "newest first",
          transactions: shown.map(fmt).filter(keep),
          transactionsRead: cursor - floor,
          pages,
          nextBefore: newest.length > limit ? shown[shown.length - 1]!.position : null,
          ...floorNote,
          ...compat,
          position,
        };
      }
      if (o.summary) {
        if (o.after === undefined)
          throw new DemoError(
            "InvalidInput",
            "Changed since needs after, the position to look back to",
          );
        let cursor = Math.max(o.after, floor),
          read = 0,
          pages = 0,
          complete = false;
        const accounts = this.connection.playground
          ? (await this.directories()).accounts
          : this.connection.roster;
        const subjects = new Map<
          string,
          {
            subject: string;
            account: string | null;
            root: string | null;
            transactions: Set<number>;
            facts: number;
            lastPosition: number;
          }
        >();
        while (pages < 10) {
          if (cursor >= position) {
            complete = true;
            break;
          }
          const page = await pageAfter(cursor, 1000);
          pages++;
          read += page.transactions.length;
          for (const tx of page.transactions.map(fmt)) {
            if (o.actor && tx.actor !== o.actor) continue;
            for (const c of tx.changes) {
              const k = subjectKey(c.entity, accounts);
              const e = subjects.get(k.subject) ?? {
                ...k,
                transactions: new Set<number>(),
                facts: 0,
                lastPosition: 0,
              };
              e.transactions.add(tx.position);
              e.facts++;
              e.lastPosition = Math.max(e.lastPosition, tx.position);
              subjects.set(k.subject, e);
            }
          }
          if (!page.transactions.length) {
            complete = true;
            break;
          }
          cursor = page.transactions[page.transactions.length - 1]!.position;
        }
        const list = [...subjects.values()]
          .map((e) => ({
            subject: e.subject,
            account: e.account,
            root: e.root,
            transactions: e.transactions.size,
            factsChanged: e.facts,
            lastPosition: e.lastPosition,
          }))
          .sort((x, y) => y.lastPosition - x.lastPosition);
        return {
          after: o.after,
          transactionsRead: read,
          pages,
          complete,
          ...(complete
            ? {}
            : {
                note: `Stopped after ${pages} pages of 1,000 transactions, at position ${cursor}; ask again with after = ${cursor}.`,
                resumeAfter: cursor,
              }),
          subjectsChanged: list.length,
          subjects: list,
          ...floorNote,
          ...compat,
          position,
        };
      }
      const page = await pageAfter(
        o.after ?? Math.max(0, position - limit),
        limit,
        o.waitMs ? Math.min(30_000, o.waitMs) : undefined,
      );
      const transactions = page.transactions.map(fmt).filter(keep);
      const last = page.transactions[page.transactions.length - 1]?.position;
      return {
        after: page.from,
        account: account?.account ?? null,
        actor: o.actor ?? null,
        transactions,
        read: page.transactions.length,
        next: last ?? null,
        ...floorNote,
        ...compat,
        position,
      };
    });
  }

  /** Many subjects at one exact cut in one request (the read gateway's multi-root pull, at most 16). */
  readManySubjects(
    accountInput: string | number,
    subjectNumbers: readonly number[],
    basis?: ReadCut,
  ) {
    return this.measure(async () => {
      if (
        !subjectNumbers.length ||
        subjectNumbers.length > 16 ||
        new Set(subjectNumbers).size !== subjectNumbers.length
      )
        throw new DemoError("InvalidInput", "Give 1 to 16 different subject numbers");
      const chosen = await Promise.all(subjectNumbers.map((m) => this.subjectIds(accountInput, m)));
      const readBasis = basis ?? {
        recordedPosition: (await this.head()).position,
        validAt: this.validNow(),
      };
      const found = await this.reader.readHistoricalWorlds(
        this.scope,
        chosen.map((p) => p.root),
        readBasis,
      );
      if (!found)
        throw new DemoError("ReadDeclined", "The read gateway declined this batch; try again");
      return {
        account: chosen[0]!.account,
        cut: { position: found.position, nativeT: found.t },
        subjects: found.worlds.map((w, i) => ({
          subject: chosen[i]!.subjectNumber,
          subjectId: w.root,
          entities: w.entities,
          facts: w.triples.length,
          status:
            w.triples.find(
              (t) =>
                t.entityId === w.root &&
                t.attribute ===
                  (this.connection.playground ? ":subject/status" : ":placement/status"),
            )?.value.value ?? null,
        })),
        totalFacts: found.worlds.reduce((n, w) => n + w.triples.length, 0),
        readBasis,
        position: found.position,
      };
    });
  }

  // ---- changing (refused unless the connection is a demo working copy) ---------------------------------------------
  // [DX-CON1] Every change names its entity: a loader-built subject's root, profile or first task (account, subject,
  // kind), or any entity by ID. Values are typed: text for untyped entities, the type's own value types for entities
  // of a console type (entities.ts decodes them with Triplex's EntityCodec). Re-asserted old values keep their own
  // value type and entity type. Typed writes pin the release live points to (configSnapshot).

  /** The entity a change or a read is about. */
  async target(input: {
    entity?: string | undefined;
    account?: string | number | undefined;
    subject?: number | undefined;
    kind?: EntityKind | undefined;
  }): Promise<Target> {
    if (input.entity !== undefined) {
      const entity = input.entity.trim();
      if (!entity || entity.length > 300) throw new DemoError("InvalidInput", "Give an entity ID");
      if (input.account !== undefined || input.subject !== undefined)
        throw new DemoError("InvalidInput", "Give entity, or account and subject, not both");
      return { entity, account: accountOfId(entity), subjectNumber: null, kind: null };
    }
    if (input.account === undefined || input.subject === undefined)
      throw new DemoError("InvalidInput", "Give entity, or account and subject");
    const e = await this.entity(input.account, input.subject, input.kind ?? "task");
    return { entity: e.entity, account: e.account, subjectNumber: e.subjectNumber, kind: e.kind };
  }

  async writeCut(expectedPosition?: number) {
    const cut = await this.writer.basis(this.db, this.readFloor.request());
    const head = Number(cut.position.v);
    if (
      expectedPosition !== undefined &&
      (!Number.isSafeInteger(expectedPosition) || expectedPosition < 0 || expectedPosition > head)
    )
      throw new DemoError(
        "InvalidInput",
        "expectedPosition must name a committed position at or before the head",
      );
    return { head, position: expectedPosition ?? head };
  }

  async entityStates(ids: readonly string[], position: number, head = position) {
    const read = (recordedPosition: number) =>
      this.writer.rows(this.db, {
        entityIds: [...ids],
        basis: { recordedPosition },
      });
    const rows = await read(position);
    if (position !== head) {
      const current = await read(head);
      const sorted = (list: typeof rows) => list.map((r) => r.id).sort();
      if (!isDeepStrictEqual(sorted(rows), sorted(current))) throw staleSave();
    }
    return {
      rows,
      guards: ids.map((id) => ({
        _tag: "EntityState" as const,
        entityId: EntityId.make(id),
        tripleIds: rows.filter((r) => r.entity_id === id).map((r) => TripleId.make(r.id)),
      })),
    };
  }

  private async liveRows(entity: string, write: WriteOptions) {
    const { position, head } = await this.writeCut(write.expectedPosition);
    // [DX-CON5] Why: retained segments use the frontier observed before reading their bytes.
    // Rejected: checking the frontier after reading (removal could already have happened).
    const frontier = await this.writer.erasureFrontier(this.db);
    const { rows: live, guards } = await this.entityStates([entity], position, head);
    return { position, head, live, guards, frontier };
  }

  lookupReceipt(commandId: string, declaredAccount?: string) {
    return this.measure(async () => {
      if (declaredAccount !== undefined) await this.account(declaredAccount);
      const tx = await this.run(
        this.writeStore,
        Effect.flatMap(Triples, (s) => s.transactionByCommand(commandId)),
      );
      const accounts = new Set(
        tx?.changes
          .map((c) => accountOfId(c.entityId))
          .filter((a): a is string => a !== null && !reservedPlaygroundAccount(a)),
      );
      const internal = tx?.changes.some((change) => {
        const account = accountOfId(change.entityId);
        return (
          account !== null &&
          reservedPlaygroundAccount(account) &&
          ![...accounts].some((name) => change.entityId === directoryEntryId(name))
        );
      });
      const found =
        tx &&
        !internal &&
        (declaredAccount === undefined
          ? accounts.size <= 1
          : accounts.size === 1 && accounts.has(declaredAccount));
      return {
        found: Boolean(found),
        ...(declaredAccount === undefined ? {} : { account: declaredAccount }),
        receipt: found
          ? {
              commandId,
              txId: tx.txId,
              position: tx.position,
              recordedAt: iso(tx.instant),
              actor: tx.actor ?? null,
              configSnapshot: tx.configSnapshot ?? null,
            }
          : null,
        position: found ? tx.position : (await this.head()).position,
      };
    });
  }

  private async commit(
    ops: TransactOp[],
    state: Awaited<ReturnType<Demo["liveRows"]>>,
    label: string,
    write: WriteOptions,
    configSnapshot?: string,
  ) {
    const commandId = write.commandId ?? `demo:${label}:${randomUUID()}`;
    try {
      const result = await this.guardedTransact(
        ops,
        {
          commandId,
          actor: currentActor(),
          ...(configSnapshot ? { configSnapshot } : {}),
          preconditions: state.guards,
        },
        state.head,
        state.frontier,
      );
      return receiptOf(result, commandId, configSnapshot);
    } catch (error) {
      if (isConflict(error) && write.expectedPosition !== undefined) throw staleSave();
      throw error;
    }
  }

  private validateTarget(t: Target, attribute: string) {
    if (!attributePattern.test(attribute) || isReservedAttribute(attribute))
      throw new DemoError(
        "InvalidAttribute",
        "Use a plain attribute such as :task/field-0 or :review/outcome",
      );
    if (
      (t.account !== null && reservedPlaygroundAccount(t.account)) ||
      t.entity.startsWith("_triplex/") ||
      t.entity.startsWith("_tx/") ||
      /\/console\//.test(t.entity)
    )
      throw new DemoError("Reserved", `${t.entity} is a reserved entity`);
  }
  async checkWriteAccount(entity: string) {
    const account = accountOfId(entity);
    if (!account || reservedPlaygroundAccount(account) || entity.includes("/console/"))
      throw new DemoError("Reserved", "Writes must name a record in an ordinary account");
    // [DX-CON5] Why: a record ID names the literal namespace that will be written.
    // Rejected: resolving the prefix as a selector (a numeric selector can name a different account).
    if (
      /^\d+$/.test(account) ||
      !(await this.accountDirectory()).some((r) => r.account === account)
    )
      throw new DemoError("UnknownAccount", `No account has the key ${account}`);
    return account;
  }

  async referenceRows(account: string, ids: readonly string[], position: number, at: number) {
    if (!ids.length) return [];
    if (ids.some((id) => accountOfId(id) !== account || id.includes("/console/")))
      throw new DemoError(
        "AccountMismatch",
        "References must target ordinary records in the same account",
      );
    const rows = await this.writer.rows(this.db, {
      entityIds: [...new Set(ids)],
      basis: { recordedPosition: position, validAt: at },
    });
    const missing = ids.find((id) => !rows.some((row) => row.entity_id === id));
    if (missing)
      throw new DemoError("UnknownReference", `${missing} has no facts at the requested cut`);
    return rows;
  }

  private async checkReferences(
    account: string,
    entries: readonly (readonly [string, readonly TripleValueLike[]])[],
    position: number,
    head: number,
    at: number,
    referenceTypes?: ReadonlyMap<string, string>,
    alreadyGuarded: readonly string[] = [],
  ) {
    const references = entries.flatMap(([attribute, values]) =>
      values
        .filter((v) => v.type === "ref")
        .map((v) => ({ id: String(v.value), type: referenceTypes?.get(attribute) })),
    );
    const rows = await this.referenceRows(
      account,
      references.map((r) => r.id),
      position,
      at,
    );
    for (const r of references)
      if (
        r.type &&
        r.type !== "Subject" &&
        !rows.some((row) => row.entity_id === r.id && row.entity_type === r.type)
      )
        throw new DemoError(
          "ReferenceTargetMismatch",
          `${r.id} is not a ${r.type} at the requested cut`,
        );
    const ids = [...new Set(references.map((r) => r.id))].filter(
      (id) => !alreadyGuarded.includes(id),
    );
    return ids.length ? (await this.entityStates(ids, position, head)).guards : [];
  }

  private isLoaderReference(row: Row & { recorded_position: number }) {
    return (
      row.value_type === "ref" &&
      !row.entity_type &&
      (!this.connection.playground || row.recorded_position <= this.connection.sealed.head)
    );
  }

  private where(t: Target) {
    return t.subjectNumber === null
      ? { entity: t.entity, account: t.account }
      : { account: t.account, subject: t.subjectNumber, entity: t.entity, kind: t.kind };
  }

  /**
   * Save a successor to the current value or fill a gap at the requested valid instant.
   */
  saveFacts(
    t: Target,
    changes: Record<string, unknown>,
    typed?: {
      values: ReadonlyMap<string, readonly TripleValueLike[]>;
      configSnapshot: string;
      entityType: string;
      referenceTypes?: ReadonlyMap<string, string>;
    },
    validFrom?: string | number,
    write: WriteOptions = {},
  ) {
    this.requireWorkingCopy();
    return this.measure(async () => {
      const entries = Object.keys(changes)
        .sort()
        .map((a) => [a, typed ? (typed.values.get(a) ?? []) : untypedValue(changes[a])] as const);
      if (!entries.length || entries.length > 20)
        throw new DemoError("InvalidInput", "Give 1 to 20 changes");
      for (const [a] of entries) this.validateTarget(t, a);
      const now = this.validNow();
      const at = validFrom === undefined ? now : parseValidInstant(validFrom, "validFrom");
      const state = await this.liveRows(t.entity, write);
      const account = await this.checkWriteAccount(t.entity);
      const { position, live } = state;
      state.guards.push(
        ...(await this.checkReferences(
          account,
          entries,
          position,
          state.head,
          at,
          typed?.referenceTypes,
          [t.entity],
        )),
      );
      const ops: TransactOp[] = [];
      for (const [attribute, values] of entries) {
        const history = live.filter((r) => r.attribute === attribute);
        const prior = history.filter(
          (r) => r.valid_from <= at && (r.valid_to === null || r.valid_to > at),
        );
        const end = prior[0]?.valid_to ?? undefined;
        const next = history.reduce(
          (start, r) => (r.valid_from > at ? Math.min(start, r.valid_from) : start),
          Infinity,
        );
        // [DX-CON5] Why: explicit saves can fill gaps or schedule successors. Rejected:
        // silently rewriting earlier beliefs or choosing between incompatible assertion windows.
        if (validFrom !== undefined && at < now && prior.length)
          throw new DemoError(
            "Conflict",
            `${attribute} already covers that past instant. Use correct_past_value.`,
          );
        if (validFrom !== undefined && at > now && prior.some((r) => r.valid_from === at))
          throw new DemoError(
            "Conflict",
            `${attribute} already has a value scheduled at that instant.`,
          );
        if (
          prior.some((r) => (r.valid_to ?? undefined) !== end) ||
          (!typed && prior.length > 1) ||
          (prior.length && next < (end ?? Infinity))
        )
          throw new DemoError("Conflict", `${attribute} has overlapping valid-time intervals.`);
        for (const r of prior) {
          if (
            !typed &&
            (this.isLoaderReference(r) ||
              (typeof changes[attribute] === "string" && r.value_type !== "string"))
          )
            throw new DemoError(
              "InvalidAttribute",
              `${attribute} holds ${r.value_type} values; use a tagged value for non-text facts. Loader-owned references are protected.`,
            );
          ops.push({ op: "retract", id: TripleId.make(r.id) });
          if (r.valid_from < at) ops.push(assertSame(t.entity, attribute, r, r.valid_from, at));
        }
        for (const v of values)
          ops.push(
            assertValue(
              t.entity,
              attribute,
              v,
              at,
              prior.length ? end : Number.isFinite(next) ? next : undefined,
              typed?.entityType ?? live.find((r) => r.entity_type)?.entity_type ?? undefined,
            ),
          );
      }
      const receipt = await this.commit(ops, state, "save", write, typed?.configSnapshot);
      const verified = await verifyReadback(async () => {
        const { readback, types } = await this.readBack(
          t.entity,
          entries.map(([a]) => a),
          receipt.position,
          at,
        );
        const exact = entries.every(
          ([a, vs]) =>
            isDeepStrictEqual(
              types[a],
              vs.map((v) => v.type),
            ) && isDeepStrictEqual(readback[a], vs.map(plainWritten)),
        );
        return { readback, readbackMatches: exact };
      });
      return {
        ...this.where(t),
        validFrom: iso(at),
        readBasis: { recordedPosition: receipt.position, validAt: at },
        receipt,
        ...verified,
        position: receipt.position,
      };
    });
  }

  /** A valid-time correction: from a past date on, the value was different. Both beliefs stay readable. */
  correctPastValue(
    t: Target,
    attribute: string,
    value: unknown,
    validFrom: string | number,
    typed?: {
      value: TripleValueLike;
      configSnapshot: string;
      entityType: string;
      referenceTypes?: ReadonlyMap<string, string> | undefined;
    },
    write: WriteOptions = {},
  ) {
    this.requireWorkingCopy();
    return this.measure(async () => {
      this.validateTarget(t, attribute);
      const next = typed?.value ?? untypedValue(value)[0]!;
      const now = this.validNow();
      const from = parseValidInstant(validFrom, "validFrom");
      if (from >= now)
        throw new DemoError(
          "InvalidInput",
          "A correction starts in the past; use save_facts for now",
        );
      const state = await this.liveRows(t.entity, write);
      const account = await this.checkWriteAccount(t.entity);
      const { position: before, live } = state;
      state.guards.push(
        ...(await this.checkReferences(
          account,
          [[attribute, [next]]],
          before,
          state.head,
          from,
          typed?.referenceTypes,
          [t.entity],
        )),
      );
      const prior = live.filter(
        (r) =>
          r.attribute === attribute &&
          r.valid_from <= from &&
          (r.valid_to === null || r.valid_to > from),
      );
      if (!prior.length)
        throw new DemoError(
          "NothingToCorrect",
          `${attribute} had no value on ${iso(from)} for ${t.entity}`,
        );
      const end = prior[0]!.valid_to ?? undefined;
      if (prior.some((r) => (r.valid_to ?? undefined) !== end) || (!typed && prior.length > 1))
        throw new DemoError("Conflict", `${attribute} has overlapping valid-time intervals`);
      const ops: TransactOp[] = [];
      for (const r of prior) {
        if (
          !typed &&
          (this.isLoaderReference(r) || (typeof value === "string" && r.value_type !== "string"))
        )
          throw new DemoError(
            "InvalidAttribute",
            `${attribute} holds ${r.value_type} values; use a tagged value for non-text facts. Loader-owned references are protected.`,
          );
        ops.push({ op: "retract", id: TripleId.make(r.id) });
        if (r.valid_from < from) ops.push(assertSame(t.entity, attribute, r, r.valid_from, from));
      }
      ops.push(
        assertValue(
          t.entity,
          attribute,
          next,
          from,
          end,
          typed?.entityType ?? prior[0]!.entity_type ?? undefined,
        ),
      );
      const receipt = await this.commit(ops, state, "correct", write, typed?.configSnapshot);
      const probe = end !== undefined && end <= from + 1 ? from : from + 1;
      // [DX-FIX1] Why: the link replays the two cuts used by these readbacks.
      // Rejected: deriving the earlier position or using the correction's start time in the browser.
      const believedBasis = { recordedPosition: before, validAt: probe };
      const readBasis = { recordedPosition: receipt.position, validAt: probe };
      const verified = await verifyReadback(async () => {
        const [oldBelief, newBelief] = await Promise.all([
          this.reader.rows(this.db, {
            entityIds: [t.entity],
            basis: believedBasis,
          }),
          this.reader.rows(this.db, {
            entityIds: [t.entity],
            basis: readBasis,
            basisWaitMs: 2000,
          }),
        ]);
        const pick = (rows: typeof oldBelief) =>
          rows.filter((r) => r.attribute === attribute).map(readValue);
        return {
          beliefs: {
            [`as recorded before the correction (position ${before}), value on ${iso(probe)}`]:
              pick(oldBelief),
            [`as recorded after the correction (position ${receipt.position}), value on ${iso(probe)}`]:
              pick(newBelief),
          },
          readbackMatches:
            isDeepStrictEqual(
              newBelief.filter((row) => row.attribute === attribute).map((row) => row.value_type),
              [next.type],
            ) && isDeepStrictEqual(pick(newBelief), [plainWritten(next)]),
        };
      });
      return {
        ...this.where(t),
        attribute,
        correctedFrom: iso(from),
        correctedUntil: iso(end ?? null),
        receipt,
        believedBasis,
        readBasis,
        ...verified,
        position: receipt.position,
      };
    });
  }

  /** Retire a fact from now on: it stops being current, the time it was true stays in history. */
  retireFact(
    t: Target,
    attribute: string,
    configSnapshot?: string,
    validTo?: string | number,
    write: WriteOptions = {},
  ) {
    this.requireWorkingCopy();
    return this.measure(async () => {
      this.validateTarget(t, attribute);
      const at = validTo === undefined ? this.validNow() : parseValidInstant(validTo, "validTo");
      const state = await this.liveRows(t.entity, write);
      await this.checkWriteAccount(t.entity);
      const { live } = state;
      const current = live.filter(
        (r) =>
          r.attribute === attribute &&
          r.valid_from <= at &&
          (r.valid_to === null || r.valid_to > at),
      );
      if (!current.length)
        throw new DemoError("NothingToRetire", `${attribute} has no current value on ${t.entity}`);
      const ops: TransactOp[] = [];
      for (const r of current) {
        if (this.isLoaderReference(r))
          throw new DemoError(
            "InvalidAttribute",
            "The console does not retire a reference of a loader-built subject (it would cut the subject apart)",
          );
        ops.push({ op: "retract", id: TripleId.make(r.id) });
        if (r.valid_from < at) ops.push(assertSame(t.entity, attribute, r, r.valid_from, at));
      }
      const receipt = await this.commit(ops, state, "retire", write, configSnapshot);
      const verified = await verifyReadback(async () => {
        const { readback } = await this.readBack(t.entity, [attribute], receipt.position, at);
        const currentAfter = readback[attribute] ?? [];
        return {
          currentAfter,
          retiredFromCurrent: !currentAfter.length,
          readbackMatches: !currentAfter.length,
        };
      });
      return {
        ...this.where(t),
        attribute,
        retiredFrom: iso(at),
        readBasis: { recordedPosition: receipt.position, validAt: at },
        receipt,
        ...verified,
        position: receipt.position,
      };
    });
  }

  /** Removal on request needs the scope to have been declared protected before its first save. */
  removeOnRequest(accountInput: string | number, subjectNumber: number, write: WriteOptions = {}) {
    this.requireWorkingCopy();
    return this.measure(async () => {
      const p = await this.subjectIds(accountInput, subjectNumber);
      const { position } = await this.writeCut();
      const playground = this.connection.playground;
      if (playground) {
        const example = playground.removalExample;
        const result = { account: p.account, subject: p.subjectNumber, position };
        if (!example)
          return {
            ...result,
            done: false,
            reason: "This playground has no protected removal example.",
          };
        if (example.subjectId !== p.root)
          return {
            ...result,
            done: false,
            reason: `Only the separate protected example can be removed here. Run this tool for subject ${example.subject} in account ${example.account}.`,
          };
        const url = playground.actionUrl;
        if (!url || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url))
          throw new DemoError(
            "RemovalUnavailable",
            "Restart the playground to connect its removal tool.",
          );
        // [DX-BLD1] Why: the action acknowledges the fixed removal command and checks the original cut.
        // Rejected: declaring protection on the populated fixture or checking its unrelated clock.
        const response = await fetch(url + "/api/erase", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            accountId: example.account,
            subjectId: example.subjectId,
            expectedPosition: write.expectedPosition,
          }),
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });
        const answer = (await response.json()) as {
          ok?: boolean;
          position?: number;
          originalPosition?: number;
          receipt?: { txId: string; position: number; erasedAt: number };
          records?: {
            entityId: string;
            attribute: string;
            value: { type: string; erasureTxId: string; erasedAt: number };
          }[];
          verification?: { status: string };
          error?: { code?: string; message: string };
        };
        if (answer.error?.code === "StaleSave" || answer.error?.code === "InvalidInput")
          throw new DemoError(answer.error.code, answer.error.message);
        const marker = answer.records?.[0];
        const receipt = answer.receipt;
        if (
          !response.ok ||
          answer.ok !== true ||
          !receipt?.txId ||
          !Number.isSafeInteger(receipt.position) ||
          receipt.position !== answer.position
        )
          throw new DemoError(
            "RemovalUnavailable",
            answer.error?.message ?? "No removal receipt was acknowledged.",
          );
        const verified =
          typeof answer.originalPosition === "number" &&
          Number.isSafeInteger(answer.originalPosition) &&
          answer.originalPosition < receipt.position &&
          marker?.entityId === p.root &&
          marker.attribute === ":playground/removal-example" &&
          marker.value?.type === "erased" &&
          marker.value.erasureTxId === receipt.txId &&
          marker.value.erasedAt === receipt.erasedAt;
        return {
          ...result,
          done: true,
          message: verified
            ? "Removal complete. The playground verified the erased marker at the original position."
            : "Removal committed. The marker could not be verified.",
          verification: {
            status: verified
              ? "verified"
              : answer.verification?.status === "unavailable"
                ? "unavailable"
                : "mismatch",
          },
          receipt,
          removalPosition: answer.position,
          originalPosition: answer.originalPosition,
          ...(verified ? { marker } : {}),
        };
      }
      const frontier = await this.reader.erasureFrontier(this.db);
      if (!frontier.protected)
        return {
          account: p.account,
          subject: p.subjectNumber,
          done: false,
          reason:
            "This database has no protected fields. The integrated build accepts a protection declaration only before the first save into a scope " +
            "(the gateway answers 409 ProtectedScopeNeedsMigration on a populated scope), and removal on request applies only to protected values. " +
            "The 1 billion database was loaded without a declaration, so removal cannot be shown on it. Nothing was changed.",
          erasureFrontier: frontier,
          position,
        };
      throw new DemoError(
        "NotShown",
        "This demo build shows removal only as unavailable; a protected scope needs the removal runner",
      );
    });
  }

  private async readBack(entity: string, attributes: string[], position: number, validAt: number) {
    const rows = await this.reader.rows(this.db, {
      entityIds: [entity],
      basis: { recordedPosition: position, validAt },
      basisWaitMs: 2000,
    });
    const matching = attributes.map(
      (a) => [a, rows.filter((r) => r.entity_id === entity && r.attribute === a)] as const,
    );
    return {
      readback: Object.fromEntries(matching.map(([a, facts]) => [a, facts.map(readValue)])),
      types: Object.fromEntries(matching.map(([a, facts]) => [a, facts.map((r) => r.value_type)])),
    };
  }
}

/** Which subject a change belongs to: a loader-built entity's subject, a console entity, configuration or counters. */
export function subjectKey(
  entity: string,
  roster: readonly { account: string; namespace: string }[],
) {
  if (entity.startsWith("_triplex/"))
    return { subject: "configuration", account: null, root: null };
  const m = /^acct\/([A-Za-z0-9_-]+)\/(?:(console)\/|([a-z0-9-]+):(\d{8}))/.exec(entity);
  if (!m || !roster.some((r) => r.account === m[1]))
    return { subject: entity, account: null, root: null };
  const account = m[1]!;
  if (m[2]) return { subject: `${account} / console counters`, account, root: null };
  const prefix = m[3]!,
    n = Number(m[4]);
  if (["pl", "wk", "i9", "sec", "doc", "page"].includes(prefix)) {
    const ns = roster.find((r) => r.account === account)?.namespace ?? `acct/${account}/`;
    return { subject: `${account} / ${n}`, account, root: `${ns}pl:${String(n).padStart(8, "0")}` };
  }
  return {
    subject: `${account} / ${prefix}:${m[4]}`,
    account,
    root: entity.slice(0, entity.indexOf(m[4]!) + 8),
  };
}

export type Target = {
  entity: string;
  account: string | null;
  subjectNumber: number | null;
  kind: EntityKind | null;
};
export type TripleValueLike = {
  type: string;
  value: unknown;
  mimeType?: string;
  size?: number;
  filename?: string | undefined;
};

function untypedValue(input: unknown): TripleValue[] {
  let value: unknown = input;
  if (typeof input === "string" && input.length > 0 && input.length <= 500)
    value = { type: "string", value: input };
  if (input && typeof input === "object" && "type" in input && "value" in input) {
    try {
      if (input.type === "integer" && typeof input.value === "string")
        value = { ...input, value: integer(input.value).value };
      if (input.type === "datetime" && typeof input.value === "string")
        value = { ...input, value: parseValidInstant(input.value, "datetime") };
    } catch (error) {
      throw new DemoError(
        "InvalidValue",
        error instanceof DemoError
          ? error.message
          : "Use decimal text in the signed 64-bit integer range",
      );
    }
  }
  if (invalidValue(value, ValueDomains.datomic))
    throw new DemoError(
      "InvalidValue",
      "Use text of 1 to 500 characters or a valid tagged fact value",
    );
  return [value as TripleValue];
}

type Row = {
  value_type: string;
  value_string: string | null;
  value_number: number | null;
  value_boolean: number | null;
  value_datetime: number | null;
  value_json: string | null;
  entity_type?: string | null;
};

/** A stored row's value as the tools print it (exact integers as decimal text, instants as epoch milliseconds). */
function readValue(r: Row): unknown {
  switch (r.value_type) {
    case "integer":
      return r.value_string ?? (r.value_number === null ? null : String(r.value_number));
    case "boolean":
      return r.value_boolean === null ? null : r.value_boolean === 1;
    case "datetime":
      return r.value_datetime;
    case "json":
      return r.value_json === null ? null : JSON.parse(r.value_json);
    case "erased":
      return decodeReadValueColumns(r, ValueDomains.datomic);
    case "blob":
      return decodeValueColumns(r, ValueDomains.datomic);
    case "number":
      return r.value_number;
    default:
      return r.value_string;
  }
}
/** A written value in the same form as readValue. */
function plainWritten(v: TripleValueLike): unknown {
  return v.type === "blob"
    ? v
    : typeof v.value === "bigint"
      ? String(v.value)
      : v.value instanceof Date
        ? v.value.getTime()
        : v.value;
}

function assertValue(
  entity: string,
  attribute: string,
  value: TripleValueLike,
  validFrom: number,
  validTo?: number,
  entityType?: string,
): TransactOp {
  return {
    op: "assert",
    entityId: EntityId.make(entity),
    attribute,
    value: (value.type === "ref"
      ? { type: "ref", value: EntityId.make(String(value.value)) }
      : value) as never,
    validFrom,
    ...(validTo === undefined ? {} : { validTo }),
    ...(entityType ? { entityType } : {}),
  };
}
function assertSame(
  entity: string,
  attribute: string,
  r: Row,
  validFrom: number,
  validTo: number,
): TransactOp {
  let value: TripleValue;
  try {
    value = decodeValueColumns(
      r.value_type === "integer" && r.value_string === null
        ? { ...r, value_string: readValue(r) }
        : r,
      ValueDomains.datomic,
    );
  } catch {
    throw new DemoError(
      "InvalidAttribute",
      `The console does not re-assert ${r.value_type} values`,
    );
  }
  return assertValue(entity, attribute, value, validFrom, validTo, r.entity_type ?? undefined);
}

export { SEED_VALID_FROM };
