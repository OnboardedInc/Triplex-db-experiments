// [DX-ACT10, sixth review] Attacks on the Publish line at d1114f634 (code 7cb36246d), in process, diagnostic only.
// C1: the calendar in bounded rows (calendar.ts, Y9) against a sorted-set model, with the store reduced to its rows:
// every plan's operations are applied as the store would (a retraction removes the row it names, an assertion writes a
// row under a new ID), and after each commit the whole calendar, its first instant and its row bounds are checked.
// Run: node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review6.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical } from "../../../bench/lib/w0-world.ts";
import { CalendarWork, calendarLayout, calendarMin, calendarPuts, type CalendarShape } from "../actv-lazy/join/calendar.ts";

type Row = { id: string; value: unknown };
/** The rows of one account's documents, as `Documents` reads and writes them (`row`, `get`, `put`, `change`). */
class Rows {
  readonly rows = new Map<string, Row>();
  readonly prefix = "acct/x/joined:";
  private n = 0;
  async row<T>(k: string, _p: number) {
    const r = this.rows.get(k);
    return r ? ({ id: r.id, value: structuredClone(r.value) } as { id: string; value: T }) : undefined;
  }
  async get<T>(k: string, p: number) {
    const r = await this.row<T>(k, p);
    assert(r, "Missing durable " + k);
    return r;
  }
  put(k: string, value: unknown) {
    return { op: "assert" as const, entityId: this.prefix + k, attribute: "notice/value", value: { type: "string", value: canonical(value) }, validFrom: 0 };
  }
  change(k: string, old: Row | undefined, value: unknown) {
    return [...(old ? [{ op: "retract" as const, id: old.id }] : []), this.put(k, value)];
  }
  /** Applies one plan's operations; returns the problems a store would refuse or a reader would trip on. */
  apply(ops: readonly any[]) {
    const problems: string[] = [];
    const asserted = new Set<string>();
    for (const o of ops) {
      if (o.op === "retract") {
        const k = [...this.rows].find(([, r]) => r.id === o.id)?.[0];
        if (!k) problems.push("retracts a row that is not live: " + o.id);
        else this.rows.delete(k);
      } else {
        const k = o.entityId.slice(this.prefix.length);
        if (asserted.has(k)) problems.push("two assertions of " + k + " in one plan");
        asserted.add(k);
        if (this.rows.has(k)) problems.push("asserts " + k + " while its row is live (no retraction first)");
        this.rows.set(k, { id: "t" + this.n++, value: JSON.parse(o.value.value) });
      }
    }
    return problems;
  }
}
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const instant = (k: number) => new Date(Date.UTC(2027, 0, 1) + k * 1000).toISOString().replace("Z", "000Z");

test("C1: the calendar in bounded rows against a sorted-set model: random inserts (one to five a plan), ticks, small and default row bounds, thousands of plans", async () => {
  const shapes: [string, CalendarShape][] = [["tiny", { listMax: 4, leafMax: 3, fanout: 3 }], ["small", { listMax: 8, leafMax: 4, fanout: 4 }],
    ["default", { listMax: 256, leafMax: 64, fanout: 256 }]];
  const summary: Record<string, unknown>[] = [];
  for (const [name, shape] of shapes)
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = rng(seed * 7919 + name.length), db = new Rows(), model = new Set<string>();
      const plans = name === "default" ? 1500 : 3000, pool = name === "default" ? 4000 : 300;
      // The enrolment: a sorted list laid out as calendarPuts does (the default calendarShape only; small shapes start empty).
      assert.deepEqual(db.apply(name === "default" ? calendarPuts(db as never, []) : [db.put("join-calendar", [])]), []);
      let maxDepth = 0, maxRows = 1, ticks = 0, inserts = 0, problems: string[] = [];
      for (let k = 0; k < plans; k++) {
        const w = new CalendarWork(db as never, k, shape);
        if (model.size && r() < 0.3) {
          const due = await w.removeMin();
          const first = [...model].sort()[0]!;
          assert.equal(due, first, name + " seed " + seed + " plan " + k + ": the tick took " + due + ", the model's first is " + first);
          model.delete(first);
          ticks++;
        } else {
          const n = 1 + Math.floor(r() * 5);
          for (let i = 0; i < n; i++) {
            const x = instant(Math.floor(r() * pool));
            const added = await w.insert(x);
            assert.equal(added, !model.has(x), name + " seed " + seed + " plan " + k + ": insert of " + x + " said " + added);
            model.add(x);
            inserts++;
          }
        }
        problems = db.apply(w.ops());
        assert.deepEqual(problems, [], name + " seed " + seed + " plan " + k);
        const check = new CalendarWork(db as never, k, shape);
        const all = await check.all();
        assert.equal(canonical(all.instants), canonical([...model].sort()), name + " seed " + seed + " plan " + k + ": the calendar differs from the model");
        assert.equal(await calendarMin(db as never, k), [...model].sort()[0], name + " seed " + seed + " plan " + k + ": the first instant");
        assert.equal(all.rows, db.rows.size, name + " seed " + seed + " plan " + k + ": rows the walk reaches against rows stored");
        for (const [key, row] of db.rows) {
          const v = row.value as any;
          if (key === "join-calendar" && Array.isArray(v)) assert(v.length <= shape.listMax, "the root list over its bound");
          else if (Array.isArray(v)) assert(v.length >= 1 && v.length <= shape.leafMax, "a leaf out of its bounds: " + key + " " + v.length);
          else assert(v.kids.length >= 1 && v.kids.length <= shape.fanout, "a node out of its bounds: " + key);
        }
        maxDepth = Math.max(maxDepth, all.depth);
        maxRows = Math.max(maxRows, db.rows.size);
      }
      summary.push({ shape: name, seed, plans, inserts, ticks, instantsAtEnd: model.size, rowsAtEnd: db.rows.size, maxRows, maxDepth });
    }
  console.log("[C1] " + JSON.stringify(summary));
});

test("C2: the one-list form is today's bytes while it holds 256 instants or fewer, and the layout of 257 is bounded rows", () => {
  const xs = Array.from({ length: 257 }, (_, k) => instant(k));
  assert.equal(canonical(calendarLayout(xs.slice(0, 256)).root), canonical(xs.slice(0, 256)));
  const big = calendarLayout(xs);
  assert(!Array.isArray(big.root) && big.nodes.length === 5 && (big.root as any).min === xs[0]);
  console.log("[C2] " + JSON.stringify({ rootAt257: big.root, leaves: big.nodes.map(([k, v]) => [k, (v as string[]).length]) }));
});
