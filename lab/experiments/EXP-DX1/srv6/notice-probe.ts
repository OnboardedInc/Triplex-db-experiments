import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";
import { ErasureChanged } from "../../../bench/lib/datomic-erasure.ts";
import { Documents, hash } from "../notify1/store.ts";
import { openStore } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";

type Removal = { command: string; position: number; sequence: number };
type Cursor = { event: number; batch: number; restart?: number; since?: number };

export async function startNoticeProbe(input: {
  scope: string; account: string; before: number; out: string; source: string; agedSha256: string;
  slot: string; stackAttempt: string; readHead: () => Promise<number>;
}) {
  // [DX-SRV6] Why: an owed release and delivery run through the very same removal,
  // on the restored database. Rejected: quoting the detached ACT11 toy run for this row.
  const { scope, account, before, out, source, agedSha256, slot, stackAttempt, readHead } = input;
  const people = 20, run = randomUUID();
  const roster = Array.from({ length: people }, (_, i) => W0.placementId(i));
  const heldSeal = sha256(canonical([scope, account, before, source, agedSha256, roster]));
  const binding = { source, agedSha256, scope, account, slot, stackAttempt, heldSeal, run };
  const store = await openStore(scope, "act2-deep", "write", {
    account, prefix: "acct/" + account + "/", people, cut: before, seal: heldSeal, namespace: true,
    verifyThrough: async (position) => assert(position >= before && position <= await readHead()),
    committed: () => {},
  });
  const sinkStore = await openStore("lazy-srv6-notice-" + run);
  const a = new JoinedAccount(store), sink = new Documents(sinkStore.comp, "sink");
  const values = await Archive.open(a, new BulkQueue(1), "values", "bytes");
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  const notices = new RecordedNotices(noticeArchive);
  const validTime = W0.POPULATION_VALID_TIME;
  const publish = async (forms: number) => {
    const name = "srv6-" + run + "-" + forms;
    const doc = largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=2,permille=1000`));
    await a.publish(name, doc, validTime, "owed");
    const observed = await a.notices.observe();
    return observed.value.sequence;
  };
  let openReader: ReturnType<Archive["storedStream"]> | undefined;
  const close = async () => {
    try {
      await openReader?.return();
    } finally {
      await Promise.allSettled([values.close(), noticeArchive.close(), store.close(), sinkStore.close()]);
    }
  };
  let baseline: number, owed: number;
  let pagesLoaded = 0;
  let controlPageLoads: number;
  try {
    await a.installHeld(validTime);
    baseline = await publish(2);
    assert.equal((await values.runValues(baseline)).status, "stored");
    // [DX-SRV6] Why: count page loads from the bound earlier release across removal.
    // Rejected: treating a later refusal as proof that no settled page was loaded.
    const rows = values.db.rows.bind(values.db);
    values.db.rows = (keys, at) => {
      pagesLoaded += keys.filter(key => key.startsWith(`answer:${baseline}:`)).length;
      return rows(keys, at);
    };
    openReader = values.storedStream(baseline);
    assert(!(await openReader.next()).done && pagesLoaded > 0, "Earlier release must serve a settled page before removal");
    controlPageLoads = pagesLoaded;
    await notices.record(baseline);
    assert(await notices.deliver(sink, await noticeArchive.store.head()) > 0);
    owed = await publish(3);
    assert(owed > baseline);
  } catch (error) {
    await close();
    throw error;
  }

  return {
    close,
    async finish(removal: Removal, removedValues: Set<string>) {
      assert(removal.position > before && Number.isSafeInteger(removal.sequence));
      assert(openReader);
      const freshReader = values.storedStream(baseline);
      const beforeReads = pagesLoaded;
      const refusals = await Promise.allSettled([
        freshReader.next(), openReader.next(), values.stored(baseline),
      ]);
      await freshReader.return();
      const pageLoadsAfterRemoval = pagesLoaded - beforeReads;
      const settledRead = { earlierRelease: baseline, controlPageLoads, pageLoadsAfterRemoval,
        outcomes: refusals.map(value => value.status === "rejected" && value.reason instanceof ErasureChanged
          ? value.reason.name : value.status === "fulfilled" ? "returned" : String(value.reason)) };
      fs.writeFileSync(path.join(out, "settled-read.json"), JSON.stringify({
        ...binding, removal, ...settledRead,
      }, null, 2) + "\n", { flag: "wx" });
      assert.deepEqual(settledRead.outcomes, Array(3).fill("ErasureFrontierChanged"));
      assert.equal(pageLoadsAfterRemoval, 0, "The earlier settled pages must be refused before loading");
      let settled: string;
      try {
        settled = (await values.runValues(owed)).status;
      } catch (error) {
        if (!(error instanceof Error) || (error.name !== "ReleaseSettlementStale" &&
          !error.message.startsWith("ReleaseSettlementStale"))) throw error;
        settled = "stale";
      }
      await notices.record(owed);
      assert(await notices.deliver(sink, await noticeArchive.store.head()) > 0, "No post-removal deliveries");
      const next = await publish(4);
      assert(next > owed);
      const head = await store.head();
      const event = await a.notices.event(next, head);
      assert(event.at > removal.position);
      assert.equal((await values.runValues(next)).status, "stored");
      if (settled === "stale") assert.equal((await values.runValues(owed)).status, "superseded");
      await notices.record(next);
      const at = await noticeArchive.store.head();
      const packets = await notices.packets(at);
      const cursor = (await noticeArchive.db.get<Cursor>("notice-progress", at)).value;
      assert(cursor.event > next && packets.some(packet => packet.event === next));
      const effects = await notices.deliver(sink, at);
      assert(effects > 0);
      assert.equal(await notices.deliver(sink, at), 0);
      const last = packets.at(-1)!;
      const key = "received:" + hash([last.account, last.epoch]);
      const checkpoint = (await sink.get<{ batch: number; digest: string }>(key, await sink.head())).value;
      assert.deepEqual(checkpoint, { batch: last.batch, digest: hash(last) });
      const expected: W0.Delivery[] = [], ledgers = new Map<string, W0.ItemState[]>();
      const first = cursor.since ?? 1;
      for (let n = first; n < cursor.event; n++) {
        const release = await a.notices.event(n, head);
        const selection = n === cursor.since ? roster : await a.noticeSelection(release);
        const work = await a.notices.work(release, selection, head);
        for (const [i, subject] of selection.entries()) {
          const y = W0.publish({ items: ledgers.get(subject) ?? [], subjects: [], pending: [] },
            [{ subject, release: release.value.nextHash, basis: { tx: BigInt(release.at), validTime: release.value.validTime }, workItems: work[i]! }]);
          expected.push(...y.deliveries);
          ledgers.set(subject, [...y.state.items]);
        }
      }
      const observed = packets.flatMap(packet => packet.deliveries);
      assert.equal(canonical(observed), canonical(expected), "Notice effects differ from the reference fold");
      const stored = await readLedgers(noticeArchive.db, roster, at);
      for (const subject of roster)
        assert.equal(canonical(stored.get(subject)!.items), canonical(ledgers.get(subject) ?? []));
      const clean = canonical([observed, [...ledgers]]);
      for (const value of removedValues) assert(!clean.includes(value), "Notice output included a removed value");
      fs.writeFileSync(path.join(out, "notices.json"), JSON.stringify({
        ...binding, removal, baseline, owed, settled, next, at, cursor, checkpoint, settledRead,
        packets: packets.length, effects, replayEffects: 0, expectedSha256: sha256(canonical(expected)),
        observedSha256: sha256(canonical(observed)),
      }, null, 2) + "\n", { flag: "wx" });
    },
  };
}
