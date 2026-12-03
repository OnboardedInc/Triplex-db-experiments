import assert from "node:assert/strict";
import test from "node:test";
import { DemoError } from "./errors.ts";
import { Demo, type Target } from "./store.ts";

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
