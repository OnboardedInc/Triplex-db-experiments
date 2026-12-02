import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ErasureChanged, readErasure } from "../../../bench/lib/datomic-erasure.ts";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { openStore } from "../actv-lazy/store.ts";
import { keyFor } from "../scale1/decision/plan.ts";
import { facts as heldFacts, type Account } from "../scale2/population.ts";
import { command } from "../w1/group/workload.ts";
import { RULE, peer, protect, release, removeOne, text } from "./notices.ts";

async function countReaderCase() {
  const name = "dx-scale-decision-" + randomUUID() + "-0";
  const { db } = await peer.create(String(runtimeApi.DatabaseScope.test(name)), "lean", true, 35_000);
  const attribute = ":file/expiresOn", expiry = "2023-07-21";
  const initial = await protect(db, [attribute]);
  const acct: Account = { index: 22, key: keyFor(22), kind: "publish", people: 2 };
  const first = heldFacts(acct, 0);
  const file = first.find((row) => row.a === attribute)!;
  file.v = { type: "string", value: expiry };
  await peer.transact(db, {
    ...command("act11/count-reader/seed", [...first, ...heldFacts(acct, 1)] as never, [], false),
    groupAccount: acct.key,
  } as never);
  const pin = await peer.begin(db);
  await peer.release(db, pin.handle);
  const store = await openStore(name, "act2-deep", "write", {
    account: acct.key, prefix: `acct/${acct.key}/`, people: acct.people, cut: pin.position, namespace: true,
    seal: sha256(canonical(["act11-count-reader", name])), verifyThrough: async () => {}, committed: () => {},
  });
  try {
    const account = new JoinedAccount(store);
    await account.installHeld(valid);
    const publication = await account.publish("act11-count-reader-publish", release(2), valid, "owed");
    const sequence = (await account.notices.observe()).value.sequence;
    assert.equal((await account.receipt(sequence)).marker.storage, "owed");
    const archive = await Archive.open(account, new BulkQueue(1), "values", "count");
    try {
      assert.equal((await archive.runValues(sequence)).status, "stored");
      const subject = W0.placementId(0);
      const basis = { position: publication.position, validTime: valid };
      const expected = await account.reader().readAt(subject, basis);
      assert(expected.json.includes(expiry));

      // [DX-ORD7] Why: prove this pin loads a count page before moving the frontier. Rejected: accepting a refusal from an unexercised archive route.
      let pageLoads = 0;
      const rows = archive.db.rows.bind(archive.db);
      archive.db.rows = (keys, at) => {
        if (keys.some((key) => key.startsWith(`answer:${sequence}:`))) pageLoads++;
        return rows(keys, at);
      };
      const before = await archive.reader().readAt(subject, basis);
      assert.equal(before.route, "receipt-archive");
      assert.equal(before.json, expected.json);
      assert.equal(pageLoads, 1);

      const removal = await removeOne(db, file.e, attribute, "count-reader");
      const frontier = await readErasure(store.comp, acct.key);
      assert(removal.seq > initial.seq);
      assert.equal(frontier?.seq, removal.seq);
      if (RULE === "account") {
        assert(frontier && "accountSeq" in frontier);
        assert.equal(frontier.accountSeq, removal.seq);
      }
      pageLoads = 0;

      let result = "returned";
      try {
        await archive.reader().readAt(subject, basis);
      } catch (e) {
        if (!(e instanceof ErasureChanged)) throw e;
        result = e.name;
      }
      return { result, pageLoadsAfterMove: pageLoads, route: before.route, sequence, removalSeq: removal.seq };
    } finally {
      await archive.close();
    }
  } finally {
    await store.close();
  }
}

try {
  const result = await countReaderCase();
  const pass = result.result === "ErasureFrontierChanged" && result.pageLoadsAfterMove === 0;
  console.log(`ACT11_COUNT_READER ${RULE} ${pass ? "PASS" : "FAIL"} ${text(result)}`);
  process.exitCode = pass ? 0 : 1;
} catch (e) {
  console.log(`ACT11_COUNT_READER ${RULE} FAIL ${text({ error: String(e) })}`);
  process.exitCode = 1;
} finally {
  peer.close();
}
