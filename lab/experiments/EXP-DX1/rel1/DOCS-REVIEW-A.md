# Docs A review

Findings quote the draft at `0e7758599`. Each finding is counted under its primary rule. Accuracy rule **A1** covers source and evidence; **A2** covers the three named corrections; **A3** covers the owner's decisions. **W1 to W10** refer to the owner's writing rules.

RM1, CS1 and CS3 are high-severity accuracy findings. The other accuracy findings are medium severity. Writing findings are low severity.

## concepts.md

| ID  | Rule | Draft line and quote                                                                | Fix                                                                                    |
| --- | ---- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| C2  | W4   | 16, “The local API calls these fields `accountId` and `personId` for this fixture.” | Explain the historical fixture name at first use.                                      |
| C3  | W6   | 27, “Business time Jan 6: Review ------ Feb 10: Active”                             | Keep both dates and show a correction at the same valid time on either side of a save. |
| C4  | W7   | 31, “A receipt gives you that position.”                                            | Define receipt and show the assertion interval next to the save.                       |

**Fixed:** C2–C4. The fixture generator and service's `initial` and subject selection establish the example and its account scope. **Open:** None. The fixture holds a string that the playground saves as a reference.

## pinned-reads.md

| ID  | Rule | Draft line and quote                                              | Fix                                                                                              |
| --- | ---- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| PR1 | A1   | 3, “or uses the fixture's `earlyPosition` when you omit it.”      | State both defaults and name the action that reports them.                                       |
| PR2 | W2   | 16, “when comparing only the recording axis.”                     | Say “compare what the store knew about one date” and give a procedure.                           |
| PR3 | W7   | 20, “Keep the first page's snapshot for the entire history scan.” | Define the snapshot as a commit position and connect the playground and SDK fields at first use. |

**Fixed:** PR1–PR3. See `examples/playground/service.ts` for the read and history actions, and `Triples.transactionsForEntity` for SDK pagination. **Open:** None.

## change-feed.md

| ID  | Rule | Draft line and quote                                                                       | Fix                                                                          |
| --- | ---- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| CF1 | W7   | 7, “A `commit` entry groups changes under the physical Datomic tick `t`.”                  | Define the log and tick, and describe each transaction field.                |
| CF2 | W6   | 24, “A save made after the first poll becomes available to a later poll from its `nextT`.” | Put restart, repeat processing and page size in the steps where they matter. |

**Fixed:** CF1–CF2. Checked `feed.clj`, `DatomicClient.log`, the playground action schema, and the page and ID mapping in `service.ts`. **Open:** None.

## sdk.md

| ID  | Rule | Draft line and quote                                                                 | Fix                                                                      |
| --- | ---- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| SD1 | W7   | 3, “Use `Triples` from `@triplex-build/triplex` to save facts and read the journal.” | Define journal and show which layer supplies the service in the example. |
| SD2 | A1   | 34, “The layer opens the connection when an Effect program uses it.”                 | State what the inline example actually verifies.                         |
| SD3 | W2   | 57, “compare recorded knowledge at one business instant.”                            | Explain the two-position comparison in ordinary words.                   |

**Fixed:** SD1–SD3. **Open:** The base root `docs:outputs` script has a placeholder path. The release template supplies the exact runnable path documented here.

## snippets/release/outputs.ts

| ID  | Rule | Draft line and quote                                                                        | Fix                                                                                                            |
| --- | ---- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| SN1 | A1   | 80, “`return { receiptPosition: receipt.position, current: "Review", earlier: "Active" };`” | Print the values read by the example, and compare the observed status in each result with the expected status. |
| SN2 | W2   | 39, “Rejected: pinning by wall time (two commits can share a timestamp).”                   | Explain in plain words why the example keeps the cursor.                                                       |

**Fixed:** SN1–SN2. The runner uses a fresh in-memory layer, compares the duplicate command with the original receipt and checks the current and previous positions and statuses. **Open:** None for the example itself. Each assertion compares actual output with the expected value in a fresh in-memory run, tied to this example by its inputs, saved receipt and continuation token. The example issues no release verdict.

## publish.md

