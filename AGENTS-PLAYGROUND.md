# Triplex playground for local agents

From a clean checkout, use Node 22.18 or newer, pnpm 10.11.0 and a running local Docker daemon. From the repository root, run:

```sh
pnpm playground start
```

The first run installs the workspace dependencies, downloads Docker and Datomic inputs, builds the playground and Console, and loads the small invented fixture. Keep the command running and open either printed loopback URL. The Console serves its tool API at `POST /api/tools/:name` and prints a command to register its matching MCP server. Run that command from the same checkout. If a default port is occupied, pass `--port 0 --console-port 0 --write-port 0 --read-port 0` to allocate ports automatically.

In another terminal at the same repository root, run `pnpm playground stop` to close both listeners and remove the stack and its volumes. Dependency downloads and build caches can be reused.

Start a prepared snapshot with `pnpm playground start --tier NAME --data SOURCE`. `SOURCE` is the directory or HTTPS base containing its `manifest.json`. `PLAYGROUND_DATA_URL` can supply the source instead. Startup verifies the archive and compares generated records at two historical cuts and the current cut before enabling the actions. Use `pnpm playground start --tier full --replay --data SOURCE` for the compact history bundle.

## Public R2 smoke snapshot

This versioned snapshot contains 2,968 invented people, 27,058 initial facts and 840 saves across five simulated weeks. Its two objects total 8,531,582 bytes. Anyone can download it over HTTPS without a Cloudflare account.

From a clean checkout, run the foreground launcher.

```sh
export PLAYGROUND_DATA_URL='https://pub-ce341b872a624227b638159be9f32a71.r2.dev/v0.1/r2-smoke-v2/59eef1f706bb2388/'
pnpm playground start --tier r2-smoke-v2 --data "$PLAYGROUND_DATA_URL"
```

In another terminal, run these gates on the fresh database. The API gate changes the synthetic data. Restart before repeating the two gates. Use the printed loopback address if you changed the API port.

```sh
export PLAYGROUND_DATA_URL='https://pub-ce341b872a624227b638159be9f32a71.r2.dev/v0.1/r2-smoke-v2/59eef1f706bb2388/'
node examples/playground/live-gate.ts http://127.0.0.1:4186 r2-smoke-v2 "$PLAYGROUND_DATA_URL" \
  59eef1f706bb23888bd885610f77763bbe6d45b598e5e9fca351466ffa4210cc
pnpm exec playwright install chromium
PLAYGROUND_TEST_URL=http://127.0.0.1:4186 pnpm exec playwright test --config=playwright.playground.config.ts
pnpm playground stop
```

On the Mac lab use the reserved clone gate. Run it from the committed playground checkout with `LAB_PNPM_STORE` set to the lab's pnpm store and `PLAYGROUND_RUN_DIR` set to a fresh output path. It passes the actual CLI through an exclusive engine reservation and supplies `PLAYGROUND_LAB_GRANT` to the launcher for that checkout and slot.

```sh
node lab/bin/heavy.mjs --label DX-PLAY1-r2-roundtrip -- node lab/bin/engine.mjs play1 \
  --holder DX-PLAY1 --portable --browser --roundtrip r2-smoke-v2 \
  --data 'https://pub-ce341b872a624227b638159be9f32a71.r2.dev/v0.1/r2-smoke-v2/59eef1f706bb2388/' \
  --sha256 59eef1f706bb23888bd885610f77763bbe6d45b598e5e9fca351466ffa4210cc \
  --store "$LAB_PNPM_STORE" --out "$PLAYGROUND_RUN_DIR"
```

To publish a generated snapshot, run `node examples/playground/r2.ts "$SNAPSHOT_DIR/bundle" "$TIER"` on the authenticated Wrangler machine. Use `--commands` to print the exact Wrangler argument arrays without contacting R2. The parent of `bundle` must contain the successful `snapshot.json` from the builder. Publication verifies each versioned object's bytes, publishes the manifest last and prints the public base plus exact object keys, sizes and digests. [Server build commands](lab/experiments/EXP-DX1/play1/SIZE.md) · [Cloudflare R2 object uploads](https://developers.cloudflare.com/r2/objects/upload-objects/)

## HTTP and MCP

- Fetch `/openapi.json` for action names and input schemas. Send JSON objects to `POST /api/{action}` with `Content-Type: application/json`.
- For MCP Streamable HTTP, configure the printed address plus `/mcp`. For MCP stdio, set command `node`, arguments `["examples/playground/cli.ts", "mcp"]` and the repository as the working directory. The stdio server forwards calls to the already-running local service.
- Every action reply has `ok`, `records`, `position`, `receipt` and `timings`. An error adds `error.code` and `error.message`. Positions are Triplex commit cuts. Feed cursor strings are physical Datomic ticks. Timing columns show observed spans where available and may overlap. Null timing fields indicate unavailable measurements. [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

## Common workflows

1. Call `accounts` with `{}`, then `people` with `accountId`. Use the returned `personId` from the row's `id`. Call `current` and `earlier` with both IDs. Earlier uses the fixture's first exact cut by default. Pass `position` and epoch-millisecond `validAt` to choose another.
2. Call `save` with both IDs, the observed `expectedPosition`, a unique `commandId`, and `changes` such as `{":person/status":"Review",":person/note":"Trial"}`. Retry with identical input. The original receipt is returned again. A stale person state returns `StaleSave` at HTTP 409. `duplicate` submits the same input twice in one request.
3. Call `history` with both IDs. Pass the reply's `position` as `snapshotPosition` with `nextBeforePosition` as `beforePosition` to continue. For the change feed, call `feed` with `{}` to start at the live end. Pass `nextT` back as `fromT` to resume. To review from the beginning, pass `"0"`.
4. Call `publish` with both IDs, `label` and `reviewStatus` (`Active` or `Review`). The receipt comes with the first answer at the release position. Poll `release` with both IDs and the returned `releaseId` for durable answers and background progress.
5. Call `native` with a query from `accounts.examples` or provide your own EDN in the [documented grammar](packages/datomic/README.md). Results preserve Datomic's tagged scalars. The `load` action uses an isolated synthetic write subject and reports laptop diagnostics.
6. Call `erase` with the `accountId` and `personId` from `accounts.removalExample`. The reply contains the removal receipt and the marker read at the original position. An identical request returns the same receipt. The example uses one invented value in a separate protected scope. Both gateways share a playground key store in a volume that `pnpm playground stop` removes with the database.

The browser uses these same JSON actions. It can display each request and reply. The fixture and agent API are for local synthetic data.
