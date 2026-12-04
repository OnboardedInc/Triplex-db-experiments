import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hasExampleAnswer } from "./playground-preset.ts";
import { terms } from "./terms.ts";

test("playground presets require rows or a positive count", () => {
  assert.equal(hasExampleAnswer(), false);
  assert.equal(hasExampleAnswer({ bindings: [] }), false);
  assert.equal(hasExampleAnswer({ rows: [], count: 0, groups: [] }), false);
  assert.equal(hasExampleAnswer({ bindings: [{ value: false }] }), true);
  assert.equal(hasExampleAnswer({ rows: [{ id: "sample" }] }), true);
  assert.equal(hasExampleAnswer({ count: 4 }), true);
  assert.equal(hasExampleAnswer({ groups: [{ value: null, subjects: 3 }] }), true);
});

test("each requested help term has an explanation and is used on the Console", () => {
  const termsInTheBrief = [
    "position",
    "latest position",
    "valid time",
    "record time",
    "reading as of",
    "ID prefix",
    "entity type",
    "version",
    "publish",
    "policy",
    "receipt",
    "retire",
    "correct",
    "change feed",
    "protected field",
    "account",
  ] as const;
  assert.deepEqual(Object.keys(terms).sort(), [...termsInTheBrief].sort());
  const ui = [
    "../components/console/answer-line.tsx",
    "../components/console/basis-control.tsx",
    "../pages/assistant.tsx",
    "../pages/configuration.tsx",
    "../pages/entity/change-fact-sheet.tsx",
    "../pages/entity/facts-tab.tsx",
    "../pages/entity/history-tab.tsx",
    "../pages/home.tsx",
    "../pages/journal.tsx",
    "../components/console/journal-table.tsx",
  ]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
    .join("\n");
  for (const term of termsInTheBrief) {
    const [text, page] = terms[term];
    assert.ok(text.length > 20, term);
    const path = page.split("#")[0];
    assert.ok(readFileSync(new URL(`../../../../docs/${path}.md`, import.meta.url), "utf8"));
    assert.ok(ui.includes(`term="${term}"`), term);
  }
});
