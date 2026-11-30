// [DX-ACT10, seventh review] B1's fix (`packages/datomic/src/journalPage.ts` and the adapter's bounded loop), attacked
// with randomized feeds against a model of the gateway's page route: journals at random positions with gaps, random
// sizes (some alone past the bound), a random size bound, refusals on the continuation requests themselves, and a feed
// that grows while a page is being read down. Every answer is compared with an unbounded read of the same feed:
// positions in order, no duplicate, no gap, the caller's limit held or the feed's end reached, never more than asked.
// P4: the replica's two sources when a refused page is continued at another gateway (a promotion).
// Run: copy into packages/datomic/test of a checkout at the code under review, then `npx vitest run
// test/review7-journal-page.test.ts` (in process; the bounded loop through the real adapter against an HTTP fake on
// 127.0.0.1). ACT10_R7_OUT=<file> appends the numbers.
import { appendFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatomicClient, DatomicHttpError } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { journalPage } from "../src/journalPage.js";
import { databaseName } from "../src/scopeName.js";
import { encodeRowText } from "../src/rowText.js";

const record = (line: string) => { console.log(line); if (process.env["ACT10_R7_OUT"]) appendFileSync(process.env["ACT10_R7_OUT"], line + "\n"); };
const rng = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
};
const txOf = (p: number) => "_tx/" + String(p).padStart(26, "0");
const journalRow = (p: number) =>
  encodeRowText({ id: "J" + String(p).padStart(25, "0"), entity_id: txOf(p), attribute: ":_tx/command-id", value_type: "string",
    value_string: "cmd-" + p, value_number: null, value_boolean: null, value_datetime: null, value_json: null,
    recorded_at: p, recorded_position: p, valid_from: 0, valid_to: null, retracted_at: null, retracted_position: null,
    retract_tx_id: null, schema_version: 1, entity_type: "_Transaction", created_by: null, tx_id: txOf(p) } as never);

const positionRow = (p: number) =>
  encodeRowText({ id: "P" + String(p).padStart(25, "0"), entity_id: txOf(p), attribute: ":_tx/position", value_type: "number",
    value_string: null, value_number: p, value_boolean: null, value_datetime: null, value_json: null,
    recorded_at: 100 + p, recorded_position: p, valid_from: 0, valid_to: null, retracted_at: null, retracted_position: null,
    retract_tx_id: null, schema_version: 1, entity_type: "_Transaction", created_by: "test", tx_id: null } as never);

/** The gateway's page route, modelled: physical entries 1..head, journals on some of them, each with a size; a page is
 * refused (413, `maximum` = the transactions that fitted) when, after transaction i > 0, its size passes `bound`; a
 * bounded request also stops after `examine` entries. After each answered or refused request the feed may grow. */
class Feed {
  head: number;
  /** The head the last answered (200) reply carried: what a short answer must cover. */
  answeredHead = 0;
  readonly journals = new Map<number, number>();
  readonly requests: Record<string, unknown>[] = [];
  constructor(readonly r: () => number, head: number, readonly bound: number, readonly examine: number, readonly growth: number) {
    this.head = 0;
    this.grow(head);
  }
  grow(n: number) {
    for (let k = 0; k < n; k++) {
      this.head++;
      if (this.r() < 0.6) this.journals.set(this.head, this.r() < 0.05 ? this.bound * 2 : 1 + Math.floor(this.r() * this.bound / 3));
    }
  }
  positionsAfter(after: number) {
    return [...this.journals.keys()].filter((p) => p > after).sort((a, b) => a - b);
  }
  answer(input: Record<string, unknown>) {
    this.requests.push({ ...input });
    const after = input["after"] as number, limit = input["limit"] as number, bounded = input["bounded"] === true;
    const out: number[] = [];
    let examined = 0, scanned = after, stopped = "end";
    for (let p = after + 1; p <= this.head; p++) {
      if (out.length >= limit) { stopped = "limit"; break; }
      if (bounded && examined >= this.examine) { stopped = "entries"; break; }
      examined++;
      scanned = p;
      if (this.journals.has(p)) out.push(p);
    }
    if (out.length >= limit && stopped === "end") stopped = "limit";
    let chars = 0;
    for (const [i, p] of out.entries()) {
      chars += this.journals.get(p)!;
      if (i > 0 && chars > this.bound) {
        if (this.r() < this.growth) this.grow(1 + Math.floor(this.r() * 5));
        return { status: 413, body: { code: "JournalPageTooLarge", message: "Journal page too large", maximum: i } };
      }
    }
    const reply = { head: this.head, transactions: out.map((p) => [txOf(p), p, [journalRow(p)]]), clockEnds: out.map((p) => [p, p]),
      ...(bounded ? { examined, next: stopped === "limit" ? out.at(-1)! : scanned, stopped } : {}) };
    this.answeredHead = this.head;
    if (this.r() < this.growth) this.grow(1 + Math.floor(this.r() * 5));
    return { status: 200, body: reply };
  }
}
/** A client whose `request` is the model (the plain path, through `journalPage` itself). */
const modelClient = (f: Feed) => ({
  async request<R>(_m: string, _route: string, body: unknown): Promise<R> {
    const a = f.answer(body as Record<string, unknown>);
    if (a.status === 413) throw new DatomicHttpError(413, "JournalPageTooLarge", "Journal page too large", (a.body as { maximum: number }).maximum);
    return a.body as R;
  },
});
/** What a reader must get: the positions after `after` in order, `limit` of them, or every one the feed held when the
 * last request was answered. */
