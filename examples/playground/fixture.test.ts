import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { ActionError, actions, inputFor, openapi } from "./actions.ts";
import { generateBundle, openBundle, minuteSaves } from "./bundle.ts";
import { attrs, expected, fixtureBytes, generate, loadFixture } from "./fixture.ts";
import { rpc } from "./mcp.ts";
import { Playground } from "./service.ts";
import { snapshotProfiles } from "./snapshot.ts";

test("committed fixture JSON regenerates byte for byte with deep, wide and dated synthetic data", async () => {
  const bytes = await readFile(new URL("./subjects.json.gz", import.meta.url));
  // [DX-CI2] Why: compare exact JSON bytes across zlib builds; loadFixture verifies the shipped gzip digest.
  // Rejected: comparing gzip buffers (the encoding varies and a failing assertion diffs thousands of bytes).
  assert(
    gunzipSync(bytes).equals(gunzipSync(fixtureBytes(generate()))),
    "Regenerated JSON differs from the committed fixture",
  );
  const { fixture } = loadFixture();
  const [deep, wide, ...small] = fixture.accounts;
  assert(deep && wide && small.length === 3);
  const subject = deep.subjects[0]!;
  for (const account of fixture.accounts) {
    const prefix = `acct/${account.id}/`;
    for (const [index, root] of account.subjects.entries()) {
      assert.equal(root.id, prefix + "pl:" + String(index + 1).padStart(8, "0"));
      assert.equal(expected(root, fixture.earlyAt)[attrs.account], prefix + "directory");
    }
    for (const entity of [...account.catalog, ...account.subjects.flatMap((p) => p.owned)]) {
      assert(entity.id.startsWith(prefix));
      for (const [, value, kind] of entity.facts) {
        if (kind === "ref") assert(value.startsWith(prefix));
      }
    }
  }
  assert(subject.owned.reduce((n, e) => n + e.facts.length, 0) >= 140);
  for (const kind of [
    "/placement:",
    "/task:",
    "/subtask:",
    "/field:",
    "/custom:",
    "/file:",
    "/verification:",
  ])
    assert(subject.owned.some((row) => row.id.includes(kind)));
  assert.equal(Object.keys(expected(wide.subjects[0]!, fixture.currentAt)).length, 4);
  assert.notEqual(
    expected(subject, fixture.earlyAt)[attrs.note],
    expected(subject, fixture.currentAt)[attrs.note],
  );
  assert.equal(fixture.currentAt - fixture.earlyAt, 36 * 86_400_000);
});

test("OpenAPI and MCP list the same validated actions", async () => {
  const noCalls = () => {
    throw new Error("Expected discovery only");
  };
  const list = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, noCalls);
  assert(list && "result" in list);
  const result = list.result as { tools: { name: string }[] };
  assert.deepEqual(
    result.tools.map((t) => t.name),
    Object.keys(actions),
  );
  assert.deepEqual(
    Object.keys(openapi().paths),
    Object.keys(actions).map((name) => "/api/" + name),
  );
  assert.equal(result.tools.length, 13);
  assert(Object.hasOwn(openapi().paths, "/api/subjects"));
  assert.deepEqual(
    inputFor("current", { accountId: "deep-1", subjectId: "acct/deep-1/pl:00000001" }),
    {
      accountId: "deep-1",
      subjectId: "acct/deep-1/pl:00000001",
    },
  );
  assert.throws(() => inputFor("save", { changes: JSON.parse('{"__proto__":"no"}') }), /Invalid/);
  assert.throws(
    () => inputFor("load", { savesPerSecond: -1, readsPerSecond: 0, seconds: 1 }),
    /Invalid/,
  );
  assert.equal(minuteSaves(1425), 1408);
  assert.equal(minuteSaves(1439), 2364);
});

