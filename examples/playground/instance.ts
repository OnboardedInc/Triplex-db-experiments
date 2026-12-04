import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { actionService, listen } from "./http.ts";
import type { Invoke } from "./actions.ts";
import type { Source } from "./service.ts";
import { Stack, type StackOptions } from "./stack.ts";

export type InstanceOptions = StackOptions & {
  apiPort: number;
  token?: string;
  fixture: Source | ((signal: AbortSignal) => Promise<Source>);
  onFault?: (action: string, error: unknown) => void;
  serveActions?: boolean;
};

export async function openInstance(options: InstanceOptions) {
  await mkdir(options.directory, { recursive: true, mode: 0o700 });
  const shutdown = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([shutdown.signal, options.signal])
    : shutdown.signal;
  const token = options.token ?? randomUUID();
  let invoke: Invoke | undefined;
  const server = await listen(options.apiPort, {
    getInvoke: () => invoke,
    token,
    stop: () => shutdown.abort(),
  });
  const stack = new Stack({ ...options, signal, removal: options.serveActions !== false });
  let playground: import("./service.ts").Playground | undefined;
  let attemptedStack = false;
  const ready = (async () => {
    const fixture =
      typeof options.fixture === "function" ? await options.fixture(signal) : options.fixture;
    signal.throwIfAborted();
    const started = performance.now();
    attemptedStack = true;
    // [DX-PLAY1] Why: a full replay can create millions of gateway logs before the UI is ready.
    // Rejected: charging an unbounded trace archive to the dataset's local disk budget.
    const restored = "inputs" in fixture;
    const gatewaySpans =
      !restored &&
      !("fixtureInfo" in fixture) &&
      !("manifest" in fixture && fixture.manifest.tier === "full");
    const urls = await stack.start(gatewaySpans, restored ? fixture : undefined);
    const stackMs = performance.now() - started;
    const seedStart = performance.now();
    process.env["TRIPLEX_TRACE_LEVEL"] = "full";
    const { Playground } = await import("./service.ts");
    const { Timings } = await import("./timings.ts");
    playground = new Playground(fixture, urls, options.prefix);
    await playground.seed(signal);
    const questionIndex = options.consoleQuestions
      ? await playground.buildQuestionIndex()
      : undefined;
    signal.throwIfAborted();
    if (options.serveActions !== false) {
      await playground.seedRemovalExample(options.releaseProfile);
      signal.throwIfAborted();
      invoke = actionService(
        playground,
        new Timings(gatewaySpans ? stack.traceDir : undefined, options.prefix, urls.source),
        options.onFault,
      );
    }
    return {
      stackMs,
      seedMs: performance.now() - seedStart,
      gatewaySource: urls.source,
      urls,
      seedCounts: playground.seedCounts,
      questionIndex,
      consoleConnection: async () => {
        const current = playground!;
        const basis = await current.writer.basis(current.db);
        return {
          database: current.db,
          scope: current.scope,
          head: Number(basis.position.v),
          physicalT: Number(basis.t.v),
          fixture: current.fixture,
          initialFacts: current.seedCounts.initialFacts,
          removalExample: current.consoleRemovalExample(),
          policyRun: current.consolePolicyRun(),
        };
      },
      snapshotCheckpoint: playground.snapshotCheckpoint.bind(playground),
      settleSnapshot: playground.settleSnapshot.bind(playground),
    };
  })();
  let closing: Promise<Awaited<ReturnType<Stack["stop"]>>> | undefined;
  return {
    server,
    ready,
    signal,
    stack,
    close: (keepImage = false) =>
      (closing ??= (async () => {
        shutdown.abort();
        await ready.catch(() => {});
        await server.close();
        await playground?.close();
        const empty = attemptedStack
          ? await stack.stop(keepImage)
          : { ps: [], volume: [], network: [], image: [] };
        await rm(options.directory, { recursive: true, force: true });
        return empty;
      })()),
  };
}
