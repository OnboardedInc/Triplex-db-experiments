import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

// [DX-CON4R] Why: render the exact recorded-time reply from the reserved run.
// Rejected: starting another engine to exercise the presentation of the same reply.
const [checkout, capturePath, cutPath, origin] = process.argv.slice(2);
const { catalogue } = await import(
  pathToFileURL(resolve(checkout, "examples/demo-mcp/src/tools.ts")).href
);
const captures = JSON.parse(await readFile(capturePath, "utf8"));
const { historical, pinned } = JSON.parse(await readFile(cutPath, "utf8"));
assert.notDeepEqual(historical.bindings, pinned.bindings);
const answers = new Map(captures.map(({ name, answer }) => [name, answer]));
const summary = answers.get("database_summary");
assert.equal(summary.database.id, historical.database);
const empty = {
  account: "empty-example",
  namespace: "acct/empty-example/",
  subjects: 0,
  subjectNumbers: "1 to 0",
};
const accounts = [...answers.get("list_accounts").accounts, empty];
const connection = {
  kind: "toy",
  playground: { validAt: historical.basis.validAt },
  database: summary.database.id,
  label: "Playground",
  workingCopy: true,
  roster: accounts.map((entry) => ({ ...entry, firstSubject: 1 })),
  sealed: { head: summary.sealedHead, records: summary.recordsAtSeal },
  recordsAtBringUp: summary.recordsAtBringUp,
  headAtBringUp: summary.headAtBringUp,
};
const dist = resolve(checkout, "examples/console/dist");
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  let holdConnection;
  let releaseConnection;
  const external = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/api/catalogue")
      return route.fulfill({ json: catalogue(undefined, connection) });
    if (url.pathname === "/api/connection") {
      await holdConnection;
      return route.fulfill({ json: connection });
    }
    if (url.pathname.startsWith("/api/tools/")) {
      const name = url.pathname.split("/").at(-1);
      const answer = answers.get(name);
      assert.ok(answer, name);
      if (name === "list_accounts") return route.fulfill({ json: { ...answer, accounts } });
      if (name !== "query") return route.fulfill({ json: answer });
      const input = route.request().postDataJSON();
      const cut = input.basis?.recordedAt === historical.basis.recordedAt ? historical : pinned;
      const bindings = input.from?.subject?.account === empty.account ? [] : cut.bindings;
      return route.fulfill({
        json: { ...answer, ...cut, database: answer.database, bindings, total: bindings.length },
      });
    }
    const file = url.pathname.startsWith("/assets/") ? url.pathname.slice(1) : "index.html";
    return route.fulfill({ path: resolve(dist, file) });
  });

  const page = await context.newPage();
  const { recordedAt, validAt } = historical.basis;
  await page.goto(origin + "/query?recordedAtMs=" + recordedAt + "&validAtMs=" + validAt);
  await page.getByTestId("query-preset").filter({ hasText: "This subject’s note" }).click();
  await page.getByTestId("run-query").click();
  const historicNote = page.getByText(historical.bindings[0]["?note"], { exact: true });
  await historicNote.waitFor();
  const footer = page.getByTestId("answer-line");
  const recordedLabel = "Recorded at position " + historical.position;
  await footer.getByText(recordedLabel, { exact: true }).waitFor();
  console.log("HISTORICAL FOOTER", recordedLabel, await historicNote.innerText());

  await page.getByTestId("pin").click();
  assert.equal(new URL(page.url()).searchParams.get("recorded"), String(historical.position));
  await page.getByTestId("run-query").click();
  const pinnedNote = page.getByText(pinned.bindings[0]["?note"], { exact: true });
  await pinnedNote.waitFor();
  console.log("PINNED ANSWER", historical.position, await pinnedNote.innerText());

  await page.getByTestId("query-account").click();
  await page.getByRole("option", { name: /empty-example/ }).click();
  assert.equal(await page.getByTestId("run-query").isDisabled(), true);
  assert.equal(await pinnedNote.isVisible(), true);
  assert.equal(await page.getByText("This account has no subjects.", { exact: true }).count(), 0);
  console.log(
    "EMPTY ACCOUNT AFTER QUERY",
    "Run disabled, previous account result still visible, empty notice absent",
  );

  holdConnection = new Promise((resolve) => {
    releaseConnection = resolve;
  });
  await page.goto(origin);
  const clock = page.getByTestId("record-clock-note");
  await page.getByText(/The bulk import that built this database/).waitFor();
  console.log("CLOCK BEFORE CONNECTION", await clock.innerText());
  releaseConnection();
  await page
    .getByText("Record time shows the UTC timestamp stored with each save.", { exact: true })
    .waitFor();
  console.log("CLOCK AFTER CONNECTION", await clock.innerText());
  assert.deepEqual(external, []);
} finally {
  await browser.close();
}
