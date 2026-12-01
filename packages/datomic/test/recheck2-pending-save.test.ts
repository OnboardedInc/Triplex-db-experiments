import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { SocketAddress } from "node:net";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { Cause, Effect, Exit, Fiber, Option } from "effect";
import { expect, it, vi } from "vitest";
import * as CommitOrder from "../src/CommitOrder.js";
import { DatomicClient, makeDatomicStorageAdapter, withDatomicImportClock } from "../src/index.js";
import { CurrentTransactions, ImportClock } from "../src/TransactionContext.js";

type Wire = {
  operationId: string;
  attemptId: string;
  handle?: string;
  sendSequence?: number;
  replaySafe: boolean;
  release: boolean;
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
  json(response, {
    operationId: wire.operationId,
    position: long(wire.position),
    t: long(60),
    delta: 0,
    datoms: 1,
  });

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
    optimistic?: boolean;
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
        return json(response, {
          handle: `cut-${++cut}`,
          position: long(20 + cut),
          t: long(50),
          claim: null,
          rows: [],
        });
      case "claim":
        return json(response, { txId: null });
      case "transact":
        sends.push(body);
        return options.transact
          ? options.transact(response, body, sends.length)
          : committed(response, body);
      case "release":
        return options.release
          ? options.release(response, body)
          : json(response, { released: true });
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
    optimisticCommits: options.optimistic ?? false,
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

function stage(adapter: Adapter, commandId: string, now: number, withClaim = true) {
  return Effect.gen(function* () {
    const instant = yield* adapter.transactionInstant!(now);
    const tx = `case-${commandId}`;
    if (withClaim) {
      const claim = yield* adapter.claimCommand(commandId, tx, instant);
      if (claim !== null)
        return yield* Effect.fail(new WriteError({ message: "Unexpected existing claim" }));
    }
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
    await Effect.runPromise(
      frame(
        adapter,
        Effect.gen(function* () {
          yield* clocked(peer, 42, frame(adapter, stage(adapter, "child", 100)));
          yield* stage(adapter, "parent", 200);
        }),
      ),
    );
    expect(sends.map(clocks)).toEqual([[42, 200]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("keeps the fixed parent clock across an unclocked child", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    await Effect.runPromise(
      clocked(
        peer,
        42,
        frame(
          adapter,
          Effect.gen(function* () {
            yield* stage(adapter, "parent-first", 100);
            yield* frame(adapter, stage(adapter, "child", 200)).pipe(
              Effect.provideService(ImportClock, undefined),
            );
            yield* stage(adapter, "parent-last", 300);
          }),
        ),
      ),
    );
    expect(sends.map(clocks)).toEqual([[42, 200, 42]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("refuses mismatched sibling and direct fixed clocks with the same typed error", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    const saves = (nested: boolean) =>
      frame(
        adapter,
        Effect.gen(function* () {
          const first = stage(adapter, "first", 100);
          const second = stage(adapter, "second", 200);
          yield* clocked(peer, 42, nested ? frame(adapter, first) : first);
          yield* clocked(peer, 43, nested ? frame(adapter, second) : second);
        }),
      );
    const direct = failure(await Effect.runPromiseExit(saves(false)));
    const sibling = failure(await Effect.runPromiseExit(saves(true)));
    expect(direct).toMatchObject({
      cause: { message: expect.stringContaining("Source record clock conflicts") },
    });
    expect(sibling).toMatchObject({
      message: direct?.message,
      cause: { message: "Source record clock conflicts with target scope or transaction" },
    });
    expect(sends).toEqual([]);
  });
});

it("carries a grandchild clock to the wire without retrying pending", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const outcome = await Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            yield* frame(
              adapter,
              Effect.gen(function* () {
                yield* clocked(peer, 42, frame(adapter, stage(adapter, "leaf", 100)));
                yield* stage(adapter, "middle", 200);
              }),
            );
            yield* stage(adapter, "parent", 300);
          }),
        ),
      );
      expect(failure(outcome)).toMatchObject({
        cause: { code: "ProtectedAttributePending", status: 409 },
      });
      expect(sends.map(clocks)).toEqual([[42, 200, 300]]);
      expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
    },
    { transact: pending },
  );
});

