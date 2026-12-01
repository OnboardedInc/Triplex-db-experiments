import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// [DX-BLD1] Why: keep the exported bytes identical to the lab's pinned inputs and reviewed profile.
// Rejected: changing the lab image pins when packaging the same launcher inputs.
const files = [
  "Dockerfile",
  "entrypoint.sh",
  "transactor.properties",
  "SHA256SUMS",
  "runtime.mjs",
  "launch.mjs",
];
for (const file of files) {
  test(`portable runtime matches lab bytes for ${file}`, async () => {
    const lab = file === "launch.mjs" ? "../jvm1/" : "../../../config/datomic/";
    const [portable, original] = await Promise.all([
      readFile(new URL(`../../../../examples/playground/runtime/${file}`, import.meta.url)),
      readFile(new URL(lab + file, import.meta.url)),
    ]);
    assert.deepEqual(portable, original);
  });
}
