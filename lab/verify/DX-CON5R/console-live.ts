import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Demo, loadConnection } from "../../../examples/demo-mcp/src/store.ts";
import { registerPlaygroundAccount } from "../../../examples/demo-mcp/src/playground-accounts.ts";
import { errorOf, runTool } from "../../../examples/demo-mcp/src/tools.ts";

type Reply = Record<string, any>;
const run = (demo: Demo, name: string, input: object): Promise<Reply> =>
  runTool(name, input, "proof", demo) as Promise<Reply>;

async function worker(file: string, name: string, input: object) {
  const demo = new Demo(loadConnection(file));
  const transact = demo.transact.bind(demo);
  let first = true;
  demo.transact = async (ops, meta) => {
    if (first) {
      first = false;
      const released = once(process, "message");
      process.send?.("ready");
      await released;
    }
    return transact(ops, meta);
  };
  try {
    const reply = await run(demo, name, input);
    process.send?.({ reply });
  } catch (error) {
    process.send?.({ error: errorOf(error).error });
  } finally {
    demo.close();
    process.disconnect?.();
  }
}

async function race(file: string, name: string, inputs: object[]) {
  const workerPath = fileURLToPath(import.meta.url);
  const children = inputs.map((input) =>
    fork(workerPath, ["worker", file, name, JSON.stringify(input)], { cwd: process.cwd() }),
  );
  const ready = children.map((child) => once(child, "message"));
  const exited = children.map((child) => once(child, "exit"));
  try {
    for (const [message] of await Promise.all(ready)) assert.equal(message, "ready");
    const replies = children.map((child) => once(child, "message"));
    for (const child of children) child.send("commit");
    const results = await Promise.all(replies);
    for (const ended of await Promise.all(exited)) assert.deepEqual(ended, [0, null]);
    return results.map(([result]) => result as { reply?: Reply; error?: { code: string } });
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill();
  }
}

