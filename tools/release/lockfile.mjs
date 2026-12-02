import { posix } from "node:path";

const dependencyGroups = ["dependencies", "devDependencies", "optionalDependencies"];

export function dependencies(pkg, groups = dependencyGroups) {
  return groups.flatMap((group) =>
    Object.entries(pkg[group] ?? {}).map(([name, specifier]) => [group, name, specifier]));
}

// [DX-EXP1] Why: preserve pnpm 9's pinned values and snapshot keys verbatim.
// Rejected: lockfile-only install (it can resolve new dependencies and requires writes before validation).
function scalar(value) {
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith('"')) return JSON.parse(value);
  return value;
}

function block(lines, depth = 0) {
  const entries = new Map();
  let item;
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const indent = line.match(/^ */)[0].length;
    if (indent > depth && item) {
      item.lines.push(line);
      continue;
    }
    const match = indent === depth &&
      line.slice(depth).match(/^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^'":][^:]*?):(?: +(.+))?$/);
    if (!match) throw new Error("unsupported YAML mapping");
    const key = scalar(match[1]);
    if (entries.has(key)) throw new Error("duplicate YAML mapping key");
    item = { header: line, value: scalar(match[2] ?? ""), lines: [] };
    entries.set(key, item);
  }
  return entries;
}

const children = (item, depth) => block(item?.lines ?? [], depth);
const render = (item) => [item.header, ...item.lines].join("\n");
const section = (header, lines) => lines.length ? `${header}\n${lines.join("\n")}` : `${header} {}`;
const quote = (value) => JSON.stringify(value);

