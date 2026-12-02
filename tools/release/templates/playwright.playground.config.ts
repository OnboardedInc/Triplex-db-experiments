import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "playground-datomic.spec.ts",
  workers: 1,
});
