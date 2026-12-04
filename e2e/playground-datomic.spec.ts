import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env["PLAYGROUND_TEST_URL"], "Run the pool-admitted Datomic playground gate");

async function holdToolReply(page: Page, path: string, when: (input: any) => boolean = () => true) {
  const arrived = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  let held = false;
  await page.route(path, async (route) => {
    if (held || !when(route.request().postDataJSON())) return route.fallback();
    held = true;
    const response = await route.fetch();
    arrived.resolve();
    await release.promise;
    try {
      await route.fulfill({ response });
    } finally {
      delivered.resolve();
    }
  });
  return {
    arrived: arrived.promise,
    release: () => release.resolve(),
    delivered: delivered.promise,
  };
}

test("read, compare, update, replay and apply policy in the Datomic playground", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Explore the fact store" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText(/\d+ records/);
  await expect(page.locator("#records")).toContainText(":subject/name");
  await page.getByRole("button", { name: "Compare earlier" }).click();
  await expect(page.getByRole("heading", { name: "Changes since earlier cut" })).toBeVisible();
  await page.getByRole("button", { name: "Start live feed" }).click();
  await expect(page.locator("#feed-status")).toContainText("Live");
  await page.getByLabel("Note").fill("Browser trial");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Receipt");
  await expect(page.locator("#records")).toContainText("Browser trial");
  await expect(page.locator("#feed-rows")).toContainText("playground-save:");
  await page.getByRole("button", { name: "Try stale save" }).click();
  await expect(page.getByRole("status")).toContainText("StaleSave");
  await page.getByRole("button", { name: "Send twice" }).click();
  await expect(page.getByRole("status")).toContainText("Two submissions, one transaction");
  await page.getByRole("button", { name: "Apply policy to account", exact: true }).click();
  await expect(page.locator("#progress")).toContainText("Answers written", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Stored policy answer" })).toBeVisible();
  await expect(page.locator("#feed-rows")).toContainText("publish:", { timeout: 10_000 });
  await page.getByText("Request and reply JSON", { exact: true }).click();
  await expect(page.locator("#reply-json")).toContainText("receipt");
  await page.getByRole("button", { name: "Remove the protected example" }).click();
  await expect(page.getByRole("status")).toContainText("Receipt");
  await expect(page.locator("#records")).toContainText('"type":"erased"');
  await page.getByRole("button", { name: "Subject names" }).click();
  await page.getByRole("button", { name: "Run query" }).click();
  await expect(page.locator("#records")).toContainText("Vexari");
});

