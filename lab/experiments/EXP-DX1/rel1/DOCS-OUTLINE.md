# Reading Triplex 0.1

Start the site with one local task. A reader selects an invented subject, reads its current facts, makes a save and reads the receipt. Give the same subject and commit position to the SDK, console and agent writers so readers can follow the example across interfaces. Use a newly seeded checkout for each walkthrough that mutates state.

## Pages and sources

Routes below correspond to Markdown files directly under docs/. “New” means a page the writers must supply at the release commit. Each row gives the three questions the page must answer.

| Section / route | Page title | Primary reader | Three reader questions | Source to verify | Existing page decision |
|---|---|---|---|---|---|
| Start · / | What you can try in 0.1 | All four audiences | What is stored? How do I run it? Where do I go for my role? | Root README, exported SOURCE, verified launcher output | Rewrite index.md |
| Getting started · /getting-started | Clone, start and stop the playground | SDK and console users | What tools and first downloads do I need? Which command prints the console, API and MCP settings? What state does stop remove? | examples/playground/cli.ts, stack.ts, fixture.ts, clean-clone job | Rewrite getting-started.md and absorb the local parts of playground.md |
| Getting started · /troubleshooting | Diagnose a local startup failure | All | How do I tell downloading from seeding? Where do port, disk and Docker errors appear? How do I stop a partial start and retry? | cli.ts, instance.ts, stack.ts and teardown checks | Rewrite troubleshooting.md |
| Concepts · /concepts | Subjects, facts and accounts | SDK and console users | What does one fact say about a subject? How do I identify the subject within an account? What do valid time and recorded time describe? | packages/core/src, examples/playground/model.ts and fixture.ts | Rewrite concepts.md |
| Concepts · /pinned-reads | Read a subject at an exact commit | SDK users | Where does the position come from? What changes when valid time changes? How do I page history while other writes continue? | examples/playground/service.ts, live-gate.ts, packages/datomic/src and read-pins tests | New |
| Concepts · /change-feed | Resume the change feed | SDK users and agents | What does a feed entry contain? Which cursor do I persist? What happens when I resume after another save? | playground actions.ts and service.ts, gateway feed.clj, feed_live.clj | New |
| Concepts · /publish | Publish a release and observe its progress | SDK and console users | What changes at activation? Which answer is visible at the release position? How do I poll the remaining work and interpret incomplete progress? | Playground publish/release handlers and demo-mcp/src/releases.ts, exact candidate profile | New |
| Concepts · /removal | What removal on request changes | Operators and reviewers | Which fields need declaration? What can a later read of an old position return? Which paths and data sizes have been checked? | Gateway removal_scope.clj and erase.clj, SDK protected-write tests, erase action, candidate release check | New |
| SDK guide · /sdk | Model a subject, save facts and read the receipt | TypeScript engineers | Which workspace exports and Effect services do I use? How do I save with an expected position and retry the same command? How do I compare current and earlier reads? | packages/core and packages/datomic public exports, examples/playground/service.ts, executable release snippet | New; absorb applicable modeling material from agents.md |
| Local API · /local-api | Call the local JSON API | Agents and SDK users | How do I discover operations? What request and response fields do I send and read? Which errors can I retry? | playground/http.ts, actions.ts, service.ts, served /openapi.json, live-gate.ts | New; retire the upstream configuration HTTP API guide |
| Local API · /tools | Local actions and console tools | Agents and console users | Which operation does what? Which surface exposes it and which inputs and effects does it have? Which receipt, cursor, error or result should I expect? | actions.ts and /openapi.json; demo-mcp/src/tools.ts, its catalogue and tools/list from each advertised transport | Rewrite tools.md |
| Console tour · /console | Find a subject and inspect a change | Console users | How do I select an account and subject? Where can I compare current facts, history and a saved change? How do I inspect the query, receipt and timings? | examples/console/src/pages and e2e, demo-mcp/src/page.ts, local launch on the release build | New; absorb relevant playground UI material |
| Agents · /agents | Connect an MCP client | Agent developers | Which process or URL should the client use? How do I discover and call a read tool? How do I confirm a write succeeded and retry it safely? | playground/cli.ts, mcp.ts and live-gate.ts, demo-mcp/src/mcp.ts and tools.ts, printed setup line | Rewrite agents.md; move SDK modeling to /sdk |
| Operations · /architecture | Follow a request to durable storage | Operators and reviewers | Which process owns each step? How do accounts share one database? Where do the receipt and change record become visible? | playground/instance.ts and stack.ts, datomic gateway commit.clj, journal.clj, entrypoint and transactor settings | New; replace upstream architecture link and proposed-backend narrative |
| Operations · /settings | Configure the local services | Operators | Which settings are supported? What are their units, defaults and scope? Which changes require a restart or a fresh fixture? | cli.ts argument parser, stack.ts, runtime inputs and gateway option readers at SOURCE | New |
| Operations · /profile | The shipped 0.1 profile | Operators and reviewers | Which options are enabled? Which declaration, removal and worker options are disabled or conditional? How do I verify the effective settings match the measured build? | Reviewed integrated profile, launcher, effective settings, stored-function identities and scorecard record | New |
| Scorecard · /current-state | Measured results and known limits | Reviewers and engineers evaluating adoption | What was measured fresh and at one billion records? Which bars were missed or lack comparable results? What does each gap mean for my use case? | Reviewed v01/RELEASE-0.1.md, updated after candidate and server session, SOURCE and run identities | Rewrite current-state.md; consolidate performance.md |
| Roadmap · /roadmap | What remains for 0.2 | Operators and reviewers | Which 0.1 limitations are deferred? What evidence would close each? Which proposals still need a decision? | Release check, owner-approved deferrals and remaining scorecard rows | Rewrite roadmap.md |

