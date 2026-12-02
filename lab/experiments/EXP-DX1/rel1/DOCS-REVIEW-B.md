# Triplex 0.1 docs review B

Reviewed source `04fdd7779` under the reserved lab playground. Locations refer to the writer branch.

## Home

- **High | Accuracy 3 | `docs/index.md:19`.** “Select account `deep-1` and subject `1`.” The numbered Console route requests `acct/deep-1/pl:00000001` and its tool returns zero facts. Link to the verified direct route for the fixture root.
- **Low | Rule 5 | `docs/index.md:16`.** “Try one subject.” Name the two tasks in the heading, reading and editing a subject in the Console.
- **Low | Rule 8 | `docs/index.md:12`.** “A larger optional release data set may come later.” State that the optional release data set is pending.
- **Low | Accuracy 2 | `docs/index.md:24`.** “The full console walkthrough is to confirm at the release candidate.” Point to the tour, where the live tool evidence and remaining browser work are stated beside the steps.

## Getting started

- **Medium | Accuracy 2 | `docs/getting-started.md:44`.** “The line labels come from the launcher and were observed on the clean-clone branch under a lab reservation by its builder.” The independent lab start printed the five labels from this checkout. Identify them as the output of the reserved run.
- **Medium | Accuracy 2 | `docs/getting-started.md:61`.** “Live cleanup on the private source release is to confirm at the release candidate.” The lab stop printed the removal message, closed both listeners and left the owned resource lists empty. State what happened on the lab and put confirmation of ordinary Docker in the release-candidate list.
- **Low | Accuracy 4 | `docs/getting-started.md:45`.** “An ordinary Docker laptop start, with the exact addresses and output from the private source release, is to confirm at the release candidate.” Put the clean clone, output and teardown to check under one heading.
- **Low | Rule 7 | `docs/getting-started.md:31`.** “The first start installs workspace dependencies from the pinned lockfile and builds the workspace.” Define the lockfile and the step that writes the starting facts.
- **Low | Rule 6 | `docs/getting-started.md:58`.** “Keep any receipt or response you want to inspect later before you stop.” Put saving responses first in the numbered stop procedure.

## Troubleshooting

- **Medium | Accuracy 5 | `docs/troubleshooting.md:34`.** “Exact messages for occupied ports, low disk and Docker failures are to confirm at the release candidate.” Holding a local port caused a fresh launcher to exit 1 with `EADDRINUSE`. Assigning the same port to two listeners also exited 1 and named that conflict. Give the fixes beside both observations.
- **Medium | Accuracy 5 | `docs/troubleshooting.md:47`.** “Stopping an in-progress seed and restarting from a fresh database are to confirm at the release candidate.” Stop a lab start after the stack summary while the API returns 503, then restart and check readiness and the original note. State the startup stage observed and the owned resources checked.
- **Medium | Accuracy 5 | `docs/troubleshooting.md:31`.** “A command reports `Docker … failed`.” Docker stopped, disk full, and bad downloads were not exercised. Label them unverified together with the early stop fallback.
- **Low | Rule 5 | `docs/troubleshooting.md:11`.** “Tell setup from seeding.” Name the reader's task, checking readiness.
- **Low | Rule 7 | `docs/troubleshooting.md:16`.** “Datomic download or checksum error.” Explain what the checksum verifies at first use.

## Local API

- **Medium | Accuracy 2 | `docs/local-api.md:75`.** “Live results and save recovery are to confirm at the release candidate.” Live reads returned the fixture notes at 89 and 46. The original save and repeat returned the same receipt at 90. Supply those sample outputs and show which fields to compare.
- **Low | Accuracy 2 | `docs/local-api.md:22`.** “The document reports `openapi: 3.1.0` and lists the action paths under `paths`.” The live response lists 13 action paths. Add the count and make the curl commands part of the steps.
- **Low | Rule 4 | `docs/local-api.md:35`.** “`{ "accountId": "deep-1", "personId": "person:deep-1:0000001" }`.” Explain the fixture's historical field name before the first use.
- **Low | Rule 6 | `docs/local-api.md:38`.** “Keep the returned `position` to identify the commits the read saw.” Show the two read positions and values in a small diagram and add the history request to the steps.
- **Low | Rule 7 | `docs/local-api.md:51`.** “`totalMs` and any collected client, gateway, transactor and peer-wait times.” The live response also has `storageMs`. Include it and explain the transactor and peer wait.

