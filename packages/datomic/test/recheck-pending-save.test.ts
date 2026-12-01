import { createServer, type ServerResponse } from "node:http";
import { SocketAddress } from "node:net";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope } from "@triplex-build/triplex/runtime";
import { Cause, Effect, Exit, Option } from "effect";
import { expect, it, vi } from "vitest";
import {
  DatomicClient,
  makeDatomicStorageAdapter,
  withDatomicErasureSequence,
  withDatomicImportClock,
} from "../src/index.js";
import { databaseName } from "../src/scopeName.js";
import * as order from "../src/CommitOrder.js";

type Body = {
  handle?: string;
  position: number;
  sourceK?: number;
  operationId: string;
  attemptId: string;
  claims: { commandId: string; txId: string; timestamp: number }[];
  replaySafe: boolean;
  erasureSeq?: number;
  erasureAccounts?: string[];
  erasureSourceDatabase?: string;
  erasureReplay?: boolean;
  sendSequence?: number;
};
type Request = { action: string; body: Body };
type Adapter = ReturnType<typeof makeDatomicStorageAdapter>;
const pending = "ProtectedAttributePending";
const long = (value: number) => ({ t: "long", v: String(value) });
const failure = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
const sends = (requests: Request[]) =>
  requests.filter(({ action }) => action === "transact").map(({ body }) => body);
const names = (requests: Request[]) => sends(requests).map(({ claims }) => claims[0]?.commandId);

