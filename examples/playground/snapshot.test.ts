import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { attrs, earlyAt, fixtureDigest, loadFixture } from "./fixture.ts";
import { saves, scaledDailySaves } from "./bundle.ts";
import {
  openSnapshot,
  hostedSmokePrefix,
  hostedSmokeTier,
  openHostedSmoke,
  parseSnapshot,
  snapshotProfiles,
  snapshotSamples,
  writeSnapshot,
} from "./snapshot.ts";

test("snapshot chunks bind their bytes, tier and ordered cut positions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "triplex-playground-snapshot-"));
  try {
    const input = join(dir, "probe");
    const target = join(dir, "snapshot");
    const content = Buffer.from("bytes standing in for a PostgreSQL dump");
    await writeFile(input, content);
    const { manifest, checksum } = await writeSnapshot(input, target, {
      tier: "probe",
      run: "tx2-dxplay1-0123456789ab",
      plan: "small",
      codec: "a".repeat(64),
      checkpoint: { early: 1, middle: 2, head: 3 },
    });
    const opened = await openSnapshot(target, join(dir, "cache"), "probe");
    assert.equal(opened.checksum, checksum);
    assert.equal(opened.manifest.fixtureSha256, fixtureDigest());
    assert.deepEqual(await readFile(opened.inputs[0]!), content);
    await assert.rejects(openSnapshot(target, dir, "other-tier"), /incompatible/);
    assert.throws(
      () =>
        parseSnapshot(
          Buffer.from(JSON.stringify({ ...manifest, fixtureSha256: "0".repeat(64) })),
          "probe",
        ),
      /incompatible/,
    );
    assert.throws(
      () =>
        parseSnapshot(
          Buffer.from(
            JSON.stringify({
              ...manifest,
              checkpoint: { early: 1, middle: 3, head: 2 },
            }),
          ),
          "probe",
        ),
      /cut positions/,
    );
    content[0] = content[0]! ^ 1;
    await writeFile(opened.inputs[0]!, content);
    await assert.rejects(openSnapshot(target, dir, "probe"), /Invalid bundle object/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("only a missing hosted smoke manifest falls back to the committed fixture", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "triplex-playground-smoke-"));
  const content = Buffer.from("bytes standing in for a PostgreSQL dump");
  try {
    const input = join(dir, "probe");
    const target = join(dir, "snapshot");
    const cache = join(dir, "cache");
    await writeFile(input, content);
    const { manifest, checksum } = await writeSnapshot(input, target, {
      tier: hostedSmokeTier,
      run: "tx2-dxplay1-0123456789ab",
      plan: "small",
      codec: "a".repeat(64),
      checkpoint: { early: 1, middle: 2, head: 3 },
    });
    const key = `/v0.1/${hostedSmokeTier}/${fixtureDigest()}/`;
    assert.equal("/" + hostedSmokePrefix() + "/", key);
    let manifestResponse = new Response(null, { status: 404 });
    let chunkResponse = new Response(null, { status: 404 });
    t.mock.method(globalThis, "fetch", (url: URL) => {
      if (url.pathname === key + "manifest.json") return Promise.resolve(manifestResponse);
      assert.equal(url.pathname, key + manifest.objects[0]!.file);
      return Promise.resolve(chunkResponse);
    });
    assert.deepEqual(await openHostedSmoke(cache), loadFixture());
    manifestResponse = new Response(null, { status: 503 });
    await assert.rejects(openHostedSmoke(cache), /Cannot fetch/);
    const manifestBytes = await readFile(join(target, "manifest.json"));
    manifestResponse = new Response(manifestBytes);
    await assert.rejects(openHostedSmoke(cache), /Bundle download failed/);
    manifestResponse = new Response(manifestBytes);
    chunkResponse = new Response(content);
    const hosted = await openHostedSmoke(cache);
    assert("inputs" in hosted);
    assert.equal(hosted.checksum, checksum);
    assert.deepEqual(await readFile(hosted.inputs[0]!), content);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the three cuts have independently generated values for edited deep and wide subjects", () => {
  for (const plan of ["small", { deep: 32, daily: 5 }, { deep: 32, daily: "scaled" }] as const) {
    const samples = snapshotSamples(plan);
    for (const id of ["acct/deep-1/pl:00000001", "acct/wide-2/pl:00000001"]) {
      const note = samples.map((cut) => cut.bySubject.get(id)?.get(id)?.get(attrs.note));
      assert(note.every(Boolean));
      assert.equal(new Set(note).size, 3);
    }
  }
});

test("the proportional schedule keeps the full day's save budget and minute bursts", () => {
  const accounts = snapshotProfiles({ deep: 500, daily: "scaled" });
  const daily = scaledDailySaves(500);
  const firstDay = [...saves(1, accounts, false, undefined, { daily, active: 10 })];
  for (const account of accounts.slice(0, 2)) {
    const events = firstDay.filter(
      (frame) => frame.kind === "save" && frame.target.startsWith("acct/" + account.id + "/pl:"),
    );
    assert.equal(events.length, daily);
    const counts = new Map<number, number>();
    for (const event of events) {
      assert.equal(event.kind, "save");
      const minute = Math.floor((event.validAt - earlyAt) / 60_000) - 1440;
      assert(minute >= 0 && minute < 1440);
      counts.set(minute, (counts.get(minute) ?? 0) + 1);
    }
    assert(Math.max(...counts.values()) >= 10);
  }
});
