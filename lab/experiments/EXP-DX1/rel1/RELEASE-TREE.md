# The private 0.1 source release

Export the reviewed Datomic candidate into a new, private repository with a fresh Git history. The first reader should be able to clone it, run `pnpm playground start`, save a synthetic subject in the console and find the same receipt through the local API. The release unit is the whole checkout.

**Design basis.** Source inspected at `756bea034016b350e4969dc650a50d9ebb12ee3d`. The manifest describes the **required candidate tree**. Missing paths, unreviewed privacy findings and broken references at this base are release blockers. No runtime or release verdict is issued here. The correctness reason for this work is that a user must be able to reproduce the behavior and limits of the named source. [Release check](https://github.com/OnboardedInc/Triplex-db-experiments/blob/092706d47/lab/experiments/EXP-DX1/v01/RELEASE-0.1.md) · [Scope](../../../SCOPE.md) · [North star](../../../NORTH-STAR.md)

## Workspace selection

The runtime edges are playground → core, datomic, http; demo-mcp → core, datomic; datomic and http → core. Console is a standalone Vite workspace with local HTTP calls. Datomic declares testkit as a development dependency. Inspect both imports and file reads when updating this graph.

| packages/ member | Decision | Reason |
|---|---|---|
| core | In | Effect services, facts, entity/config/query APIs and runtime types used by both local servers. |
| datomic | In | SDK and Clojure gateway, including codec vectors, gateway sources, tests and resource files used to build the image. |
| http | In | Playground service imports ConfigApi. Dropping this requires replacing that use and proving identical behavior. |
| testkit | In, development | Datomic declares it and the route-equivalence suite consumes its scenario generator. Moving that lab suite and its dev dependency to a lab-only workspace would remove the edge. |
| dashboard | Assets only | Playground http.ts reads index.html, ui.css and ui.ts by path. Move the three files beside the playground and change the read path. Its workspace would pull SQLite and Postgres into the build. |
| cli | Out | Its administration commands and SQL adapters are independent of the playground CLI. |
| cloudflare | Out | Storage adapter. Hosting the static docs needs no backend package. |
| duckdb | Out | Separate engine. |
| foundationdb | Out | Separate engine. |
| host | Out | Tenant host contract unused by these entry points. |
| postgres | Out | The Datomic distribution talks to PostgreSQL. No release workspace imports this Triplex adapter. |
| qlever | Out | Separate engine. |
| qualification | Out | Lab comparison harness. |
| reporting | Out | An optional consumer of datomic. No reverse edge from the SDK. |
| sql | Out | Shared library for excluded adapters. |
| sqlite | Out | Separate engine, used by the excluded CLI and dashboard server. |
| w0 | Out | Lab workload and fingerprints. The playground has its own fixture generator. |
| xtdb | Out | Separate engine. |

Keep package names and public subpaths, including the unsuffixed core name `@triplex-build/triplex`. Renaming breaks consumers, source aliases and build filters with no benefit to a clone-based release. Set distribution manifests private and remove publish commands and publish configuration. The repository version/tag is independent of inherited package versions. Suggested repository description: “A TypeScript fact store on Datomic with pinned reads, a change feed, and a local console.” The lab tags the reviewed integrated candidate `v0.1.0-rc1`. Tag the verified private release `v0.1.0` after the scorecard, playground, docs and release page are complete.

## The exported root

| Entry | Purpose |
|---|---|
| README.md | Generated introduction and first launch. |
| SOURCE | Generated full source commit plus newline. |
| NOTICE.md | Tracked attribution copied byte-for-byte from the source commit, including the origin of the dashboard assets. |
| licenses/TRIPLEX-MIT.txt | Tracked MIT text copied byte-for-byte. Keep the original `LICENSE` in `packages/core`, `packages/http` and `packages/testkit`. |
| CHANGELOG.md | Generated from reviewed release notes at the source commit, with limits and links to the private site. |
| .github/ | Private CI and clean-clone workflows. |
| .gitignore | Ignore local build products, credentials, connection state and volumes. |
| packages/ | Four selected workspaces, including the gateway. |
| examples/ | Playground, console and console MCP server. |
| demo/ | Reviewed synthetic console questions imported by the UI. |
| docs/ | Release pages, checked examples, VitePress configuration and mark. |
| e2e/ | Playground browser workflow. |
| scripts/ | Checked-Markdown and machine-readable documentation checks. |
| package.json | Private root commands and build dependencies. |
| pnpm-workspace.yaml | Seven explicit workspace locations, needed catalog entries, overrides and build permissions. |
| pnpm-lock.yaml | Frozen resolution for those importers using the pinned pnpm version. |
| turbo.json | Workspace tasks with dependency ordering and inputs that cover tests, assets and configuration. |
| tsconfig.base.json | Shared strict TypeScript options. |
| tsconfig.node.json | Node settings extending the base. |
| vitest.workspace-aliases.ts | Resolves the retained packages' public exports to source in tests and docs. |
| playwright.playground.config.ts | Self-contained browser configuration targeting the running local playground. |

**README first screen (candidate copy).** Triplex stores facts about a subject and lets you read what was known at a particular commit. This internal release runs one Datomic database backed by PostgreSQL. With Git, Node 22.18 or newer, pnpm 10.11.0 and Docker running, clone the private repository, enter its root and run **`pnpm playground start`**. First launch downloads dependencies and the verified vendor distribution, builds the gateway and loads invented data. Leave it running. Open the console URL it prints or use the printed API and MCP settings. From another terminal in the checkout, run `pnpm playground stop` to remove the local instance. Link “Start here” to the approved private site, with `docs/getting-started.md` as the offline fallback. Link “Known limits” to `docs/current-state.md`. State the shipped removal behavior, available data tiers and dated measurement coverage there and summarize material gaps here. At the inspected head the erase action returns ErasureUnavailable and the integrated one-command console remains outstanding. Update this copy only from the candidate's clean-clone result.

## What the manifest selects

[allowlist.json](allowlist.json) is deny-by-default. All patterns are root-relative POSIX paths. A terminal /** selects tracked regular files recursively, including dotfiles. Literal includes and directory patterns must each match. Exclusions take priority. Generated paths must be disjoint from the post-exclusion copy set. The manifest names future inputs explicitly so exporting this base cannot appear successful.

| Source root | Treatment and reason |
|---|---|
| .github | Generate CI and the clean-clone job from reviewed templates. Drop release.yml, publishing, stress, unrelated services and the Alchemy deploy job. |
| packages | Apply the table and literal test paths. All source modules and gateway resources for the retained API stay together. |
| examples | Keep console, demo-mcp and playground. Drop compliance-host, config-explorer, demo, http-api and tenant-host-cloudflare; each is a distinct example application. |
| demo | Keep console/questions.json after synthetic-data review. The UI optionally globs examples.json and measured.json; use its empty state until reviewed examples from the private fixture exist. Omit remote connect/prove scripts, toy builder, server, measurements and recorded transcripts. |
| docs | Select the pages in the outline and the release snippets only. Use VitePress's stock theme and mark. Remove custom Vue registrations, broken snippet imports and old backend guides together. |
| scripts | Keep the two named docs checks with candidate fixes. Drop registry packaging, scale and qualification tools. |
| e2e | Retain playground-datomic.spec.ts. Decouple its config from playwright.config.ts and the removed dashboard/docs servers. |
| lab | Keep contracts, drivers, scorecards, raw runs, locks and review history in the lab. Move only the portable launcher inputs described below into product source before export. |
| test | Cross-engine integration and stress workspaces stay in the lab. Retained package and application tests have their own entries. |
| .changeset | Registry-oriented release process. |
| .conductor | Development environment settings. |
| assets | Upstream branding assets unused by the proposed stock site. |
| experiments | Alternative implementations and measurements. |
| handoffs | Historical coordination. |
| provenance | Lab source and run history. |
| qualification | Independent comparison workloads and oracles. |
| references | Research material. |
| tools | Lab bootstrap and release exporter run on the source side. |
| vendor | External distributions stay outside Git. Verify the pinned Datomic download during launch. |
| wiki | Research decisions and historical claims. |

Drop root reports, agent prompts, upstream contributor/community documents, old compose and deployment files, unrelated Playwright config and start scripts. Replace inherited developer instructions with release-facing guidance in the README and docs. Preserve `NOTICE.md`, `licenses/TRIPLEX-MIT.txt` and the three derived package licenses from the source commit. Pin the reviewed bytes in the manifest and refuse missing or changed notices. The release has no root `LICENSE`. The Datomic SDK, playground, console and console MCP server use `"license": "UNLICENSED"`. The downloaded Datomic distribution retains its vendor terms.

## Changes required on the source branch

1. Make the laptop launcher portable. Move the Dockerfile, entrypoint, transactor.properties, distribution SHA256SUMS and runtime.mjs from lab/config/datomic plus the launcher functions used from jvm1/launch.mjs into examples/playground/runtime. Set stack.ts to read that product directory, gateway source and codec-spec.json. Keep the reviewed profile and distribution digest. Preserve the lab reservation as a lab-side entry point. Remove the release CLI's static import of lab-grant.ts. Move the three dashboard assets to examples/playground/ui. Wire console and both advertised MCP transports to this instance, with scoped temporary connection state and teardown.
2. Audit the console and demo-mcp entry points, package scripts and their tests. Remove directions to remote tunnels and external connection files. Replace gate-query's lab data dependency with a portable synthetic fixture before adding this check to the private suite. Toy loaders and evidence writers stay lab-side. Compare both tool catalogues at runtime. They currently expose different operations.
3. Split mixed test files by responsibility on the integrated source. For example client.test.ts uses lab replica initialization, feed.test.ts reads a recorded lab page, history-grouping.test.ts imports the workload runner, and core's frontier-closure reads qualification/workloads. Move portable assertions into private-suite files and add their explicit paths to the manifest. Keep independent oracles and engine-dependent comparisons running in the lab, including route-equivalence and its Python replay. Audit every omitted test and every environment skip against the lab test inventory before freezing the manifest. A missing test input must fail its suite.
4. Repair docs and tooling before export. Include only release snippet source, expected outputs and a release tsconfig. Point docs:outputs at their real runner. The Markdown checker creates virtual consumers under test/integration, which is absent here. Place them under examples/playground so normal workspace resolution checks the built exports. Replace the VitePress sidebar, upstream edit/social links, registry-install text, canonical origin and corresponding check-llms assertions. Set the approved private origin at build time. Repair the root formatter on the source branch without truncating the deep fixture. Resolve the six known core type errors against the candidate.
5. Keep root scripts that actually run in the private tree. Remove lab receipt/checkjs, Alchemy, registry, old adapter and dashboard tasks. Preserve type checking for shipped JS through a portable check where the old check covered it. Remove stale package scripts referencing omitted bench/proof files. Compute the release workspace and pruned lock from source pins. Refuse dependency drift. Verify a frozen installation in an empty clone. Candidate source owns changes to application behavior, workspace metadata and documentation. The exporter must never rewrite code to make a check pass.

## Where proof runs

| Check in private CI | Works unchanged at inspected base? | Required observation on private candidate |
|---|---|---|
| Frozen install | Full lab clone exited 0; exported lock does not yet exist. | All seven importers resolve from the exported lock; no sibling checkout or global workspace. |
| Build | No. Turbo printed “22 successful, 22 total” but pnpm build exited 1 at VitePress with “RolldownError: Unexpected EOF in comment.” Two Vue imports also failed. | Clean package, console and site builds exit 0. Serve generated pages and check local links, snippets and llms files. |
| Format | Full check exited 2 at oxfmt on the deeply nested W0 fixture. W0 is outside the private tree. | oxfmt --check . exits 0 over the private clone. |
| Lint | Root oxlint command is portable. The recorded check stopped earlier. | oxlint . exits 0. |
| Types | No. Root references lab and Alchemy. Core errors and the removed paths require review. | Portable JS check, turbo run typecheck, checked Markdown and release snippets all exit 0. |
| Units | Partial. Turbo can schedule package tests, but excludes fixture.test.ts by script name and cannot supply lab imports. | Run retained Vitest suites plus both playground Node test files explicitly. Report file/test counts and skipped live cases. Run gateway and local-service checks on the candidate stack with expected response content. |
| Playground clean clone | Manual Linux workflow preinstalls. Mac exercise exited 1 before starting on the reserved endpoint. Neither observation proves cold startup of this tree. | Fresh runner with pinned tools and Docker, no install step or restored products. Start, read a known fixture at two cuts, save/retry and compare receipts, open console, call both advertised MCP transports, stop and compare owned resources before/after. Require normal exit and exact source SHA; run on PR and tag candidate. |

In the lab, keep independent oracle comparisons, all Datomic live suites in required modes, merge gates and both database-age scorecards bound to the integrated source. Private CI exercises the shipped files. Keep the mapping from lab SHA to private tree and CI run with the release record. A cached build, skipped live file or an earlier server measurement cannot qualify a new head.

## Contract for tools/release/export.mjs

Accept a resolvable source commit, a versioned manifest and a destination distinct from any checkout or ancestor of one. Resolve the full commit first. Read tracked tree entries and blobs through Git, ignoring the working tree. Require the manifest and reviewed generation templates to be version-bound and record their digests in the lab build record. Reject path traversal, case-fold collisions, symlinks, gitlinks, special files, missing inputs and overlapping outputs. Sort by relative path. Preserve executable bits; generated files use fixed modes and UTF-8/LF. SOURCE contains the resolved SHA. No timestamp, local path, username, network lookup or Git history enters the output.

**Before any write**, construct or stream the entire proposed output read-only, including generated bytes, filenames and decoded fixture members. Validate the gzip fixture against its expected digest, schema and reviewed synthetic inventory. Refuse unknown binary formats or opaque archives. Scan for home and socket paths, network addresses, host identifiers, email addresses, real customer/account names, credentials and evidence locations, including escaped forms. Use a private deny dictionary supplied to the checker out of band plus structural rules. Report path, rule and offset without echoing the matched value. Expected protocol literals (loopback), pinned public dependency origins, synthetic fixture IDs and legally required attribution need narrow, reviewed field/path/value exceptions. A category-wide exemption would allow private identifiers to travel with examples or lockfiles. If no exception is authorized, block until the input is resolved. Never redact product bytes during export.

Validate dependency and file closure, including package scripts, TS extends, runtime asset reads, gateway COPY/resources, examples, includes and local links. Emit a deterministic `<dest>.inventory.json` beside the destination with the commit, manifest and template digests and each relative path, Git mode and SHA-256. `--check` compares the complete destination tree and writes nothing (0 identical, 1 differences, 2 invalid input or policy refusal). Normal export accepts an empty destination or a new directory with an existing parent. It stages the validated output in a sibling directory before publishing. Keep a populated private Git checkout separate from export output. Same source and manifest produce identical bytes and modes with an empty second diff.

## Release sequence and remaining decisions

Fix the source build and format failures first. Extract the launcher and portable tests, integrate the console, then run clean-clone tests. Write the docs alongside those changes; freeze settings and scorecard text after the profile and two-age measurements. Freeze manifests and lockfile, scan the complete candidate, compare two independent exports, and run private CI on a fresh clone. Confirm private repository visibility and restricted docs access before tagging. A missing large optional dataset is a documented limit. A missing small fixture, broken startup, missing license or unprotected docs host blocks the handoff. The owner selects the docs hostname and approves the sign-in policy; the release reviewer owns the cut decision.

## DX-REL1 review record

The three review inputs are this document, DOCS-OUTLINE.md and allowlist.json in this directory. The design inventory check exited 0 and printed “18 package decisions; 18 page routes; existing page inventory covered; manifest unique and disjoint; private literal checks clear”. The staged whitespace check exited 0. These checks cover the authored files only. The proposed gates above are specifications for the builder. No code in this change creates a PASS, verdict or receipt, and no acceptance pin changed. No export, installation, source build, container, deployment or access check ran for this design. The integrated launcher, docs/login configuration, approved profile and fresh scorecard remain dependencies of the release.
