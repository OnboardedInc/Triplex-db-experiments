import { Effect } from "effect";
import { createServer, type Server } from "node:http";
import { appendFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { DatabaseScope, type TripleRow } from "@triplex-build/triplex/runtime";
import { DatomicClient } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { databaseName } from "../src/scopeName.js";
import { packValue } from "../src/rows.js";

// [DX-ERA6, after the eighth review] The removal stamp a save states (removalSeen) arrives only on answers the client
// already receives, and only from a gateway running the replay rule (x-triplex-removal-stamp). No save reads it first.
// - Every removal option off: an optimistic commit sends exactly the one branch's requests (one transact; its frame,
//   the newest position this client had seen, as frameSourceK; no removalSeen), and so does its replay.
// - The rule on: a client that holds a stamp states it; a fresh client that never read states its newest seen
//   position, which precedes the removal, so its first optimistic commit across the removal is declined; the refusal
//   carries the stamp, and its next save is stored.
// - An older gateway (no `stampOnly` read, no stamp header): nothing a save sends changes.
// The requests are recorded by a local HTTP gateway (the client's own request path, headers included). With
// ERA6_STAMP_WIRE_OUT set, the options-off cases append what was sent to that file (the differential against the one
// branch's SDK runs these two cases on its source).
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
type Answer = { status?: number; body: unknown; headers?: Record<string, string> };

async function gateway(
  answer: (sent: Sent) => Answer,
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
      const a = answer(s);
      res.writeHead(a.status ?? 200, { "content-type": "application/json", ...a.headers });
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

const stored = (body: any): Answer => ({
  body: {
    operationId: body.operationId,
    position: { t: "long", v: String(body.position) },
    t: { t: "long", v: "42" },
    delta: 0,
    datoms: 1,
  },
});
const basis: Answer = { body: { t: { t: "long", v: "50" }, position: { t: "long", v: "9" } } };
const declined = (stamp: string): Answer => ({
  status: 409,
  body: {
    code: "ErasureReplayDeclined",
    error: "A removal of a subject this save writes committed after the save was framed",
  },
  headers: { "x-triplex-erasure-seq": stamp, "x-triplex-removal-stamp": stamp },
});
const unexpected = (s: Sent): Answer => ({
  status: 500,
  body: { code: "Unexpected", error: `${s.method} ${s.path}` },
});

function app(url: string, maxRetries = 0) {
  const client = new DatomicClient(url, 5000, 64 * 1024 ** 2, { rowCacheBytes: 1024 });
  const scope = DatabaseScope.test("DX-ERA6-removal-stamp");
  const db = databaseName(scope);
  const adapter = makeDatomicStorageAdapter(client, scope, { maxRetries });
  // a replay begins from a snapshot (as predecessor.test.ts: the begin route is not what this file is about)
  const begin = vi.spyOn(client, "beginCommand").mockImplementation(async (_db, hint) => ({
    handle: "snapshot",
    position: 1,
    prefetch: { claim: null, rows: new Map((hint.tripleIds ?? []).map((id) => [id, row(id)])) },
  }));
  // the row this client read before (an answer it already received)
  const remember = () => {
    for (const observe of client.rowObservers) observe(db, row());
  };
  // retire the row it read and save the next value: an optimistic commit with the row as its live predecessor
  const replace = adapter.withTransaction(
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
  // a new value with no predecessor (as Triples.transact frames an assert): optimistic for a client that read nothing
  const assert = (id: string) =>
    adapter.withTransaction(
      Effect.gen(function* () {
        const p = yield* adapter.nextCommitPosition();
        yield* adapter.insert(
          { entityId: "subject", attribute: ":stamp", value: { type: "number", value: 2 } },
          "assert",
          30,
          id,
          p,
        );
      }),
      { replaySafe: true, hint: { tripleIds: [] } },
    );
  return { client, db, begin, remember, replace, assert };
}

// what a save sent, without what differs by run (the random client, operation and attempt IDs)
const wire = (sent: Sent[]) =>
  sent.map((s) => ({
    method: s.method,
    path: s.path,
    body: s.body && {
      ...s.body,
      clientId: "<client>",
      operationId: "<op>",
      attemptId: "<attempt>",
    },
  }));
const record = (label: string, sent: Sent[]) => {
  const out = process.env["ERA6_STAMP_WIRE_OUT"];
  if (out) appendFileSync(out, JSON.stringify({ label, sent: wire(sent) }) + "\n");
};

it("every removal option off: an optimistic commit sends the one branch's requests, one transact and no stamp read", async () => {
  // a protected database with the rule off answers its erasure sequence and no removal stamp
  const g = await gateway((s) =>
    s.path.endsWith("/transact")
      ? { ...stored(s.body), headers: { "x-triplex-erasure-seq": "3" } }
      : unexpected(s),
  );
  const a = app(g.url);
  try {
    a.remember();
    await Effect.runPromise(a.replace);
    await Effect.runPromise(a.assert("new-one"));
    record("off-optimistic", g.sent);
    expect(g.sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      `POST /v1/db/${a.db}/transact`,
      `POST /v1/db/${a.db}/transact`,
    ]);
    // the one branch (65a851d1b DatomicStorageAdapter.ts 619-627): no source, the frame as frameSourceK (the newest
    // position this client saw: none yet, 0)
    expect(g.sent[0]!.body).toMatchObject({ sourceK: null, frameSourceK: 0, live: ["old"] });
    for (const s of g.sent) expect(s.body).not.toHaveProperty("removalSeen");
    expect(a.begin).not.toHaveBeenCalled();
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("every removal option off: a replay after a refusal carries the first attempt's frame, as the one branch's", async () => {
  let n = 0;
  const g = await gateway((s) =>
    !s.path.endsWith("/transact")
      ? unexpected(s)
      : ++n === 1
        ? {
            status: 409,
            body: { code: "CasConflict", error: "concurrent change" },
            headers: { "x-triplex-erasure-seq": "3" },
          }
        : stored(s.body),
  );
  const a = app(g.url, 1);
  try {
    a.remember();
    await Effect.runPromise(a.replace);
    record("off-replay", g.sent);
    expect(g.sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      `POST /v1/db/${a.db}/transact`,
      `POST /v1/db/${a.db}/transact`,
    ]);
    expect(a.begin).toHaveBeenCalledTimes(1);
    expect(g.sent[0]!.body).toMatchObject({ sourceK: null, frameSourceK: 0 });
    expect(g.sent[1]!.body).toMatchObject({ sourceK: 1, frameSourceK: 0, handle: "snapshot" });
    for (const s of g.sent) expect(s.body).not.toHaveProperty("removalSeen");
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("every removal option off: declareProtection sends the one branch's requests, sealed left out, true and false", async () => {
  // [DX-ERA6, the merge with every option off] the sealed default belongs to the commit that flips switch (iii)
  const g = await gateway((s) =>
    s.path.endsWith("/protection")
      ? { body: { database: "s2-x", sealed: s.body.sealed } }
      : unexpected(s),
  );
  const client = new DatomicClient(g.url);
  try {
    await client.declareProtection("s2-x", [":p/secret"]);
    await client.declareProtection("s2-x", [":p/secret"], true);
    await client.declareProtection("s2-x", [":p/secret"], false);
    record("off-declare-protection", g.sent);
    expect(g.sent.map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: false }],
      ["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: true }],
      ["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: false }],
    ]);
  } finally {
    client.close();
    g.server.close();
  }
});

it("the rule on: a client holding a stamp states it, is declined across a later removal, and reads nothing first", async () => {
  // the stamp (4) came with the answer that gave it its rows; the removal (5) committed after
  const g = await gateway((s) =>
    s.path.endsWith("/transact")
      ? s.body.removalSeen === 5
        ? stored(s.body)
        : declined("5")
      : s.path.endsWith("/basis")
        ? basis
        : unexpected(s),
  );
  const a = app(g.url);
  try {
    a.remember();
    a.client.removalStamps.set(a.db, 4);
    const first = await Effect.runPromiseExit(a.replace);
    expect(first._tag).toBe("Failure");
    expect(g.sent[0]!.path).toBe(`/v1/db/${a.db}/transact`);
    expect(g.sent[0]!.body).toMatchObject({ sourceK: null, removalSeen: 4 });
    expect(g.sent[0]!.body).not.toHaveProperty("frameSourceK");
    // declined: never sent again; the SDK reads the head once (the one branch's), and learns the stamp from the refusal
    expect(g.sent.map((s) => s.path.split("/").at(-1))).toEqual(["transact", "basis"]);
    expect(a.client.removalStamps.get(a.db)).toBe(5);
    expect(g.sent.some((s) => s.path.includes("erasure-frontier"))).toBe(false);
    await Effect.runPromise(a.assert("after-one"));
    expect(g.sent.at(-1)!.body).toMatchObject({ removalSeen: 5 });
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("the rule on: a fresh client that never read is declined on its first optimistic commit across a removal, then stored", async () => {
  // the gateway's merged rule (removal_commit.clj frame-tests): the removal at position 2 (sequence 1) is later than a
  // frame source below 2 or a stamp below 1
  const g = await gateway((s) => {
    if (s.path.endsWith("/basis")) return basis;
    if (!s.path.endsWith("/transact")) return unexpected(s);
    const later =
      (Number.isInteger(s.body.frameSourceK) && s.body.frameSourceK < 2) ||
      (Number.isInteger(s.body.removalSeen) && s.body.removalSeen < 1);
    const framed =
      Number.isInteger(s.body.sourceK) ||
      Number.isInteger(s.body.removalSeen) ||
      "frameSourceK" in s.body;
    return later || !framed
      ? declined("1")
      : {
          ...stored(s.body),
          headers: { "x-triplex-erasure-seq": "1", "x-triplex-removal-stamp": "1" },
        };
  });
  const a = app(g.url);
  try {
    const first = await Effect.runPromiseExit(a.assert("fresh-one"));
    expect(first._tag).toBe("Failure");
    expect(JSON.stringify(first)).toContain("ErasureReplayDeclined");
    expect(g.sent[0]!.body).toMatchObject({ sourceK: null, frameSourceK: 0 });
    expect(g.sent[0]!.body).not.toHaveProperty("removalSeen");
    expect(g.sent.map((s) => s.path.split("/").at(-1))).toEqual(["transact", "basis"]);
    expect(a.client.removalStamps.get(a.db)).toBe(1);
    const second = await Effect.runPromiseExit(a.assert("fresh-two"));
    expect(second._tag).toBe("Success");
    expect(g.sent.at(-1)!.body).toMatchObject({ sourceK: null, removalSeen: 1 });
    expect(g.sent.at(-1)!.body).not.toHaveProperty("frameSourceK");
    expect(g.sent.some((s) => s.path.includes("erasure-frontier"))).toBe(false);
  } finally {
    a.client.close();
    g.server.close();
  }
});

it("learns a stamp only from x-triplex-removal-stamp, never from the erasure sequence", async () => {
  const off = await gateway(() => ({
    body: { database: "s2-x", protected: true, seq: 3 },
    headers: { "x-triplex-erasure-seq": "3" },
  }));
  const on = await gateway(() => ({
    body: { database: "s2-x", protected: true, seq: 3, removalStamp: 7 },
    headers: { "x-triplex-erasure-seq": "3", "x-triplex-removal-stamp": "7" },
  }));
  const a = new DatomicClient(off.url),
    b = new DatomicClient(on.url);
  try {
    await a.request("GET", "/v2/db/s2-x/erasure-frontier");
    await b.request("GET", "/v2/db/s2-x/erasure-frontier");
    expect(a.removalStamps.has("s2-x")).toBe(false);
    expect(b.removalStamps.get("s2-x")).toBe(7);
  } finally {
    a.close();
    b.close();
    off.server.close();
    on.server.close();
  }
});

it("an older gateway without the route: a save sends the one branch's request, and the stamp read neither throws nor sets", async () => {
  // a gateway from before the stamp: no stampOnly read (404), no stamp header, the frontier without removalStamp
  const old = await gateway((s) =>
    s.path.endsWith("/transact")
      ? stored(s.body)
      : { status: 404, body: { code: "NotFound", error: "Unknown route" } },
  );
  const whole = await gateway(() => ({
    body: { database: "s2-x", protected: true, seq: 3, erased: {} },
    headers: { "x-triplex-erasure-seq": "3" },
  }));
  const a = app(old.url),
    b = new DatomicClient(whole.url);
  try {
    a.remember();
    await Effect.runPromise(a.replace);
    expect(old.sent.map((s) => s.path.split("/").at(-1))).toEqual(["transact"]);
    await expect(a.client.ensureRemovalStamp(a.db)).resolves.toBeUndefined();
    expect(a.client.removalStamps.has(a.db)).toBe(false);
    await b.ensureRemovalStamp("s2-x");
    expect(b.removalStamps.has("s2-x")).toBe(false);
  } finally {
    a.client.close();
    b.close();
    old.server.close();
    whole.server.close();
  }
});
