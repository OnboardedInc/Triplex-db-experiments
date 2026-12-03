#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, posix, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { checkClosure, packageFiles } from "./closure.mjs";
import { makeLockfile, makeWorkspace } from "./lockfile.mjs";
import { makeScanner, privacyRules, scanFiles, sha256, utf8 } from "./privacy.mjs";

const templateDirectory = fileURLToPath(new URL("./templates/", import.meta.url));
const hashPattern = /^[a-f0-9]{64}$/;
const gitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const requiredNotices = [
  "NOTICE.md", "licenses/TRIPLEX-MIT.txt", "packages/core/LICENSE", "packages/http/LICENSE", "packages/testkit/LICENSE",
];
const unlicensedWorkspaces = ["packages/datomic", "examples/playground", "examples/console", "examples/demo-mcp"];
const versionedOutputs = new Set(["SOURCE", "pnpm-workspace.yaml", "pnpm-lock.yaml"]);
const compare = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const sorted = (values) => [...values].sort(compare);
const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);

function git(args, input) {
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0" };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_NAMESPACE",
    "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS"]) delete env[name];
  return execFileSync("git", args, { input, env, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 100_000_000 });
}

function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--check" && !options.check) options.check = true;
    else if (["--source", "--manifest", "--dest"].includes(arg) && !options[arg.slice(2)] &&
        args[i + 1] && !args[i + 1].startsWith("--")) options[arg.slice(2)] = args[++i];
    else throw new Error("invalid arguments");
  }
  if (!options.source || !options.manifest || !options.dest) throw new Error(
    "usage: node tools/release/export.mjs --source <commit> --manifest <file> --dest <dir> [--check]",
  );
  return options;
}

