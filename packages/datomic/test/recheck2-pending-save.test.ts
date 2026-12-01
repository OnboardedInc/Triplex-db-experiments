import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { SocketAddress } from "node:net";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { Cause, Effect, Exit, Option } from "effect";
import { expect, it } from "vitest";
import { DatomicClient, makeDatomicStorageAdapter, withDatomicImportClock } from "../src/index.js";
import { CurrentTransactions, ImportClock } from "../src/TransactionContext.js";

type Wire = {
  operationId: string;
  attemptId: string;
  handle?: string;
  sendSequence?: number;
  replaySafe: boolean;
  position: number;
  claims: { commandId: string; timestamp: number }[];
};

const long = (value: number) => ({ t: "long", v: String(value) });
const json = (response: ServerResponse, body: object, status = 200) =>
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
const pending = (response: ServerResponse) => {
  response.setHeader("Retry-After", "0");
  return json(response, { code: "ProtectedAttributePending", message: "Declaration pending" }, 409);
};
const committed = (response: ServerResponse, wire: Wire) =>
  json(response, { operationId: wire.operationId, position: long(wire.position), t: long(60), delta: 0, datoms: 1 });

let scopeNumber = 0;
type Adapter = ReturnType<typeof makeDatomicStorageAdapter>;
type Peer = {
  client: DatomicClient;
  adapter: Adapter;
  scope: ReturnType<typeof DatabaseScope.test>;
  requests: { action: string; body: Wire }[];
  sends: Wire[];
};

