import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { workspaceAliases } from "../../../vitest.workspace-aliases.js";

const root = resolve(import.meta.dirname, "../../..");
const base = "bb8bebd80";
const baseFiles = new Set([
  "packages/datomic/src/CommitOrder.ts",
  "packages/datomic/src/DatomicClient.ts",
  "packages/datomic/src/DatomicStorageAdapter.ts",
  "packages/datomic/src/index.ts",
]);
const adapter = "packages/datomic/src/DatomicStorageAdapter.ts";
const changes = new Map<string, readonly [string, string]>([
  ["clock", ["if (perAccountRemoval && child.importInstant !== undefined)", "if (false)"]],
  [
    "withdrawal",
    [
      "restore(restageWithinBudget(Effect.promise(() => turn.ready)))",
      "restageWithinBudget(Effect.promise(() => turn.ready))",
    ],
  ],
  ["release", ["const remaining = deadline - performance.now();", "const remaining = 250;"]],
]);
const mutation = process.env.DX_SDK4R_MUTATION;
const baseline = process.env.DX_SDK4R_BASELINE === "1";
if (baseline && mutation !== undefined) throw new Error("Choose one review source variant");

// [DX-SDK4R] Why: run the same fixture against exact base bytes. Rejected: swapping files in the worktree (risks mixing base and head on a later run).
export default defineConfig({
  resolve: { alias: workspaceAliases() },
  test: { fsModuleCache: false },
  plugins: [
    {
      name: "sdk4r-source-variants",
      enforce: "pre",
      load(id) {
        const path = relative(root, id);
        if (baseline && baseFiles.has(path)) {
          console.info(`[DX-SDK4R] ${base}:${path}`);
          return execFileSync("git", ["show", `${base}:${path}`], { cwd: root, encoding: "utf8" });
        }
        if (path === adapter && mutation !== undefined) {
          const change = changes.get(mutation);
          if (!change) throw new Error(`Unknown review mutation: ${mutation}`);
          const [before, after] = change;
          const source = readFileSync(id, "utf8");
          if (source.split(before).length !== 2)
            throw new Error(`Review mutation must match exactly once: ${mutation}`);
          console.info(`[DX-SDK4R] ${mutation}: ${path}`);
          return source.replace(before, after);
        }
      },
    },
  ],
});
