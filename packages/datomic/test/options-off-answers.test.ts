import { Effect, Exit, Cause } from "effect";
import { createServer, type Server } from "node:http";
import { expect, it } from "vitest";
import { DatabaseScope, type TripleRow } from "@triplex-build/triplex/runtime";
import { DatomicClient } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { databaseName } from "../src/scopeName.js";
import { packValue } from "../src/rows.js";

// [DX-ERA6, the merge with every option off] The four answers the removal line changes with every option off (its
// page, section 0), as the SDK handles them. Written against this SDK's public calls only, so the same file runs on the
// one branch's SDK source (the request differential's src-base): a caller of the one branch's SDK handles each answer
// the same way.
// 1, 2. A save the PostgreSQL removal authority fails mid-way: 503 ErasureFrontierUnavailable (the one branch: 400
//    GatewayError, or 503 OutcomeUnknown). The adapter treats every 5xx as an unknown outcome: it looks the operation
//    up and fences it, never sends the save again blind; a committed one settles on its receipt.
//    [the ninth review's condition] These two cases cover the storage adapter only. The claimed-command path
//    (`transactCommand`) looks a 503 up only when its code is OutcomeUnknown (CommandConflict, OperationDuplicate):
//    a committed save answered ErasureFrontierUnavailable is thrown with no lookup (the reviewer's row1.test.ts). So
//    with every option off the gateway answers the one branch's OutcomeUnknown again (main.clj `authority-fault?`,
//    the typed 503 only per account), and the case "answer 1-2, claimed command" below holds the SDK to it.
// 3. A delivery naming a source database that does not exist: 409 ErasureFrontierChanged (the one branch: 503
//    OutcomeUnknown). A 4xx is a decided refusal: no lookup, no fence, no resend.
// 4. A removal on the file authority whose lock did not hold: 503 ErasureFrontierUnavailable, nothing written (the one
//    branch overwrote the head). The client's erase resends every 5xx under the same command; the gateway answers a
//    resend with the original receipt.
// 5. A typed refusal thrown without a message: a fixed text. The SDK reads the code and the status, never the text.
const row = (id = "old"): TripleRow => ({
  id,
  entity_id: "subject",
  attribute: ":stamp",
  ...packValue({ type: "number", value: 0 }),
  recorded_at: 10,
  recorded_position: 1,
  valid_from: -0,
  valid_to: null,
  created_by: "actor",
  retracted_at: null,
  retracted_position: null,
  retract_tx_id: null,
  entity_type: null,
  schema_version: 1,
  tx_id: `_tx/${"0".repeat(26)}`,
});
type Sent = { method: string; path: string; body: any };
type Answer = { status?: number; body: unknown };
async function gateway(
  answer: (sent: Sent, n: number) => Answer,
): Promise<{ server: Server; url: string; sent: Sent[] }> {
  const sent: Sent[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const s = {
        method: req.method ?? "",
        path: req.url ?? "",
        body: text ? JSON.parse(text) : undefined,
      };
      sent.push(s);
      const a = answer(s, sent.length);
      res.writeHead(a.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
  const address = server.address();
  return {
    server,
    url: `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`,
    sent,
  };
}
const routes = (sent: Sent[]) =>
  sent.map((s) => s.path.split("?")[0]!.split("/").slice(4).join("/"));
const refused = (status: number, code: string, message: string): Answer => ({
  status,
  body: { code, message },
});

function save(url: string) {
  const client = new DatomicClient(url, 5000, 64 * 1024 ** 2, { rowCacheBytes: 1024 });
  const scope = DatabaseScope.test("DX-ERA6-options-off-answers");
  const db = databaseName(scope);
  const adapter = makeDatomicStorageAdapter(client, scope, { maxRetries: 0 });
  for (const observe of client.rowObservers) observe(db, row());
  const run = adapter.withTransaction(
    Effect.gen(function* () {
      expect(yield* adapter.getById("old")).toEqual(row());
      const p = yield* adapter.nextCommitPosition();
      expect(yield* adapter.retract("old", 20, "retire", p)).toBe(true);
      yield* adapter.insert(
        { entityId: "subject", attribute: ":stamp", value: { type: "number", value: 1 } },
        "retire",
        20,
        "next-old",
        p,
      );
    }),
    { replaySafe: true, hint: { tripleIds: ["old"] } },
  );
  return { client, run };
}
const failureText = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit)
    ? String(Cause.squash(exit.cause)) + JSON.stringify(Cause.squash(exit.cause))
    : "";

it("every removal option off, answer 1-2: a save answered 503 ErasureFrontierUnavailable is looked up and fenced, never resent", async () => {
  const g = await gateway((s) =>
    s.path.endsWith("/transact")
      ? refused(
          503,
          "ErasureFrontierUnavailable",
          "The removal authority failed mid-way; send the request again",
        )
      : s.path.includes("/operation/")
        ? { body: { status: "absent" } }
        : s.path.endsWith("/fence")
          ? { body: { status: "fenced", fenced: true } }
          : refused(500, "Unexpected", s.path),
  );
  const a = save(g.url);
  try {
    const exit = await Effect.runPromiseExit(a.run);
    expect(Exit.isFailure(exit)).toBe(true);
    expect(failureText(exit)).toMatch(/fenced and never committed/);
    expect(routes(g.sent)).toEqual([
      "transact",
      `operation/${encodeURIComponent(g.sent[0]!.body.operationId)}`,
      "fence",
    ]);
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("every removal option off, answer 1-2: a save answered 503 ErasureFrontierUnavailable that did commit settles on its receipt", async () => {
  let body: any;
  const g = await gateway((s) => {
    if (s.path.endsWith("/transact")) {
      body = s.body;
      return refused(
        503,
        "ErasureFrontierUnavailable",
        "The removal authority failed mid-way; send the request again",
      );
    }
    if (s.path.includes("/operation/"))
      return {
        body: {
          status: "committed",
          operationId: body.operationId,
          position: { t: "long", v: String(body.position) },
          t: { t: "long", v: "42" },
        },
      };
    return refused(500, "Unexpected", s.path);
  });
  const a = save(g.url);
  try {
    const exit = await Effect.runPromiseExit(a.run);
    expect(Exit.isSuccess(exit)).toBe(true);
    expect(routes(g.sent).map((r) => r.split("/")[0])).toEqual(["transact", "operation"]);
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("every removal option off, answer 3: a save answered 409 ErasureFrontierChanged is a decided refusal: no lookup, no resend", async () => {
  const g = await gateway((s) =>
    s.path.endsWith("/transact")
      ? refused(409, "ErasureFrontierChanged", "The erasure frontier changed")
      : refused(500, "Unexpected", s.path),
  );
  const a = save(g.url);
  try {
    const exit = await Effect.runPromiseExit(a.run);
    expect(Exit.isFailure(exit)).toBe(true);
    expect(failureText(exit)).toMatch(/ErasureFrontierChanged/);
    expect(routes(g.sent)).toEqual(["transact"]);
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("every removal option off, answer 4: a removal answered 503 ErasureFrontierUnavailable is resent under its command", async () => {
  const receipt = { seq: 1, txId: "_tx/erase-x", position: 2 };
  const g = await gateway((s, n) =>
    s.path.endsWith("/erase")
      ? n === 1
        ? refused(503, "ErasureFrontierUnavailable", "The removal authority is unavailable")
        : { body: receipt }
      : refused(500, "Unexpected", s.path),
  );
  const client = new DatomicClient(g.url);
  try {
    await expect(
      client.erase("s2-x", "rm-1", [{ entityId: "acct/a/one", attribute: ":p/secret" }] as never),
    ).resolves.toEqual(receipt);
    expect(g.sent.map((s) => [s.path, s.body])).toEqual([
      [
        "/v2/db/s2-x/erase",
        { commandId: "rm-1", selectors: [{ entityId: "acct/a/one", attribute: ":p/secret" }] },
      ],
      [
        "/v2/db/s2-x/erase",
        { commandId: "rm-1", selectors: [{ entityId: "acct/a/one", attribute: ":p/secret" }] },
      ],
    ]);
  } finally {
    client.close();
    g.server.close();
  }
});

it("every removal option off, answer 5: a refusal's text is not read: two texts, the same outcome and requests", async () => {
  const outcomes: string[] = [];
  for (const message of [
    "java.lang.IllegalStateException: details of the failure",
    "The save was declined",
  ]) {
    const g = await gateway((s) =>
      s.path.endsWith("/transact")
        ? refused(409, "ErasureReplayDeclined", message)
        : s.path.endsWith("/basis")
          ? { body: { t: { t: "long", v: "5" }, position: { t: "long", v: "9" } } }
          : refused(500, "Unexpected", s.path),
    );
    const a = save(g.url);
    try {
      const exit = await Effect.runPromiseExit(a.run);
      expect(Exit.isFailure(exit)).toBe(true);
      outcomes.push(
        `${/\(ErasureReplayDeclined, 409\)/.test(failureText(exit))} ${routes(g.sent).join(",")}`,
      );
    } finally {
      a.client.close();
      g.server.close();
    }
  }
  expect(outcomes).toEqual(["true transact,basis", "true transact,basis"]);
});

it("every removal option off, answer 1-2, claimed command: a committed save answered 503 OutcomeUnknown is looked up, its receipt returned", async () => {
  // with every option off a SQL failure after the commit is answered as on the one branch: 503 OutcomeUnknown
  let n = 0;
  const g = await gateway((s) => {
    n++;
    if (s.path.endsWith("/transact"))
      return refused(503, "OutcomeUnknown", "The save's outcome is unknown");
    if (s.path.endsWith("/claim"))
      return {
        body: {
          commandId: "edit",
          txId: "_tx/original",
          receipt: {
            status: "committed",
            operationId: "op-1",
            position: { t: "long", v: "2" },
            t: { t: "long", v: "1012" },
            recordedAt: { t: "double", v: 1001 },
          },
        },
      };
    return refused(500, "Unexpected", s.path);
  });
  const client = new DatomicClient(g.url);
  try {
    const input = {
      operationId: "op-1",
      attemptId: "a-1",
      sourceK: null,
      claims: [{ commandId: "edit", txId: "_tx/original", timestamp: 1000 }],
      position: 2,
      newIds: [],
      rows: [],
    };
    await expect(client.transactCommand("s2-test", input as never)).resolves.toMatchObject({
      commandId: "edit",
      txId: "_tx/original",
      operationId: "op-1",
      position: 2,
    });
    expect(routes(g.sent)).toEqual(["transact", "claim"]);
    expect(n).toBe(2);
  } finally {
    client.close();
    g.server.close();
  }
});