| ID  | Rule | Draft line and quote                                                                      | Fix                                                                                           |
| --- | ---- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| PB1 | A1   | 22, “`failed` means the writer stopped with an error, which appears as `progress.error`.” | Say it returns the error name and distinguish the initial position from background positions. |
| PB2 | W4   | 20, “Call `publish` with `accountId`, `personId`, `label` and `reviewStatus`.”            | Explain the historical fixture name at first use.                                             |
| PB3 | W6   | 10, “Playground -> save release and move reference -> receipt.position”                   | Show where the request crosses the read and write gateways.                                   |
| PB4 | W7   | 26, “The console's demo MCP release tools have their own flow.”                           | Define MCP and give the console reference tools their own heading.                            |

**Fixed:** PB1–PB4. Checked the playground action schema and `publish` and `readRelease` service methods, and the demo tool definitions. **Open:** Release-candidate restart, shared feed and notice behavior are still unverified.

## removal.md

| ID  | Rule | Draft line and quote                                                                                              | Fix                                                                                                                                    |
| --- | ---- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| RM1 | A2   | 21, “the `erase` action returns `ErasureUnavailable`”                                                             | Document the scoped demo from `488212098` and the HTTP 200 receipt and marker readback reported at `fbf23a10f`.                        |
| RM2 | A3   | 5, “Field names are kept permanently.”                                                                            | Put permanent names and the rule against value lookup where users choose fields and selectors. Keep the new-field migration procedure. |
| RM3 | W6   | 17, “A selector can identify one assertion, one subject's protected fields, or one protected field on a subject.” | Show the exact selector keys in a table.                                                                                               |
| RM4 | W5   | 23, “Checks and known limits”                                                                                     | Keep the walkthrough and the release limit in the guide. Retain historical scope in the review notes below.                            |
| RM5 | W8   | 21, “The per-account rule guards saves and derived writes”                                                        | Describe it as a release target until the candidate's effective settings are checked.                                                  |

**Fixed:** RM1–RM5. The historical SDK unit check used a sealed write tied to its scope and attempt. The small per-account fixture at `d5650bdeb` covered save retries, read races and receipt and journal recovery. The draft's 2,000 subjects and 20 later additions describe declaration-scan coverage, separate from the playground. The earlier `b808f2ea2` storage diagnostic used 700 subjects and 94,848 facts and distinguished latest, fresh historical, held and log reads. **Open:** The toy result is on the playground branch. Its integration and removal under one-billion-record candidate traffic still need verification.

## architecture.md

| ID  | Rule | Draft line and quote                                                                                                                     | Fix                                                                                               |
| --- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| AR1 | W6   | 17, “The playground service checks the account and subject, reads the expected fact IDs, and sends the save through the TypeScript SDK.” | Put the account check, commit and receipt in order, and align the diagram with that request path. |
| AR2 | W7   | 19, “PostgreSQL synchronous commit is on for the 0.1 profile.”                                                                           | State what PostgreSQL waits for.                                                                  |
| AR3 | W4   | 29, “Its request handler checks `accountId` and `personId` before returning or editing the chosen subject.”                              | Explain the historical fixture name.                                                              |

**Fixed:** AR1–AR3. Checked the playground read and save handlers, gateway routing and laptop PostgreSQL settings. **Open:** The profile's settings still need readback on the release candidate.

## settings.md

| ID  | Rule | Draft line and quote                                                | Fix                                                                                                                                                                  |
| --- | ---- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ST1 | A2   | 3, “All three listeners bind to loopback”                           | Name the three established listeners without making a total-count claim, and put the portable branch's console port and binding check in the release-candidate list. |
| ST2 | A1   | 14, “Seed a compatible `full` tier bundle by replaying its frames.” | Explain ordered replay and the launcher’s bundle-format detection.                                                                                                   |
| ST3 | W7   | 16, “The launcher uses a named context when one is set.”            | Define the Docker context and make precedence explicit.                                                                                                              |
| ST4 | W5   | 20, “Restart to change startup settings”                            | Name the settings readers can change and put the candidate checks in one list.                                                                                       |

**Fixed:** ST1–ST4. Compared `cli.ts`, `stack.ts`, the laptop launch profile, and the portable branch’s console listing. The base launcher help command exited 0 and showed the four numeric defaults. **Open:** Console listener and effective candidate settings need the listed checks.

## profile.md