async function withPeer(
  run: (fixture: {
    client: DatomicClient;
    scope: DatabaseScope;
    requests: Request[];
  }) => Promise<void>,
  transact: (body: Body, respond: (code?: string) => void) => void,
  options: { removal?: boolean; release?: (handle: string, done: () => void) => void } = {},
) {
  const requests: Request[] = [];
  let cut = 0;
  const sendJson = (response: ServerResponse, status: number, data: object) =>
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const action = request.url?.split("/")[4] ?? "";
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}") as Body;
    requests.push({ action, body });
    if (action === "begin" || action === "snapshot") {
      cut++;
      response.setHeader("x-triplex-removal-stamp", String(20 + cut));
      sendJson(response, 200, {
        handle: `review-cut-${cut}`,
        position: long(20 + cut),
        t: long(50),
        claim: null,
        rows: [],
      });
    } else if (action === "release") {
      const done = () => sendJson(response, 200, { released: true });
      if (options.release) options.release(body.handle!, done);
      else done();
    } else if (action === "claim") {
      sendJson(response, 200, { txId: null });
    } else if (action === "transact") {
      transact(body, (code) => {
        if (response.writableEnded) return;
        if (code) {
          response.setHeader("Retry-After", "0");
          sendJson(response, 409, { code, message: "Declaration pending" });
        } else {
          sendJson(response, 200, {
            status: "committed",
            operationId: body.operationId,
            txId: body.claims[0]?.txId,
            position: long(100),
            t: long(110),
            delta: 100 - body.position,
            datoms: 1,
          });
        }
      });
    } else sendJson(response, 400, { code: "UnexpectedRoute", message: action });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, new SocketAddress({ family: "ipv4" }).address, resolve),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Peer address unavailable");
  const client = new DatomicClient(`http://${address.address}:${address.port}`, 8_000, undefined, {
    perAccountRemoval: options.removal ?? true,
  });
  try {
    await run({
      client,
      scope: DatabaseScope.test(`import-history-${crypto.randomUUID()}`),
      requests,
    });
  } finally {
    client.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function stage(adapter: Adapter, command: string, clock: number, claimed = true) {
  return Effect.gen(function* () {
    const txId = `recheck-${command}`;
    const instant = yield* adapter.transactionInstant!(clock);
    if (claimed) yield* adapter.claimCommand(command, txId, instant);
    const position = yield* adapter.nextCommitPosition();
    yield* adapter.insert(
      {
        entityId: EntityId.make(`acct/sample/${command}`),
        attribute: ":sample",
        value: { type: "number", value: clock },
      },
      txId,
      instant,
      `${txId}-fact`,
      position,
    );
    yield* adapter.insert(
      {
        entityId: EntityId.make(txId),
        entityType: "_Transaction",
        attribute: ":_tx/actor",
        value: { type: "string", value: "fixture" },
      },
      txId,
      instant,
      `${txId}-journal`,
      position,
    );
    return instant;
  });
}

// [DX-SDK4R] Why: discard a savepoint after it allocates its clock and stages rows. Rejected: a child that fails before staging (no clock to discard).
it.each(["clocked child", "clocked parent", "conflicting children", "rolled back child"])(
  "clocks: %s",
  async (shape) => {
    let attempts = 0;
    await withPeer(
      async ({ client, scope, requests }) => {
        const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
        const parent = stage(adapter, "parent", 200);
        const fixed = (instant: number, name: string) =>
          withDatomicImportClock(
            scope,
            instant,
            adapter.withTransaction(stage(adapter, name, 300), { replaySafe: true }),
          );
        const ordinary = adapter.withTransaction(stage(adapter, "ordinary", 300), {
          replaySafe: true,
        });
        const work = adapter.withTransaction(
          Effect.gen(function* () {
            if (shape === "clocked child") yield* fixed(42, "first");
            else if (shape === "clocked parent") {
              yield* withDatomicImportClock(scope, 41, parent);
              yield* ordinary;
            } else if (shape === "conflicting children") {
              yield* fixed(42, "first");
              yield* fixed(43, "second");
            } else {
              yield* withDatomicImportClock(
                scope,
                42,
                adapter.withTransaction(
                  stage(adapter, "rolled-back", 300).pipe(Effect.andThen(Effect.fail("rollback"))),
                  { replaySafe: true },
                ),
              ).pipe(Effect.catch(() => Effect.void));
              yield* parent;
            }
          }),
          { replaySafe: true },
        );
        const result = await Effect.runPromiseExit(work);
        const wire = sends(requests);
        if (shape === "conflicting children") {
          expect(wire).toEqual([]);
          expect(failure(result)).toMatchObject({
            cause: { message: "Source record clock conflicts with target scope or transaction" },
          });
        } else if (shape === "rolled back child") {
          expect(Exit.isSuccess(result)).toBe(true);
          expect(
            wire.map(({ replaySafe, claims }) => [
              replaySafe,
              claims.map(({ commandId }) => commandId),
            ]),
          ).toEqual([
            [true, ["parent"]],
            [true, ["parent"]],
          ]);
          expect(wire.every(({ claims }) => claims[0]!.timestamp >= 200)).toBe(true);
          expect(wire[1]?.sourceK).toBeGreaterThan(wire[0]!.sourceK!);
        } else {
          expect(wire.map(({ replaySafe }) => replaySafe)).toEqual([false]);
          expect(wire[0]?.claims[0]?.timestamp).toBe(shape === "clocked parent" ? 41 : 42);
          expect(failure(result)).toMatchObject({ cause: { status: 409, code: pending } });
        }
      },
      (_body, respond) => respond(++attempts === 1 ? pending : undefined),
    );
  },
);

it("a rolled-back clock must not move its parent ahead of an earlier save", async () => {
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const earlierStaged = Promise.withResolvers<void>();
      const finishEarlier = Promise.withResolvers<void>();
      const laterStaged = Promise.withResolvers<void>();
      const earlier = Effect.runPromiseExit(
        adapter.withTransaction(
          stage(adapter, "earlier", 100).pipe(
            Effect.tap(() =>
              Effect.promise(() => {
                earlierStaged.resolve();
                return finishEarlier.promise;
              }),
            ),
          ),
          { replaySafe: true },
        ),
      );
      await earlierStaged.promise;
      const rolledBack = withDatomicImportClock(
        scope,
        42,
        adapter.withTransaction(
          stage(adapter, "rolled-back", 200).pipe(Effect.andThen(Effect.fail("rollback"))),
          { replaySafe: true },
        ),
      ).pipe(Effect.catch(() => Effect.void));
      const later = Effect.runPromiseExit(
        adapter.withTransaction(
          rolledBack.pipe(
            Effect.andThen(stage(adapter, "later", 200)),
            Effect.tap(() => Effect.sync(() => laterStaged.resolve())),
          ),
          { replaySafe: true },
        ),
      );
      await laterStaged.promise;
      // Holding the earlier staging fiber lets the peer record any premature send.
      await Promise.race([later, new Promise<void>((resolve) => setTimeout(resolve, 60))]);
      finishEarlier.resolve();
      expect((await Promise.all([earlier, later])).every(Exit.isSuccess)).toBe(true);
      expect(names(requests)).toEqual(["earlier", "later"]);
    },
    (_body, respond) => respond(),
  );
});