it("drops a fixed grandchild clock when its enclosing savepoint rolls back", async () => {
  await withPeer(async (peer) => {
    const { adapter, sends } = peer;
    const rollback = new WriteError({ message: "Rollback case" });
    await Effect.runPromise(
      frame(
        adapter,
        Effect.gen(function* () {
          const child = yield* Effect.exit(
            frame(
              adapter,
              Effect.gen(function* () {
                yield* clocked(peer, 42, frame(adapter, stage(adapter, "leaf", 100)));
                const [state] = (yield* CurrentTransactions).values();
                expect(state?.frameImportInstant).toBe(42);
                return yield* Effect.fail(rollback);
              }),
            ),
          );
          expect(failure(child)).toBe(rollback);
          yield* clocked(peer, 43, frame(adapter, stage(adapter, "survivor", 200)));
          yield* stage(adapter, "parent", 300);
        }),
      ),
    );
    expect(sends.map(clocks)).toEqual([[43, 300]]);
    expect(sends.map((wire) => wire.replaySafe)).toEqual([false]);
  });
});

it("records that a fixed frame still takes the separate serialization retry", async () => {
  let staged = 0;
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      await Effect.runPromise(
        frame(
          adapter,
          Effect.gen(function* () {
            staged++;
            yield* clocked(peer, 42, frame(adapter, stage(adapter, "child", 100)));
            const [state] = (yield* CurrentTransactions).values();
            expect(state).toMatchObject({ frameImportInstant: 42, replaySafe: true });
          }),
        ),
      );
      expect(staged).toBe(2);
      expect(sends.map(clocks)).toEqual([[42], [42]]);
      expect(sends.map((wire) => wire.replaySafe)).toEqual([false, false]);
    },
    {
      transact: (res, wire, index) => {
        if (index === 1) json(res, { code: "CasConflict", message: "Source changed" }, 409);
        else committed(res, wire);
      },
    },
  );
});

const rollback = new WriteError({ message: "Rollback case" });
const base = process.env["DX_SDK5R_BASE"] === "1";
const sentCommands = (sends: Wire[]) => sends.map(({ claims }) => claims[0]?.commandId);
const sequences = (sends: Wire[]) => sends.map(({ sendSequence }) => sendSequence);
const waitFor = (gate: PromiseWithResolvers<void>) => Effect.promise(() => gate.promise);
const signal = (gate: PromiseWithResolvers<void>) => Effect.sync(() => gate.resolve());
const latch = () => Promise.withResolvers<void>();
const queueEmpty = ({ client }: Peer, nextSequence: number) =>
  expect(() => CommitOrder.resumeCommitOrder(client, nextSequence)).not.toThrow();

async function stagedSave(
  peer: Peer,
  command: string,
  instant: number,
  proceed: PromiseWithResolvers<void>,
) {
  const ready = latch();
  const outcome = Effect.runPromiseExit(
    frame(
      peer.adapter,
      Effect.gen(function* () {
        yield* stage(peer.adapter, command, instant);
        yield* signal(ready);
        yield* waitFor(proceed);
      }),
    ),
  );
  await ready.promise;
  return { outcome };
}

// [DX-SDK5R] Why: give each save an allocated clock before any request can be sent.
// Rejected: starting saves with timers (a scheduler delay can change the intended order).
it("orders three option-off saves after the middle child rolls back", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const firstGo = latch();
      const middleReady = latch();
      const middleGo = latch();
      const lastGo = latch();
      const first = await stagedSave(peer, "first", 100, firstGo);
      const middle = Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            const child = frame(
              adapter,
              stage(adapter, "discarded", 50).pipe(Effect.andThen(Effect.fail(rollback))),
            );
            expect(failure(yield* Effect.exit(clocked(peer, 50, child)))).toBe(rollback);
            yield* stage(adapter, "middle", 200);
            yield* signal(middleReady);
            yield* waitFor(middleGo);
          }),
        ),
      );
      await middleReady.promise;
      const last = await stagedSave(peer, "last", 300, lastGo);
      try {
        lastGo.resolve();
        middleGo.resolve();
        if (base) await middle;
      } finally {
        firstGo.resolve();
      }
      expect(
        (await Promise.all([first.outcome, middle, last.outcome])).map(({ _tag }) => _tag),
      ).toEqual(["Success", "Success", "Success"]);
      expect(sentCommands(sends)).toEqual(
        base ? ["middle", "first", "last"] : ["first", "middle", "last"],
      );
      expect(sequences(sends)).toEqual([1, 2, 3]);
      queueEmpty(peer, 4);
    },
    { removal: false },
  );
});

