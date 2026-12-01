import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { SocketAddress } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { Cause, Effect, Exit, Option } from "effect";
import { expect, it, vi } from "vitest";
import {
  DatomicClient,
  makeDatomicStorageAdapter,
  withDatomicErasureSequence,
  withDatomicImportClock,
} from "../src/index.js";
import { databaseName } from "../src/scopeName.js";

type Claim = { commandId: string; txId: string; timestamp: number };
type Wire = {
  operationId: string;
  attemptId: string;
  position: number;
  sourceK: number | null;
  frameSourceK?: number | null;
  replaySafe: boolean;
  claims: Claim[];
  entities: string[];
  newIds: string[];
  handle?: string;
  removalSeen?: number;
  erasureSeq?: number;
  erasureReplay?: boolean;
  erasureSourceDatabase?: string;
  erasureAccounts?: string[];
  sendSequence?: number;
};
type Request = { path: string; body: Wire; at: number };
const scope = DatabaseScope.test("import-history-sdk-review");
const long = (n: number) => ({ t: "long", v: String(n) });
const refused = { code: "ProtectedAttributePending", message: "Declaration pending" };

function json(res: ServerResponse, payload: object, status = 200) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(payload));
}

function pending(res: ServerResponse, delay = "0") {
  res.setHeader("Retry-After", delay);
  json(res, refused, 409);
}

function receipt(body: Wire) {
  return {
    status: "committed",
    operationId: body.operationId,
    txId: body.claims[0]?.txId,
    position: long(60),
    t: long(70),
    delta: 60 - body.position,
    datoms: 1,
  };
}

