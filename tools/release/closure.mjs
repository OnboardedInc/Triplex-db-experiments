import { posix } from "node:path";
import { dependencies, workspacePackages } from "./lockfile.mjs";

const jsonTokens = /"(?:[^"\\]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*|,(?=\s*[}\]])/g;
const extension = /\.(?:[cm]?[jt]sx?|vue|css|jsonc?|ya?ml|md|html|edn|clj|sh|sql|xml|jfc|properties|svg|png|gz|txt)(?:$|[?#])/i;
const moduleExtensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".vue"];
const publicDependencyGroups = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const outputOptions = new Set(["--outDir", "--output", "--outputFile", "--report-dir"]);
const inputOptions = new Set(["--config", "-c", "--project", "-p", "--tsconfig", "--rootDir", "--require", "-r", "--import", "--loader", "--test-dir", "--prefix"]);
const toolsWithPaths = /^(?:node|tsx|tsc|vitest|vite|vitepress|playwright|bash|sh|python3?|clojure|cp|cat|cd|source|oxfmt|oxlint)$/;

export const localPath = (base, target) => posix.normalize(posix.join(base, target)).replace(/\/$/, "");
const inRoot = (path) => path !== ".." && !path.startsWith("../") && !posix.isAbsolute(path);
const lineAt = (text, offset) => text.slice(0, offset).split("\n").length;
const glob = (pattern) => new RegExp("^" + pattern.split(/(\*\*\/|\*\*|\*|\?)/).map((part) => {
  if (part === "**/") return "(?:.*/)?";
  if (part === "**") return ".*";
  if (part === "*") return "[^/]*";
  if (part === "?") return "[^/]";
  return part.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");
}).join("") + "$");

function jsonc(content) {
  const clean = content.replace(jsonTokens, (token) => token.startsWith("/") ? " " : token);
  return JSON.parse(clean.replace(jsonTokens, (token) => token === "," ? "" : token));
}

export function packageFiles(texts, issue) {
  const packages = new Map();
  for (const [path, text] of texts) {
    if (path === "package.json" || /^(?:packages|examples)\/[^/]+\/package\.json$/.test(path) ||
        path.endsWith("/package.json")) {
      try {
        const value = JSON.parse(text);
        if (!value || typeof value !== "object" || Array.isArray(value) ||
            typeof value.name !== "string" || !value.name) throw new Error();
        for (const group of [...publicDependencyGroups, "scripts"]) {
          if (value[group] !== undefined && (!value[group] || typeof value[group] !== "object" ||
              Array.isArray(value[group]) || Object.values(value[group]).some((part) => typeof part !== "string")))
            throw new Error();
        }
        packages.set(posix.dirname(path), value);
      } catch {
        issue("package-json", path, 1);
      }
    }
  }
  return packages;
}

function checkScript(command, base, check, workspaces) {
  // Keep shell metacharacters as separators and keep quoted path arguments together.
  const tokens = [...command.matchAll(/"([^"\n]*)"|'([^'\n]*)'|(&&|\|\||[;|&<>])|([^\s"';&|<>]+)/g)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? match[4]);
  let cwd = base;
  let first = "";
  let flag = "";
  let argument = 0;
  for (const token of tokens) {
    if (/^(?:&&|\|\||[;|&<>])$/.test(token)) {
      first = flag = "";
      argument = 0;
      continue;
    }
    if (!first && /^[\w]+=[^=]/.test(token)) continue;
    if (!first) {
      first = token;
      if (/^[./]/.test(token)) check(cwd, token);
      continue;
    }
    const [option, ...rest] = token.split("=");
    if (option.startsWith("-") && !flag) {
      if (inputOptions.has(option) || outputOptions.has(option) ||
          ["--filter", "--dir", "-C", "--test-name-pattern", "--test-reporter", "--port", "--host"].includes(option)) {
        flag = option;
        if (!rest.length) continue;
      } else continue;
    }
    const value = rest.length && flag === option ? rest.join("=") : token;
    if (["--dir", "-C"].includes(flag) && first === "pnpm") {
      check(cwd, value);
      cwd = localPath(cwd, value);
    } else if (flag === "--filter") {
      const selector = value.replace(/^\.\.\./, "").replace(/\.\.\.$/, "");
      if (selector.startsWith(".")) check(cwd, selector);
      else if (!workspaces.has(selector)) check(".", selector);
    } else if (!outputOptions.has(flag) && !["--test-name-pattern", "--test-reporter", "--port", "--host"].includes(flag) &&
        !["rm", "mkdir", "echo", "printf"].includes(first) &&
        (inputOptions.has(flag) && !["--require", "-r", "--import", "--loader"].includes(flag) ||
        /^[./]/.test(value) || extension.test(value) ||
        /^[a-zA-Z0-9_][\w-]*\//.test(value) ||
        !flag && argument === 0 && /^(?:node|tsx|bash|sh|python3?|source)$/.test(first) ||
        (first === "cd" || first === "vitepress" && !["build", "dev", "preview"].includes(value)) ||
        (toolsWithPaths.test(first) && /[*?]/.test(value)))) {
      check(cwd, value);
      if (first === "cd") cwd = localPath(cwd, value);
    }
    if (!flag) argument++;
    flag = "";
  }
}

function dockerSources(text) {
  return [...text.matchAll(/^\s*(?:COPY|ADD)[ \t]+((?:[^\n]*?\\\r?\n)*[^\n]*)/gmi)].flatMap((match) => {
    const args = match[1].replace(/\\\r?\n/g, " ").trim();
    const options = args.match(/^(?:--\S+\s+)*/)[0];
    if (/(?:^|\s)--from=/.test(options)) return [];
    const remaining = args.slice(options.length);
    const tokens = remaining.startsWith("[") ? JSON.parse(remaining) : remaining.split(/\s+/);
    if (!Array.isArray(tokens) || tokens.length < 2 ||
        tokens.some((value) => typeof value !== "string")) throw new Error();
    return tokens.slice(0, -1).map((path) => [path, lineAt(text, match.index)]);
  });
}

export function checkClosure(files, texts, packages, contexts, issue, safePath) {
  const paths = [...files.keys()];
  const nodes = new Set(["."]);
  for (const path of paths) {
    for (let node = path; !nodes.has(node); node = posix.dirname(node)) nodes.add(node);
  }
  function exists(path, kind) {
    if (!inRoot(path)) return false;
    if (nodes.has(path)) return true;
    if (/[*?]/.test(path)) return paths.some((entry) => glob(path).test(entry));
    return kind === "module" && (
      moduleExtensions.some((ext) => files.has(path + ext) || files.has(posix.join(path, "index" + ext))) ||
      /\.[cm]?js$/.test(path) && moduleExtensions.some((ext) => files.has(path.replace(/\.[cm]?js$/, ext)))
    );
  }
  function requirePath(owner, base, target, rule, line = 1, kind) {
    const cleaned = kind === "module" ? target.replace(/[?#].*$/, "") : target;
    if (!cleaned) return;
    const path = localPath(base, cleaned);
    if (target.startsWith("/") || target.includes("\\") || !exists(path, kind))
      issue(rule, owner, line, `requires ${safePath(target) === target ? safePath(path) : safePath(target)}`);
  }

  const workspaceText = texts.get("pnpm-workspace.yaml");
  let workspaces = [];
  if (workspaceText !== undefined) {
    try {
      workspaces = workspacePackages(workspaceText);
    } catch {
      issue("workspace-format", "pnpm-workspace.yaml", 1);
    }
  } else if ([...packages.keys()].some((path) => path !== ".")) {
    issue("workspace-missing", "pnpm-workspace.yaml", 1);
  }
  const names = new Map();
  for (const path of workspaces) {
    const pkg = packages.get(path);
    if (!pkg) issue("workspace-path", "pnpm-workspace.yaml", 1, `requires ${safePath(path + "/package.json")}`);
    else if (names.has(pkg.name)) issue("workspace-name", path + "/package.json", 1);
    else names.set(pkg.name, path);
  }

  for (const [base, pkg] of packages) {
    const path = localPath(base, "package.json");
    if (base !== "." && !workspaces.includes(base)) issue("workspace-unlisted", path, 1);
    for (const [, name, spec] of dependencies(pkg, publicDependencyGroups)) {
      if (!spec.startsWith("workspace:")) continue;
      const range = spec.slice("workspace:".length);
      const target = range.startsWith(".")
        ? localPath(base, range)
        : names.get(range.match(/^((?:@[^/]+\/)?[^@]+)@/)?.[1] ?? name);
      if (!target || !workspaces.includes(target) || !packages.has(target))
        issue("workspace-dependency", path, 1, `requires ${safePath(name)}`);
    }
    for (const [name, script] of Object.entries(pkg.scripts ?? {})) {
      const content = texts.get(path);
      const scriptOffset = content.indexOf(JSON.stringify(name));
      checkScript(script, base, (cwd, target) =>
        requirePath(path, cwd, target, "script-path", lineAt(content, Math.max(0, scriptOffset))), names);
    }
  }

  for (const [path, text] of texts) {
    const base = posix.dirname(path);
    const verify = (target, rule, offset, kind) => requirePath(path, base, target, rule, lineAt(text, offset), kind);
    if (/(?:^|\/)tsconfig(?:[.-][^/]*)?\.json$/.test(path)) {
      try {
        const config = jsonc(text);
        const extendsPaths = config.extends === undefined ? [] : [config.extends].flat();
        for (const target of extendsPaths) {
          if (typeof target !== "string") throw new Error();
          const direct = localPath(base, target);
          if (target.startsWith(".") || target.startsWith("/") || !target.includes("/") ||
              files.has(direct) || files.has(direct + ".json")) {
            if (!files.has(direct) && files.has(direct + ".json")) continue;
            verify(target, "tsconfig-extends", Math.max(text.indexOf(JSON.stringify(target)), 0));
          } else {
            const dep = target.match(/^(@[^/]+\/[^/]+|[^/]+)/)?.[0];
            const members = [...packages].filter(([directory]) =>
              directory === "." || base === directory || base.startsWith(directory + "/"));
            const declared = members.some(([, pkg]) => dependencies(pkg, publicDependencyGroups).some(([, name]) => name === dep));
            if (!declared) verify(target, "tsconfig-extends", Math.max(text.indexOf(JSON.stringify(target)), 0));
            else if (names.has(dep)) requirePath(path, names.get(dep), target.slice(dep.length + 1), "tsconfig-extends");
          }
        }
        for (const { path: reference } of config.references ?? []) verify(reference, "tsconfig-reference", 0);
        for (const target of config.files ?? []) verify(target, "tsconfig-file", 0);
      } catch {
        issue("tsconfig-format", path, 1);
      }
    }
    if (/(?:^|\/)(?:Dockerfile(?:\..*)?|[^/]+\.Dockerfile)$/.test(path)) {
      try {
        for (const [source, line] of dockerSources(text)) {
          const binding = contexts[path]?.[source.replace(/\/$/, "")];
          if (binding) for (const input of binding.paths) requirePath(path, ".", input, "docker-input", line);
          else requirePath(path, base, source, "docker-input", line);
        }
      } catch {
        issue("docker-format", path, 1);
      }
    }
    if (/\.(?:md|mdx)$/.test(path)) {
      for (const match of text.matchAll(/<!--\s*@include:\s*([^\s>]+).*?-->|^<<<\s+([^\s{#]+)/gm)) {
        const target = (match[1] ?? match[2]).split("#")[0];
        if (target.startsWith("@/")) requirePath(path, "docs", target.slice(2), "docs-include", lineAt(text, match.index));
        else if (target.startsWith("/")) requirePath(path, "docs", target.slice(1), "docs-include", lineAt(text, match.index));
        else verify(target, "docs-include", match.index);
      }
      // Links inside code fences are sample data. Include directives above still have to resolve.
      const prose = text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, (fence) => fence.replace(/[^\n]/g, " "));
      for (const match of prose.matchAll(/\]\(\s*<?([^)\s>]+)>?|^\s*\[[^\]\n]+\]:\s*<?([^)\s>]+)>?/gm)) {
        const target = (match[1] ?? match[2]).replace(/[?#].*$/, "");
        if (!target || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) continue;
        const site = path.startsWith("docs/");
        const from = target.startsWith("/") && site ? "docs" : base;
        const relative = target.startsWith("/") && site ? target.slice(1) : target;
        const candidate = localPath(from, relative);
        if (site && !files.has(candidate) && (files.has(candidate.replace(/(?:\.html)?$/, ".md")) ||
            files.has(posix.join(candidate, "index.md")) ||
            target.startsWith("/") && files.has(posix.join("docs/public", relative)))) continue;
        requirePath(path, from, relative, "docs-link", lineAt(text, match.index));
      }
    }
    if (/\.(?:[cm]?[jt]sx?|vue)$/.test(path)) {
      for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)["'](\.{1,2}\/[^"'\n]+)["']/g))
        verify(match[1], "module-path", match.index, "module");
      for (const match of text.matchAll(/\b(?:new URL\(\s*|(?:readFile(?:Sync)?|createReadStream)\(\s*)["'](\.{1,2}\/[^"'\n]+)["']\s*(?=[,)])/g)) {
        if (text.slice(match.index).startsWith("new URL") &&
            !/,\s*import\.meta\.url/.test(text.slice(match.index + match[0].length, match.index + match[0].length + 24)))
          continue;
        verify(match[1], "runtime-path", match.index);
      }
      for (const match of text.matchAll(/\b(?:join|resolve)\(\s*(?:repo|repoRoot|root),\s*["']([^"'\n]+)["']/g)) {
        const target = match[1];
        if (target.startsWith(".")) continue;
        const parent = /\/\.[^/]+-$/.test(target) ? posix.dirname(target) : target;
        requirePath(path, ".", parent, "runtime-path", lineAt(text, match.index));
      }
      for (const match of text.matchAll(/\bnew URL\(\s*["'](\.{1,2}\/[^"'\n]*\/)["']\s*\+/g))
        verify(match[1], "runtime-path", match.index);
    }
    if (path.endsWith(".clj")) {
      const marker = path.indexOf("/gateway/src/");
      if (marker >= 0) {
        const root = path.slice(0, marker + "/gateway".length);
        for (const match of text.matchAll(/\b(?:io\/resource|clojure\.java\.io\/resource)\s+"([^"\n]+)"/g)) {
          if (!exists(localPath(root, match[1])) && !exists(localPath(root + "/src", match[1])))
            requirePath(path, root, match[1], "gateway-resource", lineAt(text, match.index));
        }
      }
    }
  }
}
