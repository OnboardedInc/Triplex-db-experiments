import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

// [DX-CON4R] Why: check complete-close-reopen and Retry separately from the reserved suite.
// Rejected: expiring the old cache before checking that a second open actually reads.
const [checkout, capturePath, origin] = process.argv.slice(2);
const { catalogue } = await import(
  pathToFileURL(resolve(checkout, "examples/demo-mcp/src/tools.ts")).href
);
const captures = JSON.parse(await readFile(capturePath, "utf8"));
const answers = new Map(captures.map(({ name, answer }) => [name, answer]));
const database = answers.get("database_summary");
const feed = answers.get("change_feed");
assert.equal(database.database.id, feed.database.id);
const connection = {
  kind: "toy",
  playground: { validAt: answers.get("read_entity").readBasis.validAt },
  roster: answers.get("list_accounts").accounts.map((entry) => ({ ...entry, firstSubject: 1 })),
  database: database.database.id,
  sealed: { head: database.sealedHead },
};
const after = database.position;
const changes = [
  {
    subject: "wide-2/2",
    root: "acct/wide-2/pl:00000002",
    transactions: 1,
    factsChanged: 1,
    lastPosition: after + 1,
  },
  {
    subject: "wide-2/3",
    root: "acct/wide-2/pl:00000003",
    transactions: 1,
    factsChanged: 1,
    lastPosition: after + 2,
  },
];
const dist = resolve(checkout, "examples/console/dist");
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(5000);
  let saved = 0;
  let fail = false;
  let summaryCalls = 0;
  let hold;
  const external = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/api/catalogue")
      return route.fulfill({ json: catalogue(undefined, connection) });
    if (url.pathname === "/api/connection") return route.fulfill({ json: connection });
    if (url.pathname.startsWith("/api/tools/")) {
      const name = url.pathname.split("/").at(-1);
      const answer = answers.get(name);
      assert.ok(answer, name);
      const input = route.request().postDataJSON();
      if (name !== "change_feed" || input.summary !== true) return route.fulfill({ json: answer });
      assert.equal(input.after, after);
      summaryCalls++;
      if (fail) {
        fail = false;
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "Unavailable", message: "Summary service temporarily unavailable" },
          },
        });
      }
      const subjects = changes.slice(0, saved);
      const snapshot = {
        ...feed,
        after,
        position: after + saved,
        complete: true,
        pages: 1,
        transactionsRead: saved,
        subjectsChanged: subjects.length,
        subjects,
      };
      await hold;
      return route.fulfill({ json: snapshot });
    }
    const file = url.pathname.startsWith("/assets/") ? url.pathname.slice(1) : "index.html";
    return route.fulfill({ path: resolve(dist, file) });
  });

  const page = await context.newPage();
  await page.clock.setFixedTime(Date.now());
  await page.goto(origin + "/journal?after=" + after);
  const dialog = page.getByRole("dialog");
  const open = () => page.getByTestId("changed-since-open").click();
  const close = async () => {
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  };
  const reading = dialog.getByText(/Reading the journal after position/);
  const result = dialog.getByTestId("changed-since");
  const nextSummary = () =>
    page.waitForRequest(
      (r) => r.url().endsWith("/api/tools/change_feed") && r.postDataJSON()?.summary === true,
    );
  const expectFresh = async (act, count, root) => {
    const request = nextSummary();
    let release;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await act();
      await request;
      await reading.waitFor();
      assert.equal(await result.count(), 0);
    } finally {
      release();
      hold = undefined;
    }
    await dialog.getByRole("link", { name: root, exact: true }).waitFor();
    assert.equal(summaryCalls, count);
    const badge = await dialog.getByTestId("answer-line").innerText();
    assert.ok(badge.includes(String(after + saved)));
    console.log(
      "FRESH SUMMARY",
      JSON.stringify({ count, after, head: after + saved, subject: root }),
    );
  };

  await open();
  await result.filter({ hasText: /0 subjects changed/ }).waitFor();
  assert.equal(summaryCalls, 1);
  await close();
  saved = 1;
  await expectFresh(open, 2, changes[0].subject);
  await close();

  fail = true;
  await open();
  await dialog.getByText("Summary service temporarily unavailable", { exact: true }).waitFor();
  assert.equal(await result.count(), 0);
  assert.equal(summaryCalls, 3);
  saved = 2;
  await expectFresh(
    () => dialog.getByRole("button", { name: "Retry", exact: true }).click(),
    4,
    changes[1].subject,
  );
  assert.match(await result.innerText(), /2 subjects changed/);
  assert.deepEqual(external, []);
} finally {
  await browser.close();
}
