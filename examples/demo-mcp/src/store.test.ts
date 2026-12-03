import assert from "node:assert/strict";
import test from "node:test";
import { releaseAttributeKey } from "../../shared/console-attributes.ts";
import { DemoError } from "./errors.ts";
import { adaptExample } from "./query.ts";
import { Demo, type Target } from "./store.ts";

test("release attribute names start with a letter after the slash", () => {
  assert.equal(releaseAttributeKey.test(":subject/note"), true);
  assert.equal(releaseAttributeKey.test(":subject/1"), false);
});

test("question examples use the connected layout's placement attribute", () => {
  const example = {
    from: "store",
    query: {
      find: ["?placement"],
      where: [["acct/account-003/pl:00050000", ":subject/placement", "?placement"]],
    },
  };
  assert.deepEqual(adaptExample(example, "example", 1, 5, 9, "archive").query.where, [
    ["acct/example/pl:00000001", ":archive/placement", "?placement"],
  ]);
  assert.deepEqual(adaptExample(example, "example", 1, 5, 9).query.where, [
    ["acct/example/pl:00000001", ":subject/placement", "?placement"],
  ]);
});

const target: Target = {
  entity: "acct/deep-1/pl:00000001",
  account: "deep-1",
  subjectNumber: 1,
  kind: "root",
};
const reachedRead = new Error("Reached the first gateway read after attribute validation");

function demoBeforeFirstRead(): Demo {
  return Object.assign(Object.create(Demo.prototype) as Demo, {
    connection: { workingCopy: true },
    liveRows: () => {
      throw reachedRead;
    },
  });
}

for (const attribute of [":subject/note", ":subject/account-note", ":subject/membership"]) {
  test(`admits ${attribute} to the write path`, async () => {
    await assert.rejects(
      demoBeforeFirstRead().saveFacts(target, { [attribute]: "test" }),
      (error) => error === reachedRead,
    );
  });
}

for (const attribute of [
  ":subject/account",
  ":subject/member",
  ":tenant/x",
  ":_x/y",
  ":db/x",
  ":f/x",
  ":console/x",
  ":triplex-example/x",
]) {
  test(`refuses ${attribute} before reading or writing`, async () => {
    await assert.rejects(
      demoBeforeFirstRead().saveFacts(target, { [attribute]: "test" }),
      (error) => error instanceof DemoError && error.code === "InvalidAttribute",
    );
  });
}
