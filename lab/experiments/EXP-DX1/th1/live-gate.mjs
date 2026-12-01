import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// [DX-TH2] Why: run the live suite against the dev slot with this checkout's class-memory caps.
// Rejected: trusting the configured caps alone (the shared resident can still be running at 160 MiB).
process.chdir(fileURLToPath(new URL('../../../..', import.meta.url)));
process.env.TX2_SLOTS_FILE = 'lab/config/slots.json';
const { fail, inspect, loadSlots, main, slotInfo } = await import('../../../bin/lib.mjs');

const metaspaceFlag = options => options?.trim().split(/\s+/)
  .filter(flag => flag.startsWith('-XX:MaxMetaspaceSize=')).at(-1);

main(async () => {
  const slot = slotInfo(loadSlots(), 'datomic', 'dev');
  const stack = inspect(slot.container);
  if (!stack?.State.Running || stack.Config.Labels?.['tx2.managed-by'] !== 'lab/bin/engine.mjs') {
    fail('REFUSED', 'Start the managed Datomic dev stack with TX2_SLOTS_FILE=lab/config/slots.json before running the live gate.');
  }

  for (const [role, variable, expected] of [
    ['transactor', 'TRANSACTOR_JAVA_OPTS', slot.transactorOpts],
    ['gateway', 'GATEWAY_JAVA_OPTS', slot.gatewayOpts],
  ]) {
    const flag = metaspaceFlag(stack.Config.Env.find(entry => entry.startsWith(`${variable}=`))?.slice(variable.length + 1));
    const wanted = metaspaceFlag(expected);
    if (flag === '-XX:MaxMetaspaceSize=160m' || !flag || flag !== wanted) {
      fail('REFUSED', `${slot.container} ${role} started with ${flag ?? 'no class-memory cap'}, expected ${wanted}. Ask the slot owner to start a fresh dev stack with TX2_SLOTS_FILE=lab/config/slots.json.`);
    }
  }
  const host = new URL(slot.endpoint).hostname;
  const port = stack.NetworkSettings.Ports?.['8080/tcp']?.find(binding => binding.HostIp === host);
  if (port?.HostPort !== String(slot.port)) fail('REFUSED', 'The managed Datomic dev stack publishes a different gateway port than lab/config/slots.json.');

  const files = execFileSync('git', ['grep', '-l', '-z', 'DATOMIC_INTEGRATION', '--', 'packages/datomic/test'], { encoding: 'utf8' })
    .split('\0').filter(Boolean).map(file => file.slice('packages/datomic/'.length));
  const result = spawnSync('../../node_modules/.bin/vitest', ['run', '--no-file-parallelism', ...files], {
    cwd: 'packages/datomic',
    // DATOMIC_URL as well: history-grouping and strict-order read it, not DATOMIC_GATEWAY_URL.
    env: { ...process.env, DATOMIC_INTEGRATION: '1', DATOMIC_GATEWAY_URL: slot.endpoint, DATOMIC_URL: slot.endpoint },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
});
