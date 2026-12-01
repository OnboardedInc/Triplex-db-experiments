import { once } from "node:events";
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { EntityId } from "@triplex-build/triplex";
import { DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { DatomicClient, DatomicHttpError } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { databaseName } from "../src/scopeName.js";

const scope = DatabaseScope.test("pending-sdk");
const db = databaseName(scope);
const commandId = "save-pending-field";
const txId = `_tx/${"0".repeat(26)}`;
const long = (v: number) => ({ t: "long", v: String(v) });
const rejected = { code: "ProtectedAttributePending", message: "Declaration pending" };

type Wire = Record<string, unknown>;
type Request = {
  method: string;
  path: string;
  headers: Record<string, unknown>;
  body: Wire | undefined;
  at: number;
};
type StubOptions = { refusals: number; delay: string; loseReply?: boolean };

async function withGateway<A>(
  options: StubOptions,
  perAccountRemoval: boolean | undefined,
  run: (client: DatomicClient, requests: Request[], stored: Wire[]) => Promise<A>,
): Promise<A> {
  const requests: Request[] = [];
  const stored: Wire[] = [];
  let refusals = options.refusals;
  let begins = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Wire) : undefined;
    const path = req.url ?? "";
    requests.push({
      method: req.method ?? "",
      path,
      headers: req.headers,
      body,
      at: performance.now(),
    });
    const answer = (value: unknown) =>
      res.setHeader("Content-Type", "application/json").end(JSON.stringify(value));
    if (path.endsWith("/begin") || path.endsWith("/snapshot")) {
      begins++;
      answer({
        handle: `source-${begins}`,
        position: long(10 + begins),
        t: long(50),
        claim: null,
        rows: [],
      });
    } else if (path.endsWith("/transact") && body) {
      if (refusals-- > 0) {
        res.statusCode = 409;
        res.setHeader("Retry-After", options.delay);
        answer(rejected);
      } else {
        const receipt = {
          operationId: body["operationId"],
          position: long(30),
          t: long(70),
          datoms: 1,
          delta: 30 - Number(body["position"]),
        };
        stored.push(receipt);
        if (options.loseReply) res.destroy();
        else answer(receipt);
      }
    } else if (path.endsWith(`/operation/${stored[0]?.["operationId"] as string}`)) {
      answer({ ...stored[0], status: "committed", txId });
    } else if (path.endsWith("/release")) {
      answer({});
    } else {
      res.statusCode = 400;
      answer({ code: "UnexpectedRequest", message: path });
    }
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing stub address");
  const client = new DatomicClient(
    `http://localhost:${address.port}`,
    2_000,
    undefined,
    perAccountRemoval === undefined ? {} : { perAccountRemoval },
  );
  try {
    return await run(client, requests, stored);
  } finally {
    client.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function save(client: DatomicClient, claimed = true, replaySafe = true) {
  const adapter = makeDatomicStorageAdapter(client, scope);
  return adapter.withTransaction(
    Effect.gen(function* () {
      if (claimed) expect(yield* adapter.claimCommand(commandId, txId, 100)).toBeNull();
      const position = yield* adapter.nextCommitPosition();
      yield* adapter.insert(
        {
          entityId: EntityId.make("acct/a/subject"),
          attribute: ":pending",
          value: { type: "string", value: "value" },
        },
        txId,
        100,
        "assertion",
        position,
      );
      yield* adapter.insert(
        {
          entityId: EntityId.make(txId),
          entityType: "_Transaction",
          attribute: ":_tx/actor",
          value: { type: "string", value: "test" },
        },
        txId,
        100,
        "journal",
        position,
      );
      return position;
    }),
    { replaySafe, hint: claimed ? { commandId } : {} },
  );
}

const routes = (requests: Request[]) => requests.map((request) => request.path.split("/")[4]);

it("waits the gateway's delta seconds, opens a fresh cut and commits under the original operation and command", async () => {
  await withGateway({ refusals: 1, delay: "1" }, true, async (client, requests, stored) => {
    await Effect.runPromise(save(client));
    expect(routes(requests)).toEqual(["transact", "begin", "transact"]);
    expect(requests[1]!.at - requests[0]!.at).toBeGreaterThanOrEqual(995);
    const first = requests[0]!.body!;
    const second = requests[2]!.body!;
    expect(second).toMatchObject({
      operationId: first["operationId"],
      sourceK: 11,
      handle: "source-1",
      claims: first["claims"],
    });
    expect(second["attemptId"]).not.toEqual(first["attemptId"]);
    expect(stored).toHaveLength(1);
  });
});

it("returns the original typed refusal when a pending declaration outlasts the retry budget", async () => {
  await withGateway({ refusals: Infinity, delay: "20" }, true, async (client, requests, stored) => {
    const error = await Effect.runPromise(Effect.flip(save(client)));
    expect(error).toBeInstanceOf(WriteError);
    expect(error.cause).toBeInstanceOf(DatomicHttpError);
    expect(error.cause).toMatchObject({ status: 409, ...rejected });
    const sends = requests.filter((request) => request.path.endsWith("/transact"));
    expect(sends.length).toBeGreaterThanOrEqual(4);
    expect(sends.length).toBeLessThanOrEqual(5);
    expect(sends.at(-1)!.at - sends[0]!.at).toBeLessThan(5_000);
    expect(
      requests
        .filter((request) => request.path.endsWith("/release"))
        .map((request) => request.body?.["handle"]),
    ).toEqual(sends.slice(1).map((request) => request.body?.["handle"]));
    expect(stored).toHaveLength(0);
  });
}, 10_000);

it("looks up a retry whose reply was lost and returns its stored outcome", async () => {
  await withGateway(
    { refusals: 1, delay: "0", loseReply: true },
    true,
    async (client, requests, stored) => {
      await Effect.runPromise(save(client));
      expect(routes(requests)).toEqual(["transact", "begin", "transact", "operation"]);
      expect(requests[3]!.path).toBe(
        `/v1/db/${db}/operation/${stored[0]!["operationId"] as string}`,
      );
      expect(stored).toHaveLength(1);
    },
  );
});

it.each([
  [false, true],
  [true, false],
])("keeps the refusal final for claimed=%s, replaySafe=%s", async (claimed, replaySafe) => {
  await withGateway({ refusals: 1, delay: "0" }, true, async (client, requests, stored) => {
    const error = await Effect.runPromise(Effect.flip(save(client, claimed, replaySafe)));
    expect(error.cause).toMatchObject({ status: 409, code: rejected.code });
    expect(routes(requests)).toEqual(replaySafe ? ["transact"] : ["begin", "transact", "release"]);
    if (!replaySafe) expect(requests.at(-1)?.body).toEqual({ handle: "source-1" });
    expect(stored).toHaveLength(0);
  });
});

it.each([0, 1])("sends the same option-off request for %s pending refusals", async (refusals) => {
  const transcript = (perAccountRemoval: boolean | undefined) =>
    withGateway({ refusals, delay: "0" }, perAccountRemoval, async (client, requests, stored) => {
      if (refusals) {
        const error = await Effect.runPromise(Effect.flip(save(client)));
        expect(error.cause).toMatchObject({
          status: 409,
          code: rejected.code,
          retryAfterMs: undefined,
        });
      } else await Effect.runPromise(save(client));
      expect(stored).toHaveLength(1 - refusals);
      expect(routes(requests)).toEqual(["transact"]);
      const [{ method, path, body, headers }] = requests as [Request];
      expect(body).toMatchObject({ sourceK: null, frameSourceK: 0, sendSequence: 1 });
      const traceparent = String(headers["traceparent"]).replace(
        /^([0-9a-f]{2})-[0-9a-f]{32}-[0-9a-f]{16}-([0-9a-f]{2})$/,
        "$1-<trace>-<span>-$2",
      );
      const wire = {
        method,
        path,
        headers: { ...headers, host: "<local stub>", traceparent },
        body: { ...body, clientId: "<client>", operationId: "<operation>", attemptId: "<attempt>" },
      };
      const out = process.env["DX_SDK2_WIRE_OUT"];
      if (out && perAccountRemoval === false) appendFileSync(out, JSON.stringify(wire) + "\n");
      return wire;
    });
  expect(await transcript(false)).toEqual(await transcript(undefined));
});