async function withPeer(
  handle: (request: Request, res: ServerResponse, n: number) => void,
  test: (client: DatomicClient, requests: Request[]) => Promise<void>,
  options: { releaseMs?: number; onReleaseReply?: () => void; perAccountRemoval?: boolean } = {},
) {
  const requests: Request[] = [];
  let snapshot = 0;
  let submits = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const path = req.url ?? "";
    const raw = Buffer.concat(chunks).toString("utf8");
    const request = {
      path,
      body: raw ? (JSON.parse(raw) as Wire) : ({} as Wire),
      at: performance.now(),
    };
    requests.push(request);
    if (path.endsWith("/snapshot") || path.endsWith("/begin")) {
      snapshot++;
      res.setHeader("x-triplex-removal-stamp", String(10 + snapshot));
      json(res, {
        handle: `cut-${snapshot}`,
        position: long(20 + snapshot),
        t: long(50),
        claim: null,
        rows: [],
      });
    } else if (path.endsWith("/release")) {
      if (options.releaseMs) await sleep(options.releaseMs);
      json(res, { released: true });
      options.onReleaseReply?.();
    } else if (path.endsWith("/claim")) {
      json(res, { txId: null });
    } else {
      handle(request, res, path.endsWith("/transact") ? ++submits : submits);
    }
  });
  server.listen(0, new SocketAddress({ family: "ipv4" }).address);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing review peer address");
  const client = new DatomicClient(`http://${address.address}:${address.port}`, 2_000, undefined, {
    perAccountRemoval: options.perAccountRemoval ?? true,
  });
  try {
    await test(client, requests);
  } finally {
    client.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

const requestsTo = (requests: Request[], action: string) =>
  requests.filter(({ path }) => path.split("/")[4] === action);
const adapterFor = (client: DatomicClient) =>
  makeDatomicStorageAdapter(client, scope, { resolutionTimeoutMs: 2_500 });
type Adapter = ReturnType<typeof adapterFor>;

function stage(
  adapter: Adapter,
  commandId: string,
  subjects: readonly string[],
  txId: string,
  clock = 100,
) {
  return Effect.gen(function* () {
    const timestamp = yield* adapter.transactionInstant!(clock);
    const claim = yield* adapter.claimCommand(commandId, txId, timestamp);
    if (claim !== null)
      return yield* Effect.fail(new WriteError({ message: `Already stored as ${claim}` }));
    const position = yield* adapter.nextCommitPosition();
    for (const [index, subject] of subjects.entries()) {
      yield* adapter.insert(
        {
          entityId: EntityId.make(subject),
          attribute: ":pending",
          value: { type: "number", value: 3 },
        },
        txId,
        timestamp,
        `${txId}-${index}`,
        position,
      );
    }
    yield* adapter.insert(
      {
        entityId: EntityId.make(txId),
        entityType: "_Transaction",
        attribute: ":_tx/actor",
        value: { type: "string", value: "review" },
      },
      txId,
      timestamp,
      `${txId}-journal`,
      position,
    );
    return { txId, position };
  });
}

const save = (adapter: Adapter, commandId = "command", subjects = ["acct/a/first"]) => {
  let stageCount = 0;
  return adapter.withTransaction(
    Effect.suspend(() =>
      stage(adapter, commandId, subjects, `review-tx-${commandId}-${++stageCount}`),
    ),
    { replaySafe: true, hint: { commandId } },
  );
};

function failureOf<A, E>(outcome: Exit.Exit<A, E>) {
  return Exit.isFailure(outcome)
    ? Option.getOrUndefined(Cause.findErrorOption(outcome.cause))
    : undefined;
}

// [DX-SDK3] Why: any fixed-clock child makes the physical save ineligible to replay.
// Rejected: testing a lone child only (a later ordinary child can drop the fixed clock).
it.each(["fixed", "fixed then ordinary", "ordinary then fixed"])(
  "sends the physical save once with the fixed clock (%s)",
  async (order) => {
    await withPeer(
      ({ body }, res, n) => {
        if (n === 1) pending(res);
        else json(res, receipt(body));
      },
      async (client, requests) => {
        const adapter = adapterFor(client);
        const imported = withDatomicImportClock(scope, 42, save(adapter));
        const ordinary = save(adapter, "ordinary");
        const work = adapter.withTransaction(
          Effect.gen(function* () {
            if (order === "ordinary then fixed") yield* ordinary;
            yield* imported;
            if (order === "fixed then ordinary") yield* ordinary;
          }),
          { replaySafe: true },
        );
        const outcome = await Effect.runPromiseExit(work);
        const sends = requestsTo(requests, "transact").map(({ body }) => body);
        expect(sends.map((body) => body.replaySafe)).toEqual([false]);
        expect(sends[0]?.claims.find(({ commandId }) => commandId === "command")?.timestamp).toBe(
          42,
        );
        expect(sends[0]?.claims).toHaveLength(order === "fixed" ? 1 : 2);
        expect(failureOf(outcome)).toMatchObject({ cause: { status: 409, code: refused.code } });
      },
    );
  },
);

it("refuses different fixed clocks in sibling savepoints before submission", async () => {
  await withPeer(
    ({ body }, res) => json(res, receipt(body)),
    async (client, requests) => {
      const adapter = adapterFor(client);
      const work = adapter.withTransaction(
        Effect.gen(function* () {
          yield* withDatomicImportClock(scope, 42, save(adapter));
          yield* withDatomicImportClock(scope, 43, save(adapter, "other"));
        }),
        { replaySafe: true },
      );
      const outcome = await Effect.runPromiseExit(work);
      expect(requestsTo(requests, "transact")).toHaveLength(0);
      expect(failureOf(outcome)).toMatchObject({
        cause: { message: "Source record clock conflicts with target scope or transaction" },
      });
    },
  );
});

// [DX-SDK3] Why: a retry must keep the source ticket it began with, including an explicitly absent ticket.
// Rejected: one ticket in the fixture (would miss a retry borrowing the predecessor's active ticket).
it.each([true, false])(
  "keeps the caller's complete source ticket on a queued retry (ticket=%s)",
  async (ticketed) => {
    let replyToOtherSave: () => void = () => {
      throw new Error("Other save did not reach the peer");
    };
    await withPeer(
      ({ body }, res, n) => {
        if (n === 1) pending(res, "1");
        else if (n === 2) replyToOtherSave = () => json(res, receipt(body));
        else json(res, receipt(body));
      },
      async (client, requests) => {
        const sourceDatabase = databaseName(scope);
        client.removalStamps.set(sourceDatabase, 4);
        const adapter = adapterFor(client);
        const run = () => Effect.runPromise(save(adapter));
        const retrying = ticketed
          ? withDatomicErasureSequence(7, run, true, sourceDatabase, ["a"])
          : run();
        await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(1));
        const other = withDatomicErasureSequence(
          9,
          () => Effect.runPromise(save(adapter, "other", ["acct/b/subject"])),
          false,
          sourceDatabase,
          ["b"],
        );
        try {
          await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(2));
          await vi.waitFor(() => expect(requestsTo(requests, "begin")).toHaveLength(1), {
            timeout: 1_500,
          });
          await sleep(30);
          expect(requestsTo(requests, "transact")).toHaveLength(2);
        } finally {
          replyToOtherSave();
          await Promise.all([retrying, other]);
        }
        const [first, intervening, retry] = requestsTo(requests, "transact").map(
          ({ body }) => body,
        );
        expect(intervening).toMatchObject({ erasureSeq: 9, erasureAccounts: ["b"] });
        expect(first?.claims[0]?.commandId).toBe("command");
        expect(retry).toMatchObject({
          operationId: first?.operationId,
          removalSeen: 4,
          sourceK: 21,
        });
        const expected = ticketed
          ? {
              erasureSeq: 7,
              erasureReplay: true,
              erasureSourceDatabase: sourceDatabase,
              erasureAccounts: ["a"],
            }
          : {
              erasureSeq: undefined,
              erasureReplay: undefined,
              erasureSourceDatabase: undefined,
              erasureAccounts: undefined,
            };
        for (const field of Object.keys(expected) as (keyof typeof expected)[]) {
          expect(first?.[field]).toEqual(expected[field]);
          expect(retry?.[field]).toEqual(expected[field]);
        }
      },
    );
  },
);

