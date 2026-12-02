# DX-EXP1 release exporter

The exporter and tests are on `exp/DX-EXP1-release-export`. This work gives the release reviewer a reproducible file tree and a refusal report tied to the integrated source.

## What it does

1. Resolves `--source` to a full commit and reads Git tree entries and blob bytes from it.
2. Applies the versioned default-deny manifest and exclusions, preserving executable bits.
3. Generates `SOURCE` and the release root files, using SHA-256 pins for adjacent templates.
4. Produces an explicit workspace and pruned pnpm lockfile from the source pins, refusing dependency drift.
5. Copies the five required attribution files verbatim from the commit after checking their reviewed hashes.
6. Scans output paths and byte content, including generated files and the pinned gzip fixture's decoded JSON.
7. Checks workspace links, script inputs, TS configuration, imports, static asset paths, Docker context inputs and docs references.
8. Refuses non-regular paths, case collisions and destinations that overlap a checkout.
9. Stages a fully validated tree, then writes a sorted sibling inventory with Git modes and SHA-256 hashes.
10. Compares a destination in read-only `--check` mode, returning 0 for equality, 1 for differences and 2 for invalid input.

## Gates

- `node --test tools/release/export.test.mjs` exited 0. TAP printed `# tests 30`, `# pass 30`, `# fail 0` and `# skipped 0`. Evidence is `DX-EXP1/tests.tap` and `DX-EXP1/tests.status`.
- The integration export at `ed0933c611b456f3f5bd24065433f08b763f3710` exited 2. Its temporary destination stayed empty and had no sibling inventory or staging directory. Evidence is `DX-EXP1/dry-run.log` and `DX-EXP1/dry-run.status`. [Builder list and counts](lab/experiments/EXP-DX1/rel1/EXPORT-DRY-RUN.md)

The 108 diagnostic lines were 22 missing inputs, 2 missing notices, 4 licence metadata issues, 3 registry-publication metadata issues, 26 docs links, 19 docs includes, 6 package script inputs, 3 missing imports, 3 runtime paths, 15 email matches, 2 home paths, 2 IPv4 literals and 1 credential pattern. The main items are attribution and package metadata, portable playground assets and launcher, docs and scripts closure, and reviewed literal replacements or narrowly scoped exceptions.

## Pass and receipt audit

| Output or verdict | Content checked | Freshness and binding |
| --- | --- | --- |
| Normal export exit 0 and `Exported …` line | Git blobs, notice/template/fixture pins, privacy rules, path validity and file closure must be accepted. Staged files are written with their claimed permissions before publication. | The resolved commit, manifest hash, template hashes and byte hashes come from this invocation. The sidecar is computed from the published bytes and the staging directory is owned by the destination publication. |
| Sibling inventory | Each entry hashes the byte buffer used to write that exact relative path and records its Git mode. | It records the full Git commit, the manifest SHA-256 and the template digests. An existing inventory is reused only if its entire contents are equal and the destination is empty. |
| `--check` exit 0 | Traversal checks the expected file types, permissions and full content and rejects missing or unexpected entries. | It rereads the actual destination and rebuilds the expected tree from the source commit, manifest and templates on each call. The inventory sidecar is outside the comparison. |
| Node TAP exit 0 | The tests assert exact bytes, modes, check results, redacted diagnostics, lock projection and deterministic inventory. | Each scenario initializes a fresh test repository and uses the named source fixture commit. The current run has no engine slot. |
| Integration dry-run exit 2 | The diagnostic contains the offending rule and source location. The destination and sibling paths were checked after the run. | The command used the full integration SHA resolved after a fetch. The evidence bundle is this run's stdout, stderr and exit status. |

No acceptance file was changed and no acceptance pin moved.

## Scope and open questions

Static closure checks cover explicit and recognizable static paths. Dynamic paths, external package contents, private names absent from the supplied dictionary, and product behavior still need the clean candidate checks. The optional dictionary is a JSON string array selected by `TRIPLEX_EXPORT_PRIVATE_VALUES`, with an additional tracked convention at `lab/config/private-values.json`. The integrated Git logs exposed one permitted generic commit email after the owner's explicit exclusions. A second generic address requires an explicit reviewed manifest entry.

The script and its tests do not build application changes, run the exported frozen install or CI, create the private repository, deploy docs, or touch the application stack or shared Datomic files. The reviewed Git templates must still be validated on the fully integrated candidate. The remote branch check is recorded after publishing in `DX-EXP1/branch-head.txt`.