it.each(["rollback", "exception"] as const)(
  "wakes a waiting save once after child %s",
  async (mode) => {
    await withPeer(
      async (peer) => {
        const { adapter, sends, client } = peer;
        const held = latch();
        const failChild = latch();
        const parentPaused = latch();
        const finishParent = latch();
        const sendCommit = vi.spyOn(CommitOrder, "sendCommit");
        const exception = new Error("Child callback threw");
        const holder = Effect.runPromiseExit(
          frame(
            adapter,
            Effect.gen(function* () {
              const outcome = yield* Effect.exit(
                frame(
                  adapter,
                  Effect.gen(function* () {
                    yield* stage(adapter, "discarded", 100);
                    yield* signal(held);
                    yield* waitFor(failChild);
                    if (mode === "exception")
                      return yield* Effect.sync(() => {
                        throw exception;
                      });
                    return yield* Effect.fail(rollback);
                  }),
                ),
              );
              if (mode === "exception") {
                expect(Exit.isFailure(outcome) && Cause.hasDies(outcome.cause)).toBe(true);
              } else {
                expect(failure(outcome)).toBe(rollback);
              }
              yield* signal(parentPaused);
              yield* waitFor(finishParent);
            }),
          ),
        );
        let waiter: Promise<Exit.Exit<void, WriteError>> | undefined;
        try {
          await held.promise;
          waiter = Effect.runPromiseExit(frame(adapter, stage(adapter, "waiter", 200)));
          await vi.waitFor(() => expect(sendCommit).toHaveBeenCalledTimes(1));
          expect(() => CommitOrder.resumeCommitOrder(client, 1)).toThrow(
            "Settle the client suffix",
          );
          expect(sends).toEqual([]);
          failChild.resolve();
          await parentPaused.promise;
          expect(Exit.isSuccess(await waiter)).toBe(true);
          expect(sentCommands(sends)).toEqual(["waiter"]);
          queueEmpty(peer, 2);
        } finally {
          failChild.resolve();
          finishParent.resolve();
          sendCommit.mockRestore();
          await Promise.all([holder, waiter]);
        }
        expect(Exit.isSuccess(await holder)).toBe(true);
        expect(sequences(sends)).toEqual([1]);
        queueEmpty(peer, 2);
      },
      { removal: false },
    );
  },
);

it("clears a merged ticket when its parent is interrupted, then lets a later save send", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends, client } = peer;
      const merged = latch();
      const controller = new AbortController();
      const holder = Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            yield* frame(adapter, stage(adapter, "discarded", 100));
            yield* signal(merged);
            yield* Effect.never;
          }),
        ),
        { signal: controller.signal },
      );
      await merged.promise;
      try {
        expect(() => CommitOrder.resumeCommitOrder(client, 1)).toThrow("Settle the client suffix");
      } finally {
        controller.abort();
      }
      const outcome = await holder;
      expect(Exit.isFailure(outcome) && Cause.hasInterrupts(outcome.cause)).toBe(true);
      expect(sends).toEqual([]);
      queueEmpty(peer, 1);
      await Effect.runPromise(frame(adapter, stage(adapter, "later", 200)));
      expect(sentCommands(sends)).toEqual(["later"]);
      expect(sequences(sends)).toEqual([1]);
      queueEmpty(peer, 2);
    },
    { removal: false },
  );
});

it("preserves option-off order when a merged child owns the only early ticket", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const merged = latch();
      const proceed = latch();
      const sendCommit = vi.spyOn(CommitOrder, "sendCommit");
      const first = Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            yield* frame(adapter, stage(adapter, "first", 100));
            yield* signal(merged);
            yield* waitFor(proceed);
          }),
        ),
      );
      await merged.promise;
      const second = Effect.runPromiseExit(frame(adapter, stage(adapter, "second", 200)));
      try {
        await vi.waitFor(() => expect(sendCommit).toHaveBeenCalledTimes(1));
        expect(sends).toEqual([]);
      } finally {
        proceed.resolve();
        sendCommit.mockRestore();
      }
      expect((await Promise.all([first, second])).map(({ _tag }) => _tag)).toEqual([
        "Success",
        "Success",
      ]);
      expect(sentCommands(sends)).toEqual(["first", "second"]);
      expect(sequences(sends)).toEqual([1, 2]);
      queueEmpty(peer, 3);
    },
    { removal: false },
  );
});

