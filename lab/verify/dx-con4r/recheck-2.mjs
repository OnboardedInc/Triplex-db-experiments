import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

// [DX-CON4R] Why: exercise source switches and summary refresh with controlled timing.
// Rejected: changing the live gate or using the owner's playground.
const [checkout, capturePath, cutsPath, origin] = process.argv.slice(2);
const { catalogue } = await import(
  pathToFileURL(resolve(checkout, "examples/demo-mcp/src/tools.ts")).href
);
const { historical, repeat, headCut, cut } = JSON.parse(await readFile(cutsPath, "utf8"));
const captures = JSON.parse(await readFile(capturePath, "utf8"));
const answers = new Map(captures.map(({ name, answer }) => [name, answer]));
const summary = answers.get("database_summary");
assert.equal(summary.database.id, historical.body.database.id);
assert.deepEqual(historical.body.bindings, repeat.body.bindings);
assert.notDeepEqual(historical.body.bindings, headCut.body.bindings);
const empty = {
  account: "empty-review",
  namespace: "acct/empty-review/",
  firstSubject: 1,
  subjects: 0,
  subjectNumbers: "1 to 0",
};
const roster = [...answers.get("list_accounts").accounts, empty].map((a) => ({
  ...a,
  firstSubject: 1,
}));
const connection = {
  kind: "toy",
  playground: { validAt: cut.validAt },
  database: summary.database.id,
  label: "Playground",
  workingCopy: true,
  roster,
  sealed: { head: summary.sealedHead, records: summary.recordsAtSeal },
  recordsAtBringUp: summary.recordsAtBringUp,
  headAtBringUp: summary.headAtBringUp,
};
const dist = resolve(checkout, "examples/console/dist");
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const external = [];
  let pending;
  let requestCount = 0;
  let journalHead = 100;
  function hold(predicate) {
    let arrived;
    let released;
    let finished;
    pending = {
      predicate,
      arrived: new Promise((done, reject) => {
        const timer = setTimeout(() => reject(new Error("Expected request was not sent")), 8000);
        timer.unref();
        arrived = () => {
          clearTimeout(timer);
          done();
        };
      }),
      release: new Promise((done) => {
        released = done;
      }),
      finished: new Promise((done) => {
        finished = done;
      }),
      notify: arrived,
      done: finished,
    };
    const held = pending;
    return { arrived: held.arrived, release: released, finished: held.finished };
  }
  function toolAnswer(name, input) {
    const captured = answers.get(name);
    assert.ok(captured, name);
    const emptyAccount = input.account === empty.account;
    if (name === "list_accounts") return { ...captured, accounts: roster };
    if (name === "find_subjects" && emptyAccount)
      return { ...captured, account: input.account, subjects: [] };
    if (name === "list_kinds" && emptyAccount)
      return { ...captured, account: input.account, kinds: [] };
    if (name === "query") {
      const response = input.basis?.recordedAt === cut.recordedAt ? historical.body : headCut.body;
      return input.from?.subject?.account === empty.account
        ? { ...response, bindings: [], total: 0 }
        : response;
    }
    if (name === "change_feed" && input.summary) {
      requestCount++;
      const hasNewSave = journalHead > 100;
      return {
        ...captured,
        position: journalHead,
        transactionsRead: hasNewSave ? 1 : 0,
        subjectsChanged: hasNewSave ? 1 : 0,
        subjects: hasNewSave
          ? [
              {
                subject: "2",
                root: "acct/deep-1/pl:00000002",
                transactions: 1,
                factsChanged: 1,
                lastPosition: journalHead,
              },
            ]
          : [],
        pages: 1,
        complete: true,
      };
    }
    if (name === "change_feed" && emptyAccount) {
      return { ...captured, account: input.account, transactions: [], next: null };
    }
    return captured;
  }
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    const input = route.request().postDataJSON() ?? {};
    const held = pending?.predicate(url.pathname, input) ? pending : undefined;
    if (held) {
      pending = undefined;
      held.notify();
      await held.release;
    }
    try {
      if (url.pathname === "/api/catalogue")
        return await route.fulfill({ json: catalogue(undefined, connection) });
      if (url.pathname === "/api/connection") return await route.fulfill({ json: connection });
      if (url.pathname.startsWith("/api/tools/")) {
        const name = url.pathname.split("/").at(-1);
        return await route.fulfill({ json: toolAnswer(name, input) });
      }
      const file = url.pathname.startsWith("/assets/") ? url.pathname.slice(1) : "index.html";
      return await route.fulfill({ path: resolve(dist, file) });
    } catch (error) {
      if (!held) throw error;
    } finally {
      held?.done();
    }
  });

  const page = await context.newPage();
  const emptyMessage = page.getByText("This account has no subjects.", { exact: true });
  const selectAccount = async (testId, name) => {
    await page.getByTestId(testId).click();
    await page.getByRole("option", { name: new RegExp(name) }).click();
  };
  const openEmpty = async () => {
    const link = page.getByRole("link", { name: /empty-review/ }).first();
    if (!(await link.isVisible())) await page.getByText("... 3 more", { exact: true }).click();
    await link.click();
  };
  const noResult = (result) => result.waitFor({ state: "hidden" });
  const note = historical.body.bindings[0]["?note"];

  await page.goto(origin + "/query?recordedAtMs=" + cut.recordedAt + "&validAtMs=" + cut.validAt);
  await page.getByTestId("query-preset").filter({ hasText: "This subject’s note" }).click();
  const runQuery = () => page.getByTestId("run-query").click();
  const readQuery = async () => {
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/api/tools/query") && r.request().postDataJSON().pageSize === 1000,
    );
    await runQuery();
    const result = await response;
    assert.deepEqual(result.request().postDataJSON().basis, cut);
    return await result.json();
  };
  const displayed = await readQuery();
  await page.getByText(note, { exact: true }).waitFor();
  const footer = page.getByTestId("answer-line");
  assert.match(await footer.innerText(), /Recorded at 2020-01-10 00:00:00\.12325 UTC/);
  await page.getByTestId("basis-control").click();
  await page.getByRole("button", { name: "Back to latest" }).click();
  await page.getByRole("button", { name: "Pin this basis" }).click();
  const pinned = await readQuery();
  assert.deepEqual(pinned.readBasis, cut);
  assert.deepEqual(pinned.bindings, displayed.bindings);
  assert.equal(pinned.database.id, displayed.database.id);
  console.log("QUERY PIN", JSON.stringify(cut), note);

  const rows = page.getByTestId("query-row-count");
  await rows.waitFor();
  await selectAccount("query-account", empty.account);
  await emptyMessage.waitFor();
  await noResult(rows);
  await selectAccount("query-account", "deep-1");
  const queryHold = hold((path, body) => path.endsWith("/query") && body.pageSize === 1000);
  await runQuery();
  await queryHold.arrived;
  await selectAccount("query-account", empty.account);
  queryHold.release();
  await queryHold.finished;
  await emptyMessage.waitFor();
  await noResult(rows);
  console.log("QUERY EMPTY", "completed and delayed results discarded");

  await page.goto(origin + "/questions");
  const ask = () => page.getByTestId("example-subjects").click();
  await ask();
  const questionStatus = page.getByTestId("question-status");
  await page.getByTestId("complete").waitFor();
  await selectAccount("account-picker", empty.account);
  await emptyMessage.waitFor();
  await noResult(questionStatus);
  await selectAccount("account-picker", "deep-1");
  const questionHold = hold(
    (path, body) => path.endsWith("/ask_across_subjects") && body.mode === "page",
  );
  await ask();
  await questionHold.arrived;
  await selectAccount("account-picker", empty.account);
  questionHold.release();
  await questionHold.finished;
  await emptyMessage.waitFor();
  await noResult(questionStatus);
  console.log("QUESTIONS EMPTY", "completed and delayed results discarded");

  const subjectRoute = "/accounts/deep-1/subjects/2";
  const tabs = [
    {
      search: "?tab=history&attribute=%3Asubject%2Fnote",
      tool: "field_history",
      result: page.getByText(/rows of.*from.*saves/),
    },
    {
      search: "?tab=time&at=2020-01-08&believedPosition=46",
      tool: "read_entity",
      result: page.getByTestId("time-table"),
    },
  ];
  for (const { search, tool, result } of tabs) {
    await page.goto(origin + subjectRoute + search);
    await result.first().waitFor();
    await openEmpty();
    await emptyMessage.waitFor();
    await noResult(result.first());
    const old = hold(
      (path, body) =>
        path.endsWith("/" + tool) && (tool === "field_history" || !!body.basis?.validAt),
    );
    await page.goto(origin + subjectRoute + search);
    await old.arrived;
    await openEmpty();
    old.release();
    await old.finished;
    await emptyMessage.waitFor();
    await noResult(result.first());
    await page.goto(origin + "/accounts/" + empty.account + "/subjects/1" + search);
    await page.getByText("No subject with that number.", { exact: true }).waitFor();
    console.log(
      tool.toUpperCase(),
      "completed and delayed results discarded; empty deep link has no subject",
    );
  }

  const journal = page.getByTestId("journal-account");
  const position = page.getByRole("button", { name: "Position", exact: true });
  await page.goto(origin + "/journal?after=1");
  await position.waitFor();
  await selectAccount("journal-account", empty.account);
  await emptyMessage.waitFor();
  await noResult(position);
  const journalHold = hold(
    (path, body) => path.endsWith("/change_feed") && body.account === "deep-1",
  );
  await selectAccount("journal-account", "deep-1");
  await journalHold.arrived;
  await journal.click();
  await page.getByRole("option", { name: /empty-review/ }).click();
  journalHold.release();
  await journalHold.finished;
  await emptyMessage.waitFor();
  await noResult(position);
  console.log("JOURNAL EMPTY", "completed and delayed rows discarded");

  for (const path of ["/", "/journal?after=1"]) {
    const discovery = hold((pathname) => pathname === "/api/connection");
    await page.goto(origin + path);
    await discovery.arrived;
    await page.getByTestId("answer-line").first().waitFor();
    assert.equal(await page.getByTestId("record-clock-note").count(), 0);
    discovery.release();
    await discovery.finished;
    await page
      .getByText("Record time shows the UTC timestamp stored with each save.", { exact: true })
      .waitFor();
    console.log("CLOCK", path, "no note before connection discovery");
  }

  const changed = page.getByTestId("changed-since-open");
  await changed.click();
  const totals = page.getByTestId("changed-since");
  await totals.waitFor();
  assert.match(await totals.innerText(), /0 subjects changed/);
  await page.keyboard.press("Escape");
  await totals.waitFor({ state: "hidden" });
  journalHead = 101;
  await changed.click();
  await totals.waitFor();
  await delay(300);
  console.log(
    "REOPEN JOURNAL SUMMARY",
    JSON.stringify({
      serviceHead: journalHead,
      requests: requestCount,
      shown: await totals.innerText(),
    }),
  );
  assert.equal(requestCount, 1);
  assert.match(await totals.innerText(), /0 subjects changed/);
  await page.keyboard.press("Escape");
  await totals.waitFor({ state: "hidden" });
  await delay(5100);
  await changed.click();
  await page.getByText(/1 subject changed/).waitFor();
  assert.equal(requestCount, 2);
  console.log("JOURNAL AFTER CACHE WINDOW", await totals.innerText());
  assert.deepEqual(external, []);
} finally {
  await browser.close();
}