function portable(path) {
  return typeof path === "string" && path.length > 0 && path.split("/").every((part) =>
    part && part !== "." && part !== ".." && !/[<>:"\\|?*\x00-\x1f\x7f]|[. ]$/.test(part) &&
    !/^(?:\.git$|(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))/i.test(part));
}

function globMatch(pattern, path) {
  const parts = pattern.split("/");
  function matches(i, j) {
    if (i === parts.length) return j === path.length;
    if (parts[i] === "**") return matches(i + 1, j) || (j < path.length && matches(i, j + 1));
    if (j === path.length) return false;
    const name = parts[i].includes("*")
      ? new RegExp("^" + parts[i].split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$").test(path[j])
      : parts[i] === path[j];
    return name && matches(i + 1, j + 1);
  }
  return matches(0, 0);
}

function readManifest(bytes) {
  const value = JSON.parse(utf8.decode(bytes));
  if (!isRecord(value) || value.version !== 1 ||
      Object.keys(value).some((key) => !["version", "include", "exclude", "generate", "templates", "requiredNotices", "workspaces", "allow", "fixture", "dockerContexts", "labOnlyScripts"].includes(key)))
    throw new Error("unsupported manifest version or field");

  const unique = (list, valid) => Array.isArray(list) && list.every(valid) && new Set(list).size === list.length;
  if (!unique(value.include, (path) => typeof path === "string" && portable(path.replace(/\/\*\*$/, ""))) ||
      !unique(value.exclude, (path) => typeof path === "string" && path.split("/").every((part) =>
        part === ".git" || portable(part.replaceAll("*", "x")))) ||
      !unique(value.generate, portable) || !value.generate.includes("SOURCE"))
    throw new Error("invalid include, exclude or generation paths in manifest");

  const templates = value.templates ?? {};
  if (!isRecord(templates) ||
      value.generate.some((path) => !versionedOutputs.has(path) && !Object.hasOwn(templates, path)) ||
      Object.entries(templates).some(([path, pin]) =>
        !value.generate.includes(path) || versionedOutputs.has(path) ||
        !isRecord(pin) || !portable(pin.file) || pin.file.includes("/") || !hashPattern.test(pin.sha256)))
    throw new Error("unbound template");
  if (!isRecord(value.requiredNotices) ||
      Object.keys(value.requiredNotices).length !== requiredNotices.length ||
      requiredNotices.some((path) => !hashPattern.test(value.requiredNotices[path])))
    throw new Error("required notice pins missing or invalid");
  if (value.workspaces !== undefined && (!unique(value.workspaces, portable) || !value.workspaces.length))
    throw new Error("invalid workspace paths");
  if (value.generate.includes("pnpm-workspace.yaml") && !value.workspaces?.length ||
      value.generate.includes("pnpm-lock.yaml") && (!value.generate.includes("pnpm-workspace.yaml") ||
      !value.generate.includes("package.json"))) throw new Error("incomplete workspace generation manifest");

  const allow = value.allow ?? [];
  if (!Array.isArray(allow) || allow.some((entry) =>
    !isRecord(entry) || !portable(entry.path) || !privacyRules.has(entry.rule) ||
    typeof entry.value !== "string" || !entry.value || /[\x00-\x1f\x7f]/.test(entry.value) ||
    typeof entry.reason !== "string" || !entry.reason.trim())) throw new Error("invalid privacy exception");

  const labOnlyScripts = value.labOnlyScripts ?? {};
  if (!isRecord(labOnlyScripts) || Object.entries(labOnlyScripts).some(([path, scripts]) =>
    !portable(path) || !path.endsWith("/package.json") || !isRecord(scripts) ||
    !Object.keys(scripts).length || Object.entries(scripts).some(([name, command]) =>
      !/^[\w:-]+$/.test(name) || typeof command !== "string" || !command.trim())))
    throw new Error("invalid lab-only script bindings");

  const fixture = value.fixture;
  if (fixture !== undefined && (!isRecord(fixture) || !portable(fixture.path) ||
      !fixture.path.endsWith(".json.gz") || !portable(fixture.checksum) ||
      !hashPattern.test(fixture.sha256) || !Number.isSafeInteger(fixture.version) ||
      !Number.isSafeInteger(fixture.seed) || !Array.isArray(fixture.accounts) ||
      !fixture.accounts.length || fixture.accounts.some((account) => !isRecord(account) ||
        ["id", "name", "shape"].some((key) => typeof account[key] !== "string" || !account[key]) ||
        ["subjects", "catalog"].some((key) => !Number.isSafeInteger(account[key]) || account[key] < 0))))
    throw new Error("invalid fixture pins or inventory");

  const dockerContexts = value.dockerContexts ?? {};
  if (!isRecord(dockerContexts) || Object.entries(dockerContexts).some(([file, inputs]) =>
    !portable(file) || !isRecord(inputs) || Object.entries(inputs).some(([source, input]) =>
      !portable(source) || !isRecord(input) || !unique(input.paths, portable) || !input.paths.length ||
      typeof input.reason !== "string" || !input.reason.trim())))
    throw new Error("invalid Docker context bindings");

  return { ...value, templates, allow, dockerContexts, labOnlyScripts };
}

function treeAt(commit) {
  const output = utf8.decode(git(["ls-tree", "-rz", "--full-tree", commit]));
  const tree = new Map();
  for (const record of output.split("\0").filter(Boolean)) {
    const tab = record.indexOf("\t");
    const [mode, type, oid] = record.slice(0, tab).split(" ");
    tree.set(record.slice(tab + 1), { mode, type, oid });
  }
  return tree;
}

function blobsAt(entries) {
  const oids = [...new Set([...entries].filter(({ type }) => type === "blob").map(({ oid }) => oid))];
  const result = new Map();
  if (!oids.length) return result;
  const buffer = git(["cat-file", "--batch"], oids.join("\n") + "\n");
  let start = 0;
  for (const oid of oids) {
    const headerEnd = buffer.indexOf(10, start);
    const [actual, kind, length] = buffer.toString("ascii", start, headerEnd).split(" ");
    const end = headerEnd + 1 + Number(length);
    if (headerEnd < 0 || actual !== oid || kind !== "blob" || !/^\d+$/.test(length) ||
        !Number.isSafeInteger(end) || buffer[end] !== 10) throw new Error("Git returned an invalid blob");
    result.set(oid, buffer.subarray(headerEnd + 1, end));
    start = end + 1;
  }
  if (start !== buffer.length) throw new Error("Git returned extra blob data");
  return result;
}

function isRegular(entry) {
  return entry?.type === "blob" && ["100644", "100755"].includes(entry.mode);
}

// [DX-REL2] Why: keep source-checkout commands while exporting runnable package scripts.
// Rejected: ignoring missing script inputs (it would leave broken commands in the release).
function omitLabOnlyScripts(files, bindings, issue) {
  for (const [path, scripts] of Object.entries(bindings)) {
    const file = files.get(path);
    let pkg;
    try {
      pkg = file && JSON.parse(utf8.decode(file.bytes));
    } catch {
      issue("lab-script-binding", path, 1);
      continue;
    }
    if (!isRecord(pkg) || !isRecord(pkg.scripts) || Object.entries(scripts).some(([name, command]) =>
      !Object.hasOwn(pkg.scripts, name) || pkg.scripts[name] !== command)) {
      issue("lab-script-binding", path, 1);
      continue;
    }
    for (const name of Object.keys(scripts)) delete pkg.scripts[name];
    files.set(path, { ...file, bytes: Buffer.from(JSON.stringify(pkg, null, 2) + "\n") });
  }
}

function privateDictionary(tree, blobs) {
  const tracked = tree.get("lab/config/private-values.json");
  const external = process.env.TRIPLEX_EXPORT_PRIVATE_VALUES;
  const values = [];
  if (tracked && !isRegular(tracked)) throw new Error("invalid tracked private-values input");
  for (const bytes of [
    ...(tracked ? [blobs.get(tracked.oid)] : []),
    ...(external ? [readFileSync(external)] : []),
  ]) {
    const data = JSON.parse(utf8.decode(bytes));
    if (!Array.isArray(data) || !data.every((value) => typeof value === "string" &&
        value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f]/.test(value)))
      throw new Error("invalid private-values list");
    values.push(...data);
  }
  return [...new Set(values)];
}

function collect(commit, manifest, issue) {
  const tree = treeAt(commit);
  const selected = new Map();
  const paths = [...tree.keys()];
  for (const pattern of manifest.include) {
    const recursive = pattern.endsWith("/**");
    const prefix = recursive ? pattern.slice(0, -2) : "";
    const matches = recursive ? paths.filter((path) => path.startsWith(prefix)) : paths.filter((path) => path === pattern);
    if (!matches.length) issue("missing-input", pattern, 1);
    for (const path of matches) {
      if (manifest.exclude.some((exclude) => globMatch(exclude, path.split("/")))) continue;
      const entry = tree.get(path);
      if (selected.has(path)) issue("overlapping-input", path, 1);
      if (!isRegular(entry)) issue("non-regular", path, 1);
      else selected.set(path, entry);
    }
  }

  const sourceInputs = new Map([...requiredNotices, "lab/config/private-values.json",
    "pnpm-workspace.yaml", "pnpm-lock.yaml"].map((path) => [path, tree.get(path)]));
  const blobs = blobsAt([...selected.values(), ...[...sourceInputs.values()].filter(isRegular)]);
  const files = new Map([...selected].map(([path, { mode, oid }]) => [path, { mode, bytes: blobs.get(oid) }]));
  omitLabOnlyScripts(files, manifest.labOnlyScripts, issue);
  const scanner = makeScanner(manifest.allow, privateDictionary(tree, blobs), issue);
  const templatePins = Object.create(null);

  for (const path of manifest.generate) {
    if (files.has(path)) {
      issue("overlapping-output", path, 1);
      continue;
    }
    if (manifest.exclude.some((exclude) => globMatch(exclude, path.split("/")))) {
      issue("excluded-output", path, 1);
      continue;
    }
    if (path === "SOURCE") files.set(path, { mode: "100644", bytes: Buffer.from(commit + "\n") });
    else if (Object.hasOwn(manifest.templates, path)) {
      const { file, sha256: expected } = manifest.templates[path];
      let bytes;
      try {
        const input = join(templateDirectory, file);
        if (!lstatSync(input).isFile()) throw new Error();
        bytes = readFileSync(input);
        const content = utf8.decode(bytes);
        if (sha256(bytes) !== expected || !content.endsWith("\n") ||
            content.startsWith("\uFEFF") || content.includes("\r")) throw new Error();
      } catch {
        issue("template-pin", path, 1);
        continue;
      }
      templatePins[path] = expected;
      files.set(path, { mode: "100644", bytes });
    }
  }

  for (const path of requiredNotices) {
    const entry = sourceInputs.get(path);
    if (!isRegular(entry)) issue("notice-missing", path, 1);
    else if (sha256(blobs.get(entry.oid)) !== manifest.requiredNotices[path])
      issue("notice-digest", path, 1);
    else if (files.get(path)?.bytes !== blobs.get(entry.oid)) issue("notice-not-copied", path, 1);
  }
  if (manifest.fixture && !files.has(manifest.fixture.path)) issue("fixture-missing", manifest.fixture.path, 1);
  for (const path of files.keys()) if (/^license$/i.test(path)) issue("root-license", path, 1);

  const generated = (path) => manifest.generate.includes(path) && !files.has(path) &&
    !manifest.exclude.some((exclude) => globMatch(exclude, path.split("/")));
  if (generated("pnpm-workspace.yaml")) {
    const pkgTexts = new Map([...files].filter(([path]) => basename(path) === "package.json")
      .map(([path, { bytes }]) => [path, bytes.toString("utf8")]));
    const packages = packageFiles(pkgTexts, issue);
    const root = packages.get(".");
    const workspaces = manifest.workspaces;
    function sourceText(path) {
      const entry = sourceInputs.get(path);
      if (!isRegular(entry)) throw new Error("missing tracked generation input");
      return utf8.decode(blobs.get(entry.oid));
    }
    if (root && workspaces.every((path) => packages.has(path))) {
      let workspace;
      try {
        workspace = makeWorkspace(workspaces, root, packages, sourceText("pnpm-workspace.yaml"));
        files.set("pnpm-workspace.yaml", { mode: "100644", bytes: Buffer.from(workspace.content) });
      } catch (error) {
        issue("workspace-generation", "pnpm-workspace.yaml", 1, generatorError(error));
      }
      if (workspace && generated("pnpm-lock.yaml")) {
        try {
          const content = makeLockfile(workspaces, root, packages, sourceText("pnpm-lock.yaml"), workspace);
          files.set("pnpm-lock.yaml", { mode: "100644", bytes: Buffer.from(content) });
        } catch (error) {
          issue("lockfile-generation", "pnpm-lock.yaml", 1, generatorError(error));
        }
      }
    } else issue("workspace-generation", "pnpm-workspace.yaml", 1, "missing or invalid package manifest");
  }

  const ordered = new Map(sorted(files.keys()).map((path) => [path, files.get(path)]));
  checkPaths(ordered, issue);
  const texts = scanFiles(ordered, manifest.fixture, scanner, issue);
  const packages = packageFiles(texts, issue);
  for (const directory of [...unlicensedWorkspaces, "packages/core", "packages/http", "packages/testkit"]) {
    const pkg = packages.get(directory);
    if (pkg && (pkg.private !== true || pkg.publishConfig !== undefined))
      issue("package-publication", directory + "/package.json", 1);
  }
  for (const directory of unlicensedWorkspaces) {
    if (packages.has(directory) && packages.get(directory).license !== "UNLICENSED")
      issue("package-license", directory + "/package.json", 1);
  }
  checkClosure(ordered, texts, packages, manifest.dockerContexts, issue, scanner.safePath);
  return { files: ordered, scanner, templatePins };
}

function generatorError(error) {
  return error.constructor === Error ? error.message : "invalid source metadata";
}

function checkPaths(files, issue) {
  const folded = new Map();
  for (const path of files.keys()) {
    if (!portable(path)) issue("invalid-path", path, 1);
    for (let node = path; node !== "."; node = posix.dirname(node)) {
      const key = node.normalize("NFC").toLowerCase();
      if (folded.has(key) && folded.get(key) !== node) issue("case-collision", path, 1);
      else folded.set(key, node);
      if (node !== path && files.has(node)) issue("overlapping-output", path, 1);
    }
  }
}

function stat(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  }
}