it("compares option-off order when the parent allocates a later ticket before its child merges", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const childStaged = latch();
      const allocateParent = latch();
      const parentClocked = latch();
      const merge = latch();
      const sendCommit = vi.spyOn(CommitOrder, "sendCommit");
      const first = Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            const child = yield* Effect.forkChild(
              frame(
                adapter,
                Effect.gen(function* () {
                  yield* stage(adapter, "child", 100);
                  yield* signal(childStaged);
                  yield* waitFor(merge);
                }),
              ),
            );
            yield* waitFor(allocateParent);
            yield* adapter.transactionInstant!(300);
            yield* signal(parentClocked);
            yield* Fiber.join(child);
          }),
        ),
      );
      await childStaged.promise;
      const other = Effect.runPromiseExit(frame(adapter, stage(adapter, "other", 200)));
      try {
        await vi.waitFor(() => expect(sendCommit).toHaveBeenCalledTimes(1));
        expect(sends).toEqual([]);
        allocateParent.resolve();
        await parentClocked.promise;
      } finally {
        allocateParent.resolve();
        merge.resolve();
        sendCommit.mockRestore();
      }
      expect((await Promise.all([first, other])).map(({ _tag }) => _tag)).toEqual([
        "Success",
        "Success",
      ]);
      expect(sentCommands(sends)).toEqual(base ? ["child", "other"] : ["other", "child"]);
      expect(sequences(sends)).toEqual([1, 2]);
      queueEmpty(peer, 3);
    },
    { removal: false },
  );
});

it("compares option-off strict clock allocation while a child is still staging", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      await Effect.runPromise(adapter.initialize());
      const childStaged = latch();
      const merge = latch();
      const outcome = await Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            const child = yield* Effect.forkChild(
              frame(
                adapter,
                Effect.gen(function* () {
                  yield* stage(adapter, "child", 100);
                  yield* signal(childStaged);
                  yield* waitFor(merge);
                }),
              ),
            );
            yield* waitFor(childStaged);
            const clock = yield* adapter.transactionInstant!(300);
            yield* signal(merge);
            yield* Fiber.join(child);
            return clock;
          }),
        ),
      );
      if (base) {
        expect(outcome).toMatchObject({ _tag: "Success", value: 100 });
        expect(sends.map(clocks)).toEqual([[100]]);
      } else {
        expect(failure(outcome)).toMatchObject({
          message:
            "Concurrent nested Datomic callbacks changed the savepoint; callback was not replayed",
        });
        expect(sends).toEqual([]);
      }
      queueEmpty(peer, base ? 2 : 1);
    },
    { removal: false, strict: true },
  );
});

const typedPending = { cause: { status: 409, code: "ProtectedAttributePending" } };

// [DX-SDK5R] Why: distinguish an explicit release request from the release flag on the save.
// Rejected: checking the total alone (a duplicate or another cut could satisfy a count).
it.each(["fixed clock", "no claim"] as const)(
  "releases exactly one held cut on final pending (%s)",
  async (mode) => {
    await withPeer(
      async (peer) => {
        const { adapter, sends, requests } = peer;
        const normal = frame(adapter, stage(adapter, "final", 100, mode !== "no claim"));
        const work = mode === "fixed clock" ? clocked(peer, 42, normal) : normal;
        expect(failure(await Effect.runPromiseExit(work))).toMatchObject(typedPending);
        expect(sends.map(({ handle, release }) => ({ handle, release }))).toEqual([
          { handle: "cut-1", release: true },
        ]);
        expect(releases(peer)).toEqual(["cut-1"]);
        expect(requests.at(-1)?.action).toBe("release");
        queueEmpty(peer, 1);
      },
      { transact: pending },
    );
  },
);

it("releases each refused retry cut once and uses the commit flag for the accepted cut", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, requests, sends } = peer;
      await Effect.runPromise(frame(adapter, stage(adapter, "retry", 100)));
      expect(sends.map(({ handle, release, replaySafe }) => [handle, release, replaySafe])).toEqual(
        [
          ["cut-1", true, true],
          ["cut-2", true, true],
          ["cut-3", true, true],
        ],
      );
      expect(releases(peer)).toEqual(["cut-1", "cut-2"]);
      expect(
        requests.filter(({ action }) => action !== "claim").map(({ action }) => action),
      ).toEqual([
        "snapshot",
        "transact",
        "release",
        "snapshot",
        "transact",
        "release",
        "snapshot",
        "transact",
      ]);
      expect(new Set(sends.map(({ operationId }) => operationId)).size).toBe(1);
      expect(new Set(sends.map(({ attemptId }) => attemptId)).size).toBe(3);
      queueEmpty(peer, 1);
    },
    {
      transact: (res, wire, index) => {
        if (index < 3) pending(res);
        else committed(res, wire);
      },
    },
  );
});