function check(f: Feed, after: number, limit: number, got: number[], headAtLast: number) {
  const all = f.positionsAfter(after);
  for (let i = 1; i < got.length; i++) expect(got[i]!).toBeGreaterThan(got[i - 1]!);
  expect(got).toEqual(all.slice(0, got.length));
  expect(got.length).toBeLessThanOrEqual(limit);
  if (got.length < limit) expect(got).toEqual(all.filter((p) => p <= headAtLast));
}

describe("[DX-ACT10, seventh review] B1's page-down", () => {
  it("P1: the plain path (`journalPage`), 400 randomized feeds with refusals, refusals on the continuation and a growing feed", async () => {
    const stats = { feeds: 0, refused: 0, requests: 0, continuations: 0, continuationRefused: 0, grew: 0, shortAtEnd: 0, single: 0 };
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed * 7919);
      const f = new Feed(r, 20 + Math.floor(r() * 400), 10 + Math.floor(r() * 200), 1_000_000, r() < 0.5 ? 0.3 : 0);
      const after = Math.floor(r() * f.head * 0.3), limit = 1 + Math.floor(r() * (r() < 0.5 ? 50 : 1000)), head0 = f.head;
      const page = await journalPage<{ head: number; transactions: [string, number, string[]][] }>(modelClient(f) as never, "db", { after, limit, waitMs: 0 });
      const got = page.transactions.map((t) => t[1]);
      const headAtLast = page.head;
      check(f, after, limit, got, headAtLast);
      stats.feeds++;
      stats.requests += f.requests.length;
      stats.refused += f.requests.length > 1 ? 1 : 0;
      stats.continuations += f.requests.filter((q) => q["after"] !== after).length;
      // A refusal of a continuation: a request asked again from the same position, that position past the first.
      stats.continuationRefused += f.requests.filter((q, i) => i > 0 && q["after"] !== after && q["after"] === f.requests[i - 1]!["after"]).length;
      stats.grew += f.head > head0 ? 1 : 0;
      stats.shortAtEnd += got.length < limit ? 1 : 0;
      stats.single += got.some((p) => f.journals.get(p)! > f.bound) ? 1 : 0;
      // Without a refusal, exactly the one request the reader sent before.
      if (f.requests.length === 1) expect(f.requests[0]).toEqual({ after, limit, waitMs: 0 });
      // Every request asks from the last position held, with no wait after the first.
      for (const q of f.requests.slice(1)) expect(q["waitMs"]).toBe(0);
    }
    record("[R7-P1] " + JSON.stringify(stats));
  });
  it("P2: a refusal that names no usable maximum (0, negative, not an integer, not below the limit) fails the read at once", async () => {
    for (const maximum of [0, -1, 2.5, 5, 6, undefined]) {
      let calls = 0;
      const client = { async request() { calls++; throw new DatomicHttpError(413, "JournalPageTooLarge", "x", maximum as never); } };
      await expect(journalPage(client as never, "db", { after: 0, limit: 5, waitMs: 0 })).rejects.toBeInstanceOf(DatomicHttpError);
      expect(calls).toBe(1);
    }
  });
});