**Catalogue coverage.** At the design base the playground exposes accounts, people, current, earlier, history, feed, save, duplicate, publish, release, erase, native and load. Group these by the reader's task. Give each a synthetic example, required inputs, result shape, write effects, and stable error codes verified on the candidate. The save example shows expectedPosition and commandId; the feed example passes nextT back as fromT. A history position and a physical feed tick are different coordinates. The console MCP catalogue has named tools of its own. Record its enumeration and a transport-by-tool matrix at the same source, so a reader never sends a console tool name to a playground action endpoint. At the design base erase reports ErasureUnavailable. Print the shipped answer after the release profile is tested.

**Scorecard coverage.** Preserve all nine rows and both ages, with workload, bar, observation, units, verdict, cause, next step and measured source/profile. Show “unmeasured” where the source has no qualifying observation. Distinguish a result on an earlier build from a comparison on the release candidate. A laptop walkthrough cannot establish a server performance result. Call out shared notice/feed effects and protected-read limitations wherever they still apply. The roadmap should cover deferred removal at scale, derived copies, recovery of an existing irregular feed, migration, failover alternatives and missed bars, with dates only where approved.

## Existing pages retired from navigation and export

The rewritten routes above remain addressable. Drop these source files deliberately; removing sidebar entries alone still leaves pages in VitePress's output and its machine-readable index.

| Existing docs/*.md | Where its readers go |
|---|---|
| playground | Getting started, console tour and local API replace the old experience. |
| datomic | Architecture and profile describe the shipped implementation. |
| datalog, datalog-performance | SDK and catalogue cover the query surface actually exercised; scorecard owns performance claims. |
| configuration, configuration-versioning, derivations, provenance, operational-primitives | Incorporate verified concepts where used in SDK, Publish and receipt examples. Drop the upstream reference sequence. |
| explorer, http-api, host-integration | Console and local API document the actual servers and routes. |
| performance | Current state owns the nine rows. |
| backends, sqlite, foundationdb, xtdb, xtdb-runtime-status, custom-runtimes | Excluded backends and alternate runtime development are outside this release. |
| releasing | The operator consumes a private source tag. Registry publishing instructions stay upstream. |

No upstream page is kept verbatim. Keep the VitePress renderer, the checked-code convention, the mark and the Markdown/llms outputs. Rewrite the latter's introduction and absolute link origin. A generated Markdown variant must describe the same version and have the same access controls as its HTML page.

## Delivery order for two writers

| When | Writer A owns SDK and operations | Writer B owns the playground and site |
|---|---|---|
| First working draft | concepts, pinned-reads, change-feed, sdk and the shared checked SDK snippet | index, getting-started, troubleshooting, local-api, tools, console and agents |
| Before the private tag | publish, removal, architecture, settings, profile, current-state and roadmap. Refresh measurements and effective settings on the named candidate. | VitePress config, navigation, llms output, release-link checks and README cross-links. Rerun the complete local walkthrough, catalogue enumerations and Access checks. |
| After day one | Additional domain models, longer history examples and explanations of newly measured limits | More console screenshots, client-specific MCP recipes and optional larger-tier walkthroughs after the data exists |

All routes in the map need a usable day-one page, even when the answer is a documented limit. Agree on one synthetic subject, one fresh-clone sequence and one response vocabulary before writing. Writer A owns the SDK fixture assertions; writer B owns the resulting user journey and site integration. Review each other's examples against the same release commit.

## House style in ten lines

1. Put the answer in the first sentence of each paragraph.
2. Use plain words and active verbs.
3. Name the unit the store holds facts about a **subject**; keep exact API field names in code.
4. Use a heading that tells readers what they can do or find underneath it.
5. Define a technical term at first use, with one concrete example.
6. Use tables for settings, tool differences, limits and measured comparisons.
7. Use a small diagram when a request crosses processes or a read spans two points in time.
8. Run every command on a clean release checkout before publishing it and verify its shown output.
9. Pair a write with the observable receipt, changed value or typed error a reader should see.
10. State the source, profile and size for a measured claim and say plainly when a result is missing.

## Build and restricted access

Build from the private repository root using the pinned pnpm version and a supported Node release. Install with the frozen lock, then run `pnpm docs:build` after building any workspace artifacts the release snippets consume. The existing script runs VitePress and scripts/check-llms.mjs. The config sets outDir to **dist/ at the repository root**. Publish that directory only. Keep the checked Markdown, snippet output and private-origin link checks in CI. Configure the Pages Git integration for only the private repository and approved production branch. Build-time settings include the private canonical origin; static output must contain no connection state, session data or build credentials.

Before exposing content, configure Cloudflare Access for production, the default Pages address, preview/branch aliases and any custom domain serving the files. Disable unused previews or aliases. Use the organization's Google identity provider with an allow policy restricted to the approved organizational domain or managed group. Require the owner to review the effective policy. A Google login by itself is too broad. Use deployment protection while verifying all routes, including assets and direct deployment URLs.

From a clean session with no cookies, request a known deep page with redirects disabled. Record the 3xx and the Location leading to Access sign-in; an HTML 200 fallback fails. Repeat for the home page, llms-full.txt, a Markdown page and static asset on every enabled hostname, including preview aliases. With a permitted organizational account, complete Google sign-in and verify the expected page content at that same URL. With an outside Google account, complete sign-in and verify access is refused and the page bytes are absent. Store sanitized results against the private deployment revision, without identities, tokens or session headers. These are builder acceptance tests; hosting has not been provisioned or exercised in this design.