// [DX-SDK3] Why: an interrupted retry cannot submit from a predecessor's completion callback.
// Rejected: aborting during the retry delay (the send ticket has not arrived in the queue).
it.each(["abort", "timeout"])(
  "withdraws a queued retry on caller %s and releases its cut",
  async (how) => {
    const aborter = new AbortController();
    const timeoutMs = 1_750;
    let replyToOtherSave: () => void = () => {
      throw new Error("Other save did not reach the peer");
    };
    await withPeer(
      ({ body }, res, n) => {
        if (n === 1) pending(res, "1");
        else if (n === 2) replyToOtherSave = () => json(res, receipt(body));
        else json(res, receipt(body));
      },
      async (client, requests) => {
        const adapter = adapterFor(client);
        const work = save(adapter);
        const started = performance.now();
        const retrying = Effect.runPromiseExit(
          how === "timeout" ? work.pipe(Effect.timeout(timeoutMs)) : work,
          { signal: aborter.signal },
        );
        await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(1));
        const other = Effect.runPromise(save(adapter, "other"));
        let completedBeforePredecessor = false;
        try {
          await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(2));
          await vi.waitFor(() => expect(requestsTo(requests, "begin")).toHaveLength(1), {
            timeout: 1_500,
          });
          await sleep(40);
          expect(requestsTo(requests, "transact")).toHaveLength(2);
          if (how === "abort") aborter.abort();
          const wait =
            how === "abort" ? 250 : Math.max(250, started + timeoutMs + 250 - performance.now());
          completedBeforePredecessor = await Promise.race([
            retrying.then(() => true),
            sleep(wait, false),
          ]);
        } finally {
          replyToOtherSave();
          await other;
        }
        const outcome = await retrying;
        expect(Exit.isFailure(outcome)).toBe(true);
        expect(
          requestsTo(requests, "transact").map(({ body }) => body.claims[0]?.commandId),
        ).toEqual(["command", "other"]);
        expect(completedBeforePredecessor).toBe(true);
        expect(requestsTo(requests, "release").map(({ body }) => body.handle)).toEqual(["cut-1"]);
        expect(requestsTo(requests, "operation")).toHaveLength(0);
        await Effect.runPromise(save(adapter, "next"));
        expect(requestsTo(requests, "transact").at(-1)?.body.claims[0]?.commandId).toBe("next");
      },
    );
  },
);