// [DX-SDK4R] Why: queue three retries together under a fourth caller's held reply. Rejected: isolated pairs (would miss borrowing from another retry).
it("three queued retries each send their own ticket or no ticket", async () => {
  const held = Promise.withResolvers<() => void>();
  const firstAttempts = new Set<string>();
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const db = databaseName(scope);
      const allowRetryStage = Promise.withResolvers<void>();
      const callbacks = new Map<string, number>();
      const staged = new Set<string>();
      const specs = [
        { name: "first", ticket: 3, accounts: ["one"], clock: 200, replay: true },
        { name: "second", ticket: 8, accounts: ["two", "three"], clock: 300, replay: false },
        { name: "without", ticket: undefined, accounts: undefined, clock: 400, replay: false },
      ];
      const runs: Promise<Exit.Exit<unknown, unknown>>[] = [];
      let blocker: Promise<Exit.Exit<unknown, unknown>> | undefined;
      try {
        for (const spec of specs) {
          const work = adapter.withTransaction(
            Effect.gen(function* () {
              const count = (callbacks.get(spec.name) ?? 0) + 1;
              callbacks.set(spec.name, count);
              if (count > 1) yield* Effect.promise(() => allowRetryStage.promise);
              yield* stage(adapter, spec.name, spec.clock);
              if (count > 1) staged.add(spec.name);
            }),
            { replaySafe: true },
          );
          const run = () => Effect.runPromiseExit(work);
          runs.push(
            spec.ticket === undefined
              ? run()
              : withDatomicErasureSequence(spec.ticket, run, spec.replay, db, spec.accounts),
          );
          await vi.waitFor(() => expect(callbacks.get(spec.name)).toBe(2));
        }
        blocker = withDatomicErasureSequence(
          99,
          () =>
            Effect.runPromiseExit(
              adapter.withTransaction(stage(adapter, "blocker", 100), { replaySafe: true }),
            ),
          true,
          db,
          ["blocker"],
        );
        const reply = await held.promise;
        allowRetryStage.resolve();
        await vi.waitFor(() => expect(staged.size).toBe(3));
        expect(names(requests)).toEqual(["first", "second", "without", "blocker"]);
        reply();
        expect((await Promise.all([...runs, blocker])).every(Exit.isSuccess)).toBe(true);
      } finally {
        allowRetryStage.resolve();
        if (blocker) (await held.promise)();
        await Promise.all(runs);
      }
      expect(names(requests).slice(4)).toEqual(["first", "second", "without"]);
      for (const spec of specs) {
        const [initial, retry] = sends(requests).filter(
          ({ claims }) => claims[0]?.commandId === spec.name,
        );
        expect(retry?.operationId).toBe(initial?.operationId);
        expect(retry?.attemptId).not.toBe(initial?.attemptId);
        expect(retry?.sourceK).toBeGreaterThan(initial!.sourceK!);
        for (const body of [initial!, retry!]) {
          expect([
            body.erasureSeq,
            body.erasureAccounts,
            body.erasureSourceDatabase,
            body.erasureReplay,
          ]).toEqual(
            spec.ticket === undefined
              ? [undefined, undefined, undefined, undefined]
              : [spec.ticket, spec.accounts, db, spec.replay],
          );
        }
      }
    },
    (body, respond) => {
      const name = body.claims[0]!.commandId;
      if (name === "blocker") held.resolve(respond);
      else if (firstAttempts.has(name)) respond();
      else {
        firstAttempts.add(name);
        respond(pending);
      }
    },
  );
});

// [DX-SDK4R] Why: request interruption on the same call stack as the turn grant. Rejected: aborting while the head is still holding the queue (misses the handoff).
it("aborts at the instant its retry turn is granted", async () => {
  const blockerReply = Promise.withResolvers<() => void>();
  const queued = Promise.withResolvers<void>();
  const enableStaging = Promise.withResolvers<void>();
  const aborter = new AbortController();
  const reserve = order.reserveCommitTurn;
  const hook = vi.spyOn(order, "reserveCommitTurn").mockImplementation((item) => {
    const turn = reserve(item);
    const grant = item.send!;
    item.send = (sequence) => {
      grant(sequence);
      aborter.abort();
    };
    queued.resolve();
    return turn;
  });
  let attempts = 0;
  try {
    await withPeer(
      async ({ client, scope, requests }) => {
        const adapter = makeDatomicStorageAdapter(client, scope);
        let stages = 0;
        const work = adapter.withTransaction(
          Effect.gen(function* () {
            if (++stages > 1) yield* Effect.promise(() => enableStaging.promise);
            yield* stage(adapter, "retry", 100);
          }),
          { replaySafe: true, hint: { commandId: "retry" } },
        );
        const result = Effect.runPromiseExit(work, { signal: aborter.signal });
        await vi.waitFor(() => expect(stages).toBe(2));
        const blocker = Effect.runPromiseExit(
          adapter.withTransaction(stage(adapter, "blocker", 150), {
            replaySafe: true,
            hint: { commandId: "blocker" },
          }),
        );
        const reply = await blockerReply.promise;
        try {
          enableStaging.resolve();
          await queued.promise;
          expect(names(requests)).toEqual(["retry", "blocker"]);
        } finally {
          reply();
        }
        expect(Exit.isSuccess(await blocker)).toBe(true);
        const outcome = await result;
        expect(Exit.isFailure(outcome) && Cause.hasInterrupts(outcome.cause)).toBe(true);
        expect(
          requests.filter(({ action }) => action === "release").map(({ body }) => body.handle),
        ).toEqual(["review-cut-1"]);
        expect(requests.filter(({ action }) => action === "operation")).toEqual([]);
        await Effect.runPromise(
          adapter.withTransaction(stage(adapter, "next", 300), { replaySafe: true }),
        );
        expect(names(requests)).toEqual(["retry", "blocker", "next"]);
      },
      (body, respond) => {
        if (body.claims[0]?.commandId === "blocker") blockerReply.resolve(respond);
        else if (body.claims[0]?.commandId === "retry" && ++attempts === 1) respond(pending);
        else respond();
      },
    );
  } finally {
    hook.mockRestore();
  }
});