it.each(["failure", "no reply"] as const)(
  "preserves the original pending error when release returns %s",
  async (mode) => {
    let releaseResponse: ServerResponse | undefined;
    await withPeer(
      async (peer) => {
        const { adapter, sends } = peer;
        const outcome = await Effect.runPromiseExit(
          frame(adapter, stage(adapter, "terminal", 100, false)),
        );
        expect(failure(outcome)).toMatchObject({
          message: "Datomic transaction was rejected (ProtectedAttributePending, 409)",
          ...typedPending,
        });
        expect(sends.map(({ handle }) => handle)).toEqual(["cut-1"]);
        expect(releases(peer)).toEqual(["cut-1"]);
        if (mode === "no reply") expect(releaseResponse?.writableEnded).toBe(false);
        queueEmpty(peer, 1);
      },
      {
        transact: pending,
        release: (res) => {
          releaseResponse = res;
          if (mode === "failure")
            json(res, { code: "ReleaseUnavailable", message: "Release unavailable" }, 503);
        },
      },
    );
  },
);

it("releases only the refused cut while another save still holds its own cut", async () => {
  const released = new Set<string>();
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const otherHasCut = latch();
      const finishOther = latch();
      const other = Effect.runPromiseExit(
        frame(
          adapter,
          Effect.gen(function* () {
            yield* signal(otherHasCut);
            yield* waitFor(finishOther);
            yield* stage(adapter, "other", 200);
          }),
        ),
      );
      await otherHasCut.promise;
      try {
        const refused = frame(adapter, stage(adapter, "refused", 100, false));
        expect(failure(await Effect.runPromiseExit(refused))).toMatchObject(typedPending);
        expect(releases(peer)).toEqual(["cut-2"]);
        expect(sends.map(({ handle }) => handle)).toEqual(["cut-2"]);
      } finally {
        finishOther.resolve();
        await other;
      }
      expect(Exit.isSuccess(await other)).toBe(true);
      expect(sends.map(({ handle }) => handle)).toEqual(["cut-2", "cut-1"]);
      expect(releases(peer)).toEqual(["cut-2"]);
      queueEmpty(peer, 1);
    },
    {
      transact: (res, wire) => {
        if (wire.handle === "cut-2") pending(res);
        else if (wire.handle && !released.has(wire.handle)) committed(res, wire);
        else json(res, { code: "UnknownCut", message: "Cut was already released" }, 400);
      },
      release: (res, wire) => {
        if (wire.handle) released.add(wire.handle);
        json(res, { released: true });
      },
    },
  );
});

it("sends no release on a final optimistic refusal with no held cut", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends, requests } = peer;
      const work = adapter.withTransaction(stage(adapter, "optimistic", 100, false), {
        replaySafe: true,
        hint: {},
      });
      expect(failure(await Effect.runPromiseExit(work))).toMatchObject(typedPending);
      expect(sends.map(({ handle }) => handle)).toEqual([undefined]);
      expect(requests.map(({ action }) => action)).toEqual(["transact"]);
      queueEmpty(peer, 1);
    },
    { optimistic: true, transact: pending },
  );
});

it("keeps option-off frame clock behavior equal to the base", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      await Effect.runPromise(
        frame(
          adapter,
          Effect.gen(function* () {
            yield* clocked(peer, 42, frame(adapter, stage(adapter, "child", 100)));
            yield* clocked(peer, 43, frame(adapter, stage(adapter, "sibling", 100)));
            yield* stage(adapter, "parent", 200);
          }),
        ),
      );
      await Effect.runPromise(clocked(peer, 44, frame(adapter, stage(adapter, "direct", 300))));
      expect(sends.map(clocks)).toEqual([[42, 43, 200], [44]]);
      expect(sends.map(({ replaySafe }) => replaySafe)).toEqual([true, false]);
      queueEmpty(peer, 3);
    },
    { removal: false },
  );
});

it("keeps option-off refusal and unsent-cut cleanup equal to the base", async () => {
  await withPeer(
    async (peer) => {
      const { adapter, sends } = peer;
      const refused = frame(adapter, stage(adapter, "refused", 100));
      expect(failure(await Effect.runPromiseExit(refused))).toMatchObject(typedPending);
      expect(sends.map(({ handle, sendSequence }) => [handle, sendSequence])).toEqual([
        ["cut-1", 1],
      ]);
      expect(releases(peer)).toEqual([]);
      const unsent = frame(
        adapter,
        stage(adapter, "unsent", 200).pipe(Effect.andThen(Effect.fail(rollback))),
      );
      expect(failure(await Effect.runPromiseExit(unsent))).toBe(rollback);
      expect(sends).toHaveLength(1);
      expect(releases(peer)).toEqual(["cut-2"]);
      queueEmpty(peer, 2);
    },
    { removal: false, transact: pending },
  );
});
