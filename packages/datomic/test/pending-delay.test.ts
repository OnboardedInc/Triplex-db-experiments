import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { Effect, Layer, ManagedRuntime } from "effect";
import { expect, it } from "vitest";
import { EntityId, Triples, type TriplesService } from "@triplex-build/triplex";
import {
  Capabilities,
  DatabaseScope,
  QueryExecutor,
  Runtime,
  StorageAdapter,
  WriteError,
} from "@triplex-build/triplex/runtime";
import {
  DatomicClient,
  DatomicHttpError,
  decodeRowText,
  isProtectedAttributePending,
  makeDatomicQueryExecutor,
  makeDatomicStorageAdapter,
  requireDatomicSourcePosition,
  withDatomicErasureSequence,
  withDatomicImportClock,
} from "../src/index.js";
import { databaseName } from "../src/scopeName.js";
import { fastPathEnabled } from "../src/fastPaths.js";

const code = "ProtectedAttributePending";
const scope = DatabaseScope.test("import-history-pending-delay");
const db = databaseName(scope);
const command = { commandId: "pending-delay-save", actor: "fixture" };
const operation = {
  op: "assert",
  entityId: EntityId.make("acct/sample/subject"),
  attribute: ":fixture/pending",
  value: { type: "string", value: "example" },
} satisfies Parameters<TriplesService["transact"]>[0][number];
const long = (value: number) => ({ t: "long", v: String(value) });

type Send = {
  operationId: string;
  attemptId: string;
  position: number;
  claims: Array<{ commandId: string; txId: string; timestamp: number }>;
  rowTexts: string[] | Record<string, string>;
};
type Refusal = {
  header?: string | string[];
  status?: number;
  code?: string;
  bodyDelay?: unknown;
  loseReply?: boolean;
};

// [DX-SDK7] Why: inspect physical sends and bind recovery to the stored journal.
// Rejected: mocking transact (skips header decoding and wire encoding).
async function withGateway(
  options: Refusal,
  run: (fixture: {
    triples: TriplesService;
    adapter: ReturnType<typeof makeDatomicStorageAdapter>;
    sends: Send[];
    stored: Send[];
    requests: string[];
    finishDeclaration(): void;
  }) => Promise<void>,
) {
  const sends: Send[] = [];
  const stored: Send[] = [];
  const requests: string[] = [];
  let pending = true;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const route = req.url ?? "";
    requests.push(route);
    const answer = (value: unknown) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    if (route === "/v1/db/create") {
      answer({ db, layout: "lean", orderedRowTexts: true });
    } else if (route === `/v1/db/${db}/snapshot` || route === `/v2/db/${db}/begin`) {
      answer({ handle: "original-cut", position: long(0), t: long(10), claim: null, rows: [] });
    } else if (route === `/v1/db/${db}/claim`) {
      answer({ txId: null });
    } else if (route === `/v1/db/${db}/transact`) {
      const input = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Send;
      sends.push(input);
      if (pending) {
        res.statusCode = options.status ?? 409;
        if (options.header !== undefined) res.setHeader("Retry-After", options.header);
        answer({
          code: options.code ?? code,
          message: "Declaration pending",
          retryAfterMs: options.bodyDelay,
        });
      } else {
        stored.push(input);
        if (options.loseReply) res.destroy();
        else
          answer({
            operationId: input.operationId,
            position: long(input.position),
            t: long(11),
            datoms: 1,
            delta: 0,
          });
      }
    } else if (
      stored.length === 1 &&
      route === `/v1/db/${db}/operation/${stored[0]!.operationId}`
    ) {
      const [committed] = stored;
      answer({
        status: "committed",
        operationId: committed!.operationId,
        txId: committed!.claims[0]!.txId,
        position: long(committed!.position),
        t: long(11),
      });
    } else {
      res.statusCode = 400;
      answer({ code: "UnexpectedRequest", message: route });
    }
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  const client = new DatomicClient(
    `http://localhost:${(server.address() as AddressInfo).port}`,
    2_000,
  );
  const adapter = makeDatomicStorageAdapter(client, scope, { layout: "lean" });
  const runtime = ManagedRuntime.make(
    Runtime.define({
      name: "pending-delay-fixture",
      storage: Layer.succeed(StorageAdapter, adapter),
      queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(client, scope)),
    }).layer({
      scope,
      capabilities: Capabilities.none,
      deterministic: { startTime: 100, seed: "pending-delay" },
    }),
  );
  try {
    await run({
      triples: await runtime.runPromise(Triples),
      adapter,
      sends,
      stored,
      requests,
      finishDeclaration: () => {
        pending = false;
      },
    });
  } finally {
    await runtime.dispose();
    client.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function pendingCause(error: unknown) {
  expect(error).toBeInstanceOf(WriteError);
  const cause = (error as WriteError).cause;
  if (!isProtectedAttributePending(cause))
    throw new Error("Expected pending declaration", { cause });
  return cause;
}

const savedRows = (send: Send) => Object.values(send.rowTexts).map(decodeRowText);

it.each([false, true])("resubmits the same public command with lost reply=%s", (loseReply) =>
  withGateway(
    { header: "1", loseReply },
    async ({ triples, sends, stored, requests, finishDeclaration }) => {
      const save = () => triples.transact([operation], command);
      const refusal = pendingCause(await Effect.runPromise(Effect.flip(save())));
      expect(refusal.retryAfterMs).toBe(1_000);
      expect(sends).toHaveLength(1);
      expect(stored).toHaveLength(0);
      finishDeclaration();
      await wait(refusal.retryAfterMs);
      const receipt = await Effect.runPromise(save());
      expect(sends).toHaveLength(2);
      expect(sends[0]!.claims.map((claim) => claim.commandId)).toEqual([command.commandId]);
      expect(sends[0]!.operationId).not.toBe(sends[1]!.operationId);
      expect(sends[0]!.attemptId).not.toBe(sends[1]!.attemptId);
      expect(stored).toEqual([sends[1]]);
      const [committed] = stored;
      expect(Array.isArray(committed!.rowTexts)).toBe(fastPathEnabled("save-wire"));
      expect(committed!.claims).toEqual([
        { commandId: command.commandId, txId: receipt.txId, timestamp: receipt.instant },
      ]);
      expect(savedRows(committed!).filter((row) => row.entity_type !== "_Transaction")).toEqual([
        expect.objectContaining({
          entity_id: operation.entityId,
          attribute: operation.attribute,
          tx_id: receipt.txId,
        }),
      ]);
      expect(savedRows(committed!)).toContainEqual(
        expect.objectContaining({
          entity_type: "_Transaction",
          entity_id: receipt.txId,
          recorded_position: receipt.position,
          attribute: ":_tx/actor",
          value_string: command.actor,
        }),
      );
      expect(requests.filter((route) => route.includes("/operation/"))).toEqual(
        loseReply ? [`/v1/db/${db}/operation/${committed!.operationId}`] : [],
      );
    },
  ),
);

it.each(["import", "nested", "derived"] as const)(
  "refuses the %s save once with its original inputs",
  (kind) =>
    withGateway({ header: "1" }, async ({ triples, adapter, sends, stored }) => {
      const instant = 41;
      const ticket = { sequence: 7, source: "fixture-source", accounts: ["sample"] };
      const save = triples.transact([operation], kind === "derived" ? undefined : command);
      const write =
        kind === "derived"
          ? adapter.withTransaction(Effect.andThen(requireDatomicSourcePosition(scope, 0), save))
          : kind === "nested"
            ? adapter.withTransaction(save)
            : save;
      const result = await withDatomicErasureSequence(
        ticket.sequence,
        () => Effect.runPromise(Effect.flip(withDatomicImportClock(scope, instant, write))),
        false,
        ticket.source,
        ticket.accounts,
      );
      expect(pendingCause(result).retryAfterMs).toBe(1_000);
      expect(stored).toHaveLength(0);
      expect(sends).toHaveLength(1);
      expect(sends[0]).toMatchObject({
        assignRecordTime: false,
        replaySafe: false,
        erasureSeq: ticket.sequence,
        erasureReplay: false,
        erasureSourceDatabase: ticket.source,
        erasureAccounts: ticket.accounts,
        ...(kind === "derived"
          ? { sourceK: 0, handle: "original-cut", scopeWide: true, claims: [] }
          : { claims: [{ commandId: command.commandId, timestamp: instant }] }),
      });
      const rows = savedRows(sends[0]!);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.recorded_at === instant)).toBe(true);
    }),
);

