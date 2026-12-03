import { once } from "node:events";
import http from "node:http";
import { expect, it } from "vitest";
import { commitClientIdFor, registerCommit, sendCommit } from "../src/CommitOrder.js";
import { DatomicClient } from "../src/DatomicClient.js";

it("keeps the valid ordered suffix after a definitive oversize preflight", async () => {
  const cap = 4 * 1024 * 1024;
  const wire: { id: string; bytes: number; sequence: number }[] = [];
  const admitted: string[] = [];
  const buffered = new Map<number, () => void>();
  const smallBodyQueued = Promise.withResolvers<void>();
  let nextSequence = 1;
  let requests = 0;
  const server = http.createServer(async (req, res) => {
    requests++;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = Buffer.concat(chunks);
    // [DX-CI1] Why: force the larger body to reach ordering after the small one, then buffer by sequence like the gateway.
    // Rejected: equating client write completion with server parse order (different sockets can finish reading out of order).
    if (data.length === cap) await smallBodyQueued.promise;
    const body = JSON.parse(data.toString("utf8"));
    const entry = { id: body.operationId, bytes: data.length, sequence: body.sendSequence };
    wire.push(entry);
    if (data.length > cap) {
      res.writeHead(400).end('{"code":"InvalidValue","message":"Request too large"}');
      return;
    }
    buffered.set(entry.sequence, () => {
      admitted.push(entry.id);
      res.end(JSON.stringify({ operationId: entry.id, sequence: entry.sequence }));
    });
    while (buffered.has(nextSequence)) {
      const admit = buffered.get(nextSequence)!;
      buffered.delete(nextSequence++);
      admit();
    }
    if (data.length < cap) smallBodyQueued.resolve();
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test address");
  const client = new DatomicClient(`http://localhost:${address.port}`);
  try {
    const clientId = commitClientIdFor(client);
    const base = { sourceK: null, position: 1, claims: [], rows: [], newIds: [], attemptId: "" };
    const bytesFor = (operationId: string) =>
      Buffer.byteLength(
        JSON.stringify({ ...base, operationId, clientId, sendSequence: 1, rowTexts: {} }),
      );
    const pad = (bytes: number) => "é".repeat(Math.floor(bytes / 2)) + "x".repeat(bytes % 2);
    const offers = [
      registerCommit(1000, client),
      registerCommit(1001, client),
      registerCommit(1002, client),
    ];
    const send = (index: number, operationId: string, attemptId: string) =>
      sendCommit(offers[index]!, (sendSequence, onSent) =>
        client.transact("s2-test", {
          ...base,
          operationId,
          attemptId,
          clientId,
          onSent,
          sendSequence,
        }),
      );
    const results = await Promise.allSettled([
      send(0, "large", pad(cap + 1 - bytesFor("large"))),
      send(1, "limit", pad(cap - bytesFor("limit"))),
      send(2, "next", ""),
    ]);
    expect(results).toEqual([
      {
        status: "rejected",
        reason: expect.objectContaining({ status: 400, code: "InvalidValue", bytes: cap + 1 }),
      },
      { status: "fulfilled", value: { operationId: "limit", sequence: 1 } },
      { status: "fulfilled", value: { operationId: "next", sequence: 2 } },
    ]);
    expect(requests).toBe(2);
    expect(wire).toEqual([
      { id: "next", sequence: 2, bytes: bytesFor("next") },
      { id: "limit", sequence: 1, bytes: cap },
    ]);
    expect(admitted).toEqual(["limit", "next"]);
  } finally {
    smallBodyQueued.resolve();
    client.close();
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  }
});