export function workspacePackages(content) {
  // The release format deliberately uses explicit paths. No YAML tags, aliases or workspace globs.
  const rows = content.split(/\r?\n/);
  const start = rows.findIndex((row) => /^packages:\s*(?:#.*)?$/.test(row));
  if (start < 0 || rows.filter((row) => /^packages\s*:/.test(row)).length !== 1)
    throw new Error("expected one block sequence named packages");
  const result = [];
  for (const row of rows.slice(start + 1)) {
    if (!row.trim() || row.trimStart().startsWith("#")) continue;
    if (/^[^\s-]/.test(row)) break;
    const match = row.match(/^ +-\s+((?:"[^"]+"|'[^']+'|[^\s#]+))(?:\s+#.*)?\s*$/);
    if (!match) throw new Error("unsupported workspace path");
    const path = scalar(match[1]);
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path) || path.split("/").some((part) => part === "." || part === "..") ||
        result.includes(path)) throw new Error("invalid or duplicate workspace path");
    result.push(path);
  }
  if (!result.length) throw new Error("expected at least one workspace");
  return result;
}

export function makeWorkspace(workspaces, root, packages, sourceWorkspace) {
  const used = new Set();
  for (const pkg of [root, ...workspaces.map((path) => packages.get(path))]) {
    for (const [, name, specifier] of dependencies(pkg, [...dependencyGroups, "peerDependencies"])) {
      if (specifier === "catalog:") used.add(name);
      else if (typeof specifier === "string" && specifier.startsWith("catalog:"))
        throw new Error("named catalogs require a reviewed generator update");
    }
  }

  const source = block(sourceWorkspace.split(/\r?\n/));
  const catalog = children(source.get("catalog"), 2);
  for (const name of used) if (!catalog.has(name)) throw new Error("missing catalog pin");
  const pins = [...catalog].filter(([name]) => used.has(name)).map(([, item]) => render(item));
  const sections = ["packages:\n" + workspaces.map((path) => `  - ${quote(path)}`).join("\n")];
  // Retain the reviewed resolution policies as a unit so pins and peer rules stay aligned.
  for (const name of ["onlyBuiltDependencies", "overrides", "peerDependencyRules"]) {
    if (source.has(name)) sections.push(render(source.get(name)));
  }
  if (pins.length) sections.push(section("catalog:", pins));
  return { content: sections.join("\n\n") + "\n", catalog, used };
}

export function makeLockfile(workspaces, root, packages, sourceLock, workspace) {
  const source = block(sourceLock.split(/\r?\n/));
  if (source.get("lockfileVersion")?.value !== "9.0" ||
      [...source.keys()].some((key) =>
        !["lockfileVersion", "settings", "catalogs", "overrides", "importers", "packages", "snapshots"].includes(key)))
    throw new Error("unsupported pnpm lockfile version or top-level field");

  const importers = children(source.get("importers"), 2);
  const snapshots = children(source.get("snapshots"), 2);
  const artifacts = children(source.get("packages"), 2);
  const catalog = children(children(source.get("catalogs"), 2).get("default"), 4);
  const pinnedCatalog = [];
  const pending = [];
  const selectedSnapshots = new Set();
  const selectedArtifacts = new Set();
  const selectedImporters = [];
  const workspaceSet = new Set(workspaces);
  const autoInstallPeers = children(source.get("settings"), 2).get("autoInstallPeers")?.value === "true";

  function selectResolution(name, version, importer) {
    if (!version) throw new Error("missing dependency version");
    if (version.startsWith("link:")) {
      if (!importer || !workspaceSet.has(posix.normalize(posix.join(importer, version.slice(5)))))
        throw new Error("local lockfile target is outside the exported workspaces");
      return;
    }
    const key = snapshots.has(`${name}@${version}`) ? `${name}@${version}` : version;
    if (snapshots.has(key)) pending.push(key);
    else throw new Error("missing dependency snapshot");
  }

  for (const [path, pkg] of [[".", root], ...workspaces.map((path) => [path, packages.get(path)])]) {
    if (!importers.has(path)) throw new Error("missing source importer");
    const importer = children(importers.get(path), 4);
    const sections = [];
    // [DX-REL3] Why: pnpm freezes standalone peers in dependencies when auto-install is enabled.
    // Rejected: copying the source dependencies group wholesale (retains dependencies omitted by the release manifest).
    const explicitNames = new Set(dependencies(pkg).map(([, name]) => name));
    const peers = autoInstallPeers
      ? Object.entries(pkg.peerDependencies ?? {}).filter(([name]) => !explicitNames.has(name))
      : [];
    for (const group of dependencyGroups) {
      const requested = Object.entries(pkg[group] ?? {});
      if (group === "dependencies") requested.push(...peers);
      const pinned = children(importer.get(group), 6);
      const rows = [];
      for (const [name, specifier] of requested) {
        const resolution = children(pinned.get(name), 8);
        if (resolution.get("specifier")?.value !== specifier)
          throw new Error("package dependency differs from the source pin");
        const version = resolution.get("version")?.value;
        if (specifier.startsWith("workspace:") && !version?.startsWith("link:"))
          throw new Error("workspace dependency is not linked in the source lockfile");
        if (version?.startsWith("link:")) {
          const requestedPath = specifier.replace(/^workspace:/, "");
          const expectedPath = requestedPath.startsWith(".")
            ? posix.normalize(posix.join(path, requestedPath))
            : workspaces.find((candidate) => packages.get(candidate).name ===
              (requestedPath.match(/^((?:@[^/]+\/)?[^@]+)@/)?.[1] || name));
          if (posix.normalize(posix.join(path, version.slice(5))) !== expectedPath)
            throw new Error("workspace link differs from the declared target");
        }
        selectResolution(name, version, path);
        rows.push(render(pinned.get(name)));
      }
      if (rows.length) sections.push(section(`    ${group}:`, rows));
    }
    selectedImporters.push(section(importers.get(path).header.replace(/ \{\}$/, ""), sections));
  }

  for (const name of workspace.used) {
    const pin = catalog.get(name);
    if (!pin || children(pin, 6).get("specifier")?.value !== workspace.catalog.get(name).value)
      throw new Error("catalog differs from the source lockfile pin");
  }
  for (const [name, pin] of catalog) if (workspace.used.has(name)) pinnedCatalog.push(render(pin));

  while (pending.length) {
    const key = pending.pop();
    if (selectedSnapshots.has(key)) continue;
    selectedSnapshots.add(key);
    const artifact = key.split("(")[0];
    if (!artifacts.has(artifact)) throw new Error("snapshot has no source package pin");
    selectedArtifacts.add(artifact);
    const snapshot = children(snapshots.get(key), 4);
    for (const group of ["dependencies", "optionalDependencies"]) {
      for (const [name, dep] of children(snapshot.get(group), 6))
        selectResolution(name, dep.value);
    }
  }

  const sections = [render(source.get("lockfileVersion"))];
  if (source.has("settings")) sections.push(render(source.get("settings")));
  if (pinnedCatalog.length) sections.push(section("catalogs:", [section("  default:", pinnedCatalog)]));
  if (source.has("overrides")) sections.push(render(source.get("overrides")));
  sections.push(section("importers:", selectedImporters));
  sections.push(section("packages:", [...artifacts].filter(([key]) => selectedArtifacts.has(key)).map(([, item]) => render(item))));
  sections.push(section("snapshots:", [...snapshots].filter(([key]) => selectedSnapshots.has(key)).map(([, item]) => render(item))));
  return sections.join("\n\n") + "\n";
}