it("withdrawing a middle turn leaves both the earlier and the later turns runnable in order", async () => {
  const lane = {};
  const head = order.registerCommit(10, lane);
  const withdrawn = order.registerCommit(20, lane);
  const next = order.registerCommit(30, lane);
  const withdrawnTurn = order.reserveCommitTurn(withdrawn);
  const nextTurn = order.reserveCommitTurn(next);
  const granted: string[] = [];
  void nextTurn.ready.then(() => granted.push("next"));
  withdrawnTurn.release();
  await Promise.resolve();
  expect(granted).toEqual([]);
  const headTurn = order.reserveCommitTurn(head);
  await headTurn.ready;
  granted.push("head");
  headTurn.release();
  await nextTurn.ready;
  nextTurn.release();
  expect(granted).toEqual(["head", "next"]);
});

// [DX-SDK4R] Why: the second send reaches the peer near the cutoff and is refused. Rejected: timing out a callback that never sends (only exercises the finalizer).
it("a second refusal near cutoff detaches its cut release", async () => {
  let refusedAt = 0;
  let staged = 0;
  let releaseFinished = 0;
  const released = Promise.withResolvers<void>();
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const work = adapter.withTransaction(
        Effect.gen(function* () {
          if (++staged === 2)
            yield* Effect.sleep(Math.max(0, refusedAt + 4_850 - performance.now()));
          yield* stage(adapter, "deadline", 100);
        }),
        { replaySafe: true },
      );
      const outcome = await Effect.runPromiseExit(work);
      const returned = performance.now();
      expect(failure(outcome)).toMatchObject({ cause: { status: 409, code: pending } });
      expect(names(requests)).toEqual(["deadline", "deadline"]);
      expect(returned - refusedAt).toBeGreaterThanOrEqual(4_950);
      expect(returned - refusedAt).toBeLessThan(5_080);
      await released.promise;
      expect(returned).toBeLessThan(releaseFinished);
      expect(
        requests.filter(({ action }) => action === "release").map(({ body }) => body.handle),
      ).toEqual(["review-cut-1", "review-cut-2"]);
    },
    (_body, respond) => {
      if (refusedAt === 0) refusedAt = performance.now();
      respond(pending);
    },
    {
      release: (handle, done) => {
        if (handle === "review-cut-2")
          setTimeout(() => {
            done();
            releaseFinished = performance.now();
            released.resolve();
          }, 230);
        else done();
      },
    },
  );
}, 8_000);

it.each([
  "no claim",
  "callback cannot replay",
  "claim without a journal",
  "different conflict",
  "option off",
])("returns the refusal without restarting: %s", async (shape) => {
  const code = shape === "different conflict" ? "UnrelatedConflict" : pending;
  let stages = 0;
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const work = adapter.withTransaction(
        Effect.gen(function* () {
          stages++;
          if (shape === "claim without a journal") {
            const instant = yield* adapter.transactionInstant!(100);
            yield* adapter.claimCommand("claim", "journal-free", instant);
            yield* adapter.nextCommitPosition();
          } else yield* stage(adapter, "one-send", 100, shape !== "no claim");
        }),
        { replaySafe: shape !== "callback cannot replay" },
      );
      const result = await Effect.runPromiseExit(work);
      expect(failure(result)).toMatchObject({
        message: `Datomic transaction was rejected (${code}, 409)`,
        cause: { code, status: 409, message: "Declaration pending" },
      });
      expect(stages).toBe(1);
      expect(sends(requests)).toHaveLength(1);
      if (shape === "no claim") expect(sends(requests)[0]?.claims).toEqual([]);
    },
    (_body, respond) => respond(code),
    { removal: shape !== "option off" },
  );
});