async function runCases(file: string, api: string, out: string, head: string) {
  const connection = loadConnection(file);
  assert.equal(connection.playground?.actionUrl, api);
  const demo = new Demo(connection);
  const account = "process-proof";
  const validAt = demo.validNow();
  try {
    const removal = connection.playground?.removalExample;
    assert(removal?.position !== undefined);
    await assert.rejects(
      run(demo, "remove_on_request", {
        account: removal.account,
        subject: removal.subject,
        expectedPosition: removal.position,
      }),
      (error) => errorOf(error).error.code === "StaleSave",
    );
    const accountRace = await race(file, "create_account", [
      { account, name: "Process One", commandId: "console-proof-account-one" },
      { account, name: "Process Two", commandId: "console-proof-account-two" },
    ]);
    const accountReplies = accountRace.filter((r) => r.reply);
    assert.equal(accountReplies.length, 1);
    assert.equal(accountRace.find((r) => r.error)?.error?.code, "AlreadyExists");
    const receipt = accountReplies[0]!.reply!.receipt;
    const lookedUp = await run(demo, "change_feed", { commandId: receipt.commandId, account });
    assert.deepEqual(lookedUp.receipt, { ...receipt, configSnapshot: null });
    assert(!Object.hasOwn(lookedUp, "changes"));
    assert.equal(new URL(lookedUp.consoleUrl).searchParams.get("account"), account);
    const other = await run(demo, "change_feed", {
      commandId: receipt.commandId,
      account: "deep-1",
    });
    assert.equal(other.receipt, null);
    const subjectRace = await race(file, "create_subject", [
      { account, name: "Process One", status: "Active" },
      { account, name: "Process Two", status: "Review" },
    ]);
    const subjects = subjectRace.map((r) => r.reply?.subject).sort();
    assert.deepEqual(subjects, [1, 2]);
    assert.equal(new Set(subjectRace.map((r) => r.reply?.receipt.txId)).size, 2);
    assert(subjectRace.every((r) => r.reply?.readbackMatches));
    console.log(
      "Independent Console processes committed one account and allocated distinct subjects",
    );
    const sdkAccount = "sdk-proof";
    const registered = await registerPlaygroundAccount(
      demo.transact.bind(demo),
      sdkAccount,
      "SDK Directory",
      validAt,
      { commandId: "console-proof-sdk", actor: "proof" },
    );
    const roster = await demo.listAccounts();
    assert(roster.position >= registered.position);
    assert.equal(roster.accounts.find((r) => r.account === sdkAccount)?.subjects, 0);
    const seeded = await run(demo, "create_subject", {
      account: "deep-1",
      name: "Added Root",
      status: "Active",
    });
    const response = await fetch(api + "/api/subjects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: "deep-1", offset: 16, limit: 2 }),
    });
    assert.equal(response.status, 200);
    const listed = (await response.json()) as Reply;
    assert(listed.position >= seeded.position);
    assert.deepEqual(listed.records, [{ id: seeded.subjectId, name: "Added Root" }]);
    console.log(
      "SDK registration and seeded-account subject enumeration read back at live positions",
    );

    const scope = JSON.stringify([
      "triplex-scope-v1",
      "test",
      "test",
      "console-protected-interval-" + randomUUID(),
      0,
    ]);
    const { db, created } = await demo.writer.create(scope as never, "lean", true, 30_000);
    assert(created);
    const attribute = ":review/protected";
    await demo.writer.declareProtection(db, [attribute], true);
    const protectedDemo = new Demo({
      ...connection,
      scope,
      database: db,
      sealed: { head: 0, physicalT: 0, records: 0 },
    });
    try {
      const directory = await run(protectedDemo, "create_account", {
        account,
        name: "Protected Proof",
      });
      const entity = directory.entity;
      const write = (value: string, epoch: number) =>
        run(protectedDemo, "save_facts", {
          entity,
          changes: { [attribute]: value },
          validFrom: epoch,
        });
      const boundary = validAt + 2;
      const first = await write("Original example", validAt - 2);
      const split = await write("Later example", boundary);
      assert.equal(split.readbackMatches, true);
      assert(split.position > first.position);
      const actual = await protectedDemo.writer.rows(db, {
        entityIds: [entity],
        basis: { recordedPosition: split.position },
      });
      const segments = actual.filter((row) => row.attribute === attribute);
      assert.equal(segments.length, 2);
      assert.equal(segments.find((row) => row.valid_from === validAt - 2)?.valid_to, boundary);
      assert.equal(segments.find((row) => row.valid_from === boundary)?.valid_to, null);

      const commit = protectedDemo.writer.transact.bind(protectedDemo.writer);
      let erased;
      protectedDemo.writer.transact = async (name, input, onSent) => {
        if (!erased)
          erased = await demo.writer.erase(db, "console-proof-removal", [
            { entityId: entity, attribute },
          ]);
        return commit(name, input, onSent);
      };
      let refusal: string | undefined;
      await assert.rejects(write("Refused replacement", boundary + 1), (error) => {
        refusal = /ErasureFrontierChanged|ErasureReadStale/.exec(
          JSON.stringify(errorOf(error)),
        )?.[0];
        return Boolean(refusal);
      });
      assert(erased);
      protectedDemo.readFloor.raise(erased.position);
      const history = await run(protectedDemo, "field_history", {
        entity,
        attribute,
        basis: { position: erased.position, validAt },
      });
      assert(history.rows.length >= 2);
      assert(
        history.rows.every(
          ({ value, type }: { value: Reply; type: string }) =>
            type === "erased" &&
            value.erasureTxId === erased!.txId &&
            !Object.hasOwn(value, "value"),
        ),
      );
      await writeFile(
        out,
        JSON.stringify(
          {
            head,
            database: demo.db,
            protectedDatabase: db,
            account: receipt,
            subjects,
            sdkPosition: registered.position,
            seeded: { entity: seeded.subjectId, position: seeded.position },
            splitPosition: split.position,
            removalPosition: erased.position,
            removedRows: history.rows.length,
            refusal,
          },
          null,
          2,
        ),
        { flag: "wx" },
      );
      console.log(
        "Protected interval split verified; removal refused a later commit carrying the earlier frontier",
      );
    } finally {
      protectedDemo.close();
    }
  } finally {
    demo.close();
  }
}

const [mode, file, value, output, head] = process.argv.slice(2);
assert(file && value && output);
if (mode === "worker") await worker(file, value, JSON.parse(output));
else {
  assert(head);
  await runCases(file, value, output, head);
}