test.describe("Console playground", () => {
  const consoleUrl = process.env["PLAYGROUND_CONSOLE_TEST_URL"];
  test.skip(!consoleUrl, "Run the pool-admitted playground Console gate");

  test("playground defaults, account descriptions and loaded configuration", async ({
    page,
  }, info) => {
    const shot = (name: string) => page.screenshot({ path: info.outputPath(name + ".png") });
    await page.goto(consoleUrl!);
    // [DX-CON5] Why: the combined live gate adds three subjects in a fresh account before Chromium.
    // Rejected: keeping the seed-only headline after those subjects are durably saved.
    await expect(page.getByText(/195 subjects across 6 accounts/)).toBeVisible();
    await expect(page.getByTestId("record-clock-note")).toHaveText(
      "Record time shows the UTC timestamp stored with each save.",
    );
    await expect(page.getByRole("link", { name: /deep-1/ }).first()).toHaveAttribute(
      "title",
      /16 subjects, about \d+ records each/,
    );
    await expect(page.getByRole("link", { name: /wide-2/ }).first()).toHaveAttribute(
      "title",
      /160 subjects, one record each/,
    );
    const help = page.locator('[data-help-term="latest position"]').first();
    await expect(help).toHaveAttribute("href", /pinned-reads$/);
    await help.focus();
    await expect(page.getByRole("tooltip")).toContainText("most recent save");
    await page.keyboard.press("Escape");
    await shot("home");

    await page.goto(consoleUrl + "/accounts/deep-1");
    await expect(page.getByRole("columnheader", { name: "Subject ID" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Placements" })).toHaveCount(0);
    await shot("account");

    await page.goto(consoleUrl + "/accounts/deep-1/subjects/2");
    await expect(page.getByText("No entity type is recorded on these facts.")).toBeVisible();
    await expect(page.getByText(":subject/name", { exact: true })).toBeVisible();
    await shot("subject-facts");
    await page.getByRole("tab", { name: "History", exact: true }).click();
    const field = page.getByTestId("history-attribute");
    await expect(field).not.toHaveText(":subject/account");
    await expect(page.getByText(/from [2-9] saves/)).toBeVisible();
    const chart = page.getByRole("application");
    await expect(chart).toContainText("2020-01");
    await expect(chart).toContainText("2020-02");
    await expect(chart).not.toContainText("2026");
    const attribute = await field.innerText();
    await shot("subject-history");
    const timeTab = page.getByRole("tab", { name: "Both time axes" });
    await timeTab.focus();
    await expect(page.getByRole("tooltip")).toContainText("Compare when a value was true");
    await expect(timeTab).toHaveAttribute("data-state", "active");
    await page.keyboard.press("Escape");
    await timeTab.click();
    await expect(timeTab).toHaveAttribute("data-state", "active");
    await expect(page.getByTestId("time-attribute")).toHaveText(attribute);
    await expect(page.getByTestId("time-summary")).toHaveText(/^[1-9]\d* of \d+ fields? differ/);
    await expect(page.getByTestId("time-date")).toHaveValue(/^2020-0[12]-/);
    await shot("subject-both-time-axes");

    await page.goto(consoleUrl + "/configuration");
    await expect(page.getByRole("tab", { name: "Versions", exact: true })).toHaveAttribute(
      "data-state",
      "active",
    );
    await expect(page.getByText("Version loaded at startup Circuit 2")).toBeVisible();
    await expect(page.getByTestId("seeded-policy-run")).toContainText("16 of 16 answers stored");
    await expect(page.getByRole("row").filter({ hasText: "Circuit 2" })).toContainText("Subject");
    await shot("configuration");
  });

  test("each displayed playground preset answers for its selected data", async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.goto(consoleUrl + "/query");
    await expect(page.getByTestId("query-preset").first()).toBeVisible();
    await expect(page.getByText("Checking examples for this selection…")).toBeHidden();
    const presets = page.getByTestId("query-preset");
    const count = await presets.count();
    expect(count).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < count; i++) {
      await presets.nth(i).click();
      const real = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/tools/query") && r.request().postDataJSON()?.pageSize === 1000,
      );
      await page.getByTestId("run-query").click();
      const response = await real;
      expect(response.ok(), await response.text()).toBeTruthy();
      expect((await response.json()).bindings.length).toBeGreaterThan(0);
      await expect(page.getByTestId("query-row-count")).toHaveText(/^[1-9][\d,]* rows? returned/);
    }
    await expect(page.getByTestId("answer-details")).not.toHaveAttribute("open");
    await page.screenshot({ path: info.outputPath("query.png") });

    await page.goto(consoleUrl + "/questions");
    const examples = page.getByTestId("examples").locator("[data-testid^=example-]");
    for (const account of ["deep-1", "wide-2", "small-3", "small-4", "small-5"]) {
      await page.getByTestId("account-picker").click();
      await page.getByRole("option", { name: new RegExp(account) }).click();
      await expect(examples.first()).toBeEnabled();
      await expect(page.getByText("Checking examples for this selection…")).toBeHidden();
      expect(await examples.count()).toBeGreaterThanOrEqual(3);
      for (const id of await examples.evaluateAll((buttons) =>
        buttons.map((b) => b.getAttribute("data-testid")!),
      )) {
        const real = page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/tools/ask_across_subjects") &&
            r.request().postDataJSON()?.mode === "page",
        );
        await page.getByTestId(id).click();
        const response = await real;
        expect(response.ok(), await response.text()).toBeTruthy();
        const answer = await response.json();
        expect(answer.rows?.length || answer.count || answer.groups?.length || 0).toBeGreaterThan(
          0,
        );
        await expect(page.getByTestId("question-status")).not.toHaveAttribute(
          "data-state",
          "running",
        );
      }
      if (account === "deep-1") await page.screenshot({ path: info.outputPath("questions.png") });
    }
  });

  test("presets keep delayed and unverified answers visible and run the checked source and basis", async ({
    page,
  }) => {
    const cut = { position: 89, validAt: Date.UTC(2020, 1, 11) };
    const basisUrl = `?recorded=${cut.position}&validAtMs=${cut.validAt}`;
    let releaseNote!: () => void;
    const pendingNote = new Promise<void>((resolve) => {
      releaseNote = resolve;
    });
    let checked: Record<string, unknown> | undefined;
    let statusTries = 0;
    await page.route("**/api/tools/query", async (route) => {
      const input = route.request().postDataJSON();
      if (input.pageSize !== 1) return route.continue();
      const firstVariable = input.query.find[0];
      if (firstVariable === "?note") {
        checked = input;
        await pendingNote;
      }
      if (firstVariable === "?status" && ++statusTries === 1)
        return route.fulfill({
          status: 503,
          json: { error: { message: "Temporarily unavailable" } },
        });
      if (input.query.aggregate) return route.fulfill({ json: { bindings: [], total: 0 } });
      return route.continue();
    });
    try {
      await page.goto(consoleUrl + "/query" + basisUrl);
      await expect(page.getByText("Checking examples for this selection…")).toBeVisible();
      const note = page.getByTestId("query-preset").filter({ hasText: "This subject’s note" });
      const status = page.getByTestId("query-preset").filter({ hasText: "This subject’s status" });
      await expect(note).toBeVisible();
      await expect(status).toBeVisible();
      await expect(
        page.getByTestId("query-preset").filter({ hasText: "Facts per field" }),
      ).toHaveCount(0);
      await expect(page.getByText("Some examples could not be checked.")).toBeVisible();
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await expect.poll(() => statusTries).toBe(2);
      releaseNote();
      await expect(page.getByText("Checking examples for this selection…")).toBeHidden();
      await expect(note).toBeVisible();
      await note.click();
      const ran = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/tools/query") && r.request().postDataJSON()?.pageSize === 1000,
      );
      await page.getByTestId("run-query").click();
      const response = await ran;
      expect(response.ok()).toBeTruthy();
      const request = response.request().postDataJSON();
      expect(checked).toMatchObject({
        query: request.query,
        from: { subject: { account: "deep-1", subject: 1 } },
        basis: cut,
      });
      expect(request).toMatchObject({ from: checked?.from, basis: checked?.basis });
      await page.getByTestId("query-source").click();
      await page.getByRole("option", { name: "Several subjects" }).click();
      await expect(page.getByTestId("query-preset")).toHaveCount(0);
    } finally {
      releaseNote();
    }

    let checkInput: Record<string, unknown> | undefined;
    let countTries = 0;
    await page.route("**/api/tools/ask_across_subjects", async (route) => {
      const input = route.request().postDataJSON();
      if (input.mode === "page" || input.limit !== 1 || input.result !== "count")
        return route.continue();
      if (input.where.length === 0) return route.fulfill({ json: { complete: true, count: 0 } });
      checkInput = input;
      if (++countTries === 1) return route.fulfill({ json: { complete: false, count: 0 } });
      return route.continue();
    });
    await page.goto(consoleUrl + "/questions" + basisUrl);
    await expect(page.getByTestId("example-active")).toBeVisible();
    await expect(page.getByTestId("example-total")).toHaveCount(0);
    await expect(page.getByText("Some examples could not be checked.")).toBeVisible();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect.poll(() => countTries).toBe(2);
    const ran = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/tools/ask_across_subjects") &&
        r.request().postDataJSON()?.mode === "page",
    );
    await page.getByTestId("example-active").click();
    const response = await ran;
    expect(response.ok()).toBeTruthy();
    const request = response.request().postDataJSON();
    expect(checkInput).toMatchObject({
      account: "deep-1",
      kind: request.kind,
      basis: cut,
      where: request.where,
    });
    expect(request).toMatchObject({ account: checkInput?.account, basis: checkInput?.basis });
  });

  test("an empty account clears subject controls and leaves named records available", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    const account = "empty-example";
    const roster = { account, namespace: "acct/empty-example/", firstSubject: 1, subjects: 0 };
    await page.route("**/api/connection", async (route) => {
      const response = await route.fetch();
      const original = await response.json();
      await route.fulfill({
        response,
        json: { ...original, roster: [...original.roster, roster] },
      });
    });
    await page.route("**/api/tools/list_accounts", async (route) => {
      const response = await route.fetch();
      const original = await response.json();
      await route.fulfill({
        response,
        json: {
          ...original,
          accounts: [...original.accounts, { ...roster, subjectNumbers: "1 to 0" }],
        },
      });
    });
    await page.route("**/api/tools/list_kinds", async (route) => {
      if (route.request().postDataJSON()?.account !== account) return route.continue();
      await route.fulfill({ json: { account, kinds: [] } });
    });

    await page.goto(consoleUrl + "/accounts/" + account);
    await expect(page.getByText("This account has no subjects.")).toBeVisible();
    await expect(page.locator("#screen [data-slot=skeleton]")).toHaveCount(0);
    await expect(page.getByTestId("go-subject")).toHaveCount(0);
    await expect(page.getByText("numbers 1 to 0")).toHaveCount(0);
    await page.goto(consoleUrl + "/query");
    await expect(page.getByPlaceholder("subject", { exact: true })).toHaveValue("1");
    const queryAccount = async (name: string) => {
      await page.getByTestId("query-account").click();
      await page.getByRole("option", { name: new RegExp(name) }).click();
    };
    const query = page.getByTestId("run-query");
    const status = page.getByTestId("query-preset").filter({ hasText: "This subject’s status" });
    await expect(status).toBeVisible();
    await status.click();
    await query.click();
    await expect(page.getByTestId("query-row-count")).toHaveText("1 row returned.");
    await queryAccount(account);
    await expect(page.getByTestId("query-row-count")).toHaveCount(0);
    await expect(page.getByTestId("query-result")).toContainText("This account has no subjects.");
    await queryAccount("deep-1");
    const delayedQuery = await holdToolReply(
      page,
      "**/api/tools/query",
      (input) => input.pageSize === 1000,
    );
    try {
      await query.click();
      await delayedQuery.arrived;
      await queryAccount(account);
      await expect(page.getByTestId("query-result")).toContainText("This account has no subjects.");
    } finally {
      delayedQuery.release();
    }
    await delayedQuery.delivered;
    await expect(page.getByTestId("query-row-count")).toHaveCount(0);
    await expect(page.getByText("This account has no subjects.").first()).toBeVisible();
    await expect(page.getByPlaceholder("subject", { exact: true })).toBeDisabled();
    await expect(page.getByPlaceholder("subject", { exact: true })).toHaveValue("");
    await expect(page.getByTestId("run-query")).toBeDisabled();
    await expect(page.getByTestId("query-preset")).toHaveCount(0);
    await page.getByPlaceholder(/acct\/empty-example/).fill("acct/empty-example/review:00000000");
    await expect(page.getByTestId("run-query")).toBeEnabled();

    const delayedQuestion = await holdToolReply(
      page,
      "**/api/tools/ask_across_subjects",
      (input) => input.mode === "page" && input.account === "deep-1",
    );
    await page.goto(consoleUrl + "/questions");
    try {
      await page.getByTestId("example-subjects").click();
      await delayedQuestion.arrived;
      await page.getByTestId("account-picker").click();
      await page.getByRole("option", { name: /empty-example/ }).click();
      await expect(page.getByTestId("question-empty")).toHaveText("This account has no subjects.");
    } finally {
      delayedQuestion.release();
    }
    await delayedQuestion.delivered;
    await expect(page.getByTestId("question-empty")).toHaveText("This account has no subjects.");
    await expect(page.getByTestId("examples").getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("ask")).toBeDisabled();
  });

  test("pinning a historical Query preserves its exact recorded and valid instants", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    const recordedAt = Date.UTC(2020, 0, 10) + 123.25;
    const validAt = Date.UTC(2020, 1, 11) + 456.5;
    const cut = { recordedAt, validAt };
    await page.goto(consoleUrl + `/query?recordedAtMs=${recordedAt}&validAtMs=${validAt}`);
    await page.getByTestId("query-preset").filter({ hasText: "This subject’s note" }).click();
    const run = async () => {
      const pending = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/tools/query") && r.request().postDataJSON()?.pageSize === 1000,
      );
      await page.getByTestId("run-query").click();
      const response = await pending;
      expect(response.ok()).toBeTruthy();
      expect(response.request().postDataJSON().basis).toEqual(cut);
      const answer = await response.json();
      expect(answer.readBasis).toEqual(cut);
      expect(answer.bindings).toHaveLength(1);
      return answer;
    };
    const historical = await run();
    const footer = page.getByTestId("answer-line");
    await expect(footer).toContainText("Recorded at 2020-01-10 00:00:00.12325 UTC");
    await expect(footer).toContainText("Valid at 2020-02-11 00:00:00.4565 UTC");
    await expect(footer).not.toContainText(/position/i);
    await page.getByText("How this was answered", { exact: true }).click();
    await expect(page.getByTestId("query-result")).toContainText(
      `as recorded at ${recordedAt} milliseconds since epoch`,
    );
    await page.getByTestId("basis-control").click();
    await page.getByRole("button", { name: "Back to latest" }).click();
    await expect(footer).toContainText("Recorded at 2020-01-10 00:00:00.12325 UTC");
    await page.getByRole("button", { name: "Pin this basis" }).click();
    await expect
      .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
      .toMatchObject({ recordedAtMs: String(recordedAt), validAtMs: String(validAt) });
    const pinned = await run();
    expect(pinned.database.id).toBe(historical.database.id);
    expect(pinned.bindings).toEqual(historical.bindings);
    await expect(page.getByTestId("query-result")).toContainText(historical.bindings[0]["?note"]);
  });

  test("History, Both time axes and Journal stay on the latest selection after delayed replies", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    await page.goto(consoleUrl + "/accounts/deep-1/subjects/2?tab=history");
    const history = page.getByTestId("history-attribute");
    await expect(page.getByText(/from [2-9] saves/)).toBeVisible();
    const delayedHistory = await holdToolReply(
      page,
      "**/api/tools/field_history",
      (input) => input.attribute === ":subject/status",
    );
    try {
      await history.click();
      await page.getByRole("option", { name: ":subject/status", exact: true }).click();
      await delayedHistory.arrived;
      await expect(page.getByText(/from [2-9] saves/)).toHaveCount(0);
      await history.click();
      await page.getByRole("option", { name: ":subject/name", exact: true }).click();
      await expect(page.getByText(/1 row of :subject\/name, from 1 save/)).toBeVisible();
    } finally {
      delayedHistory.release();
    }
    await delayedHistory.delivered;
    await expect(page.getByText(/1 row of :subject\/name, from 1 save/)).toBeVisible();

    await page.getByRole("tab", { name: "Both time axes" }).click();
    const table = page.getByTestId("time-table");
    await expect(table).toBeVisible();
    const delayedCut = await holdToolReply(
      page,
      "**/api/tools/read_entity",
      (input) => input.basis?.validAt === "2020-01-08T12:00:00.000Z",
    );
    try {
      await page.getByTestId("time-date").fill("2020-01-08");
      await delayedCut.arrived;
      await expect(table).toHaveCount(0);
      await page.getByTestId("time-date").fill("2020-01-09");
      await expect(table).toContainText("True on 9 Jan, as known now");
    } finally {
      delayedCut.release();
    }
    await delayedCut.delivered;
    await expect(table).toContainText("True on 9 Jan, as known now");
    await expect(table).not.toContainText("True on 8 Jan");

    await page.goto(consoleUrl + "/journal?after=1");
    const picker = page.getByTestId("journal-account");
    await expect(page.getByRole("button", { name: "Position", exact: true })).toBeVisible();
    const delayedJournal = await holdToolReply(
      page,
      "**/api/tools/change_feed",
      (input) => input.account === "deep-1",
    );
    try {
      await picker.click();
      await page.getByRole("option", { name: /^deep-1/ }).click();
      await delayedJournal.arrived;
      await expect(page.getByRole("button", { name: "Position", exact: true })).toHaveCount(0);
      await picker.click();
      await page.getByRole("option", { name: /^wide-2/ }).click();
      await expect(page.getByText(/the transactions that changed wide-2/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Position", exact: true })).toBeVisible();
    } finally {
      delayedJournal.release();
    }
    await delayedJournal.delivered;
    await expect(page.getByText(/the transactions that changed wide-2/)).toBeVisible();
    await expect(page.getByRole("table")).not.toContainText("acct/deep-1/");
  });

  test("Home and Journal wait for the connection type before describing the clock", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    for (const path of ["/", "/journal"]) {
      const discovery = await holdToolReply(page, "**/api/connection");
      try {
        await page.goto(consoleUrl + path);
        await discovery.arrived;
        await expect(page.getByTestId("answer-line").first()).toBeVisible();
        await expect(page.getByTestId("record-clock-note")).toHaveCount(0);
      } finally {
        discovery.release();
      }
      await discovery.delivered;
      await expect(page.getByTestId("record-clock-note")).toHaveText(
        "Record time shows the UTC timestamp stored with each save.",
      );
      await page.unroute("**/api/connection");
    }
  });

  test("a field saved once has one save and the unchanged comparison keeps its facts", async ({
    page,
  }, info) => {
    await page.goto(consoleUrl + "/journal");
    await expect(page.getByTestId("record-clock-note")).toHaveText(
      "Record time shows the UTC timestamp stored with each save.",
    );
    await expect(page.getByRole("button", { name: "Position", exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("journal.png") });

    await page.goto(consoleUrl + "/accounts/wide-2/subjects/2");
    await page.getByRole("tab", { name: "History", exact: true }).click();
    await expect(page.getByText(/1 row of .*from 1 save/)).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /Retracted at/ })).toBeVisible();
    await expect(page.getByText("Not retracted", { exact: true })).toBeVisible();
    const compare = page.waitForResponse((r) => {
      if (!r.url().endsWith("/api/tools/read_entity")) return false;
      const input = r.request().postDataJSON();
      return (
        input.entity === "acct/wide-2/pl:00000002" &&
        input.basis?.validAt === Date.UTC(2020, 1, 11) &&
        typeof input.basis?.position === "number"
      );
    });
    await page.getByRole("tab", { name: "Both time axes" }).click();
    const response = await compare;
    expect(response.ok()).toBeTruthy();
    const answer = await response.json();
    expect(answer.facts.length).toBeGreaterThan(0);
    expect(answer.position).toBeGreaterThanOrEqual(answer.facts[0].position);
    await expect(page.getByTestId("time-summary")).toHaveText(
      "No field changed between these views.",
    );
    await expect(page.getByTestId("time-table").getByText("no value", { exact: true })).toHaveCount(
      0,
    );
    await page.screenshot({ path: info.outputPath("subject-unchanged.png") });
  });

  test("all playground assistant read examples run as advertised", async ({
    page,
    request,
  }, info) => {
    const catalogue = await request.get(consoleUrl + "/api/catalogue");
    expect(catalogue.ok()).toBeTruthy();
    const connection = await (await request.get(consoleUrl + "/api/connection")).json();
    const { tools } = await catalogue.json();
    expect(tools).toHaveLength(29);
    const results = [];
    for (const tool of tools) {
      expect(tool.exampleInput).toBeDefined();
      expect(tool.sentences[0]).not.toMatch(/account-003|50000|sealed head|working copy/);
      if (tool.changes) continue;
      const response = await request.post(consoleUrl + "/api/tools/" + tool.name, {
        data: tool.exampleInput,
      });
      const answer = await response.json();
      expect(response.ok(), tool.name + ": " + JSON.stringify(answer.error)).toBeTruthy();
      expect(answer.database.id).toBe(connection.database);
      expect(answer.position).toBeGreaterThan(0);
      expect(answer.available).not.toBe(false);
      results.push({
        name: tool.name,
        status: response.status(),
        input: tool.exampleInput,
        answer,
      });
    }
    expect(results).toHaveLength(20);
    const evidence = info.outputPath("assistant-read-examples.json");
    await writeFile(evidence, JSON.stringify(results, null, 2));
    await info.attach("assistant-read-examples", {
      path: evidence,
      contentType: "application/json",
    });
    await page.goto(consoleUrl + "/assistant");
    await expect(page.getByRole("heading", { name: "Ask your assistant" })).toBeVisible();
    await expect(
      page.getByText(
        tools.find((tool: { name: string }) => tool.name === "read_subject").sentences[0],
        { exact: false },
      ),
    ).toBeVisible();
    await page.screenshot({ path: info.outputPath("assistant.png"), fullPage: true });
  });

  test("a sparse roster shows subject-number bounds separately from its total", async ({
    page,
    request,
  }, info) => {
    const account = `sparse-example-${info.retry}`;
    const write = async (name: string, data: object) => {
      const response = await request.post(`${consoleUrl}/api/tools/${name}`, {
        headers: { origin: consoleUrl! },
        data,
      });
      const result = await response.json();
      expect(response.ok(), JSON.stringify(result.error)).toBeTruthy();
      expect(result.verification.status).toBe("verified");
    };
    await write("create_account", { account, name: "Sparse Example" });
    await write("create_subject", { account, name: "First Example", status: "Active" });
    await write("save_facts", {
      entity: `acct/${account}/pl:00000009`,
      changes: { ":subject/name": "Last Example", ":subject/status": "Active" },
    });
    await page.goto(`${consoleUrl}/accounts/${account}`);
    await expect(
      page.getByText("Subject numbers 1 to 9 · 2 total subjects", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "1", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "9", exact: true })).toBeVisible();
  });

  test("numbered subjects use the connected account's root and preserve tool link bases", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(60_000);
    const call = async (tool: string, data: object) => {
      const reply = await request.post(consoleUrl + "/api/tools/" + tool, {
        headers: { origin: consoleUrl! },
        data,
      });
      expect(reply.ok(), await reply.text()).toBeTruthy();
      return reply.json();
    };
    const read = page.waitForResponse((response) =>
      response.url().endsWith("/api/tools/read_entity"),
    );
    await page.goto(consoleUrl + "/accounts/deep-1/subjects/1");
    const response = await read;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).toMatchObject({
      entity: "acct/deep-1/pl:00000001",
      asSubject: true,
    });
    await expect(page.getByRole("heading", { name: "Subject 1 of deep-1" })).toBeVisible();
    await expect(page.getByText(":subject/name", { exact: true })).toBeVisible();

    await test.step("Open a historical subject, comparison and field history from tool replies", async () => {
      const subject = { account: "deep-1", subject: 1 };
      const attribute = ":subject/note";
      const basis = { position: 46, validAt: "2020-01-06T00:00:00.000Z" };
      const pinned = await call("read_subject", { ...subject, attribute, basis });
      const latest = await call("read_subject", {
        ...subject,
        attribute,
        basis: { validAt: basis.validAt },
      });
      const oldValue = "Log-0sbyl5n";
      expect(pinned.facts[0].value).toBe(oldValue);
      expect(latest.facts[0].value).not.toBe(oldValue);
      await page.goto(pinned.consoleUrl);
      await expect(page.getByText(oldValue, { exact: true })).toBeVisible();
      await expect(
        page.getByText("Recorded at position 46", { exact: true }).first(),
      ).toBeVisible();

      const comparison = await call("read_subject_at", {
        ...subject,
        attribute,
        at: basis.validAt,
        position: basis.position,
      });
      await page.goto(comparison.consoleUrl);
      const views = page.getByTestId("time-table");
      await expect(views.getByText(/Believed at position 46/)).toBeVisible();
      await expect(views.getByText(oldValue, { exact: true })).toBeVisible();

      const history = await call("field_history", { ...subject, kind: "root", attribute, basis });
      await page.goto(history.consoleUrl);
      await expect(page.getByText(oldValue, { exact: true })).toBeVisible();
      await expect(
        page.getByText("Recorded at position 46", { exact: true }).first(),
      ).toBeVisible();
      await expect(page.getByText("Earlier release-line note", { exact: true })).toHaveCount(0);

      const batch = await call("read_many_subjects", {
        account: subject.account,
        subjects: [1, 2],
        basis,
      });
      await page.goto(batch.consoleUrl);
      await expect(page.getByRole("row")).toHaveCount(3);
      await page.getByRole("link", { name: "acct/deep-1/pl:00000001" }).click();
      await expect(page.getByText(oldValue, { exact: true })).toBeVisible();
    });

    await test.step("Refuse conflicting cursor cuts and reopen both fractional clocks", async () => {
      const subject = { account: "deep-1", subject: 1 };
      const recordedAt = 1578268800000.5;
      const validAt = 1578268800000.75;
      const basis = { recordedAt, validAt };
      const pinned = await call("read_subject", { ...subject, basis });
      const readExact = page.waitForResponse((r) => r.url().endsWith("/api/tools/read_entity"));
      await page.goto(pinned.consoleUrl);
      const exact = await readExact;
      expect(exact.status()).toBe(200);
      expect(exact.request().postDataJSON().basis).toEqual(basis);

      const { headAtBringUp: position } = await call("database_summary", {});
      const validNow = Date.UTC(2020, 1, 11) + 0.75;
      const queryBasis = { position, validAt: validNow };
      const input = {
        query: { find: ["?subject"], where: [["?subject", ":subject/name", "?name"]] },
        from: { subjects: { account: subject.account, subjects: [1, 2] } },
        pageSize: 1,
      };
      const first = await call("query", { ...input, basis: queryBasis });
      expect(first.total).toBe(2);
      expect(first.cursor).toBeTruthy();
      const next = await call("query", {
        ...input,
        cursor: first.cursor,
        basis: queryBasis,
      });
      expect(next.page.offset).toBe(1);
      for (const conflict of [
        { position: position + 1, validAt: validNow },
        { position, validAt: Math.floor(validNow) },
      ]) {
        const response = await request.post(consoleUrl + "/api/tools/query", {
          headers: { origin: consoleUrl! },
          data: { ...input, cursor: first.cursor, basis: conflict },
        });
        expect(response.status()).toBe(400);
        expect(await response.json()).toMatchObject({ error: { code: "InvalidCursor" } });
      }

      const batch = await call("ask_across_subjects", {
        account: subject.account,
        kind: { prefix: "pl:", shape: "pl:{8 digits}" },
        basis: { position, validAt },
        limit: 1,
      });
      expect(batch.holdsFor.validAtMs).toBe(validAt);
      expect(new URL(batch.rows[0].consoleLink).searchParams.get("validAtMs")).toBe(
        String(validAt),
      );
      const describe = page.waitForResponse((r) => r.url().endsWith("/api/tools/describe_kind"));
      await page.goto(batch.consoleUrl);
      expect((await describe).request().postDataJSON().basis).toEqual({ position, validAt });
    });

    await test.step("Open saved links at exact signed fractional valid cuts", async () => {
      for (const validFrom of [-1.25, 1.25]) {
        const sign = validFrom < 0 ? "negative" : "positive";
        const attribute = `:browser/${sign}-cut-${testInfo.retry}`;
        const value = String(validFrom);
        const result = await call("save_facts", {
          entity: "acct/release-gate/pl:00000001",
          validFrom,
          changes: { [attribute]: value },
        });
        expect(new URL(result.consoleUrl).searchParams.get("validAtMs")).toBe(value);
        const loaded = page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/tools/read_entity") &&
            r.request().postDataJSON().basis?.position === result.position,
        );
        await page.goto(result.consoleUrl);
        const at = await loaded;
        expect(at.request().postDataJSON().basis.validAt).toBe(validFrom);
        expect((await at.json()).facts).toEqual(
          expect.arrayContaining([expect.objectContaining({ attribute, value })]),
        );
      }
    });

    await test.step("Replay a correction on a reachable record after a later correction", async () => {
      const subject = { account: "deep-1", subject: 2 };
      // The small fixture's root references its directory. Its separately stored tasks have no root edge.
      const child = "acct/deep-1/directory";
      const attribute = ":account/name";
      const reached = await call("read_subject", subject);
      expect(reached.facts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ attribute: ":subject/account", type: "ref", value: child }),
          expect.objectContaining({ entity: "directory", attribute }),
        ]),
      );
      const validFrom = "2020-01-06T00:00:00.000Z";
      const firstValue = `First child correction ${testInfo.retry}`;
      const laterValue = `Later child correction ${testInfo.retry}`;
      const first = await call("correct_past_value", {
        entity: child,
        attribute,
        validFrom,
        value: firstValue,
      });
      const before = first.believedBasis.recordedPosition;
      const after = first.readBasis.recordedPosition;
      const probe = Date.parse(validFrom) + 1;
      expect(first.believedBasis.validAt).toBe(probe);
      expect(first.readBasis.validAt).toBe(probe);
      const comparison = await call("read_subject_at", { ...subject, at: probe, position: before });
      expect(comparison.differences).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            fact: "directory :account/name",
            trueThenAsKnownNow: [firstValue],
          }),
        ]),
      );
      const later = await call("correct_past_value", {
        entity: child,
        attribute,
        validFrom,
        value: laterValue,
      });
      expect(later.position).toBeGreaterThan(after);

      const readbacks = [
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/tools/read_entity") &&
            r.request().postDataJSON().basis?.position === before,
        ),
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/tools/read_entity") &&
            r.request().postDataJSON().basis?.position === after,
        ),
      ];
      await page.goto(first.consoleUrl);
      for (const result of await Promise.all(readbacks)) {
        expect(result.status()).toBe(200);
        expect(result.request().postDataJSON().basis.validAt).toBe(probe);
      }
      const views = page.getByTestId("time-table");
      await expect(views.getByRole("columnheader", { name: "Before correction" })).toBeVisible();
      await expect(views.getByRole("columnheader", { name: "After correction" })).toBeVisible();
      await expect(views.getByText(firstValue, { exact: true })).toBeVisible();
      await expect(views.getByText(laterValue, { exact: true })).toHaveCount(0);

      await page.goto(comparison.consoleUrl);
      const childChange = views
        .getByRole("row")
        .filter({ hasText: child })
        .filter({ hasText: attribute });
      await expect(childChange.getByText(firstValue, { exact: true }).first()).toBeVisible();
      await expect(views.getByText(laterValue, { exact: true })).toHaveCount(0);
    });

    await test.step("Open the comparison at the seed-clock floor and omit links below it", async () => {
      const connection = JSON.parse(await readFile(".runtime/playground/console.json", "utf8"));
      expect(connection.playground.actionUrl).toBe(process.env["PLAYGROUND_TEST_URL"]);
      const floor = 1578268800001;
      const earlier = floor - 0.5;
      const state = testInfo.outputPath("seed-floor-console.json");
      await mkdir(dirname(state), { recursive: true });
      await writeFile(state, JSON.stringify({ ...connection, clocks: { seedRecordedAt: floor } }), {
        mode: 0o600,
      });
      // [DX-FIX1] Why: exercise both real handlers against one gateway but an independent connection.
      // Rejected: editing the active playground's connection or stubbing either response.
      const env = { ...process.env, TRIPLEX_DEMO_STATE: state, PLAYGROUND_MANAGED_CONSOLE: "1" };
      delete (env as NodeJS.ProcessEnv)["TRIPLEX_CONSOLE_URL"];
      const server = fork(resolve("examples/demo-mcp/src/page.ts"), ["0"], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      const exited = once(server, "exit");
      try {
        const [ready] = await Promise.race([
          once(server, "message", { signal: AbortSignal.timeout(10_000) }),
          exited.then(() => {
            throw new Error("The seed-floor Console exited during startup");
          }),
        ]);
        const url = `http://127.0.0.1:${(ready as { port: number }).port}`;
        const root = "acct/deep-1/pl:00000001";
        const post = (name: string, data: object) =>
          request.post(url + "/api/tools/" + name, { data, headers: { origin: url } });
        const older = await post("read_subject_at", { root, at: earlier });
        expect(older.status()).toBe(200);
        const olderAnswer = await older.json();
        expect(olderAnswer.believedBasis).toEqual({ recordedAt: earlier, validAt: earlier });
        expect(olderAnswer).not.toHaveProperty("consoleUrl");
        const refused = await post("read_entity", {
          entity: root,
          basis: { recordedAt: earlier, validAt: earlier },
        });
        expect(refused.status()).toBe(400);
        expect(await refused.json()).toMatchObject({ error: { code: "RecordTimeOutOfRange" } });

        const atFloor = await post("read_subject_at", { root, at: earlier, recordedAt: floor });
        expect(atFloor.status()).toBe(200);
        const linked = await atFloor.json();
        expect(new URL(linked.consoleUrl).origin).toBe(url);
        const floorRead = page.waitForResponse(
          (reply) =>
            reply.url() === url + "/api/tools/read_entity" &&
            reply.request().postDataJSON().basis?.recordedAt === floor,
        );
        await page.goto(linked.consoleUrl);
        expect((await floorRead).status()).toBe(200);
        await expect(page.getByTestId("time-table")).toBeVisible();
      } finally {
        if (server.exitCode === null && server.signalCode === null) server.kill();
        await exited;
      }
    });
  });

  test("numbered subjects retain the legacy root returned by the lookup", async ({ page }) => {
    const root = "acct/account-003/pl:00000001";
    await page.route("**/api/tools/find_subjects", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ account: "account-003", from: 1, count: 1 });
      await route.fulfill({ json: { subjects: [{ subject: 1, subjectId: root }] } });
    });
    await page.route("**/api/tools/read_entity", async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ entity: root, asSubject: true });
      await route.fulfill({
        json: {
          entity: root,
          entityType: "untyped",
          position: 1,
          timing: { serverMs: 0, roundTripMs: 0, requests: 1, calls: [] },
          facts: [],
          subject: {
            entities: 1,
            facts: [
              {
                id: "example",
                entity: root,
                attribute: ":placement/status",
                type: "string",
                value: "Review",
                validFrom: null,
                validTo: null,
                recordedAt: null,
              },
            ],
          },
        },
      });
    });
    await page.goto(consoleUrl + "/accounts/account-003/subjects/1");
    await expect(page.getByText(":placement/status", { exact: true })).toBeVisible();
  });

  test("the Questions page loads ID prefixes from the playground", async ({ page }) => {
    await page.goto(consoleUrl + "/questions");
    await expect(page.getByTestId("kind-picker")).toContainText("Subjects");
  });

  test("Questions compares the same subject count across two accounts at one cut", async ({
    page,
  }) => {
    await page.goto(consoleUrl + "/questions");
    await page.getByTestId("account-picker").click();
    await page.getByRole("option", { name: "deep-1" }).click();
    await expect(page.getByTestId("kind-picker")).toContainText("Subjects");
    await page.getByRole("radio", { name: "A count", exact: true }).click({ timeout: 10_000 });
    const first = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/tools/ask_across_subjects") &&
        r.request().postDataJSON()?.mode === "page",
    );
    await page.getByTestId("ask").click();
    const firstResponse = await first;
    expect(firstResponse.status()).toBe(200);
    const firstReply = await firstResponse.json();
    await expect(page.getByTestId("count-answer")).toContainText("16");
    const second = page.waitForResponse((r) => r.url().endsWith("/api/tools/ask_across_subjects"));
    await page.getByLabel("Compare account").selectOption("wide-2");
    const secondResponse = await second;
    expect(secondResponse.status()).toBe(200);
    const secondReply = await secondResponse.json();
    expect(secondReply.holdsFor).toMatchObject({
      position: firstReply.holdsFor.position,
      validAt: firstReply.holdsFor.validAt,
    });
    await expect(page.getByTestId("compare-count")).toHaveText("wide-2: 160 subjects match.");
  });

  test("Console removal displays a verified completion", async ({ page }) => {
    await page.goto(consoleUrl + "/assistant");
    await page.locator("#remove_on_request").click();
    await page.getByTestId("try-remove_on_request").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill("deep-1");
    await dialog.getByRole("textbox").nth(1).fill("1");
    await dialog.getByTestId("try-run").click();
    await expect(dialog.getByRole("status")).toContainText("Removal complete.");
  });

  test("Console offers to publish again based on past live targets", async ({ page, request }) => {
    const call = async (tool: string, data: object) => {
      const response = await request.post(consoleUrl + "/api/tools/" + tool, {
        headers: { origin: consoleUrl! },
        data,
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return response.json();
    };
    const create = (name: string, label: string, moveLive: boolean) =>
      call("define_entity_type", {
        name,
        label,
        moveLive,
        attributes: [{ key: ":browser/label", valueType: "text" }],
      });
    const a = await create("BrowserAlpha", "Browser Alpha", true);
    await create("BrowserDraft", "Browser Draft", false);
    await create("BrowserCurrent", "Browser Current", true);
    await page.goto(consoleUrl + "/configuration");
    await expect(page.getByTestId("seeded-policy-run")).toBeVisible();
    const row = (label: string) =>
      page.getByRole("row").filter({ has: page.getByText(label, { exact: true }) });
    const again = "Publish this version again";
    await expect(row("Browser Draft").getByTestId("move-live")).toHaveText("Publish version");
    await expect(row("Browser Alpha").getByTestId("move-live")).toHaveText(again);
    await expect(row("Browser Current").getByTestId("move-live")).toHaveCount(0);
    await row("Browser Alpha").getByTestId("move-live").click();
    await expect(page.getByRole("alertdialog")).toContainText(again + "?");
    const moved = page.waitForResponse((r) => r.url().endsWith("/api/tools/move_live"));
    const refreshed = page.waitForResponse((r) => r.url().endsWith("/api/connection"));
    await page.getByTestId("confirm-move").click();
    expect(await (await moved).json()).toMatchObject({ after: { id: a.release.id } });
    expect((await refreshed).ok()).toBeTruthy();
    await expect(row("Browser Current").getByTestId("move-live")).toHaveText(again);
    await expect(row("Browser Draft").getByTestId("move-live")).toHaveText("Publish version");
    await expect(row("Browser Alpha").getByTestId("move-live")).toHaveCount(0);
  });

  test("playground updates the last answer write position while a batch is pending", async ({
    page,
  }) => {
    const policyRunId = "two-batch-test";
    const reply = (written: number, lastAnswerWritePosition: number | null) => ({
      ok: true,
      records: [{ decision: "Review required" }],
      policyRunId,
      releaseId: policyRunId,
      receipt: { txId: "test-receipt", position: 7 },
      position: lastAnswerWritePosition ?? 7,
      activationPosition: 7,
      lastAnswerWritePosition,
      firstAnswerMs: 1,
      progress: { state: written === 17 ? "complete" : "writing", written, total: 17 },
      timings: { totalMs: 1 },
    });
    let finish = false;
    await page.route("**/api/publish", (route) => route.fulfill({ json: reply(0, null) }));
    await page.route("**/api/release", (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ policyRunId });
      return route.fulfill({ json: finish ? reply(17, 10) : reply(16, 9) });
    });
    await page.goto("/");
    await expect(page.getByRole("status")).toContainText(/\d+ records/);
    await page.getByRole("button", { name: "Apply policy to account" }).click();
    await expect(page.locator("#progress")).toContainText("Writing answers, 16 of 17");
    await expect(page.locator("#position")).toHaveText(
      "Policy activation position 7 · Last answer write position 9",
    );
    await expect(page.getByRole("heading", { name: "First policy answer" })).toBeVisible();
    await page.getByRole("button", { name: "Read current" }).click();
    await expect(page.getByRole("status")).toContainText(/\d+ records/);
    finish = true;
    await expect(page.locator("#progress")).toContainText("Answers written, 17 of 17");
    await expect(page.getByRole("heading", { name: "Current values" })).toBeVisible();
    await expect(page.locator("#position")).toHaveText(/^Position \d+$/);
  });

  test("Changed since reads the new head on reopen and discards a closed dialog's reply", async ({
    page,
    request,
  }) => {
    test.setTimeout(30_000);
    const call = async (tool: string, data: object) => {
      const response = await request.post(consoleUrl + "/api/tools/" + tool, {
        headers: { origin: consoleUrl! },
        data,
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return response.json();
    };
    const baseline = await call("database_summary", {});
    const after = baseline.position;
    const isSummary = (input: { after?: number; summary?: boolean } | null) =>
      input?.after === after && input.summary === true;

    // [DX-CON4] Why: keep this browser inside the old cache window while real requests advance the head.
    // Rejected: making the case depend on how fast the host finishes a save and reopens the dialog.
    await page.clock.setFixedTime(Date.now());
    await page.goto(consoleUrl + `/journal?after=${after}`);
    const open = () => page.getByTestId("changed-since-open").click();
    const dialog = page.getByRole("dialog");
    const close = () => dialog.getByRole("button", { name: "Close", exact: true }).click();
    const result = dialog.getByTestId("changed-since");
    const reading = dialog.getByText(
      `Reading the journal after position ${after.toLocaleString("en-US")}.`,
    );
    const readSummary = () =>
      page.waitForResponse(
        (r) => r.url().endsWith("/api/tools/change_feed") && isSummary(r.request().postDataJSON()),
      );
    const initial = readSummary();
    await open();
    expect(await (await initial).json()).toMatchObject({
      after,
      position: after,
      database: { id: baseline.database.id },
      subjectsChanged: 0,
    });
    await expect(result).toHaveText(/, 0 subjects changed\.$/);
    await close();
    await expect(dialog).toBeHidden();

    const older = await holdToolReply(page, "**/api/tools/change_feed", isSummary);
    try {
      await open();
      await expect(reading).toBeVisible();
      await expect(result).toHaveCount(0);
      await older.arrived;
      const canceled = page.waitForEvent("requestfailed", {
        predicate: (r) => r.url().endsWith("/api/tools/change_feed") && isSummary(r.postDataJSON()),
      });
      await close();
      expect((await canceled).failure()?.errorText).toContain("ERR_ABORTED");
      await expect(dialog).toBeHidden();

      const entity = "acct/wide-2/pl:00000002";
      const saved = await call("save_facts", {
        entity,
        changes: { ":subject/note": "Changed since reopen test" },
      });
      expect(saved.readbackMatches).toBe(true);
      expect(saved.receipt.position).toBeGreaterThan(after);
      expect(saved.database.id).toBe(baseline.database.id);

      const fresh = await holdToolReply(page, "**/api/tools/change_feed", isSummary);
      try {
        const reply = readSummary();
        await open();
        await fresh.arrived;
        await expect(reading).toBeVisible();
        await expect(result).toHaveCount(0);
        older.release();
        await older.delivered;
        await expect(reading).toBeVisible();
        await expect(result).toHaveCount(0);

        fresh.release();
        const response = await reply;
        expect(response.ok()).toBeTruthy();
        expect(await response.json()).toMatchObject({
          after,
          position: saved.receipt.position,
          database: { id: baseline.database.id },
          subjectsChanged: 1,
          subjects: [{ root: entity, lastPosition: saved.receipt.position }],
        });
        await expect(result).toHaveText(/, 1 subject changed\.$/);
      } finally {
        fresh.release();
      }
    } finally {
      older.release();
    }
  });
});
