import { describe, expect, it } from "vitest";
import { datomicReplicaSource } from "../src/replica/source.js";
import { inlineSource } from "../src/replica/inlineSource.js";
import { DatomicHttpError } from "../src/DatomicClient.js";
import { encodeRowText } from "../src/rowText.js";
import type { DatomicClient } from "../src/DatomicClient.js";
import type { TripleRow } from "@triplex-build/triplex/runtime";
const tx = "_tx/00000000000000000000000001";
const wire = (id: string, attribute: string, value: { type: string; value: unknown }) =>
  encodeRowText({
    id,
    entity_id: tx,
    attribute,
    value_type: value.type,
    value_string: value.type === "ref" || value.type === "string" ? value.value : null,
    value_number: value.type === "number" ? value.value : null,
    value_boolean: null,
    value_datetime: null,
    value_json: value.type === "json" ? JSON.stringify(value.value) : null,
    recorded_position: 1,
    recorded_at: 100,
    valid_from: 0,
    valid_to: null,
    created_by: "test",
    entity_type: "_Transaction",
    schema_version: 1,
    tx_id: null,
    retracted_at: null,
    retracted_position: null,
    retract_tx_id: null,
  } as TripleRow);
const journal = () => [
  wire("p", ":_tx/position", { type: "number", value: 1 }),
  wire("e", ":_tx/changed-entity", { type: "ref", value: "root" }),
  wire("c", ":_tx/change", {
    type: "json",
    value: { op: "retract", entityId: "root", tripleId: "retired", attribute: "value" },
  }),
];
it("reads the indexed journal and requests only changed entities at an exact cut", async () => {
  const requests: any[] = [];
  const client = {
    request: async (...args: any[]) => {
      requests.push(args);
      return args[1].endsWith("/transactions")
        ? { head: 1, transactions: [[tx, 1, journal()]] }
        : { position: 1 };
    },
  } as unknown as DatomicClient;
  const source = datomicReplicaSource(client, "s2-dGVzdA", async () => 1);
  expect(await source.feed(0, 1000, 1000)).toEqual({
    head: 1,
    transactions: [{ position: 1, entities: ["root"] }],
  });
  const basis = { recordedPosition: 1, validAt: 200 };
  await source.page(["root"], basis, true);
  expect(requests[0][2]).toEqual({ after: 0, limit: 1000, waitMs: 1000 });
  expect(requests[1][2]).toEqual({
    roots: ["root"],
    need: ["root"],
    basis,
    rowPage: true,
    full: true,
  });
});
it("declines malformed, incomplete and misbound journal content", async () => {
  const pages = [
    { declined: "irregular" },
    { head: 1, transactions: [[tx, 2, journal()]] },
    { head: 1, transactions: [[tx, 1, journal().slice(1)]] },
    {
      head: 1,
      transactions: [
        [
          tx,
          1,
          [
            wire("p", ":_tx/position", { type: "number", value: 1 }),
            wire("c", ":_tx/change", {
              type: "json",
              value: { op: "assert", entityId: "missing" },
            }),
          ],
        ],
      ],
    },
  ];
  for (const page of pages) {
    const client = { request: async () => page } as unknown as DatomicClient;
    await expect(
      datomicReplicaSource(client, "s2-dGVzdA", async () => 1).feed(0, 1, 0),
    ).rejects.toThrow();
  }
});

