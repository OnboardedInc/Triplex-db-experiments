# Triplex playground for local agents

From a clean checkout, use Node 22.18 or newer, pnpm 10.11.0 and a running local Docker daemon. From the repository root, run:

```sh
pnpm playground start
```

The first run installs the workspace dependencies, downloads Docker and Datomic inputs, builds the playground and Console, and loads the small invented fixture. Keep the command running and open either printed loopback URL. The Console serves its tool API at `POST /api/tools/:name` and prints a command to register its matching MCP server. Run that command from the same checkout. If a default port is occupied, pass `--port 0 --console-port 0 --write-port 0 --read-port 0` to allocate ports automatically.

In another terminal at the same repository root, run `pnpm playground stop` to close both listeners and remove the stack and its volumes. Dependency downloads and build caches can be reused.

Start a prepared snapshot with `pnpm playground start --tier NAME --data SOURCE`. `SOURCE` is the directory or HTTPS base containing its `manifest.json`. `PLAYGROUND_DATA_URL` can supply the source instead. Startup verifies the archive and compares generated records at two historical cuts and the current cut before enabling the actions. Use `pnpm playground start --tier full --replay --data SOURCE` for the compact history bundle.

## Hosted smoke snapshot

To try the smoke tier, run:

```sh
pnpm playground start --tier r2-smoke-v3
```

The manifest's object key is `v0.1/r2-smoke-v3/<fixture SHA-256>/manifest.json`, where the fixture SHA-256 is in `examples/playground/SHA256SUMS`. A missing hosted manifest starts the small committed fixture. Startup reports that fallback. The launcher checks the digest of each downloaded dump part and verifies restored values before it enables actions.

To verify a locally built snapshot, pass its bundle directory to both commands. The API gate changes the synthetic data, so restart before running it again.

```sh
pnpm playground start --tier r2-smoke-v3 --data "$SNAPSHOT_DIR/bundle"
node examples/playground/live-gate.ts http://127.0.0.1:4186 r2-smoke-v3 "$SNAPSHOT_DIR/bundle" "$MANIFEST_SHA256"
```

On the authenticated Wrangler machine, run `node examples/playground/r2.ts "$SNAPSHOT_DIR/bundle" r2-smoke-v3` to upload a collected snapshot. The directory above `bundle` must contain the successful `snapshot.json` from the builder. The uploader verifies each object's bytes and uploads the manifest last. Add `--commands` to print the Wrangler argument arrays without contacting R2. [Server build commands](lab/experiments/EXP-DX1/play1/SIZE.md) · [Cloudflare R2 object uploads](https://developers.cloudflare.com/r2/objects/upload-objects/)

## HTTP and MCP

- Fetch `/openapi.json` for action names and input schemas. Send JSON objects to `POST /api/{action}` with `Content-Type: application/json`.
- For MCP Streamable HTTP, configure the printed address plus `/mcp`. For MCP stdio, set command `node`, arguments `["examples/playground/cli.ts", "mcp"]` and the repository as the working directory. The stdio server forwards calls to the already-running local service.
- Every action reply has `ok`, `records`, `position`, `receipt` and `timings`. An error adds `error.code` and `error.message`. Positions are Triplex commit cuts. Feed cursor strings are physical Datomic ticks. Timing columns show observed spans where available and may overlap. Null timing fields indicate unavailable measurements. [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

## Common workflows

1. Call `accounts` with `{}`, then `subjects` with `accountId`. Use the returned `subjectId` from the row's `id`. Call `current` and `earlier` with both IDs. Earlier uses the fixture's first exact cut by default. Pass `position` and epoch-millisecond `validAt` to choose another.
2. Call `save` with both IDs, the observed `expectedPosition`, a unique `commandId`, and `changes` such as `{":subject/status":"Review",":subject/note":"Trial"}`. Retry with identical input. The original receipt is returned again. A stale subject state returns `StaleSave` at HTTP 409. `duplicate` submits the same input twice in one request.
3. Call `history` with both IDs. Pass the reply's `position` as `snapshotPosition` with `nextBeforePosition` as `beforePosition` to continue. For the change feed, call `feed` with `{}` to start at the live end. Pass `nextT` back as `fromT` to resume. To review from the beginning, pass `"0"`.
4. Apply policy to account with the `publish` action. Pass both IDs, `label` and `reviewStatus` (`Active` or `Review`). It selects the policy and stores one answer per subject. Every answer in a policy run is calculated from the facts at the policy activation position (`activationPosition`, also `receipt.position`), including answers stored later. Each stored batch has its own write position. Poll the `release` action with both subject-selection IDs and the policy run ID (`policyRunId`, or `releaseId` for compatibility). The last answer write position (`lastAnswerWritePosition`) is `null` until an answer batch is stored. Publishing a configuration version in the Console only selects it for new saves and calculates nothing.
5. Call `native` with a query from `accounts.examples` or provide your own EDN in the [documented grammar](packages/datomic/README.md). Results preserve Datomic's tagged scalars. The `load` action uses an isolated synthetic write subject and reports laptop diagnostics.
6. Call `erase` with the `accountId` and `subjectId` from `accounts.removalExample`. The reply contains the removal receipt and the marker read at the original position. An identical request returns the same receipt. The example uses one invented value in a separate protected scope. Both gateways share a playground key store in a volume that `pnpm playground stop` removes with the database.

The browser uses these same JSON actions. It can display each request and reply. The fixture and agent API are for local synthetic data.
