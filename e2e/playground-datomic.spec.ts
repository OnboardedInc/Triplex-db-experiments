import { expect, test } from "@playwright/test";

test.skip(!process.env["PLAYGROUND_TEST_URL"], "Run the pool-admitted Datomic playground gate");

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

  test("numbered subjects use the connected account's root", async ({ page }) => {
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
    const first = page.waitForResponse((r) => r.url().endsWith("/api/tools/ask_across_subjects"));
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
});
