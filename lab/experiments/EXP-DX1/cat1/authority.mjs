// [DX-CAT2] Why: run the physical declaration orders beside the exact r9one PostgreSQL image in an owned slot.
// Rejected: a host database, a shared authority, or a companion the engine pool did not admit.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, admission, atomicJson, docker, dockerArgs, fail, inspect, listTx2Containers, now, readOwner,
  reconcile, sleep, slotInfo, vmDisk, withPool } from '../../../bin/lib.mjs';

const image = 'sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32';
const memBytes = 512 * 1024 ** 2;

export async function orders(options, config, manager) {
  const { holder, slot, trial, out } = options;
  if (holder !== 'DX-CAT2' || !/^s[123]$/.test(slot) || !/^[a-z][a-z0-9]{15,31}$/.test(trial) ||
      typeof out !== 'string' || !path.isAbsolute(out) || fs.existsSync(out) || fs.existsSync(out + '.postgres.json'))
    fail('USAGE', 'Use a fresh output, exact trial ID, and the catalogue holder on a private slot');
  const info = slotInfo(config, 'datomic', slot, trial);
  manager.catalogueGate(info, holder, 'on', trial);
  if (readOwner(info) || inspect(info.container) ||
      docker(['image', 'inspect', '--format', '{{.Id}}', image], { allowFail: true }) !== image)
    fail('REFUSED', 'Catalogue orders need a free slot and the pinned local PostgreSQL image');
  const network = info.container + '-authority';
  const name = network + '-pg';
  const locked = manager.acquireSlot(info, holder, 'catalogue-pg-orders');
  if (!locked.created) fail('REFUSED', 'The private catalogue slot was acquired before this run');
  let pgId;
  let networkId;
  let reserved = false;
  try {
    await withPool(async ledger => {
      manager.assertMeasureAdmission(holder);
      const running = listTx2Containers({ all: true });
      reconcile(ledger, running);
      if (inspect(name)) fail('REFUSED', 'The companion name is already in use');
      const diskForecastBytes = 512 * 1024 ** 2;
      const diskUsedBytes = vmDisk(config).usedBytes;
      const request = { container: name, memBytes, diskForecastBytes };
      const combined = { container: info.container, memBytes: memBytes + info.memBytes,
        diskForecastBytes: diskForecastBytes + info.diskForecastBytes };
      const verdict = admission({ config, reservations: ledger.reservations, running, request: combined, diskUsedBytes });
      if (!verdict.ok) fail('REFUSED', verdict.reasons.join('; '));
      ledger.external = verdict.external;
      ledger.reservations.push({ ...request, lane: 'datomic', slot, holder, cpus: 1, pid: process.pid,
        state: 'starting', reservedAt: now() });
    });
    reserved = true;
    networkId = docker(['network', 'create', '--label', `tx2.holder=${holder}`, network]);
    const password = randomBytes(24).toString('hex');
    const pgArgs = ['run', '-d', '--pull', 'never', '--name', name, '--network', network,
      '--label', 'tx2.managed-by=lab/bin/engine.mjs', '--label', `tx2.holder=${holder}`,
      '--memory', String(memBytes), '--memory-swap', String(memBytes), '--cpus', '1',
      '-e', 'POSTGRES_PASSWORD', '--tmpfs', '/var/lib/postgresql/data:rw,size=512m', image];
    pgId = execFileSync('docker', dockerArgs(pgArgs), { encoding: 'utf8',
      env: { ...process.env, POSTGRES_PASSWORD: password } }).trim();
    const started = inspect(pgId);
    if (started?.Image !== image || started.HostConfig.Memory !== memBytes) fail('ENGINE', 'PostgreSQL identity or cap differs');
    let synchronousCommit;
    for (let i = 0; i < 60; i++) {
      synchronousCommit = docker(['exec', pgId, 'psql', '-At', '-U', 'postgres', '-c', 'SHOW synchronous_commit'], { allowFail: true });
      if (synchronousCommit === 'on') break;
      await sleep(500);
    }
    if (synchronousCommit !== 'on') fail('ENGINE', 'PostgreSQL did not report synchronous commit');
    await withPool(async ledger => {
      const entry = ledger.reservations.find(entry => entry.container === name);
      if (!entry || entry.holder !== holder) fail('ENGINE', 'The authority reservation is missing');
      Object.assign(entry, { state: 'running', pid: null, readyAt: now() });
    });
    atomicJson(out + '.postgres.json', { image, pgId, networkId, memBytes, synchronousCommit, slot, trial,
      source: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim() });
    const env = { ...process.env, DX_CAT2_PG_NETWORK: network, DX_CAT2_ORDERS_AUTHORITY: 'postgres',
      TRIPLEX_ERASURE_JDBC: `jdbc:postgresql://${name}:5432/postgres?user=postgres&password=${password}`,
      TRIPLEX_ERASURE_WRAPPING_KEY: randomBytes(32).toString('base64') };
    const status = await new Promise((resolve, reject) => {
      const child = spawn('bash', ['lab/experiments/EXP-DX1/cat1/orders.sh', out, slot, trial],
        { cwd: REPO, env, stdio: 'inherit' });
      const interrupt = () => child.kill('SIGTERM');
      process.once('SIGINT', interrupt);
      process.once('SIGTERM', interrupt);
      child.once('error', reject);
      child.once('close', code => {
        process.removeListener('SIGINT', interrupt);
        process.removeListener('SIGTERM', interrupt);
        resolve(code ?? 1);
      });
    });
    process.exitCode = status;
  } finally {
    try {
      const owner = readOwner(info);
      if (owner?.container === info.container && owner?.holder === holder && owner?.worktree === REPO)
        await manager.down(config, info, { holder, 'remove-volume': true });
    } finally {
      if (pgId && inspect(pgId)?.Config?.Labels?.['tx2.holder'] === holder) docker(['rm', '-f', pgId]);
      if (networkId) docker(['network', 'rm', networkId]);
      if (reserved && !inspect(name)) await withPool(async ledger => {
        ledger.reservations = ledger.reservations.filter(entry => entry.container !== name);
      });
    }
  }
}
