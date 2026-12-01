import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const account = "deep-1";
const root = "person:deep-1:0000001";
const note = ":person/note";
const early = "2020-01-06T00:00:00.000Z";
const question = { find: ["?note"], where: [[root, note, "?note"]] };
const number = { account, subject: 1 };
const review = { type: "Review", account };
const across = {
  list_kinds: { account },
  describe_kind: { account, prefix: "pl:" },
  indexed_attributes: { account },
  list_ids: { account, prefix: "pl:" },
  ask_across_subjects: { account, kind: { prefix: "pl:" }, result: "count" },
};

/** @param {{api: string, consoleUrl: string, checkout: string, out: string, head: string}} scope */
export async function openReleaseConsole({ api, consoleUrl, checkout, out, head }) {
  const file = join(out, "release-console.json");
  const texts = await Promise.all([
    readFile(join(checkout, ".runtime/playground/console.json"), "utf8"),
    run("git", ["rev-parse", "HEAD"], { cwd: checkout }),
  ]);
  const connection = JSON.parse(texts[0]);
  assert.equal(texts[1].stdout.trim(), head);
  assert.equal(connection.playground.actionUrl, api);
  const catalogueResponse = await fetch(consoleUrl + "/api/catalogue");
  assert.equal(catalogueResponse.status, 200);
  /** @type {{name:string, unavailable?:string}[]} */
  const catalogue = (await catalogueResponse.json()).tools;
  const observed = new Map();
  /** @param {string} name @param {object} input @param {(body:any) => unknown} verify */
  async function call(name, input, verify) {
    const response = await fetch(consoleUrl + "/api/tools/" + name, {
      method: "POST",
      headers: { "content-type": "application/json", origin: consoleUrl },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await response.json();
    assert(!observed.has(name), name);
    observed.set(name, { status: response.status, input, body });
    await writeFile(
      file,
      JSON.stringify(
        { head, database: connection.database, calls: Object.fromEntries(observed) },
        null,
        2,
      ),
    );
    assert.equal(response.status, 200, name + ": " + JSON.stringify(body.error));
    if (body.available !== false) assert.equal(body.database?.id, connection.database, name);
    verify(body);
    return body;
  }
  return {
    async remove() {
      // [DX-BLD1] Why: let the Console initiate removal on this fresh seed.
      // Rejected: counting a replay of the playground action as the first Console removal.
      await call("remove_on_request", number, (body) => {
        assert.equal(body.done, true);
        assert.equal(body.marker.entityId, root);
        assert.equal(body.marker.value.erasureTxId, body.receipt.txId);
        assert.equal(body.marker.value.type, "erased");
        assert(body.originalPosition < body.removalPosition);
      });
    },
    /** @param {Record<string, any>} actions */
    async check(actions) {
      const removed = observed.get("remove_on_request").body;
      assert.equal(actions.erase.receipt.txId, removed.receipt.txId);
      assert.deepEqual(actions.erase.sample, removed.marker);
      await call("database_summary", {}, (b) => assert.equal(b.headAtBringUp, 89));
      await call("list_accounts", { checkDirectories: true }, (b) =>
        assert(b.accounts.some((/** @type {{account:string}} */ a) => a.account === account)),
      );
      await call("find_subjects", { account, from: 1, count: 1 }, (b) =>
        assert.equal(b.subjects[0].subjectId, root),
      );
      await call("read_subject", { ...number, attribute: note }, (b) => {
        assert.equal(b.subjectId, root);
        assert.equal(b.facts[0].value, "Synthetic-gate-edit");
      });
      await call("read_entity", { entity: root, asSubject: true }, (b) =>
        assert(
          b.subject.facts.some(
            (/** @type {{entity:string,attribute:string}} */ f) =>
              f.entity === root && f.attribute === note,
          ),
        ),
      );
      await call("read_many_subjects", { account, subjects: [1, 2] }, (b) =>
        assert.deepEqual(
          b.subjects.map((/** @type {{subject:number}} */ s) => s.subject),
          [1, 2],
        ),
      );
      await call("read_subject_at", { ...number, at: early }, (b) =>
        assert(b.counts.believedThen > 0),
      );
      await call("field_history", { entity: root, attribute: note }, (b) =>
        assert(b.rows.length > 1),
      );
      await call("query", { query: question, from: { subject: number } }, (b) =>
        assert.deepEqual(b.bindings, [{ "?note": "Synthetic-gate-edit" }]),
      );
      await call(
        "evaluate_derivation",
        { ...number, derivation: { name: "release-note", query: question, identity: ["?note"] } },
        (b) => assert.deepEqual(b.candidates[0].result, { "?note": "Synthetic-gate-edit" }),
      );

      for (const [name, input] of Object.entries(across)) {
        const listed = catalogue.find((tool) => tool.name === name)?.unavailable;
        await call(name, input, (body) => {
          assert.equal(body.available, false);
          assert.equal(body.reason, listed);
          assert.match(body.reason, /account-prefixed entity IDs/);
        });
      }
      const databaseUrl = "/v2/db/" + connection.database;
      const ids = await fetch(connection.readUrl + databaseUrl + "/ids", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account, prefix: "pl:", limit: 1 }),
      });
      assert.equal(ids.status, 200);
      const idPage = await ids.json();
      assert.deepEqual(idPage.ids, []);
      const declare = await fetch(connection.readUrl + databaseUrl + "/index-declaration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: 1,
          attributes: [{ attribute: ":person/status", code: "status", family: "string" }],
        }),
      });
      const refusal = await declare.json();
      await writeFile(
        join(out, "question-layout.json"),
        JSON.stringify(
          {
            ids: { status: ids.status, body: idPage },
            declaration: { status: declare.status, body: refusal },
          },
          null,
          2,
        ),
        { flag: "wx" },
      );
      assert.equal(declare.status, 409);
      assert.match(JSON.stringify(refusal), /AccountNotInEntityId/);
      const saved = await call(
        "save_facts",
        { entity: root, changes: { [note]: "Release-line Console note" } },
        (b) => {
          assert.equal(b.readbackMatches, true);
          assert.deepEqual(b.readback[note], ["Release-line Console note"]);
        },
      );
      await call("change_feed", { entity: root }, (b) =>
        assert(
          b.transactions.some((/** @type {{txId:string}} */ tx) => tx.txId === saved.receipt.txId),
        ),
      );
      const defined = await call(
        "define_entity_type",
        {
          name: review.type,
          moveLive: false,
          attributes: [{ key: ":review/outcome", valueType: "text" }],
        },
        (b) => {
          assert.equal(b.type, review.type);
          assert.equal(b.refs.test.id, b.release.id);
          assert.equal(b.liveReceipt, null);
        },
      );
      const releases = await call("list_releases", { limit: 10 }, (b) =>
        assert.equal(b.refs.test.id, defined.release.id),
      );
      await call("move_live", { snapshotId: releases.refs.test.id }, (b) =>
        assert.equal(b.after.id, releases.refs.test.id),
      );
      await call("list_entity_types", { ref: "live" }, (b) =>
        assert(b.types.some((/** @type {{name:string}} */ t) => t.name === review.type)),
      );
      await call("describe_entity_type", { name: review.type }, (b) =>
        assert.equal(b.type.attributes[0].key, ":review/outcome"),
      );
      const created = await call(
        "create_entity",
        { ...review, validFrom: early, attributes: { ":review/outcome": "pending" } },
        (b) => assert.equal(b.readbackMatches, true),
      );
      await call("list_entities", review, (b) =>
        assert(
          b.entities.some(
            (/** @type {{entity:string,present:boolean}} */ e) =>
              e.entity === created.entity && e.present,
          ),
        ),
      );
      await call(
        "correct_past_value",
        { entity: root, attribute: note, value: "Earlier release-line note", validFrom: early },
        (b) => {
          assert.equal(b.readbackMatches, true);
          assert(
            Object.values(b.beliefs).some(
              (v) => Array.isArray(v) && v.includes("Earlier release-line note"),
            ),
          );
        },
      );
      await call("retire_fact", { entity: root, attribute: note }, (b) =>
        assert.equal(b.retiredFromCurrent, true),
      );
      assert.equal(observed.size, 27);
      assert.deepEqual([...observed.keys()].sort(), catalogue.map((tool) => tool.name).sort());
      const browser = await run(
        process.execPath,
        [
          "node_modules/@playwright/test/cli.js",
          "test",
          "--config=playwright.playground.config.ts",
          "--grep",
          "Console playground",
          "--output",
          join(out, "console-browser"),
        ],
        {
          cwd: checkout,
          timeout: 120_000,
          env: {
            ...process.env,
            PLAYGROUND_TEST_URL: api,
            PLAYGROUND_CONSOLE_TEST_URL: consoleUrl,
          },
        },
      ).then(
        (output) => ({ output, error: undefined }),
        (error) => ({ output: error, error }),
      );
      await writeFile(
        join(out, "console-browser.log"),
        (browser.output.stdout ?? "") + (browser.output.stderr ?? ""),
        { flag: "wx" },
      );
      if (browser.error) throw browser.error;
    },
  };
}
