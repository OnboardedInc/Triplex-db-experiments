import { execFileSync } from "node:child_process";
import { resolve, relative } from "node:path";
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

// [DX-SDK4R] Why: run the same fixture against exact base bytes. Rejected: swapping files in the worktree (risks mixing base and head on a later run).
export default defineConfig({
  resolve: { alias: workspaceAliases() },
  plugins: [
    {
      name: "sdk4r-baseline",
      enforce: "pre",
      load(id) {
        const path = relative(root, id);
        if (process.env.DX_SDK4R_BASELINE === "1" && baseFiles.has(path)) {
          console.info(`[DX-SDK4R] ${base}:${path}`);
          return execFileSync("git", ["show", `${base}:${path}`], { cwd: root, encoding: "utf8" });
        }
      },
    },
  ],
});
