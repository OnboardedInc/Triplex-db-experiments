// [DX-SRV5] Why: use the SDK's request observer and native-entry stamp on the exact acknowledged commits.
// Rejected: calling a client round trip writer occupancy or counting the pre-encoding input as wire bytes.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { DatomicRequestSample } from "../../../../packages/datomic/dist/DatomicClient.js";
import { frameEstimate } from "../actv-lazy/join/frames.ts";
import { productSaver } from "../s2/product.ts";
import { task } from "../scale1/decision/plan.ts";
import { calibrateFrames, frameMatrix, summary } from "./frame-matrix.mjs";

const [url, scope, out, attempt, beforeText] = process.argv.slice(2) as [string, string, string, string, string];
const startingHead = Number(beforeText);
const token = process.env.SRV5_STAGING_TOKEN;
assert(url && scope && out && attempt && token && Number.isSafeInteger(startingHead) && startingHead > 0);
const repeats = 100;
const clients: Awaited<ReturnType<typeof productSaver>>[] = [];
const raw = join(out, "frames.jsonl");
function observed(saver: Awaited<ReturnType<typeof productSaver>>) {
  const samples: DatomicRequestSample[] = [];
  saver.stores[0]!.client.onRequest = (sample: DatomicRequestSample) => {
    if (sample.path.endsWith("/transact")) samples.push(sample);
  };
  const save = async (...args: Parameters<typeof saver.save>) => {
    assert.equal(samples.length, 0);
    const { input, ack } = await saver.save(...args);
    const requests = samples.splice(0);
    const [sample] = requests;
    assert.equal(requests.length, 1, "an SDK retry is a separate request, not a matched timing");
    assert(sample && sample.status === 200 && sample.operationId === input.operationId);
    assert(Number.isFinite(sample.written) && sample.requestBytes > 0);
    const position = Number(ack.position?.v);
    assert.equal(sample.position, position);
    assert(position > startingHead && Number.isFinite(ack.readyToNativeEntryMs) && ack.readyToNativeEntryMs >= 0);
    assert(Number.isFinite(ack.nativeComputeMs) && ack.nativeComputeMs >= 0, "native apply clock missing");
    const nativeT = Number(ack.t?.v);
    assert(Number.isSafeInteger(nativeT) && nativeT > 0);
    return {
      input, position, nativeT, operation: sample.operationId, written: sample.written, headers: sample.headers,
      bytes: sample.requestBytes, rows: input.rows.length, datoms: ack.datoms, writer: ack.writerFunction,
      queueMs: ack.readyToNativeEntryMs, submitToEntryMs: ack.submitToNativeEntryMs, applyMs: ack.nativeComputeMs,
      clientMs: sample.finished - sample.started, peerMs: ack.transactMicros / 1000,
    };
  };
  return { save, store: saver.stores[0]! };
}
async function clocks(ts: number[]) {
  const reply = await fetch(new URL("/erase1/srv5-native-entry", url), {
    method: "POST", headers: { "content-type": "application/json", "x-erase1-token": token! },
    body: JSON.stringify({ scope, ts }), signal: AbortSignal.timeout(10_000),
  });
  assert.equal(reply.status, 200);
  const stamps = await reply.json();
  assert(Array.isArray(stamps) && stamps.length === ts.length);
  return stamps.map((stamp: string) => {
    assert(/^\d+\/\d+$/.test(stamp));
    const [submitted, entry] = stamp.split("/").map(Number) as [number, number];
    assert(entry >= submitted);
    return { submitted, entry };
  });
}
const fact = (e: string, a: string, value: string) => ({ e, a, v: { type: "string" as const, value } });
const attribute = ":srv5/measurement";
async function validateRows(
  driver: ReturnType<typeof observed>, commit: Awaited<ReturnType<typeof driver.save>>,
  written: ReturnType<typeof fact>[], retired: string[],
) {
  const added = new Set<string>(commit.input.newIds);
  const expected = commit.input.rows.filter((r: any) => added.has(r.id) && written.some((f) => f.e === r.entity_id && f.a === r.attribute));
  assert.equal(expected.length, written.length);
  const wanted = [...new Set(written.map((f) => f.e).concat(
    commit.input.rows.filter((r: any) => retired.includes(r.id)).map((r: any) => r.entity_id),
  ))];
  assert(wanted.length > 0);
  const rows = await driver.store.client.rows(driver.store.db, {
    entityIds: wanted, basis: { recordedPosition: commit.position, validAt: 1 },
  });
  for (const row of expected) {
    const value = written.find((f) => f.e === row.entity_id && f.a === row.attribute)!.v.value;
    assert(rows.some((r: any) => r.id === row.id && r.value_string === value), "acknowledged value differs");
  }
  for (const id of retired) assert(!rows.some((r: any) => r.id === id), "retracted row remains current");
  return expected.map((r: any) => ({ id: String(r.id) }));
}