async function withPeer(
  check: (peer: Peer) => Promise<void>,
  options: {
    removal?: boolean;
    strict?: boolean;
    transact?: (response: ServerResponse, wire: Wire, index: number) => void;
    release?: (response: ServerResponse, wire: Wire) => void;
  } = {},
) {
  const requests: Peer["requests"] = [];
  const sends: Wire[] = [];
  let cut = 0;
  const socket = new SocketAddress({ family: "ipv4" });
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks).toString();
    const action = request.url?.split("/")[4] ?? "create";
    const body = (bytes ? JSON.parse(bytes) : {}) as Wire;
    requests.push({ action, body });
    switch (action) {
      case "snapshot":
      case "begin":
        return json(response, { handle: `cut-${++cut}`, position: long(20 + cut), t: long(50), claim: null, rows: [] });
      case "claim":
        return json(response, { txId: null });
      case "transact":
        sends.push(body);
        return options.transact ? options.transact(response, body, sends.length) : committed(response, body);
      case "release":
        return options.release ? options.release(response, body) : json(response, { released: true });
      case "create":
        return json(response, { strictRecordClocks: options.strict ?? false });
      default:
        return json(response, { code: "UnexpectedRoute", message: action }, 400);
    }
  });
  server.listen(0, socket.address);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test peer address");
  const client = new DatomicClient(`http://${address.address}:${address.port}`, 1500, undefined, {
    perAccountRemoval: options.removal ?? true,
  });
  const scope = DatabaseScope.test(`import-history-recheck2-${++scopeNumber}`);
  const adapter = makeDatomicStorageAdapter(client, scope, {
    optimisticCommits: false,
    serverRecordTime: false,
    maxRetries: 1,
    resolutionTimeoutMs: 600,
  });
  try {
    await check({ client, adapter, scope, requests, sends });
  } finally {
    client.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

const frame = <A, E>(adapter: Adapter, work: Effect.Effect<A, E>) =>
  adapter.withTransaction(work, { replaySafe: true });
const clocked = <A, E>(peer: Peer, instant: number, work: Effect.Effect<A, E>) =>
  withDatomicImportClock(peer.scope, instant, work);
const failure = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
const releases = ({ requests }: Peer) =>
  requests.filter(({ action }) => action === "release").map(({ body }) => body.handle);
const clocks = (wire: Wire) => wire.claims.map(({ timestamp }) => timestamp);

function stage(adapter: Adapter, commandId: string, now: number) {
  return Effect.gen(function* () {
    const instant = yield* adapter.transactionInstant!(now);
    const tx = `case-${commandId}`;
    const claim = yield* adapter.claimCommand(commandId, tx, instant);
    if (claim !== null) return yield* Effect.fail(new WriteError({ message: "Unexpected existing claim" }));
    const position = yield* adapter.nextCommitPosition();
    yield* adapter.insert(
      {
        entityId: EntityId.make(tx),
        entityType: "_Transaction",
        attribute: ":_tx/actor",
        value: { type: "string", value: "test" },
      },
      tx,
      instant,
      `${tx}-row`,
      position,
    );
  });
}

// [DX-SDK5R] Why: inspect the clock on the combined frame and on each staging frame.
// Rejected: counting requests alone (one request could still contain the wrong clocks).
it("keeps the ordinary parent staging clock after a clocked child", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    await Effect.runPromise(frame(adapter, Effect.gen(function* () {
      yield* clocked(peer, 42, frame(adapter, stage(adapter, "child", 100)));
      yield* stage(adapter, "parent", 200);
    })));
    expect(sends.map(clocks)).toEqual([[42, 200]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("keeps the fixed parent clock across an unclocked child", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    await Effect.runPromise(clocked(peer, 42, frame(adapter, Effect.gen(function* () {
      yield* stage(adapter, "parent-first", 100);
      yield* frame(adapter, stage(adapter, "child", 200)).pipe(Effect.provideService(ImportClock, undefined));
      yield* stage(adapter, "parent-last", 300);
    }))));
    expect(sends.map(clocks)).toEqual([[42, 200, 42]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("refuses mismatched sibling and direct fixed clocks with the same typed error", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    const saves = (nested: boolean) => frame(adapter, Effect.gen(function* () {
      const first = stage(adapter, "first", 100);
      const second = stage(adapter, "second", 200);
      yield* clocked(peer, 42, nested ? frame(adapter, first) : first);
      yield* clocked(peer, 43, nested ? frame(adapter, second) : second);
    }));
    const direct = failure(await Effect.runPromiseExit(saves(false)));
    const sibling = failure(await Effect.runPromiseExit(saves(true)));
    expect(direct).toMatchObject({ cause: { message: expect.stringContaining("Source record clock conflicts") } });
    expect(sibling).toMatchObject({ message: direct?.message, cause: { message: "Source record clock conflicts with target scope or transaction" } });
    expect(sends).toEqual([]);
  });
});

it("carries a grandchild clock to the wire without retrying pending", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    const outcome = await Effect.runPromiseExit(frame(adapter, Effect.gen(function* () {
      yield* frame(adapter, Effect.gen(function* () {
        yield* clocked(peer, 42, frame(adapter, stage(adapter, "leaf", 100)));
        yield* stage(adapter, "middle", 200);
      }));
      yield* stage(adapter, "parent", 300);
    })));
    expect(failure(outcome)).toMatchObject({ cause: { code: "ProtectedAttributePending", status: 409 } });
    expect(sends.map(clocks)).toEqual([[42, 200, 300]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  }, { transact: pending });
});

it("drops a fixed grandchild clock when its enclosing savepoint rolls back", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    const rollback = new WriteError({ message: "Rollback case" });
    await Effect.runPromise(frame(adapter, Effect.gen(function* () {
      const child = yield* Effect.exit(frame(adapter, Effect.gen(function* () {
        yield* clocked(peer, 42, frame(adapter, stage(adapter, "leaf", 100)));
        const [state] = (yield* CurrentTransactions).values();
        expect(state?.frameImportInstant).toBe(42);
        return yield* Effect.fail(rollback);
      })));
      expect(failure(child)).toBe(rollback);
      yield* clocked(peer, 43, frame(adapter, stage(adapter, "survivor", 200)));
      yield* stage(adapter, "parent", 300);
    })));
    expect(sends.map(clocks)).toEqual([[43, 300]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("records that a fixed frame still takes the separate serialization retry", async () => {
  let staged = 0;
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    await Effect.runPromise(frame(adapter, Effect.gen(function* () {
      staged++;
      yield* clocked(peer, 42, frame(adapter, stage(adapter, "child", 100)));
      const [state] = (yield* CurrentTransactions).values();
      expect(state).toMatchObject({ frameImportInstant: 42, replaySafe: true });
    })));
    expect(staged).toBe(2);
    expect(sends.map(clocks)).toEqual([[42], [42]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false, false]);
  }, { transact: (res, wire, index) => {
    if (index === 1) json(res, { code: "CasConflict", message: "Source changed" }, 409);
    else committed(res, wire);
  } });
});