function nested(child, parent) {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

function destination(path) {
  const absolute = resolve(path);
  const parent = realpathSync(dirname(absolute));
  const dest = join(parent, basename(absolute));
  const mode = stat(dest);
  if (mode && !mode.isDirectory()) throw new Error("destination must be a real directory");
  for (let directory = dest;; directory = dirname(directory)) {
    if (stat(join(directory, ".git"))) throw new Error("destination is inside a checkout");
    if (dirname(directory) === directory) break;
  }
  const registered = utf8.decode(git(["worktree", "list", "--porcelain", "-z"]))
    .split("\0").filter((field) => field.startsWith("worktree ")).map((field) => field.slice(9));
  for (const checkout of registered) {
    const root = stat(checkout) ? realpathSync(checkout) : resolve(checkout);
    if (nested(dest, root) || nested(root, dest)) throw new Error("destination overlaps a registered checkout");
  }
  if (mode) {
    const pending = [dest];
    while (pending.length) {
      const directory = pending.pop();
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.toLowerCase() === ".git") throw new Error("destination contains a checkout");
        if (entry.isDirectory()) pending.push(join(directory, entry.name));
      }
    }
  }
  return dest;
}

function differences(dest, files, print) {
  const directories = new Set();
  for (const path of files.keys()) {
    for (let dir = posix.dirname(path); dir !== "." && !directories.has(dir); dir = posix.dirname(dir))
      directories.add(dir);
  }
  const seen = new Set();
  let count = 0;
  function diff(rule, path) {
    count++;
    print(rule, path);
  }
  function walk(parent, base = "") {
    for (const name of sorted(readdirSync(parent))) {
      const local = join(parent, name);
      const path = base + name;
      const mode = lstatSync(local);
      if (mode.isDirectory() && directories.has(path)) {
        walk(local, path + "/");
        continue;
      }
      const expected = files.get(path);
      if (!expected) diff("unexpected", path);
      else {
        seen.add(path);
        if (!mode.isFile()) diff("type", path);
        else {
          if ((mode.mode & 0o7777) !== Number.parseInt(expected.mode.slice(3), 8)) diff("mode", path);
          if (!readFileSync(local).equals(expected.bytes)) diff("content", path);
        }
      }
    }
  }
  if (stat(dest)) walk(dest);
  for (const path of files.keys()) if (!seen.has(path)) diff("missing", path);
  return count;
}