// [DX-ACT8, sixth review B1] The replica's two feed sources follow a feed across a page the gateway refuses as too large
// (413 JournalPageTooLarge with `maximum`, as journal.clj: a page of one transaction is never refused) and reach the true
// head with every journal once and in order, as the replica's follow checks it (`Replica.applyFeed`: contiguous
// positions, none past the head, no empty page short of the head). Without a refusal each feed is one request, as before.
describe("[B1] the replica's feed across a page past the gateway's bound", () => {
  const head = 40;
  const txOf = (p: number) => "_tx/" + String(p).padStart(26, "0");
  const row = (p: number, id: string, attribute: string, value: { type: string; value: unknown }) =>
    encodeRowText({
      id,
      entity_id: txOf(p),
      attribute,
      value_type: value.type,
      value_string: value.type === "ref" ? value.value : null,
      value_number: value.type === "number" ? value.value : null,
      value_boolean: null,
      value_datetime: null,
      value_json: null,
      recorded_position: p,
      recorded_at: 100 + p,
      valid_from: 0,
      valid_to: null,
      created_by: "test",
      entity_type: "_Transaction",
      schema_version: 1,
      tx_id: null,
      retracted_at: null,
      retracted_position: null,
      retract_tx_id: null,
    } as TripleRow);
  const journalAt = (p: number) => [
    row(p, "p" + p, ":_tx/position", { type: "number", value: p }),
    row(p, "e" + p, ":_tx/changed-entity", { type: "ref", value: "e" + p }),
  ];
  const fake = (bound: number, charsOf: (p: number) => number) => {
    const bodies: any[] = [];
    const client = {
      request: async (_method: string, route: string, body: any) => {
        bodies.push(body);
        if (!route.endsWith("/transactions")) throw new Error("unexpected route " + route);
        const page: unknown[] = [];
        let chars = 0;
        for (let p = body.after + 1; p <= head && page.length < body.limit; p++) {
          chars += charsOf(p);
          if (page.length > 0 && chars > bound)
            throw new DatomicHttpError(
              413,
              "JournalPageTooLarge",
              "Journal page too large",
              page.length,
            );
          page.push(
            body.replicaRows
              ? [txOf(p), p, journalAt(p), { position: p }]
              : [txOf(p), p, journalAt(p)],
          );
        }
        return { head, transactions: page };
      },
    } as unknown as DatomicClient;
    return { client, bodies };
  };
  const follow = async (source: {
    feed: (
      after: number,
      limit: number,
      waitMs: number,
    ) => Promise<{ head: number; transactions: readonly { position: number }[] }>;
  }) => {
    let watermark = 0,
      feeds = 0;
    const seen: number[] = [];
    while (watermark < head) {
      const page = await source.feed(watermark, 1000, 0);
      feeds++;
      expect(page.transactions.length > 0 || page.head <= watermark).toBe(true);
      for (const tx of page.transactions) {
        expect(tx.position).toBe(watermark + 1);
        expect(tx.position).toBeLessThanOrEqual(page.head);
        seen.push(tx.position);
        watermark = tx.position;
      }
    }
    return { watermark, seen, feeds };
  };
  const all = Array.from({ length: head }, (_, i) => i + 1);
  for (const [name, make] of [
    [
      "the journal source",
      (c: DatomicClient) => datomicReplicaSource(c, "s2-dGVzdA", async () => head),
    ],
    [
      "the inline source",
      (c: DatomicClient) => inlineSource(c, "s2-dGVzdA", async () => head, 200),
    ],
  ] as const)
    it(
      name +
        ": reaches the true head with every journal once; without a refusal one request per feed, as before",
      async () => {
        // Every page past 5 characters refused; journal 17 alone is 9 characters (served alone).
        const refused = fake(5, (p) => (p === 17 ? 9 : 1));
        const r = await follow(make(refused.client));
        expect(r.watermark).toBe(head);
        expect(r.seen).toEqual(all);
        // The journal source asks for 1,000 and is refused at 6: its first feed holds the whole feed to the head.
        if (name === "the journal source") expect(r.feeds).toBe(1);
        const plain = fake(Infinity, () => 1);
        const p = await follow(make(plain.client));
        expect(p.seen).toEqual(all);
        expect(plain.bodies.length).toBe(p.feeds);
        expect(plain.bodies[0]).toEqual(
          name === "the journal source"
            ? { after: 0, limit: 1000, waitMs: 0 }
            : { after: 0, limit: 16, waitMs: 0, replicaRows: true, validAt: 200 },
        );
      },
    );
});