## Playground actions and Console tools

- **High | Accuracy 2 | `docs/tools.md:75`.** “ID prefix groups and their counts.” This row and the four after it all returned HTTP 400 `RouteOff` on the playground. Put the five tools under a heading that states their gateway requirement and show the working native playground question.
- **Medium | Accuracy 2 | `docs/tools.md:74`.** “It can report `NotShown` when the scope requires the separate removal runner.” The live Console tool returned HTTP 200 with `done: false` and said the database held no protected values. Give the separate `erase` example as the working call.
- **Medium | Accuracy 2 | `docs/tools.md:36`.** “The same inputs as `save`, such as the note example above.” The two receipts in this action describe a single intended save. Give a fresh command ID and read position to distinguish this example from retrying the previous save.
- **Medium | Accuracy 2 | `docs/tools.md:90`.** “`snapshotId` from `list_releases`.” The list entries carry `id`, and a call using that value as `snapshotId` returned 200. Show the mapping.
- **Low | Accuracy 2 | `docs/tools.md:71`.** “Result rows, next cursor and optional plan.” The live Console query returns matches in `bindings`. Name the field.
- **Low | Rule 4 | `docs/tools.md:23`.** “Use `accountId: "deep-1"` and `personId: "person:deep-1:0000001"` wherever the table says **subject**.” Introduce the historical API field name.
- **Low | Rule 6 | `docs/tools.md:96`.** “Live tool effects and their database refusals are to confirm at the release candidate.” Replace this broad status with a numbered walkthrough and its live feed, Publish and removal outputs. Name the remaining alternative refusals as outside the examples.
- **Low | Rule 7 | `docs/tools.md:92`.** “Commits new values from the current valid time and reads them back with a receipt.” Link the first use of valid time to the guide that defines it.

## Console tour

- **High | Accuracy 3 | `docs/console.md:19`.** “If the numbered page shows an empty result or a different root ID.” Fetch the numbered page and send the exact request assembled by the screen. It reads `acct/deep-1/pl:00000001` and returns zero facts. The direct route works. Keep the direct route and name the mismatch and result.
- **Medium | Accuracy 2 | `docs/console.md:72`.** “The numbered route, direct-route read, live save and receipt inspection are to confirm at the release candidate.” The live page, assets and tool replies succeeded. Record the save value, receipt and journal check and name the screen interactions that still need a browser.
- **Low | Rule 6 | `docs/console.md:49`.** “Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`.” Put all query actions in an ordered list.
- **Low | Rule 7 | `docs/console.md:8`.** “The Console sends local tools to the same playground database used by the local API.” Define the gateway where the diagram introduces it and link the first mention of commit position.

## MCP clients

- **Medium | Accuracy 2 | `docs/agents.md:35`.** “Connecting that registered process to a running release checkout is to confirm at the release candidate.” The live `claude mcp get` printed `Status: ✔ Connected`. Record that result and distinguish direct tool calls from a conversation walkthrough.
- **Medium | Accuracy 2 | `docs/agents.md:77`.** “Live saves and recovery after a lost reply are to confirm at the release candidate.” The playground and Console MCP saves returned matching readbacks. The API repeat returned the same receipt. Give the examples and say how each connection handles a retry.
- **Low | Rule 4 | `docs/agents.md:45`.** “`{ "accountId": "deep-1", "personId": "person:deep-1:0000001" }`.” Explain the historical subject ID field when first shown.
- **Low | Rule 6 | `docs/agents.md:63`.** “Confirm a write and recover its receipt.” Put the playground and Console save procedures in separate numbered lists because they use different inputs and receipt checks.
- **Low | Rule 7 | `docs/agents.md:19`.** “Calls its database gateways.” Link to the gateway definition and show HTTP and stdio as separate paths.

## Site navigation and Markdown index

- **Low | Rule 5 | `docs/.vitepress/config.ts:29`.** “Agents.” Name the action, “Connect an MCP client,” so the navigation says what the page contains.
- **Low | Accuracy 2 | `docs/.vitepress/llms.ts:32`.** “All accounts share one Datomic database backed by PostgreSQL.” The live removal call used a separate database. State the normal fixture layout and the exception in the Markdown index.