// [DX-EXP1] Why: publish only a completely checked tree, with its source and recipe inventory beside it.
// Rejected: direct writes into the destination (a failed write would leave a partial release).
function publish(dest, files, inventory) {
  if (stat(dest) && readdirSync(dest).length) throw new Error("destination is not empty");
  const sidecar = dest + ".inventory.json";
  function existingInventory() {
    const entry = stat(sidecar);
    if (!entry) return false;
    if (!entry.isFile() || !readFileSync(sidecar).equals(inventory))
      throw new Error("inventory already exists with different bytes or type");
    return true;
  }

  const stage = dest + ".release-stage";
  mkdirSync(stage, { mode: 0o700 });
  let linked = false;
  try {
    if (stat(dest) && readdirSync(dest).length) throw new Error("destination is not empty");
    const reuse = existingInventory();
    const tree = join(stage, "tree");
    mkdirSync(tree, { mode: 0o755 });
    chmodSync(tree, 0o755);
    for (const [path, { mode, bytes }] of files) {
      const output = join(tree, path);
      const permissions = Number.parseInt(mode.slice(3), 8);
      mkdirSync(dirname(output), { mode: 0o755, recursive: true });
      writeFileSync(output, bytes, { flag: "wx", mode: permissions });
      chmodSync(output, permissions);
    }
    if (!reuse) {
      const stagedInventory = join(stage, "inventory.json");
      writeFileSync(stagedInventory, inventory, { flag: "wx", mode: 0o644 });
      chmodSync(stagedInventory, 0o644);
      linkSync(stagedInventory, sidecar);
      linked = true;
    }
    renameSync(tree, dest);
  } catch (error) {
    if (linked) unlinkSync(sidecar);
    throw error;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function readInputs(options) {
  let commit;
  try {
    commit = git(["rev-parse", "--verify", "--end-of-options", options.source + "^{commit}"]).toString("ascii").trim();
  } catch {
    throw new Error("source does not resolve to a commit");
  }
  if (!gitId.test(commit)) throw new Error("source did not resolve to a full commit");
  try {
    const bytes = readFileSync(options.manifest);
    return { commit, manifest: readManifest(bytes), manifestHash: sha256(bytes) };
  } catch (error) {
    throw new Error(error.constructor === Error ? error.message : "manifest could not be read as valid JSON");
  }
}

function main(args) {
  const options = parseArgs(args);
  const { commit, manifest, manifestHash } = readInputs(options);
  const issues = [];
  const issue = (rule, path, line, detail = "", column = 1) => issues.push({ rule, path, line, detail, column });
  const { files, scanner, templatePins } = collect(commit, manifest, issue);
  const show = (rule, path, line, column, detail = "") =>
    console.error(`${scanner.safePath(path)}:${line}:${column} [${rule}]${detail ? " " + detail : ""}`);
  if (issues.length) {
    const published = new Set();
    for (const { rule, path, line, column, detail } of issues.sort((a, b) =>
      compare(a.path, b.path) || a.line - b.line || compare(a.rule, b.rule) || compare(a.detail, b.detail))) {
      const key = JSON.stringify([rule, path, line, detail]);
      if (!published.has(key)) show(rule, path, line, column, detail);
      published.add(key);
    }
    return 2;
  }

  const dest = destination(options.dest);
  if (options.check)
    return differences(dest, files, (rule, path) => show(rule, path, 1, 1)) ? 1 : 0;
  const inventory = Buffer.from(JSON.stringify({
    version: 1, source: commit, manifestSha256: manifestHash,
    templates: Object.fromEntries(sorted(Object.keys(templatePins)).map((path) => [path, templatePins[path]])),
    files: [...files].map(([path, { mode, bytes }]) => ({ path, mode, sha256: sha256(bytes) })),
  }, null, 2) + "\n");
  publish(dest, files, inventory);
  console.log(`Exported ${files.size} files from ${commit}`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  // Node and Git can include working paths or untrusted source bytes in their errors.
  const reason = error.constructor === Error && !error.code ? error.message : "could not read or publish export inputs";
  console.error(`export:1:1 [invalid-input] ${reason}`);
  process.exitCode = 2;
}