// [DX-SDK4R] Why: the 409 precedes the writer's release handler. Rejected: a fixture that auto-releases on every reply (masks an unreleased source cut).
it("a refused save without a command releases its snapshot", async () => {
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const result = await Effect.runPromiseExit(
        adapter.withTransaction(stage(adapter, "no-claim", 100, false), {
          replaySafe: true,
        }),
      );
      expect(failure(result)).toMatchObject({ cause: { status: 409, code: pending } });
      expect(sends(requests).map(({ handle }) => handle)).toEqual(["review-cut-1"]);
      await vi.waitFor(
        () =>
          expect(
            requests.filter(({ action }) => action === "release").map(({ body }) => body.handle),
          ).toEqual(["review-cut-1"]),
        { timeout: 400 },
      );
    },
    (_body, respond) => respond(pending),
  );
});

// [DX-SDK4R] Why: record the fiber's exit boundary as well as the sequence on the wire. Rejected: comparing request bodies alone (cannot measure interruption before dispatch).
it("option off defers abort in the send queue and keeps sequence order", async () => {
  const firstStaged = Promise.withResolvers<void>();
  const finishFirst = Promise.withResolvers<void>();
  const queued = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const aborter = new AbortController();
  const send = order.sendCommit;
  const hook = vi.spyOn(order, "sendCommit").mockImplementation((item, callback) => {
    const sending = send(item, callback);
    if (item.timestamp === 200) queued[0]!.resolve();
    if (item.timestamp === 300) queued[1]!.resolve();
    return sending;
  });
  try {
    await withPeer(
      async ({ client, scope, requests }) => {
        const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
        const save = (name: string, clock: number) =>
          adapter.withTransaction(stage(adapter, name, clock), { replaySafe: true });
        const first = Effect.runPromiseExit(
          adapter.withTransaction(
            stage(adapter, "first", 100).pipe(
              Effect.tap(() =>
                Effect.promise(() => {
                  firstStaged.resolve();
                  return finishFirst.promise;
                }),
              ),
            ),
            { replaySafe: true },
          ),
        );
        await firstStaged.promise;
        const middle = Effect.runPromiseExit(save("middle", 200), { signal: aborter.signal });
        await queued[0]!.promise;
        const last = Effect.runPromiseExit(save("last", 300));
        await queued[1]!.promise;
        try {
          aborter.abort();
          const finishedEarly = await Promise.race([
            middle.then(() => true),
            new Promise<false>((resolve) => setTimeout(() => resolve(false), 70)),
          ]);
          expect(finishedEarly).toBe(false);
          expect(names(requests)).toEqual([]);
        } finally {
          finishFirst.resolve();
        }
        const [firstExit, middleExit, lastExit] = await Promise.all([first, middle, last]);
        expect([firstExit, lastExit].every(Exit.isSuccess)).toBe(true);
        expect(Exit.isFailure(middleExit) && Cause.hasInterrupts(middleExit.cause)).toBe(true);
        expect(names(requests)).toEqual(["first", "middle", "last"]);
        expect(sends(requests).map(({ sendSequence }) => sendSequence)).toEqual([1, 2, 3]);
      },
      (_body, respond) => respond(),
      { removal: false },
    );
  } finally {
    hook.mockRestore();
  }
});

// [DX-SDK4R] Why: the parent remains in its original clock context after a child returns. Rejected: putting the ordinary write in a sibling (it gets a different frame).
it("an ordinary parent can continue staging after a clocked child returns", async () => {
  await withPeer(
    async ({ client, scope, requests }) => {
      const adapter = makeDatomicStorageAdapter(client, scope, { optimisticCommits: false });
      const fixed = withDatomicImportClock(
        scope,
        42,
        adapter.withTransaction(stage(adapter, "child", 100), { replaySafe: true }),
      );
      const result = await Effect.runPromiseExit(
        adapter.withTransaction(fixed.pipe(Effect.andThen(stage(adapter, "parent", 200))), {
          replaySafe: true,
        }),
      );
      expect({
        error: failure(result),
        clocks: sends(requests).map(({ claims }) => claims.map(({ timestamp }) => timestamp)),
      }).toEqual({ error: undefined, clocks: [[42, 200]] });
    },
    (_body, respond) => respond(),
  );
});
