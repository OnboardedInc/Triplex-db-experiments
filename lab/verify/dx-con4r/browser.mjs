import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { catalogue } from "../../../examples/demo-mcp/src/tools.ts";

// [DX-CON4R] Why: exercise the real production bundle with controlled replies.
// Rejected: using the owner's playground or treating replay as a live engine check.
const captures = JSON.parse(await readFile(process.argv[2], "utf8"));
const answers = new Map(captures.map(({ name, answer }) => [name, answer]));
const dist = new URL("../../../examples/console/dist/", import.meta.url);
const host = new URL(process.argv[3]).origin;
const empty = {
  account: "empty-6",
  namespace: "acct/empty-6/",
  subjects: 0,
  subjectNumbers: "1 to 0",
};
const accounts = [...answers.get("list_accounts").accounts, empty];
const seeded = answers.get("read_entity");
const summary = answers.get("database_summary");
const { recordedPosition, validAt } = seeded.readBasis;
const connection = {
  kind: "toy",
  playground: {
    validAt,
    earlyAt: Date.parse("2020-01-06"),
    policyRun: answers.get("list_releases").policyRun,
  },
  database: summary.database.id,
  label: "Playground (changes are local)",
  workingCopy: true,
  roster: accounts.map((entry) => ({ ...entry, firstSubject: 1 })),
  sealed: { head: summary.sealedHead, records: summary.recordsAtSeal },
  recordsAtBringUp: summary.recordsAtBringUp,
  headAtBringUp: summary.headAtBringUp,
};
const wide = "acct/wide-2/pl:00000002";
const stable = {
  ...seeded.facts[0],
  entity: wide,
  attribute: ":subject/status",
  value: "Active",
  position: 10,
};
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(7500);
  const external = [];
  const exceptions = [];
  const requests = [];
  let failure = false;
  let releaseSlow;
  let reportSlow;
  const slowStarted = new Promise((resolve) => {
    reportSlow = resolve;
  });
  const slowResponse = new Promise((resolve) => {
    releaseSlow = resolve;
  });

  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== host) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/api/catalogue")
      return route.fulfill({ json: catalogue(undefined, connection) });
    if (url.pathname === "/api/connection") return route.fulfill({ json: connection });
    if (url.pathname.startsWith("/api/tools/")) {
      const name = url.pathname.split("/").at(-1);
      const input = route.request().postDataJSON();
      requests.push({ name, input });
      const captured = answers.get(name);
      assert.ok(captured, `Missing captured tool ${name}`);
      let answer = captured;
      if (name === "list_accounts") answer = { ...captured, accounts };
      if (name === "find_subjects" && input.account === "wide-2") {
        answer = { ...captured, subjects: [{ subject: 2, subjectId: wide }] };
      }
      if (name === "read_entity" && input.entity === wide) {
        const facts = (input.basis?.position ?? recordedPosition) < 10 ? [] : [stable];
        answer = { ...captured, entity: wide, facts, factCount: facts.length };
      }
      if (name === "field_history" && input.entity === wide) {
        const row = {
          ...captured.rows[0],
          value: "Active",
          recordedPosition: 10,
          validTo: null,
          retiredAt: null,
          retiredPosition: null,
          live: true,
        };
        answer = {
          ...captured,
          entity: wide,
          attribute: stable.attribute,
          rows: [row],
          totalRows: 1,
          savesOfThisField: 0,
          rowsShown: "all 1",
        };
      }
      if (name === "query" && input.from?.subject?.account === empty.account) {
        answer = { ...captured, bindings: [], total: 0 };
      }
      if (name === "query" && failure && input.pageSize === 1) {
        const field = input.query.where[0][1];
        if (field === ":subject/note") {
          reportSlow();
          await slowResponse;
        }
        if (field === ":subject/status") {
          return route.fulfill({
            status: 503,
            json: { error: { code: "Unavailable", message: "Try again shortly" } },
          });
        }
      }
      if (name === "ask_across_subjects" && input.account === empty.account) {
        answer = { ...captured, rows: [], count: 0, groups: [], returned: 0 };
      }
      return route.fulfill({ json: answer });
    }
    const asset = url.pathname.startsWith("/assets/");
    const file = new URL(asset ? url.pathname.slice(1) : "index.html", dist);
    return route.fulfill({ path: file.pathname });
  });

  const page = await context.newPage();
  page.on("pageerror", (error) => exceptions.push(error.message));
  for (const [path, expected] of [
    ["/", "Triplex Console"],
    ["/accounts/deep-1", "deep-1"],
    ["/accounts/deep-1/subjects/2", "Subject 2 of deep-1"],
    ["/entities/acct%2Fdeep-1%2Fpl%3A00000002", "acct/deep-1/pl:00000002"],
    ["/types", "Entity types"],
    ["/types/Subject", "Subject"],
    ["/query", "Query"],
    ["/questions", "Questions across subjects"],
    ["/journal", "Change feed"],
    ["/configuration", "Versions and policies"],
    ["/assistant", "Use it from an agent"],
    ["/about", "About this database"],
  ]) {
    await page.goto(host + path);
    const heading = page.getByRole("heading", { name: expected, exact: true }).first();
    await heading.waitFor();
    console.log("OPEN", path, await heading.innerText());
  }

  await page.goto(host);
  console.log("HOME CLOCK", await page.getByTestId("record-clock-note").innerText());
  const term = page.locator('[data-help-term="latest position"]').first();
  await term.waitFor();
  for (let i = 0; i < 60 && !(await term.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  assert.equal(await term.evaluate((el) => el === document.activeElement), true);
  const tip = page.getByRole("tooltip");
  await tip.waitFor();
  console.log("KEYBOARD", await tip.textContent());
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });

  await page.goto(host + "/accounts/wide-2/subjects/2");
  await page.getByRole("tab", { name: "History", exact: true }).click();
  const stableHistory = page.getByText(/from 0 saves/);
  await stableHistory.waitFor();
  console.log("STABLE HISTORY", await stableHistory.innerText());
  await page.getByRole("tab", { name: "Then and now" }).click();
  await page.getByTestId("time-summary").waitFor();
  console.log("STABLE TIME", await page.getByTestId("time-summary").innerText());
  console.log(
    "STABLE TIME INPUTS",
    JSON.stringify(
      requests
        .filter(({ name, input }) => name === "read_entity" && input.entity === wide)
        .map(({ input }) => input.basis ?? null),
    ),
  );
  await page.getByRole("tab", { name: "Saves to this subject" }).click();
  await page.getByRole("tab", { name: "Derivations" }).click();
  await page.getByText("Which saved fact supplies this subject’s name?").waitFor();

  await page.goto(host + "/accounts/empty-6");
  await page.getByText("0 subjects, numbers 1 to 0", { exact: true }).waitFor();
  assert.equal(await page.getByTestId("go-subject").isEnabled(), true);
  const emptyTable = await page.locator('[data-slot="skeleton"]').count();
  console.log(
    "EMPTY ACCOUNT",
    "0 subjects, numbers 1 to 0",
    "Open enabled",
    `skeletons ${emptyTable}`,
  );

  failure = true;
  await page.goto(host + "/query");
  await slowStarted;
  await delay(300);
  assert.equal(await page.getByTestId("query-preset").count(), 0);
  console.log("SLOW PRESET", "0 visible while a single request is pending");
  releaseSlow();
  await page.getByTestId("query-preset").first().waitFor();
  assert.equal(await page.getByTestId("query-preset").count(), 3);
  console.log("PRESET ERROR", "3 visible, status missing after 503, no error or retry shown");
  await page.getByTestId("query-account").click();
  await page.getByRole("option", { name: /empty-6/ }).click();
  await page.getByTestId("query-preset").first().waitFor({ state: "hidden" });
  console.log(
    "EMPTY QUERY INPUT",
    await page.getByPlaceholder("subject", { exact: true }).inputValue(),
  );

  await page.goto(host + "/questions");
  await page.getByTestId("account-picker").click();
  const probesReachedEmptyAccount = page.waitForRequest((request) => {
    if (!request.url().endsWith("/api/tools/ask_across_subjects")) return false;
    const input = request.postDataJSON();
    return input.account === empty.account && input.limit === 1;
  });
  await page.getByRole("option", { name: /empty-6/ }).click();
  await probesReachedEmptyAccount;
  await page.getByTestId("examples").getByRole("button").first().waitFor({ state: "hidden" });
  console.log("EMPTY QUESTIONS", await page.getByTestId("question-empty").innerText());
  assert.deepEqual(external, []);
  assert.deepEqual(exceptions, []);
  console.log(
    "NETWORK",
    "no non-loopback requests during replay navigation (external links not activated)",
  );
} finally {
  await browser.close();
}