try {
  async function open(writeClass: "live" | "activation" | "notice") {
    const saver = await productSaver([url], scope, { orderedSaves: true, writeClass });
    clients.push(saver);
    return observed(saver);
  }
  const live = await open("live"), frame = { activation: await open("activation"), notice: await open("notice") };
  assert.equal(Number((await live.store.client.basis(live.store.db)).position.v), startingHead);
  const report = [];
  const allPoints = [];
  for (const [cell, shape] of frameMatrix.entries()) {
    const driver = frame[shape.kind as "activation" | "notice"];
    const points = [];
    for (let i = 0; i < repeats; i++) {
      const id = attempt + "/" + cell + "/" + i;
      const make = (bytes: number) => Array.from({ length: shape.rows }, (_, j) =>
        fact("srv5/" + id + "/" + j, attribute, (randomUUID() + 'é/"\\').repeat(bytes).slice(0, bytes)));
      const command = (phase: string) => "srv5/" + id + "/" + phase;
      const previous = shape.operation === "assert" ? [] : make(shape.bytes);
      const retired = previous.length
        ? await validateRows(live, await live.save(0, previous[0]!.e, previous, [], command("setup")), previous, [])
        : [];
      const written = shape.operation === "retract" ? [] : make(shape.operation === "shrink" ? 64 : shape.bytes);
      const estimate = frameEstimate([
        ...retired.map(({ id }) => ({ op: "retract", id })),
        ...written.map((f) => ({ op: "assert", entityId: f.e, attribute: f.a, value: f.v, validFrom: 0 })),
      ]);
      assert(estimate.fits, "planned cell was refused by the existing estimate");
      const save = async (phase: string) => {
        const owner = task(1, 10_000 + cell * 2 * repeats + i * 2 + Number(phase === "beside"));
        const fields = Array.from({ length: 17 }, (_, j) => fact(owner, attribute + "-" + j, id));
        return { commit: await live.save(0, owner, fields, [], command(phase)), fields };
      };
      const controlFirst = i % 2 === 0;
      const before = controlFirst ? await save("control") : undefined;
      const offset = (i % 5) - 2;
      const [bulk, beside] = await Promise.all([
        sleep(Math.max(0, -offset)).then(() => driver.save(0, (written[0] ?? previous[0])!.e, written, retired, command("frame"))),
        sleep(Math.max(0, offset)).then(() => save("beside")),
      ]);
      const control = before ?? await save("control");
      assert.deepEqual(beside.commit.writer, control.commit.writer, "paired saves changed writer path");
      await validateRows(driver, bulk, written, retired.map((r) => r.id));
      await validateRows(live, beside.commit, beside.fields, []);
      await validateRows(live, control.commit, control.fields, []);
      const [frameClock, saveClock, controlClock] = await clocks([bulk.nativeT, beside.commit.nativeT, control.commit.nativeT]);
      for (const [stamp, commit] of [[frameClock!, bulk], [saveClock!, beside.commit], [controlClock!, control.commit]] as const)
        assert.equal(stamp.entry - stamp.submitted, commit.submitToEntryMs);
      // One background frame was offered. Require measured overlap at native submission and later save entry.
      // Millisecond clock granularity is why overlap within 1 ms of the apply boundary is left unclassified.
      const behind = bulk.position < beside.commit.position && frameClock!.submitted <= saveClock!.submitted
        && saveClock!.submitted + 1 < frameClock!.entry + bulk.applyMs;
      const { input: _bulkInput, ...frameSample } = bulk;
      const { input: _besideInput, ...besideSample } = beside.commit;
      const { input: _controlInput, ...controlSample } = control.commit;
      const point = { attempt, cell, i, shape, estimate, offset, behind, frameClock, saveClock, controlClock, frame: frameSample,
        beside: besideSample, control: controlSample, queueDeltaMs: besideSample.queueMs - controlSample.queueMs };
      appendFileSync(raw, JSON.stringify(point) + "\n");
      points.push(point);
      allPoints.push(point);
    }
    const eligible = points.filter((point) => point.behind);
    const entry = { ...shape, wireBytes: summary(points.map((p) => p.frame.bytes)),
      sdkRows: summary(points.map((p) => p.frame.rows)), applyMs: summary(points.map((p) => p.frame.applyMs)),
      saveQueueMs: summary(eligible.map((point) => point.beside.queueMs)),
      controlQueueMs: summary(eligible.map((point) => point.control.queueMs)),
      addedSaveWaitMs: summary(eligible.map((point) => point.queueDeltaMs)),
      saveWaitCovered: eligible.length >= 20,
      modeledOverBound: points.filter((p) => p.estimate.us + 70 * (p.frame.bytes - p.estimate.wire) / 1024 > 8000).length };
    report.push(entry);
    console.log("SRV5 FRAME " + JSON.stringify(entry));
  }
  const fits = calibrateFrames(allPoints, report);
  writeFileSync(join(out, "frame-summary.json"), JSON.stringify({ attempt, report, fits }, null, 2) + "\n", { flag: "wx" });
} finally {
  await Promise.all(clients.map((c) => c.close()));
}