test("playground MCP advertises every writer and marks removal destructive", async () => {
  const result = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, () =>
    assert.fail("Discovery must not invoke a tool"),
  );
  assert(result && "result" in result);
  const { tools } = result.result as {
    tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
  };
  const writers = new Set(["save", "duplicate", "publish", "erase", "load"]);
  for (const { name, annotations } of tools) {
    assert.equal(annotations.readOnlyHint, !writers.has(name), name);
    assert.equal(annotations.destructiveHint, name === "erase", name);
  }
});

test("policy run polling accepts either ID spelling and reports both positions", async () => {
  const account = snapshotProfiles("small")[0]!;
  const subject = { accountId: account.id, subjectId: `acct/${account.id}/pl:00000001` };
  const receipt = { position: 7 };
  const answer = { subjectId: subject.subjectId, decision: "Review required" };
  const run = { id: "policy-run", account, receipt, written: 0, writePosition: 7 };
  const playground = Object.assign(Object.create(Playground.prototype) as Playground, {
    accounts: new Map([[account.id, account]]),
    releases: new Map([[run.id, run]]),
    rows: async (entity: string, position: number) => {
      assert(entity.endsWith(`/${subject.subjectId}`));
      assert.equal(position, 9);
      return [{ value_string: JSON.stringify(answer) }];
    },
  });
  const before = await playground.execute(
    "release",
    inputFor("release", { ...subject, policyRunId: run.id }),
  );
  assert.equal(before.position, 7);
  assert.equal(before["activationPosition"], 7);
  assert.equal(before["lastAnswerWritePosition"], null);
  assert.deepEqual(before.records, []);
  run.written = 1;
  run.writePosition = 9;
  for (const ids of [
    { releaseId: run.id },
    { policyRunId: run.id },
    { policyRunId: run.id, releaseId: run.id },
  ]) {
    const reply = await playground.execute("release", inputFor("release", { ...subject, ...ids }));
    assert.equal(reply["releaseId"], run.id);
    assert.equal(reply["policyRunId"], run.id);
    assert.equal(reply.receipt, receipt);
    assert.equal(reply["activationPosition"], 7);
    assert.equal(reply.position, 9);
    assert.equal(reply["lastAnswerWritePosition"], 9);
    assert.deepEqual(reply.records, [answer]);
  }
});

test("policy run polling refuses missing or conflicting IDs", () => {
  const subject = { accountId: "deep-1", subjectId: "acct/deep-1/pl:00000001" };
  for (const ids of [{}, { policyRunId: "first-run", releaseId: "second-run" }]) {
    assert.throws(
      () => inputFor("release", { ...subject, ...ids }),
      (error) =>
        error instanceof ActionError && error.code === "InvalidInput" && error.status === 400,
    );
  }
});

test("policy application reports which busy condition stopped it", async () => {
  const [account, other] = snapshotProfiles("small");
  assert(account && other);
  const accountId = account.id;
  const subjectId = `acct/${accountId}/pl:00000001`;
  const publishing = new Set([other.id]);
  const running = new Map<string, Promise<void>>();
  const playground = Object.assign(Object.create(Playground.prototype) as Playground, {
    accounts: new Map([[accountId, account]]),
    publishing,
    running,
  });
  const apply = () =>
    playground.execute("publish", { accountId, subjectId, label: "Test", reviewStatus: "Review" });
  const busy = (message: string) => (error: unknown) =>
    error instanceof ActionError &&
    error.status === 409 &&
    error.code === "PublishBusy" &&
    error.message === message;
  await assert.rejects(apply(), busy("A policy application is already starting"));
  publishing.clear();
  running.set(accountId, Promise.resolve());
  await assert.rejects(apply(), busy("Answers are still being written for this account"));
});

