import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { SocketAddress } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { Effect, Exit } from "effect";
import { describe, expect, it, vi } from "vitest";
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
  options: { releaseMs?: number; perAccountRemoval?: boolean } = {},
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

describe.skip("superseded by DX-SDK3: fixed clocks disable nested replay", () => {
it.each([true])(
  "records fixed import replay eligibility at the physical save (nested=%s)",
  async (nested) => {
    await withPeer(
      ({ body }, res, n) => {
        if (n === 1) pending(res);
        else json(res, receipt(body));
      },
      async (client, requests) => {
        const adapter = adapterFor(client);
        const imported = withDatomicImportClock(scope, 42, save(adapter));
        const work = nested ? adapter.withTransaction(imported, { replaySafe: true }) : imported;
        const result = await Effect.runPromiseExit(work);
        const sends = requestsTo(requests, "transact").map(({ body }) => body);
        // [DX-SDK2R] Why: document the current nested outcome pending a fix. Rejected: using the standalone import as proof of the outer import guard.
        expect(sends.map((body) => body.replaySafe)).toEqual(nested ? [true, true] : [false]);
        expect(sends.flatMap((body) => body.claims.map(({ timestamp }) => timestamp))).toEqual(
          nested ? [42, 42] : [42],
        );
        expect(Exit.isSuccess(result)).toBe(nested);
      },
    );
  },
);
});

describe.skip("superseded by DX-SDK3: queued retries retain their source ticket", () => {
// [DX-SDK2R] Why: the first frame's stamp and the caller's source ticket protect different decisions. Rejected: asserting only the retained removalSeen field.
it("records the source ticket on each send when an unrelated reply releases the retry", async () => {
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
      client.removalStamps.set(databaseName(scope), 4);
      const adapter = adapterFor(client);
      const retrying = withDatomicErasureSequence(
        7,
        () => Effect.runPromise(save(adapter)),
        false,
        undefined,
        ["a"],
      );
      await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(1));
      const other = Effect.runPromise(save(adapter, "other", ["acct/b/subject"]));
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
      const sends = requestsTo(requests, "transact").map(({ body }) => body);
      const [first, second] = sends.filter((body) => body.claims[0]?.commandId === "command");
      expect(first).toMatchObject({ erasureSeq: 7, erasureAccounts: ["a"], removalSeen: 4 });
      expect(second).toMatchObject({
        operationId: first?.operationId,
        removalSeen: 4,
        sourceK: 21,
      });
      expect(second?.erasureSeq).toBeUndefined();
      expect(second?.erasureAccounts).toBeUndefined();
    },
  );
});
});

describe.skip("superseded by DX-SDK3: interruption withdraws queued retries", () => {
it("records whether abort can cancel a retry held before HTTP submission", async () => {
  const aborter = new AbortController();
  const stored: Wire[] = [];
  let replyToOtherSave: () => void = () => {
    throw new Error("Other save did not reach the peer");
  };
  await withPeer(
    ({ body }, res, n) => {
      if (n === 1) pending(res, "1");
      else if (n === 2) replyToOtherSave = () => json(res, receipt(body));
      else {
        stored.push(body);
        json(res, receipt(body));
      }
    },
    async (client, requests) => {
      const adapter = adapterFor(client);
      const retrying = Effect.runPromiseExit(save(adapter), { signal: aborter.signal });
      await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(1));
      const other = Effect.runPromise(save(adapter, "other"));
      let abortedAt = 0;
      try {
        await vi.waitFor(() => expect(requestsTo(requests, "transact")).toHaveLength(2));
        await vi.waitFor(() => expect(requestsTo(requests, "begin")).toHaveLength(1), {
          timeout: 1_500,
        });
        await sleep(40);
        expect(requestsTo(requests, "transact")).toHaveLength(2);
        abortedAt = performance.now();
        aborter.abort();
        await sleep(20);
      } finally {
        replyToOtherSave();
        await other;
      }
      const outcome = await retrying;
      const [, , late] = requestsTo(requests, "transact");
      expect(Exit.isFailure(outcome)).toBe(true);
      expect(late?.at).toBeGreaterThan(abortedAt);
      expect(stored.map((body) => body.claims[0]?.commandId)).toEqual(["command"]);
    },
  );
});
});

describe.skip("superseded by DX-SDK3: release cannot extend the pending budget", () => {
it("records the pending budget boundary when a timed-out restage must release its cut", async () => {
  let stages = 0;
  await withPeer(
    (_request, res) => pending(res),
    async (client, requests) => {
      const adapter = adapterFor(client);
      const work = adapter.withTransaction(
        Effect.suspend(() =>
          ++stages === 1 ? stage(adapter, "command", ["acct/a/first"], "review-tx") : Effect.never,
        ),
        { replaySafe: true, hint: { commandId: "command" } },
      );
      const error = await Effect.runPromise(Effect.flip(work));
      const completed = performance.now();
      expect(error).toMatchObject({ cause: { status: 409, code: refused.code } });
      expect(stages).toBe(2);
      expect(requests.map(({ path }) => path.split("/")[4])).toEqual([
        "transact",
        "begin",
        "release",
      ]);
      expect(completed - requests[0]!.at).toBeGreaterThan(5_130);
    },
    { releaseMs: 220 },
  );
}, 8_000);
});
