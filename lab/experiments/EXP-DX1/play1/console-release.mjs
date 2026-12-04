import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const account = "deep-1";
const root = "acct/deep-1/pl:00000001";
const note = ":subject/note";
const early = "2020-01-06T00:00:00.000Z";
const question = { find: ["?note"], where: [[root, note, "?note"]] };
const number = { account, subject: 1 };
const review = { type: "Review", account };
const kind = { prefix: "pl:", shape: "pl:{8 digits}" };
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
  // [DX-CON5] Why: compare fresh HTTP and stdio listings and check the Console's HTTP routing on this reserved playground.
  // Rejected: using saved catalogue outputs or checking only tool names.
  const parity = await run(
    process.execPath,
    ["examples/demo-mcp/src/catalogue-parity.ts", consoleUrl, connection.database],
    { cwd: checkout, timeout: 60_000 },
  );
  await writeFile(
    join(out, "console-catalogue-parity.json"),
    JSON.stringify({ head, ...JSON.parse(parity.stdout) }, null, 2) + "\n",
    { flag: "wx" },
  );
  const catalogueResponse = await fetch(consoleUrl + "/api/catalogue");
  assert.equal(catalogueResponse.status, 200);
  /** @type {{name:string, unavailable?:string, exampleInput?:Record<string, unknown>}[]} */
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
    assert.notEqual(body.available, false, name);
    assert.equal(body.database?.id, connection.database, name);
    verify(body);
    return body;
  }
  return {
    async remove() {
      // [DX-BLD1] Why: let the Console initiate removal on this fresh seed.
      // Rejected: counting a replay of the playground action as the first Console removal.
      const expectedPosition = connection.playground.removalExample.position;
      assert(Number.isSafeInteger(expectedPosition));
      await call("remove_on_request", { ...number, expectedPosition }, (body) => {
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

      const position = actions.load.position;
      const basis = { position };
      // [DX-BLD1] Why: ask the native route for the same fixture roots at the same cut.
      // Rejected: treating internally consistent answers from one index as independent proof.
      const native = async (/** @type {string} */ edn) => {
        const response = await fetch(api + "/api/native", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: edn, position }),
        });
        const data = await response.json();
        assert.equal(response.status, 200, JSON.stringify(data.error));
        assert.equal(data.position, position);
        assert.equal(data.truncated, false);
        return data.records.map((/** @type {{v:string}[]} */ row) => row.map((cell) => cell.v));
      };
      const profile = connection.roster.find(
        (/** @type {{account:string}} */ row) => row.account === account,
      );
      assert.equal(profile.subjects, 16);
      /** @type {string[]} */
      const nativeIds = [];
      /** @type {string[]} */
      const reviewIds = [];
      /** @type {string[]} */
      let nativeFields = [];
      let nativeSampleName = "";
      for (let n = profile.firstSubject; n < profile.firstSubject + profile.subjects; n++) {
        const subjectId = `acct/${account}/pl:${String(n).padStart(8, "0")}`;
        const rows = await native(
          `[:find ?key ?value :in $ $rules :where [?p :triplex.entity/id "${subjectId}"] [?f :f/subject ?p] [?f :f/attr ?a] [?a :triplex.attr/key ?key] [(triplex.gateway.query/visible $ ?f ${connection.playground.validAt} nil ${position})] [(triplex.gateway.query/scalar $ ?f) ?value]]`,
        );
        const facts = new Map(rows);
        assert.match(String(facts.get(":subject/name")), /^Vexari /);
        nativeIds.push(subjectId);
        if (facts.get(":subject/status") === "Review") reviewIds.push(subjectId);
        if (subjectId === root) {
          nativeFields = rows.map((/** @type {string[]} */ [key]) => key).sort();
          nativeSampleName = String(facts.get(":subject/name"));
        }
      }
      const nativeIndexed = nativeFields.filter((field) =>
        [":subject/name", ":subject/status"].includes(field),
      );
      assert.deepEqual(nativeIndexed, [":subject/name", ":subject/status"]);
      assert(
        reviewIds.includes(root),
        "The status written by the playground action must be visible",
      );

      const kinds = await call("list_kinds", { account, basis }, (body) => {
        assert.equal(body.position, position);
        const roots = body.kinds.find(
          (/** @type {{prefix:string,shape?:string}} */ entry) =>
            entry.prefix === kind.prefix && entry.shape === kind.shape,
        );
        assert.equal(roots.ids, nativeIds.length);
        assert.equal(roots.countExact, true);
      });
      const described = await call(
        "describe_kind",
        { account, ...kind, sample: 1, basis },
        (body) => {
          assert.equal(body.position, position);
          assert.equal(body.sampled, 1);
          const name = body.attributes.find(
            (/** @type {{attribute:string}} */ field) => field.attribute === ":subject/name",
          );
          assert.deepEqual(name.examples, [nativeSampleName]);
          assert.deepEqual(
            body.attributes
              .map((/** @type {{attribute:string}} */ field) => field.attribute)
              .sort(),
            nativeFields,
          );
        },
      );
      const indexed = await call("indexed_attributes", { account, kind }, (body) => {
        assert.equal(body.position, position);
        assert.equal(body.declared, true);
        assert.deepEqual(
          body.attributes.map((/** @type {{attribute:string}} */ entry) => entry.attribute).sort(),
          nativeIndexed,
        );
      });
      const listed = await call("list_ids", { account, ...kind, basis }, (body) => {
        assert.equal(body.position, position);
        assert.equal(body.complete, true);
        assert.deepEqual(body.ids, nativeIds);
      });
      const asked = await call(
        "ask_across_subjects",
        {
          account,
          kind,
          basis,
          result: "count",
          route: "index",
          where: [{ attribute: ":subject/status", op: "eq", value: "Review" }],
        },
        (body) => {
          assert.equal(body.position, position);
          assert.equal(body.countComplete, true);
          assert.equal(body.count, reviewIds.length);
        },
      );
      await writeFile(
        join(out, "question-equality.json"),
        JSON.stringify(
          {
            position,
            nativeIds,
            nativeIndexed,
            nativeSampleName,
            nativeFields,
            nativeReviewCount: reviewIds.length,
            kinds: kinds.kinds,
            described: described.attributes,
            indexed: indexed.attributes,
            listed: listed.ids,
            asked: { count: asked.count, route: asked.route },
          },
          null,
          2,
        ),
        { flag: "wx" },
      );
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
      // [DX-CON5] Why: exercise both new tools after the seeded checks and read back their live roster.
      // Rejected: counting catalogue entries without making and verifying the commits.
      const newAccount = "release-gate";
      const createdAccount = /** @type {{position:number,entity:string}} */ (
        await call("create_account", { account: newAccount, name: "Release Gate" }, (b) => {
          assert.equal(b.entity, `acct/${newAccount}/directory`);
          assert.equal(b.receipt.position, b.position);
          assert.equal(b.readbackMatches, true);
          assert.equal(new URL(b.consoleUrl).pathname, `/accounts/${newAccount}`);
        })
      );
      const subject = /** @type {{position:number,subjectId:string}} */ (
        await call(
          "create_subject",
          { account: newAccount, name: "Field Coordinator", status: "Active" },
          (b) => {
            assert.equal(b.subject, 1);
            assert.equal(b.subjectId, `acct/${newAccount}/pl:00000001`);
            assert.equal(b.receipt.position, b.position);
            assert(b.position > createdAccount.position);
            assert.equal(b.readbackMatches, true);
            assert.equal(new URL(b.consoleUrl).pathname, `/accounts/${newAccount}/subjects/1`);
          },
        )
      );
      const rosterResponse = await fetch(consoleUrl + "/api/connection");
      assert.equal(rosterResponse.status, 200);
      const roster = /** @type {{database:string,roster:{account:string,subjects:number}[]}} */ (
        await rosterResponse.json()
      );
      assert.equal(roster.database, connection.database);
      assert.equal(roster.roster.find((a) => a.account === newAccount)?.subjects, 1);
      const apiResponse = await fetch(api + "/api/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(apiResponse.status, 200);
      const apiRoster =
        /** @type {{position:number,records:{id:string,name:string,subjects:number}[]}} */ (
          await apiResponse.json()
        );
      assert(apiRoster.position >= subject.position);
      assert.deepEqual(
        apiRoster.records.find((a) => a.id === newAccount),
        {
          id: newAccount,
          name: "Release Gate",
          shape: "custom",
          subjects: 1,
        },
      );
      /** @param {string} name @param {object} input */
      const exercise = async (name, input) => {
        const response = await fetch(consoleUrl + "/api/tools/" + name, {
          method: "POST",
          headers: { "content-type": "application/json", origin: consoleUrl },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(30_000),
        });
        return { status: response.status, body: /** @type {any} */ (await response.json()) };
      };
      const simultaneous = await Promise.all(
        ["First", "Second"].map((name) =>
          exercise("create_subject", { account: newAccount, name, status: "Active" }),
        ),
      );
      assert.deepEqual(simultaneous.map(({ body }) => body.subject).sort(), [2, 3]);
      for (const { status, body } of simultaneous) {
        assert.equal(status, 200);
        assert.equal(body.database.id, connection.database);
        assert.equal(body.receipt.position, body.position);
        assert(body.position > subject.position && body.readbackMatches);
      }
      const validFrom = connection.playground.validAt + 2;
      const changes = {
        ":example/text": { type: "string", value: "scheduled" },
        ":example/number": { type: "number", value: 1.25 },
        ":example/integer": { type: "integer", value: "9223372036854775807" },
        ":example/boolean": { type: "boolean", value: false },
        ":example/datetime": { type: "datetime", value: validFrom },
        ":example/reference": { type: "ref", value: createdAccount.entity },
        ":example/json": { type: "json", value: { entries: [null, 1, false] } },
        ":example/file": {
          type: "blob",
          value: "fixture-digest",
          mimeType: "text/plain",
          size: 4,
          filename: "note.txt",
        },
      };
      const entity = subject.subjectId;
      const scheduled = await exercise("save_facts", { entity, changes, validFrom });
      assert.equal(scheduled.status, 200, JSON.stringify(scheduled.body.error));
      assert.equal(scheduled.body.database.id, connection.database);
      assert.equal(scheduled.body.readbackMatches, true, JSON.stringify(scheduled.body.readback));
      assert.deepEqual(scheduled.body.readBasis, {
        recordedPosition: scheduled.body.position,
        validAt: validFrom,
      });
      for (const [attribute, value] of Object.entries(changes))
        assert.deepEqual(scheduled.body.readback[attribute], [
          value.type === "blob" ? value : value.value,
        ]);
      const attribute = ":example/file";
      const validTo = validFrom + 1;
      const retired = await exercise("retire_fact", { entity, attribute, validTo });
      assert.equal(retired.status, 200, JSON.stringify(retired.body.error));
      assert.equal(retired.body.database.id, connection.database);
      assert(retired.body.position > scheduled.body.position);
      assert.deepEqual(retired.body.readBasis, {
        recordedPosition: retired.body.position,
        validAt: validTo,
      });
      assert.equal(retired.body.retiredFromCurrent, true);
      const prefix = await exercise("read_entity", {
        entity,
        basis: { position: retired.body.position, validAt: validFrom },
      });
      assert.equal(prefix.status, 200);
      assert.equal(prefix.body.database.id, connection.database);
      assert.equal(prefix.body.position, retired.body.position);
      assert.equal(
        prefix.body.facts.find(
          (/** @type {{attribute:string,type:string}} */ fact) => fact.attribute === attribute,
        )?.type,
        "blob",
      );
      await writeFile(
        join(out, "create-tools.json"),
        JSON.stringify(
          {
            head,
            database: connection.database,
            subject,
            roster: apiRoster.records,
            simultaneous,
            scheduled: { input: { entity, changes, validFrom }, ...scheduled },
            retired: { input: { entity, attribute, validTo }, ...retired },
            prefix,
          },
          null,
          2,
        ),
      );
      assert.equal(observed.size, 29);
      assert.deepEqual([...observed.keys()].sort(), catalogue.map((tool) => tool.name).sort());
    },
    async browser() {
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
      const review = await run(
        process.execPath,
        [
          "lab/verify/DX-CON5R/console-live.ts",
          "check",
          join(checkout, ".runtime/playground/console.json"),
          api,
          join(out, "review-cases.json"),
          head,
        ],
        { cwd: checkout, timeout: 120_000 },
      ).then(
        (output) => ({ output, error: undefined }),
        (error) => ({ output: error, error }),
      );
      await writeFile(
        join(out, "review-cases.log"),
        (review.output.stdout ?? "") + (review.output.stderr ?? ""),
        { flag: "wx" },
      );
      if (review.error) throw review.error;
      // [DX-CON5] Why: execute the published inputs as-is after the fixed fixture assertions.
      // Rejected: substituting test-only inputs for the examples shown to agents.
      const examples = [];
      for (const name of ["create_account", "create_subject"]) {
        const input = catalogue.find((tool) => tool.name === name)?.exampleInput;
        assert(input, name);
        const response = await fetch(consoleUrl + "/api/tools/" + name, {
          method: "POST",
          headers: { "content-type": "application/json", origin: consoleUrl },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(30_000),
        });
        const answer = await response.json();
        assert.equal(response.status, 200, name + ": " + JSON.stringify(answer.error));
        assert.equal(answer.database.id, connection.database);
        assert.equal(answer.account, input.account);
        assert.equal(answer.receipt.position, answer.position);
        assert.equal(answer.verification.status, "verified");
        if (name === "create_account") assert.equal(answer.name, input.name);
        else {
          assert.equal(
            answer.facts.find((fact) => fact.attribute === ":subject/name")?.value,
            input.name,
          );
          assert.equal(
            answer.facts.find((fact) => fact.attribute === ":subject/status")?.value,
            input.status,
          );
        }
        examples.push({ name, input, answer });
      }
      await writeFile(
        join(out, "assistant-create-examples.json"),
        JSON.stringify({ head, examples }, null, 2),
        { flag: "wx" },
      );
    },
  };
}