it("resolves a dispatched retry even when the caller aborts before its reply", async () => {
  const aborter = new AbortController();
  let submitted: Wire | undefined;
  let dropReply: (() => void) | undefined;
  let replyToLookup: (() => void) | undefined;
  await withPeer(
    ({ path, body }, res, n) => {
      if (path.endsWith("/transact")) {
        if (n === 1) pending(res);
        else {
          submitted = body;
          dropReply = () => res.destroy();
        }
      } else if (path.endsWith(`/operation/${submitted?.operationId}`)) {
        replyToLookup = () => json(res, receipt(submitted!));
      } else {
        json(res, { code: "UnexpectedRoute" }, 400);
      }
    },
    async (client, requests) => {
      const adapter = adapterFor(client);
      const retrying = Effect.runPromiseExit(save(adapter), { signal: aborter.signal });
      try {
        await vi.waitFor(() => expect(dropReply).toBeDefined());
        aborter.abort();
        dropReply!();
        await vi.waitFor(() => expect(replyToLookup).toBeDefined());
        expect(await Promise.race([retrying.then(() => true), sleep(50, false)])).toBe(false);
      } finally {
        replyToLookup?.();
      }
      expect(Exit.isFailure(await retrying)).toBe(true);
      expect(requestsTo(requests, "transact")).toHaveLength(2);
      expect(requestsTo(requests, "operation")).toHaveLength(1);
    },
  );
});

it("returns the pending refusal at the cutoff while the cut release finishes", async () => {
  let stages = 0;
  let releaseRepliedAt: number | undefined;
  await withPeer(
    (_request, res) => pending(res),
    async (client, requests) => {
      const adapter = adapterFor(client);
      const work = adapter.withTransaction(
        Effect.suspend(() =>
          ++stages === 1 ? stage(adapter, "command", ["acct/a/first"], "cutoff-tx") : Effect.never,
        ),
        { replaySafe: true, hint: { commandId: "command" } },
      );
      const result = await Effect.runPromiseExit(work);
      const completed = performance.now();
      expect(failureOf(result)).toMatchObject({ cause: { status: 409, code: refused.code } });
      expect(stages).toBe(2);
      await vi.waitFor(() => expect(releaseRepliedAt).toBeDefined());
      expect(completed).toBeLessThan(releaseRepliedAt!);
      expect(requests.map(({ path }) => path.split("/")[4])).toEqual([
        "transact",
        "begin",
        "release",
      ]);
      expect(requestsTo(requests, "release")[0]?.body.handle).toBe("cut-1");
      const elapsed = completed - requests[0]!.at;
      expect(elapsed).toBeGreaterThanOrEqual(4_950);
      expect(elapsed).toBeLessThan(5_130);
    },
    {
      releaseMs: 220,
      onReleaseReply: () => {
        releaseRepliedAt = performance.now();
      },
    },
  );
}, 8_000);

// [DX-SDK3] Why: the combined frame is fixed-clock even when the outer callback can still allocate an ordinary instant.
// Rejected: exercising only ordinary sibling savepoints (they have their own staging clocks).
it("sends one mixed frame when an ordinary parent follows a fixed-clock child and gets a 409", async () => {
  const mixedScope = DatabaseScope.test("import-history-parent-continues");
  await withPeer(
    (_request, res) => pending(res),
    async (client, requests) => {
      const adapter = makeDatomicStorageAdapter(client, mixedScope, { optimisticCommits: false });
      const fixed = withDatomicImportClock(mixedScope, 42, save(adapter, "fixed"));
      const parent = stage(adapter, "parent", ["acct/a/parent"], "mixed-parent", 200);
      const work = adapter.withTransaction(fixed.pipe(Effect.andThen(parent)), {
        replaySafe: true,
      });
      const outcome = await Effect.runPromiseExit(work);
      const frames = requestsTo(requests, "transact").map(({ body }) => ({
        replaySafe: body.replaySafe,
        timestamps: body.claims.map(({ timestamp }) => timestamp),
      }));
      expect(frames).toEqual([{ replaySafe: false, timestamps: [42, 200] }]);
      expect(failureOf(outcome)).toMatchObject({ cause: { status: 409, code: refused.code } });
    },
  );
});

