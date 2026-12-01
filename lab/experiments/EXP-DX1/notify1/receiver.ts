import { ErasureChanged, stampCurrent, withErasure } from "../../../bench/lib/datomic-erasure.ts";
import type { ErasureFrontier } from "../../../../packages/datomic/dist/index.js";
import assert from "node:assert/strict";
import { W0, canonical } from "../../../bench/lib/w0-world.ts";
import { Documents, hash, pack, unpack, type Op, type Check } from "./store.ts";
import type { Packet } from "./dispatcher.ts";
type Receipt = { batch: number; digest: string };
const inbox = (origin: string, s: string) => "receiver:" + origin + ":" + s;
// [DX-ACT11 (b)] A packet of a stream restarted after a removal (`restart`, the removal sequence it restarted at) is
// received under its own origin: its own chain from packet 1 and every subject's state from empty, so each item's
// effects apply again from sequence 1 (NOTICES-AFTER-REMOVAL.md section 3.2). Without `restart`, as before.
const restartOf = (p: Packet) => (p as Packet & { restart?: number }).restart;
const empty = (p: Packet) =>
  hash(restartOf(p) ? [p.account, p.epoch, "receiver-genesis", restartOf(p)] : [p.account, p.epoch, "receiver-genesis"]);
export async function receiveOrdered(
  db: Documents,
  account: string,
  p: Packet,
  digest: string,
  grant?: () => Promise<void>,
  checkpoint?: { binding: string; ops: Op[]; checks: Check[] },
  frontier?: () => Promise<ErasureFrontier | undefined>,
) {
  const requireFrontier = async () => {
    if (frontier || p.erasureSeq !== undefined) {
      const state = await frontier?.();
      // [DX-ACT11] A frontier read for the packet's account on a database guarded per account is compared in the
      // narrow form; any other, as before (`stampCurrent`).
      if (!state || !stampCurrent(state, p.erasureSeq))
        throw new ErasureChanged("Receiver erasure frontier unavailable or stale");
      return state;
    }
  };
  await requireFrontier();
  assert.equal(hash(p), digest);
  assert(p.account === account && p.deliveries.length > 0);
  const origin = restartOf(p) ? hash([p.account, p.epoch, "restart", restartOf(p)]) : hash([p.account, p.epoch]),
    key = "received:" + origin,
    id = key + ":" + p.batch;
  const intent = checkpoint ? [digest, checkpoint.binding] : digest;
  const before = await db.original(id, intent);
  if (before) return false;
  const at = await db.head(),
    head = await db.row<Receipt>(key, at);
  if (head && head.value.batch >= p.batch) {
    // [DX-STG1] Why: another delivery worker can commit this packet between the first receipt lookup and the head read. Rejected: treating a genuine concurrent replay as an ordering failure or accepting a reused number with different bytes.
    assert(await db.original(id, intent), "Missing original receiver receipt");
    return false;
  }
  assert(
    (head?.value.batch ?? 0) + 1 === p.batch && (head?.value.digest ?? empty(p)) === p.previous,
    "Out-of-order receiver packet",
  );
  const subjects = [...new Set(p.deliveries.map((d) => d.subject))],
    rows = await db.rows<string>(
      subjects.map((s) => inbox(origin, s)),
      at,
    );
  const by = new Map<string, W0.Delivery[]>();
  for (const d of p.deliveries) {
    if (!by.has(d.subject)) by.set(d.subject, []);
    by.get(d.subject)!.push(d);
  }
  const ops: Op[] = [];
  for (const [subject, ds] of by) {
    const k = inbox(origin, subject),
      prior = rows.get(k),
      state = prior ? unpack<W0.ReceiverState>(prior.value) : W0.EMPTY_RECEIVER;
    const next = W0.receive(state, ds);
    assert.equal(canonical(next.applied.effects), canonical(ds), "Gap or duplicate at receiver");
    ops.push(...db.change(k, prior, pack(next.state)));
  }
  const ack = { batch: p.batch, digest };
  // [DX-STG1] Why: a single receiver transaction stores the actual ordered effects with deduplication and progress. Rejected: acknowledging a non-idempotent external call whose result can be lost.
  await grant?.();
  const authority = await requireFrontier();
  await withErasure(
    authority?.seq,
    () =>
      db.commit(
        id,
        intent,
        [
          ...ops,
          ...db.change(key, head, ack),
          db.put("effects:" + origin + ":" + p.batch, pack(p.deliveries)),
          ...(authority ? [db.put("effect-erasure:" + origin + ":" + p.batch, authority.seq)] : []),
          ...(checkpoint?.ops ?? []),
        ],
        [db.guard(key, head), ...(checkpoint?.checks ?? [])],
      ),
    authority?.database,
  );
  return true;
}