it.each<{ label: string; refusal: Refusal; expected?: number; pending?: false }>([
  { label: "one second", refusal: { header: "1" }, expected: 1_000 },
  { label: "zero seconds", refusal: { header: "0" }, expected: 1 },
  { label: "thirty seconds", refusal: { header: "30" }, expected: 5_000 },
  { label: "many digits", refusal: { header: "9".repeat(400) }, expected: 5_000 },
  { label: "date", refusal: { header: "Wed, 21 Oct 2015 07:28:00 GMT" } },
  { label: "empty", refusal: { header: "" } },
  { label: "negative", refusal: { header: "-1" } },
  { label: "fraction", refusal: { header: "1.5" } },
  { label: "duplicate", refusal: { header: ["1", "2"] } },
  { label: "absent", refusal: {} },
  { label: "numeric body wins", refusal: { header: "1", bodyDelay: 8_000 }, expected: 8_000 },
  { label: "string body falls back", refusal: { header: "1", bodyDelay: "2000" }, expected: 1_000 },
  { label: "another code", refusal: { header: "1", code: "DifferentRefusal" }, pending: false },
  { label: "another status", refusal: { header: "1", status: 422 }, pending: false },
])("decodes $label on a public save refusal", ({ refusal, expected, pending = true }) =>
  withGateway(refusal, async ({ triples, sends }) => {
    const error = await Effect.runPromise(Effect.flip(triples.transact([operation], command)));
    expect(error).toBeInstanceOf(WriteError);
    const cause = (error as WriteError).cause;
    expect(cause).toBeInstanceOf(DatomicHttpError);
    expect(isProtectedAttributePending(cause)).toBe(pending);
    expect(cause).toHaveProperty("retryAfterMs", expected);
    expect(sends).toHaveLength(1);
  }),
);