// [DX-SDK3] Why: a reservation promoted through a successful grandchild still belongs to its enclosing savepoint.
// Rejected: testing the discarded clock in isolation (only a competing save exposes the reorder).
it("preserves the sequence of three option-off saves when a clocked grandchild is rolled back", async () => {
  const orderedScope = DatabaseScope.test("import-history-rolled-back-ticket");
  await withPeer(
    ({ body }, res) => json(res, receipt(body)),
    async (client, requests) => {
      const adapter = makeDatomicStorageAdapter(client, orderedScope, { optimisticCommits: false });
      const firstStaged = Promise.withResolvers<void>();
      const finishFirst = Promise.withResolvers<void>();
      const middleStaged = Promise.withResolvers<void>();
      const lastStaged = Promise.withResolvers<void>();
      const write = (name: string, time: number) =>
        stage(adapter, name, ["acct/a/" + name], name, time);
      const first = Effect.runPromiseExit(
        adapter.withTransaction(
          write("first", 100).pipe(
            Effect.andThen(
              Effect.promise(() => {
                firstStaged.resolve();
                return finishFirst.promise;
              }),
            ),
          ),
          { replaySafe: true },
        ),
      );
      const clocked = withDatomicImportClock(orderedScope, 42, save(adapter, "discarded"));
      const discarded = adapter
        .withTransaction(clocked.pipe(Effect.andThen(Effect.fail("rollback"))))
        .pipe(Effect.catch(() => Effect.void));
      await firstStaged.promise;
      const middle = Effect.runPromiseExit(
        adapter.withTransaction(
          discarded.pipe(
            Effect.andThen(write("middle", 200)),
            Effect.tap(() => Effect.sync(middleStaged.resolve)),
          ),
          { replaySafe: true },
        ),
      );
      await middleStaged.promise;
      const last = Effect.runPromiseExit(
        adapter.withTransaction(
          write("last", 300).pipe(Effect.tap(() => Effect.sync(lastStaged.resolve))),
          { replaySafe: true },
        ),
      );
      await lastStaged.promise;
      finishFirst.resolve();
      const outcomes: readonly Exit.Exit<unknown, unknown>[] = await Promise.all([
        first,
        middle,
        last,
      ]);
      expect(outcomes.every(Exit.isSuccess)).toBe(true);
      expect(
        requestsTo(requests, "transact").map(({ body }) => [body.sendSequence, ...body.claims]),
      ).toEqual([
        [1, { commandId: "first", txId: "first", timestamp: 100 }],
        [2, { commandId: "middle", txId: "middle", timestamp: 200 }],
        [3, { commandId: "last", txId: "last", timestamp: 300 }],
      ]);
    },
    { perAccountRemoval: false },
  );
});

// [DX-SDK3] Why: a fixed-clock save with a command still needs cleanup for its final refusal.
// Rejected: counting only release calls (the caller must wait for a reply that fits the budget).
it("releases a fixed-clock command cut before returning the final pending refusal", async () => {
  const fixedScope = DatabaseScope.test("import-history-refused-cut");
  let releaseReplied = false;
  await withPeer(
    (_request, res) => pending(res),
    async (client, requests) => {
      const adapter = makeDatomicStorageAdapter(client, fixedScope, { optimisticCommits: false });
      const result = await Effect.runPromiseExit(
        withDatomicImportClock(fixedScope, 42, save(adapter)),
      );
      expect(failureOf(result)).toMatchObject({ cause: { status: 409, code: refused.code } });
      expect(requestsTo(requests, "transact").map(({ body }) => body.handle)).toEqual(["cut-1"]);
      expect(requestsTo(requests, "release").map(({ body }) => body.handle)).toEqual(["cut-1"]);
      expect(releaseReplied).toBe(true);
      expect(requestsTo(requests, "operation")).toHaveLength(0);
    },
    {
      releaseMs: 30,
      onReleaseReply: () => {
        releaseReplied = true;
      },
    },
  );
});
