import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { siteUrl } from "../docs/.vitepress/llms.ts";

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const index = await readFile(resolve(outDir, "llms.txt"), "utf8");
const full = await readFile(resolve(outDir, "llms-full.txt"), "utf8");

assert.match(
  index,
  /^# Triplex 0\.1\n\n> [^\n]*private source checkout/,
  "Missing release summary",
);
assert.match(full, /^# Triplex 0\.1 documentation\n/, "Missing full release documentation");
for (const text of [index, full]) {
  assert.doesNotMatch(text, /<!doctype|<html\b/i, "Expected plain documentation");
  assert.doesNotMatch(text, /\b(?:npm install|pnpm add|yarn add)\b/, "Expected checkout delivery");
}

const sections = index.split(/^## .+$/m).slice(1);
assert.ok(sections.length > 0, "llms.txt needs sections");
for (const section of sections) {
  const entries = section.split("\n").filter((line) => line.startsWith("- "));
  assert.ok(entries.length > 0, "Each section needs documentation links");
  for (const entry of entries) {
    assert.match(entry, /^- \[[^\]]+\]\([^)]+\): \S/, "Links need titles and notes");
  }
}

// [DX-DOC2] Why: check real assets for each indexed route and match the full guide.
// Rejected: accepting a link count that could hide missing or duplicate pages.
const indexed = new Set();
const fullPages = new Map();
for (const page of full.split(/\n---\n\n(?=<!-- Source: )/).slice(1)) {
  const match = /^<!-- Source: (.+) -->\n\n/.exec(page);
  assert.ok(match, "Expected a source URL for each page in the full guide");
  const [, source] = match;
  assert.ok(!fullPages.has(source), `Duplicate full page: ${source}`);
  fullPages.set(source, page.slice(match[0].length).trim());
}
for (const [, href] of index.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
  const url = new URL(href);
  assert.equal(url.origin, siteUrl, `Use the configured HTTPS origin: ${href}`);
  assert.match(url.pathname, /^\/[\w-]+\.md$/, `Expected a Markdown page URL: ${href}`);
  assert.ok(!url.search && !url.hash, `Expected a bare page URL: ${href}`);

  const pathname = decodeURIComponent(url.pathname);
  const name = pathname.slice(1);
  assert.ok(!indexed.has(name), `Duplicate Markdown page: ${href}`);
  indexed.add(name);
  const file = resolve(outDir, `.${pathname}`);
  assert.ok(file.startsWith(`${outDir}${sep}`), `Link leaves the docs output: ${href}`);
  assert.ok((await stat(file)).isFile(), `Missing built page: ${href}`);
  const content = await readFile(file, "utf8");
  assert.ok(content.trim().length > 0, `Empty documentation: ${href}`);
  assert.doesNotMatch(content, /<!doctype|<html\b/i, `HTML fallback at ${href}`);
  assert.doesNotMatch(content, /^<<< /m, `Unrendered snippet at ${href}`);
  assert.ok((await stat(file.replace(/\.md$/, ".html"))).isFile(), `Missing HTML for ${href}`);
  const route = pathname === "/index.md" ? "/" : pathname.slice(0, -3);
  assert.equal(fullPages.get(siteUrl + route), content.trim(), `Full guide differs for ${href}`);
  fullPages.delete(siteUrl + route);
}
const built = (await readdir(outDir)).filter((name) => name.endsWith(".md"));
assert.deepEqual([...indexed].sort(), built.sort(), "Index must contain every built Markdown page");
assert.equal(indexed.size, 35, "Expected all 35 Triplex 0.1 pages");
assert.equal(fullPages.size, 0, "Full guide contains unexpected pages");
console.log(
  `Verified llms.txt, llms-full.txt, and paired HTML and Markdown for ${indexed.size} pages.`,
);