test("sample bundle verifies all objects and resumes using a byte range", async () => {
  const dir = await mkdtemp(join(tmpdir(), "triplex-play1-bundle-"));
  const source = join(dir, "source"),
    cache = join(dir, "cache");
  const served: string[] = [];
  const server = createServer(async (req, res) => {
    const file = join(source, req.url!.slice(1));
    const length = (await stat(file)).size;
    const offset = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? "")?.[1] ?? 0);
    if (offset) {
      served.push(req.url! + ":" + offset);
      res.setHeader("Content-Range", `bytes ${offset}-${length - 1}/${length}`);
    }
    res.writeHead(offset ? 206 : 200, { "content-length": length - offset });
    createReadStream(file, { start: offset }).pipe(res);
  });
  try {
    const started = performance.now();
    const manifest = await generateBundle(source, true);
    console.log(
      "Sample bundle generation",
      JSON.stringify({
        generationMs: performance.now() - started,
        maxRssKiB: process.resourceUsage().maxRSS,
        groups: Object.fromEntries(
          ["catalog", "subjects", "events"].map((prefix) => {
            const files = manifest.objects.filter((e) => e.file.startsWith(prefix + "-"));
            return [
              prefix,
              {
                bytes: files.reduce((total, e) => total + e.bytes, 0),
                records: files.reduce((total, e) => total + e.records, 0),
              },
            ];
          }),
        ),
      }),
    );
    const local = await openBundle(source, cache);
    const { mkdir } = await import("node:fs/promises");
    const partial = join(cache, local.checksum);
    await mkdir(partial, { recursive: true });
    const first = manifest.objects[0]!.file;
    const bytes = await readFile(join(source, first));
    await writeFile(join(partial, first + ".part"), bytes.subarray(0, 200));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert(address && typeof address === "object");
    const fetched = await openBundle(`http://127.0.0.1:${address.port}`, cache);
    assert.equal(fetched.checksum, local.checksum);
    assert.deepEqual(served, ["/" + first + ":200"]);
    assert.deepEqual(await readFile(join(partial, first)), bytes);
    let frames = 0,
      releases = 0;
    for await (const frame of fetched.frames()) {
      frames++;
      if (frame.kind === "release") releases++;
    }
    assert.equal(releases, 2);
    assert.equal(
      frames,
      manifest.objects.reduce((n, e) => n + e.records, 0),
    );
    bytes[201] = bytes[201]! ^ 1;
    await writeFile(join(source, first), bytes);
    await assert.rejects(openBundle(source, cache), /Invalid bundle object/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("the static dashboard, JSON and MCP share a loopback listener", async () => {
  const { listen } = await import("./http.ts");
  const observed: string[] = [];
  const server = await listen(0, {
    token: "fixture-test",
    stop: () => {},
    getInvoke: () => async (action) => {
      observed.push(action);
      return {
        status: 200,
        reply: {
          ok: true,
          records: [],
          position: 0,
          receipt: null,
          timings: {
            totalMs: 0,
            clientMs: null,
            gatewayMs: null,
            peerWaitMs: null,
            transactorMs: null,
            storageMs: null,
            traceId: null,
          },
        },
      };
    },
  });
  try {
    const page = await fetch(server.url);
    assert.match(await page.text(), /Explore the fact store/);
    const script = await fetch(server.url + "/ui.js");
    assert.match(script.headers.get("content-type")!, /javascript/);
    assert.match(await script.text(), /api\//);
    const http = (path: string, body: unknown, origin?: string) =>
      fetch(server.url + path, {
        method: "POST",
        headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
        body: JSON.stringify(body),
      });
    assert.equal((await http("/api/accounts", {})).status, 200);
    assert.equal((await http("/api/accounts", {}, "https://invalid.example")).status, 403);
    const result = await http("/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "accounts", arguments: {} },
    });
    assert.equal(result.status, 200);
    const rpc = (await result.json()) as { result: { structuredContent: { position: number } } };
    assert.equal(rpc.result.structuredContent.position, 0);
    assert.deepEqual(observed, ["accounts", "accounts"]);
  } finally {
    await server.close();
  }
  await assert.rejects(fetch(server.url + "/health"));
});
