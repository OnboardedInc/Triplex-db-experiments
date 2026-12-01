import assert from "node:assert/strict";
import { mock } from "node:test";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { ErasureChanged } from "../../../bench/lib/datomic-erasure.ts";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import type { Archive } from "../actv-lazy/join/archive.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { hash, pack } from "../notify1/store.ts";

const scopeName = "settled-reader-order";
const database =
  "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(scopeName))).toString("base64url");
const writtenUnder = 7;
const at = 20;
const account = "fixture";
const epoch = "fixture-epoch";
const event = { at: 10, value: { sequence: 1 } };
const keys = Array.from({ length: 33 }, (_, i) => "recorded-notices:" + (i + 1));
let previous = hash([account, epoch, "receiver-genesis"]);
const packets = keys.map((key, index) => {
  const packet = {
    account,
    epoch,
    batch: index + 1,
    previous,
    event: event.value.sequence,
    position: event.at,
    recipe: hash(event.value),
    start: index,
    through: index + 1,
    deliveries: [
      {
        id: key,
        key,
        kind: "fixture",
        payload: "null",
        rule: "fixture",
        seq: 1n,
        subject: "fixture-" + index,
        version: "fixture",
      },
    ],
    erasureSeq: writtenUnder,
  };
  previous = hash(packet);
  return packet;
});
const rows = new Map(keys.map((key, i) => [key, { key, at, value: pack(packets[i]) }]));
const loads: string[][] = [];
const db = {
  async get(key: string, position: number) {
    assert.equal(key, "notice-progress");
    assert.equal(position, at);
    return {
      value: {
        epoch,
        batch: packets.length,
        entries: packets.length,
        previous,
        erasureSeq: writtenUnder,
      },
    };
  },
  async rows(wanted: string[], position: number) {
    assert.equal(position, at);
    loads.push([...wanted]);
    return new Map(
      wanted.map((key) => {
        const row = rows.get(key);
        assert.ok(row);
        return [key, row];
      }),
    );
  },
};
const archive = {
  db,
  frames: "count",
  source: {
    db: { prefix: account },
    s: {
      comp: { scopeName, backend: { name: "datomic", url: "http://" + scopeName } },
      head: async () => at,
    },
    notices: {
      async event(sequence: number, head: number) {
        assert.equal(sequence, event.value.sequence);
        assert.equal(head, at);
        return event;
      },
    },
  },
} as unknown as Archive;

// [DX-ORD3] Why: exercise resumption with both a buffered packet and a new batch.
// Rejected: collecting all packets at once (it cannot pause the caller at the boundary).
let sequence = writtenUnder;
mock.method(DatomicClient.prototype, "erasureFrontier", async (requested: string) => {
  assert.equal(requested, database);
  return { database, protected: true, seq: sequence, erased: {} };
});
try {
  const notices = new RecordedNotices(archive, "whole");
  for (const consumed of [1, 32]) {
    sequence = writtenUnder;
    const before = loads.length;
    const stream = notices.streamPackets(at);
    for (let i = 0; i < consumed; i++) {
      assert.deepEqual(await stream.next(), { done: false, value: packets[i] });
    }
    sequence++;
    await assert.rejects(stream.next(), ErasureChanged);
    assert.deepEqual(loads.slice(before), [keys.slice(0, 32)]);
  }
  console.log(
    "DX_ORD3_PACKET_RESUME PASS buffered=ErasureFrontierChanged next-batch=ErasureFrontierChanged extra-loads=0",
  );
} finally {
  mock.restoreAll();
}