| ID  | Rule | Draft line and quote                                                                                                | Fix                                                                                                                             |
| --- | ---- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| PF1 | W8   | 1, “The shipped 0.1 profile”                                                                                        | Name the release profile without saying the integration has shipped.                                                            |
| PF2 | A2   | 3, “The table gives the release choices while their integration is still being confirmed.”                          | Give each target choice one entry under the requested candidate heading with its own readback or functional check.              |
| PF3 | W7   | 8, “A reader can reuse current rows when it can prove the subject has not changed since the requested position.”    | Link pinned reads and say what to compare for unchanged and changed subjects.                                                   |
| PF4 | A3   | 12, “The database records which field names have been used so protection declarations can check a field's history.” | Keep the catalogue on in the target and distinguish readiness on a new database from support for a database created without it. |

**Fixed:** PF1–PF4. Checked the gateway's options, pinned lookup code, removal rule flag and development catalogue code. **Open:** Effective settings and combined behavior on the named release candidate are pending.

## current-state.md

| ID  | Rule | Draft line and quote                                                                    | Fix                                                                                                                                                                      |
| --- | ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CS1 | A2   | 36, “the playground's removal action on this source remains unavailable”                | Document the playground branch's confirmed HTTP 200, receipt and marker readback. Scope them to the invented demo.                                                       |
| CS2 | A2   | 15, “The run did not classify reads by residency, so the split bars were not measured.” | Put one result per age and short verdicts in the nine-row table. Move each full target, reading, best-guess cause and next check to its own section.                     |
| CS3 | A1   | 19, “permanent exact answers and owed notices within 1 s of seeing the release”         | Explain that the record fixes what is owed within 1 s. Background answer and notice writing has separate measurements. Describe 100 s as the original sweep time target. |
| CS4 | W10  | 16, “A qualifying steady-state comparison by size was not measured.”                    | Keep the limits on comparisons, decimal precision, units and workloads in the detail sections.                                                                           |
| CS5 | W7   | 23, “Copying and checking the seed dominated recovery.”                                 | Define the key measurements in place and explain the recovery work as copying and checking the starting data.                                                            |
| CS6 | W3   | 16, “saves of 5–10 and 11–25 facts”                                                     | Write number ranges with “to.”                                                                                                                                           |

**Fixed:** CS1–CS6. Sources include the fresh card summary in `int1/V0.1-STATE.md`, `v01/SCORECARD-1B-production-S.md` for the older aged card, `scale1/RD2-PROBE.md` for the tuned test, and `v01/RELEASE-0.1.md` at `092706d47` and its evidence index for interpretation. The release assessment's A4 windows are a separate aged run and are not substitutes for the measurements in this draft. **Open:** No matched scorecard at both sizes on the candidate. The open performance bars move to 0.2.

## roadmap.md

| ID  | Rule | Draft line and quote                                                                               | Fix                                                                                       |
| --- | ---- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| RO1 | A1   | 17, “Alternative deferred to 0.2”                                                                  | Use the recorded plans. Option A has no assigned version and option C is planned for 1.0. |
| RO2 | W2   | 9, “prove ordering, gaps and duplicate handling across restart.”                                   | Specify what the replay compares and checks.                                              |
| RO3 | W5   | 22, “Background Publish notices and answers still need measured completion times under live load.” | Keep the Publish work with the other 0.2 checks and name what is left to measure.         |

**Fixed:** RO1–RO3. The failover versions and 19.5 s result are in `lab/V0.1.md` on `origin/main` and the release assessment. **Open:** The roadmap items are future work.

## Verification

- Both SDK examples exited 0. The in-memory command printed `{"receiptPosition":2,"current":"Review","earlier":"Active"}`. The inline example printed `datomic`. Both typechecked against built public package exports with exit 0.
- The scoped VitePress renderer exited 0 for all eleven pages. It resolved the SDK include and checked local page targets and anchors. A separate comparison in the same run checked the numerical values in each draft scorecard row against its revised detail section.
- The existing repository-wide checks have blockers outside the reviewed files. The Markdown checker exits 1 on invalid TypeScript examples in `lab/research/R3-orm-prior-art.md`. The snippet project typecheck exits 2 on errors under `packages/core/src`. The root `docs:outputs` command exits 1 with `ERR_MODULE_NOT_FOUND` because of its placeholder path. The full VitePress build exits 1 on the existing unterminated comment and unresolved imports outside Docs A.
- No performance or engine runs were performed for this review. The HTTP 200 removal result is historical clean-clone evidence, tied to the playground code change. Effective candidate settings and combined behavior need the checks listed on the profile and settings pages.
