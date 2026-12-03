import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

const tools = fileURLToPath(new URL(".", import.meta.url));
const exporter = join(tools, "export.mjs");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const notices = ["NOTICE.md", "licenses/TRIPLEX-MIT.txt", "packages/core/LICENSE", "packages/http/LICENSE", "packages/testkit/LICENSE"];
const contents = Object.fromEntries(notices.map((path) => [path, "Invented attribution for tests.\n"]));

function setup(t) {
  const directory = mkdtempSync(join(process.env.TRIPLEX_EXPORT_TEST_TMPDIR ?? tmpdir(), "release-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const repo = join(directory, "source");
  const dest = join(directory, "output");
  const manifestPath = join(directory, "manifest.json");
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  delete env.TRIPLEX_EXPORT_PRIVATE_VALUES;
  mkdirSync(repo);
  mkdirSync(dest);
  function git(...args) {
    const result = spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  git("init", "-q");
  const manifest = {
    version: 1,
    include: [...notices, "product/**"],
    exclude: ["**/.env.*"],
    generate: ["SOURCE"],
    requiredNotices: Object.fromEntries(notices.map((path) => [path, hash(contents[path])])),
  };
  function write(path, data, mode = 0o644) {
    const target = join(repo, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data, { mode });
    chmodSync(target, mode);
  }
  for (const [path, data] of Object.entries(contents)) write(path, data);
  write("product/public.txt", "Release data.\n");
  function commit() {
    git("add", "-A");
    git("-c", "user.name=Release Fixture", "-c", "user.email=fixture@example.invalid",
      "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Fixture");
    return git("rev-parse", "HEAD");
  }
  function run({
    check = false, source = "HEAD", output = dest, script = exporter, extraEnv = {},
  } = {}) {
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const result = spawnSync(process.execPath, [
      script, "--source", source, "--manifest", manifestPath, "--dest", output,
      ...(check ? ["--check"] : []),
    ], { cwd: repo, env: { ...env, ...extraEnv }, encoding: "utf8" });
    assert.ifError(result.error);
    return result;
  }
  function refused(rules, options) {
    const before = readdirSync(directory).sort();
    const result = run(options);
    assert.equal(result.status, 2, result.stderr || result.stdout);
    for (const rule of [rules].flat()) assert.match(result.stderr, new RegExp(`\\[${rule}\\]`));
    assert.deepEqual(readdirSync(dest), []);
    assert.deepEqual(readdirSync(directory).sort(), before.concat(before.includes("manifest.json") ? [] : ["manifest.json"]).sort());
    assert.equal(existsSync(dest + ".inventory.json"), false);
    return result.stderr;
  }
  return { directory, repo, dest, manifest, git, write, commit, run, refused };
}

test("exports the commit allowlist verbatim with executable mode and deterministic inventory", (t) => {
  const f = setup(t);
  f.write("product/bin.sh", "#!/bin/sh\n", 0o755);
  f.write("product/.env.fixture", "Excluded bytes.\n");
  f.write("other.txt", "Unlisted bytes.\n");
  const source = f.commit();
  f.write("product/public.txt", "Uncommitted edit.\n");
  f.write("product/untracked.txt", "Untracked bytes.\n");
  const result = f.run({ source });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(f.dest, "SOURCE"), "utf8"), source + "\n");
  assert.equal(readFileSync(join(f.dest, "product/public.txt"), "utf8"), "Release data.\n");
  assert.equal(lstatSync(join(f.dest, "product/bin.sh")).mode & 0o777, 0o755);
  assert.equal(existsSync(join(f.dest, "product/.env.fixture")), false);
  assert.equal(existsSync(join(f.dest, "product/untracked.txt")), false);
  assert.equal(existsSync(join(f.dest, "other.txt")), false);
  for (const path of notices)
    assert.deepEqual(readFileSync(join(f.dest, path)), readFileSync(join(f.repo, path)));
  const next = join(f.directory, "another");
  assert.equal(f.run({ source, output: next }).status, 0);
  const inventory = readFileSync(f.dest + ".inventory.json");
  assert.deepEqual(inventory, readFileSync(next + ".inventory.json"));
  const { files } = JSON.parse(inventory);
  assert.deepEqual(files.map(({ path }) => path), files.map(({ path }) => path).sort());
  for (const { path, mode, sha256 } of files) {
    assert.equal(sha256, hash(readFileSync(join(f.dest, path))));
    assert.equal(Number.parseInt(mode.slice(3), 8), lstatSync(join(f.dest, path)).mode & 0o777);
  }
});

test("--check distinguishes equal, changed, removed, added, and mode changes without writes", (t) => {
  const f = setup(t);
  f.write("product/remove.txt", "Can be removed.\n");
  f.commit();
  assert.equal(f.run().status, 0);
  const inventory = readFileSync(f.dest + ".inventory.json");
  assert.equal(f.run({ check: true }).status, 0);
  writeFileSync(join(f.dest, "product/public.txt"), "Edited.\n");
  chmodSync(join(f.dest, "product/public.txt"), 0o755);
  rmSync(join(f.dest, "product/remove.txt"));
  writeFileSync(join(f.dest, "product/extra.txt"), "Extra.\n");
  const result = f.run({ check: true });
  assert.equal(result.status, 1, result.stderr);
  for (const rule of ["content", "mode", "missing", "unexpected"]) assert.match(result.stderr, new RegExp(`\\[${rule}\\]`));
  assert.equal(readFileSync(join(f.dest, "product/public.txt"), "utf8"), "Edited.\n");
  assert.deepEqual(readFileSync(f.dest + ".inventory.json"), inventory);
  const retry = f.run();
  assert.equal(retry.status, 2);
  assert.match(retry.stderr, /destination is not empty/);
});

const blocked = [
  ["home-path", ["", "Users", "Invented Release Account", "config"].join("/")],
  ["home-path", ["", "home", "invented-release", "config"].join("%2F")],
  ["socket-path", ["", "var", "run", "invented-release.sock"].join("/")],
  ["evidence-path", ["evidence", "ZZ-INVENTED", "local-case.json"].join("/")],
  ["ipv4", [10, 231, 214, 163].join(".")],
  ["ipv6", ["fd79", "d0c0", "", "b27"].join(":")],
  ["ipv6", ["", "", "ffff", [10, 231, 214, 164].join(".")].join(":")],
  ["machine-name", ["invented-release", "internal"].join(".")],
  ["email", ["fictional-export", "example.invalid"].join("@")],
  ["email", ["fictional-export", "example.invalid"].join("&#64;")],
  ["email", ["noreply", "anthropic.com"].join("@")],
  ["email", ["invented-identity", "fixture.local"].join("@")],
  ["credential", ["ghp_", "InventedPlaceholderValue1234567890"].join("")],
  ["credential", ["-----BEGIN ", "PRIVATE KEY-----"].join("")],
  ["unknown-binary", Buffer.from([0, 255, 16, 66])],
];
for (const [index, [rule, value]] of blocked.entries()) {
  test(`refuses ${rule} specimen ${index + 1} without printing the value`, (t) => {
    const f = setup(t);
    f.write("product/marked.txt", typeof value === "string" ? "heading\n" + value + "\n" : value);
    f.commit();
    const output = f.refused(rule);
    assert.match(output, /product\/marked\.txt:/);
    if (typeof value === "string") assert.equal(output.includes(value), false);
  });
}

test("allows loopback, documentation addresses, a version field and the generic Codex identity", (t) => {
  const f = setup(t);
  f.write("product/controls.txt", [
    [127, 19, 2, 4].join("."),
    [192, 0, 2, 88].join("."),
    ["", "", "1"].join(":"),
    ["2001", "db8", "", "9"].join(":"),
    ["", "", "ffff", [127, 0, 0, 9].join(".")].join(":"),
    "version: " + [10, 20, 30, 40].join("."),
    ["noreply", "openai.com"].join("@"),
  ].join("\n"));
  f.commit();
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
});

test("applies exceptions only to the exact path, rule and matched value", (t) => {
  const f = setup(t);
  const value = [10, 231, 215, 90].join(".");
  f.manifest.allow = [{ path: "product/public.txt", rule: "ipv4", value, reason: "Invented test constant." }];
  f.write("product/public.txt", value);
  f.commit();
  assert.equal(f.run({ check: true }).status, 1);
  f.write("product/another.txt", value);
  f.commit();
  assert.match(f.refused("ipv4"), /^product\/another\.txt:1:/m);
});

test("uses the tracked and out-of-band private values dictionaries and masks a matching filename", (t) => {
  const f = setup(t);
  const tracked = "InventedCompanyField";
  const local = "InventedStagingIdentifier";
  f.write("lab/config/private-values.json", JSON.stringify([tracked]));
  f.write(`product/${tracked}.txt`, "Suppressed filename.\n");
  f.write("product/private.txt", local);
  const dictionary = join(f.directory, "private.json");
  writeFileSync(dictionary, JSON.stringify([local]));
  f.commit();
  const output = f.refused("private-value", { extraEnv: { TRIPLEX_EXPORT_PRIVATE_VALUES: dictionary } });
  assert.equal(output.includes(tracked) || output.includes(local), false);
  assert.match(output, /\[path sha256:/);
  assert.match(output, /product\/private\.txt:1:/);
});

test("checks generated bytes and rejects a changed template pin", (t) => {
  const f = setup(t);
  const helper = join(f.directory, "tools");
  cpSync(tools, helper, { recursive: true });
  const file = join(helper, "templates", "generation-test.txt");
  const marked = ["invented-generated", "example.invalid"].join("@") + "\n";
  writeFileSync(file, marked);
  f.manifest.generate.push("generated.txt");
  f.manifest.templates = { "generated.txt": { file: "generation-test.txt", sha256: hash(marked) } };
  f.commit();
  assert.match(f.refused("email", { script: join(helper, "export.mjs") }), /^generated\.txt:1:/m);
  writeFileSync(file, "Edited after review.\n");
  f.refused("template-pin", { script: join(helper, "export.mjs") });
});

test("refuses a missing notice and a changed source notice", (t) => {
  const f = setup(t);
  rmSync(join(f.repo, "NOTICE.md"));
  f.commit();
  f.refused(["notice-missing", "missing-input"]);
  f.write("NOTICE.md", "Changed source notice.\n");
  f.commit();
  f.refused("notice-digest");
});

test("refuses a root license and requires UNLICENSED for Onboarded packages when exported", (t) => {
  const f = setup(t);
  f.manifest.include.push("LICENSE", "examples/playground/package.json", "pnpm-workspace.yaml");
  f.write("LICENSE", "Root license.\n");
  f.write("examples/playground/package.json", '{"name":"fixture-playground","license":"MIT"}\n');
  f.write("pnpm-workspace.yaml", "packages:\n  - examples/playground\n");
  f.commit();
  f.refused(["root-license", "package-license"]);
});

test("rejects missing workspaces, dependencies, paths in scripts and extends, Docker build inputs, and docs includes", (t) => {
  const f = setup(t);
  f.manifest.include.push("pnpm-workspace.yaml");
  f.write("pnpm-workspace.yaml", "packages:\n  - product\n  - absent\n");
  f.write("product/package.json", JSON.stringify({
    name: "fixture", dependencies: { missing: "workspace:*" },
    scripts: { check: "node --test 'test/missing.test.ts' && tsc --project=missing.json" },
  }));
  f.write("product/tsconfig.json", '{"extends":["./missing-parent", "./also-missing.json"]}\n');
  f.write("product/Dockerfile", 'FROM scratch\nCOPY ["missing-file", "/asset"]\n');
  f.write("product/README.md", '<!--@include: ./missing.md-->\n<<< ./missing.ts#region\n[Missing](missing.md)\n');
  f.write("product/source.ts", 'import "./missing.js";\n');
  f.commit();
  f.refused(["workspace-path", "workspace-dependency", "script-path", "tsconfig-extends", "docker-input", "docs-include", "docs-link", "module-path"]);
});

test("omits only the lab script bound to its exact committed command", (t) => {
  const f = setup(t);
  const path = "product/package.json";
  const pkg = {
    name: "fixture-product",
    scripts: { "gate:query": "node lab-query.mjs", check: "node check.mjs" },
  };
  f.manifest.include.push("pnpm-workspace.yaml");
  f.manifest.labOnlyScripts = { [path]: { "gate:query": "node lab-query.mjs" } };
  f.write("pnpm-workspace.yaml", "packages:\n  - product\n");
  f.write("product/check.mjs", "export {};\n");
  f.write(path, JSON.stringify(pkg));
  const reviewedSource = f.commit();
  f.write(path, JSON.stringify({ ...pkg, scripts: { ...pkg.scripts, "gate:query": "node revised.mjs" } }));
  f.commit();
  f.refused(["lab-script-binding", "script-path"]);

  const result = f.run({ source: reviewedSource });
  assert.equal(result.status, 0, result.stderr);
  const exported = readFileSync(join(f.dest, path));
  assert.deepEqual(JSON.parse(exported), { name: pkg.name, scripts: { check: pkg.scripts.check } });
  assert.deepEqual(JSON.parse(f.git("show", `${reviewedSource}:${path}`)), pkg);
  const inventory = JSON.parse(readFileSync(f.dest + ".inventory.json", "utf8"));
  assert.equal(inventory.source, reviewedSource);
  assert.equal(inventory.files.find((entry) => entry.path === path).sha256, hash(exported));
});

test("rejects a symlink and directory case collision", (t) => {
  const f = setup(t);
  f.write("product/Dir/first.txt", "One.\n");
  symlinkSync("public.txt", join(f.repo, "product/link.txt"));
  f.commit();
  const oid = f.git("rev-parse", "HEAD:product/public.txt");
  f.git("update-index", "--add", "--cacheinfo", `100644,${oid},product/dir/second.txt`);
  f.git("-c", "user.name=Release Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Case fixture");
  f.refused(["non-regular", "case-collision"]);
});

test("refuses a destination in a checkout, its ancestor, and a symlink to an empty directory", (t) => {
  const f = setup(t);
  f.commit();
  const link = join(f.directory, "link");
  symlinkSync(f.dest, link);
  for (const output of [join(f.repo, "under"), f.directory, link]) {
    assert.equal(f.run({ output }).status, 2);
    assert.equal(existsSync(output + ".inventory.json"), false);
  }
  assert.deepEqual(readdirSync(f.dest), []);
});

test("accepts only the reviewed gzip and scans its decoded JSON", (t) => {
  const f = setup(t);
  const path = "product/invented.json.gz";
  const checksum = "product/SHA256SUMS";
  const data = {
    version: 2, seed: 9, earlyAt: 1, currentAt: 2,
    accounts: [{ id: "invented-1", name: "Invented 1", shape: "small", count: 0,
      clients: 1, jobTypes: 1, subjects: [], catalog: [] }],
    release: { label: "One", reviewStatus: "Review" },
  };
  function writeFixture(updatePin) {
    const bytes = gzipSync(JSON.stringify(data) + "\n");
    f.write(path, bytes);
    const sha256 = hash(bytes);
    f.write(checksum, sha256 + "  invented.json.gz\n");
    if (updatePin) f.manifest.fixture = {
      path, checksum, sha256, version: 2, seed: 9,
      accounts: [{ id: "invented-1", name: "Invented 1", shape: "small", subjects: 0, catalog: 0 }],
    };
  }
  writeFixture(true);
  f.commit();
  assert.equal(f.run({ check: true }).status, 1);
  data.release.label = ["invented-archive", "example.invalid"].join("@");
  writeFixture(false);
  f.commit();
  f.refused(["email", "fixture-digest"]);
  data.accounts[0].count = 1;
  writeFixture(true);
  f.commit();
  f.refused("fixture-schema");
});

test("prunes the lockfile while retaining direct dependencies and auto-installed peers", (t) => {
  const f = setup(t);
  const helper = join(f.directory, "tools");
  cpSync(tools, helper, { recursive: true });
  const root = '{"name":"fixture-root","private":true}\n';
  writeFileSync(join(helper, "templates", "lock-test.json"), root);
  f.manifest.generate.push("package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml");
  f.manifest.templates = { "package.json": { file: "lock-test.json", sha256: hash(root) } };
  f.manifest.workspaces = ["product"];
  f.write("product/package.json", '{"name":"fixture-product","dependencies":{"first":"catalog:"},"peerDependencies":{"first":"*","peer":"catalog:"}}\n');
  f.write("pnpm-workspace.yaml", "packages:\n  - '*'\ncatalog:\n  first: 1.2.3\n  peer: 5.6.7\n  unused: 3.1.4\n");
  f.write("pnpm-lock.yaml", `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

catalogs:
  default:
    first:
      specifier: 1.2.3
      version: 1.2.3
    peer:
      specifier: 5.6.7
      version: 5.6.7
    unused:
      specifier: 3.1.4
      version: 3.1.4

importers:
  .: {}
  product:
    dependencies:
      first:
        specifier: 'catalog:'
        version: 1.2.3
      peer:
        specifier: 'catalog:'
        version: 5.6.7
  unselected:
    dependencies:
      unused:
        specifier: 'catalog:'
        version: 3.1.4

packages:
  first@1.2.3: {}
  nested@2.3.4: {}
  peer@5.6.7: {}
  unused@3.1.4: {}

snapshots:
  first@1.2.3:
    dependencies:
      nested: 2.3.4
  nested@2.3.4: {}
  peer@5.6.7: {}
  unused@3.1.4: {}
`);
  const source = f.commit();
  const script = join(helper, "export.mjs");
  const result = f.run({ script });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(f.dest, "pnpm-workspace.yaml"), "utf8"), 'packages:\n  - "product"\n\ncatalog:\n  first: 1.2.3\n  peer: 5.6.7\n');
  const lock = readFileSync(join(f.dest, "pnpm-lock.yaml"), "utf8");
  assert.match(lock, /  product:\n    dependencies:\n      first:\n        specifier: 'catalog:'\n        version: 1\.2\.3\n      peer:\n        specifier: 'catalog:'\n        version: 5\.6\.7\n/);
  assert.equal(lock.match(/^  peer@5\.6\.7:/gm)?.length, 2);
  assert.match(lock, /first@1\.2\.3:/);
  assert.match(lock, /nested@2\.3\.4:/);
  assert.doesNotMatch(lock, /unused|unselected/);

  f.write("product/package.json", '{"name":"fixture-product","dependencies":{"first":"1.2.3"}}\n');
  const modified = f.commit();
  assert.notEqual(source, modified);
  const drift = f.run({ script, output: join(f.directory, "different") });
  assert.equal(drift.status, 2, drift.stderr);
  assert.match(drift.stderr, /\[lockfile-generation\] package dependency differs from the source pin/);
});

test("refuses path traversal, overlapping generated files, and Git submodule entries", (t) => {
  const f = setup(t);
  const commit = f.commit();
  f.manifest.include.push("../unowned.txt");
  f.refused("invalid-input");
  f.manifest.include.pop();
  f.write("SOURCE", "A conflicting tracked file.\n");
  f.manifest.include.push("SOURCE");
  f.commit();
  f.refused("overlapping-output");
  f.manifest.include.pop();
  f.git("update-index", "--add", "--cacheinfo", `160000,${commit},product/module`);
  f.git("-c", "user.name=Release Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Module fixture");
  f.refused("non-regular");
});

test("will not overwrite an unrelated inventory beside an empty destination", (t) => {
  const f = setup(t);
  f.commit();
  const sidecar = f.dest + ".inventory.json";
  writeFileSync(sidecar, "Unrelated bytes.\n");
  const result = f.run();
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /inventory already exists with different bytes or type/);
  assert.deepEqual(readdirSync(f.dest), []);
  assert.equal(readFileSync(sidecar, "utf8"), "Unrelated bytes.\n");
  assert.equal(existsSync(f.dest + ".release-stage"), false);
});