// P4: the replica's two sources when the gateway behind the client changes between a refused request and its
// continuation (a promotion: the continuation is answered by another gateway whose journal is the same but whose head
// is behind, equal or ahead). The replica's own follow checks (`Replica.applyFeedTraced`) are applied to each page:
// contiguous positions from the watermark, none past the page's head, no empty page short of the head, head not behind
// the watermark. A page that breaks one invalidates the replica (a rebuild); a silent error would be a page that passes
// them with a gap or a duplicate.
describe("[DX-ACT10, seventh review] B1's replica sources at a promotion", () => {
  it("P4: a refused page continued at another gateway (behind by 1 to 3, equal, ahead by 1 to 3): rebuild or exact, never a silent gap", async () => {
    const { datomicReplicaSource } = await import("../src/replica/source.js");
    const { inlineSource } = await import("../src/replica/inlineSource.js");
    const out: Record<string, Record<string, number>> = {};
    const invalidSample: unknown[] = [];
    for (const name of ["journal", "inline"] as const)
      for (const shift of [-3, -2, -1, 0, 1, 2, 3]) {
        const tally = { exact: 0, invalidates: 0, silent: 0, promoted: 0 };
        for (let seed = 1; seed <= 40; seed++) {
          const r = rng(seed * 31 + shift + 100);
          const headA = 30 + Math.floor(r() * 40), bound = 3 + Math.floor(r() * 6);
          // Gateway A answers until it has answered one page after a refusal; every later request reaches gateway B, whose
          // head is the last position A served plus `shift` (behind it, on it, or past it).
          let refused = false, headB: number | undefined;
          const client = {
            async request(_m: string, _route: string, body: any) {
              const head = headB ?? headA;
              const page: [string, number, ...unknown[]][] = [];
              let chars = 0;
              for (let p = body.after + 1; p <= head && page.length < body.limit; p++) {
                chars += 1;
                if (page.length > 0 && chars > bound) {
                  refused = true;
                  throw new DatomicHttpError(413, "JournalPageTooLarge", "x", page.length);
                }
                page.push(body.replicaRows ? [txOf(p), p, [positionRow(p)], { position: p }] : [txOf(p), p, [positionRow(p)]]);
              }
              if (refused && headB === undefined) headB = Math.max(0, (page.at(-1)?.[1] ?? body.after) + shift);
              return { head, transactions: page };
            },
          } as never;
          const source = name === "journal" ? datomicReplicaSource(client, "s2-dGVzdA", async () => headA)
            : inlineSource(client, "s2-dGVzdA", async () => headA, 200);
          const watermark = Math.floor(r() * 5);
          let page: { head: number; transactions: readonly { position: number }[] };
          try { page = await source.feed(watermark, 1000, 0) as never; } catch (e) { record("[R7-P4-error] " + String(e)); tally.invalidates++; continue; }
          if (headB !== undefined) tally.promoted++;
          let expected = watermark, ok = page.head >= watermark;
          for (const tx of page.transactions) if (tx.position !== ++expected || tx.position > page.head) ok = false;
          if (!page.transactions.length && page.head > watermark) ok = false;
          if (!ok) {
            tally.invalidates++;
            if (invalidSample.length < 3) invalidSample.push({ name, shift, watermark, headA, headB, head: page.head, positions: page.transactions.map((t) => t.position) });
            continue;
          }
          // Passing the follow checks, the positions are contiguous from the watermark: a silent error would be a position
          // past the journal either gateway holds.
          if (page.transactions.every((t) => t.position <= Math.max(headA, headB ?? 0))) tally.exact++; else tally.silent++;
        }
        out[name + " " + shift] = tally;
        expect(tally.silent).toBe(0);
      }
    record("[R7-P4] " + JSON.stringify(out));
    record("[R7-P4-invalid-sample] " + JSON.stringify(invalidSample));
  });
});

// The bounded loop, through the real adapter against an HTTP fake of the same model.
const scope = JSON.stringify(["triplex-scope-v1", "test", "test", "act10-r7-bounded", 0]);
const db = databaseName(scope);
let current: Feed | undefined;
let server: Server;
let client: DatomicClient;
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url !== `/v2/db/${db}/transactions` || !current) { res.statusCode = 404; res.end("{}"); return; }
      const a = current.answer(JSON.parse(body));
      res.statusCode = a.status;
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  client = new DatomicClient(`http://127.0.0.1:${port}`, 30000);
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("[DX-ACT10, seventh review] B1's bounded loop", () => {
  it("P3: `getTransactionsAfter` with bounded pages, 200 randomized feeds: the caller gets its limit or the end, never more, no duplicate, no gap", async () => {
    const stats = { feeds: 0, requests: 0, refusals: 0, short: 0 };
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 104729);
      const f = new Feed(r, 20 + Math.floor(r() * 300), 10 + Math.floor(r() * 150), 1 + Math.floor(r() * 40), r() < 0.5 ? 0.3 : 0);
      current = f;
      const after = Math.floor(r() * f.head * 0.3), limit = 1 + Math.floor(r() * (r() < 0.5 ? 40 : 1000));
      const adapter = makeDatomicStorageAdapter(client, scope, { layout: "lean", boundedJournalPages: true });
      const page = await Effect.runPromise(adapter.getTransactionsAfter!(after, limit));
      const got = (page ?? []).map((t) => Number(t.txId.slice(4)));
      check(f, after, limit, got, f.answeredHead);
      stats.feeds++;
      stats.requests += f.requests.length;
      stats.refusals += f.requests.filter((q, i) => i > 0 && q["after"] === f.requests[i - 1]!["after"]).length;
      stats.short += got.length < limit ? 1 : 0;
    }
    record("[R7-P3] " + JSON.stringify(stats));
  });
});
