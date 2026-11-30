#!/usr/bin/env node
// @ts-nocheck -- [EXP-CHECKJS] runtime-populated records, optional option bags, or branch-specific union members; runtime coercion (Buffer JSON), dynamic collections, or validated inputs without static narrowing; Node overloads and union-valued dynamic records. Binding errors remain checked by lab/bin/checkjs.mjs.
// lab/bin/engine.mjs up|down|status|logs --lane xtdb|qlever --slot dev|s1|s2|s3 [--fresh]
//   [--holder NAME] [--exp EXP-NNN] [--remove-volume] [--note TEXT] [--force] [--tail N]
//   [--follower [--follower-profile NAME]] [--cpuset-cpus LIST]
//
// [EXP-X05] --follower acts on the slot's read-only XTDB follower tx2-xtdb-<slot>-ro (R19 1.1, 1.7):
// same image and named volume, lab/config/xtdb-follower-config.yaml (readOnlyDatabases: true), its own
// pool reservation, held under the slot's lock by the slot's holder. --cpuset-cpus pins a writer or a
// follower to VM CPUs (R19 1.6: --cpus is a quota, not a pinning); the cpuset is part of the effective
// config, so a container started with one is recreated (--fresh) to drop it. Every XTDB start passes
// volumeGuard first: no second read-write container on a slot volume.
//
// [EXP-000] Why: one command per slot with an explicit reservation ledger, so two agents cannot
// both observe free capacity and both start (review r2 finding 12). The pool ledger
// (lab/locks/pool.json) is only read-modified-written under the exclusive mkdir lock
// lab/locks/pool.lock; stale locks are detected by pid liveness. Containers are tx2-<lane>-<slot>
// with named volumes tx2-<lane>-<slot>-data (virtiofs bind mounts are slow for databases); only
// the small read-only config file is bind-mounted.
// Rejected: docker compose per slot (project labels and a second config source of truth);
// a daemon (no process to babysit with at most 10 agents).
import { stageDatomicContext, verifiedTree, verifyDatomicContext } from './datomic-context.mjs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  CONFIG_DIR, DOCKER_HOST, ENGINE_DIR, LabError, POOL_FILE, dockerArgs, OWNER_FORMAT, REPO, admission, appendEvent, atomicJson, checkFollowerConfig,
  containersOnVolume, cpusetOverlap, defaultHolder, docker, dockerStats, fail, fmtBytes, inspect, listTx2Containers, loadSlots, main, now,
  parseArgs, parseCpuset, readJson, readOwner, reconcile, sha256, sleep, slotInfo, vmDisk, volumeBytes, volumeGuard, withPool, sha256File,
} from './lib.mjs';
import { readMeasureLease } from './heavy-lock.mjs';
import { datomicRuntime, javaCompatibility, readVariantReceipt } from '../config/datomic/runtime.mjs';
import { launchOptions } from '../experiments/EXP-DX1/jvm1/launch.mjs';

// [EXP-M01] Why (R22 section 3; RULINGS Q60c): a `--cpus 2` quota is itself a noise source on this host (the busiest
// slot used 1.9 cores while 77% of its 100 ms CFS periods were throttled). A slot with "regime": "cpuset" gets a
// cpuset of `cpus` vCPUs and no CFS quota (`--cpuset-cpus`, set at creation because a running JVM does not re-read
// its CPU count). Quota slots keep their exact effective config, so their config hash and running containers are
// untouched. Rejected: `docker update --cpuset-cpus` on running containers (the JVM keeps its old CPU count) and
// a smaller `--cpu-period` (mitigation only).
export const cpuList = text => {
  const out = new Set();
  for (const part of String(text ?? '').split(',').map(x => x.trim()).filter(Boolean)) {
    const [a, b] = part.split('-').map(Number);
    for (let c = a; c <= (b ?? a); c++) out.add(c);
  }
  return out;
};
export const regimeOf = info => info.regime ?? 'quota';

// [EXP-M01R] Why: main added follower and Datomic reservations after M01; every admission must honor the same lease. Rejected: guarding only writer up (allows new neighbors during a duet).
function scorecardOutput(options, info) {
  const output = options['scorecard-output'];
  const holder = process.env.DX_V01_MAC_HOLDER ?? 'DX-V01';
  const image = holder === 'DX-RD1' ? /^tx2-dxthin-rd1:[a-f0-9]{16}$/ : /^tx2-dxthin-managed:/;
  if (process.platform !== 'darwin' || !['DX-V01', 'DX-THIN1', 'DX-RD1'].includes(holder) || options.holder !== holder ||
      info.lane !== 'datomic' || info.mode !== 'exclusive' ||
      !process.env.TX2_EXCLUSIVE_VOLUME_ID || !image.test(info.laneConf.image) ||
      typeof output !== 'string' || !output.startsWith(path.join(REPO, 'runs', 'DX-V01') + path.sep) ||
      fs.realpathSync(output) !== output || !fs.statSync(output).isDirectory())
    fail('REFUSED', 'Scorecard fixture needs its exclusive compact image, private volume and output');
  return output;
}

export function assertMeasureAdmission(holder) {
  const lease = readMeasureLease();
  if (lease && !lease.stale && lease.holder !== holder)
    throw new LabError('REFUSED', `pool admission is frozen by the measurement lease of "${lease.holder}" (${lease.label}) since ${lease.at}`);
}

/**
 * The read-only follower of an XTDB slot (EXP-X05): its own container, port and memory cap; the slot's
 * volume, lock and holder. Port is the slot port + portOffset (5471-5473 -> 5481-5483), checked like a slot port.
 */
export function followerInfo(config, info, opts = {}) {
  const conf = config.lanes.xtdb?.follower;
  if (info.lane !== 'xtdb' || !conf) fail('USAGE', 'followers exist only for the xtdb lane (slots.json lanes.xtdb.follower)');
  const port = info.port + conf.portOffset;
  // --follower-profile NAME swaps memory cap, JVM options and config file for a named smaller footprint (slots.json profiles).
  const profileName = opts['follower-profile'] ?? null;
  const profile = profileName ? conf.profiles?.[profileName] : {};
  if (!profile) fail('USAGE', `unknown follower profile ${profileName}; slots.json has ${Object.keys(conf.profiles ?? {}).join(', ') || 'none'}`);
  if (config.forbiddenPorts.includes(port)) fail('CONFIG', `Port ${port} is forbidden`);
  for (const range of config.reservedPortRanges) if (port >= range.from && port <= range.to) fail('CONFIG', `Port ${port} belongs to ${range.owner}`);
  return {
    ...info, regime: 'quota', cpuset: undefined, role: 'follower', writer: info.container, container: `${info.container}-ro`, port,
    endpoint: info.laneConf.urlTemplate.replace('{port}', String(port)), memBytes: profile.memBytes ?? conf.memBytes, cpus: conf.cpus,
    javaOpts: profile.javaOpts ?? conf.javaOpts, profile: profileName,
    volumeMode: conf.volumeMode, configFile: path.join(CONFIG_DIR, profile.configFile ?? conf.configFile), configSource: profile.configFile ?? conf.configFile, diskForecastBytes: 0,
    cpusetCpus: opts['cpuset-cpus'] ? parseCpuset(opts['cpuset-cpus'], config.vm.cpus).join(',') : null,
  };
}

/**
 * Refuse unless volumeGuard passes on the config bytes this container will mount (R19 1.1: no second
 * read-write process on a Local log). Run before any destructive step and again right before docker
 * run/start, so a container that appeared in between is still seen. XTDB lane only: the hazard is the
 * XTDB Local log, and the QLever start path (chown init container) is left exactly as it was.
 */
export function assertSingleWriter(info, eff) {
  if (info.lane !== 'xtdb') return null;
  const verdict = volumeGuard({ volume: info.volume, container: info.container, configText: fs.readFileSync(eff.files.config, 'utf8'), mountedBy: containersOnVolume(info.volume) });
  if (!verdict.ok) fail('REFUSED', verdict.reason);
  return verdict;
}

// [EXP-DA00] Why: source-relative byte manifests bind image and gateway; reject tag drift. Rejected: trusting a mutable local tag.
export function datomicTree(dir) {
  return verifiedTree(dir);
}
export function datomicSources(root = CONFIG_DIR) {
  const config = datomicTree(path.join(root, 'lab/config/datomic'));
  const gateway = datomicTree(path.join(root, 'packages/datomic/gateway'));
  const codec = { path: 'codec-spec.json', bytes: fs.statSync(path.join(root, 'packages/datomic/src/codec-spec.json')).size,
    sha256: sha256File(path.join(root, 'packages/datomic/src/codec-spec.json')) };
  return { config, gateway, codec, sha256: sha256(JSON.stringify({ config, gateway, codec })) };
}
function assertDatomicImage(info) {
  if (info.laneConf.variant) {
    const receipt = info.laneConf.variant;
    const expected = sha256(JSON.stringify({ sources: receipt.sources, distribution: receipt.distribution, runtime: receipt.runtime }));
    const image = JSON.parse(docker(['image', 'inspect', receipt.imageId]))[0];
    if (expected !== receipt.buildInputsSha256 || image.Id !== receipt.imageId
      || image.Config.Labels?.['tx2.build-inputs-sha256'] !== expected
      || image.Config.Labels?.['tx2.java-major'] !== receipt.runtime.major
      || image.Config.Labels?.['tx2.java-base'] !== receipt.runtime.base
      || datomicSources(REPO).sha256 !== receipt.sourceInputsSha256)
      fail('REFUSED', 'Datomic variant image, Java or source differs from its build receipt');
    return image;
  }
  const out = docker(['image', 'inspect', info.laneConf.image], { allowFail: true });
  const image = out && JSON.parse(out)[0];
  if (!image || !info.laneConf.imageId || image.Id !== info.laneConf.imageId)
    fail('REFUSED', 'Datomic local image id differs from slots.json; run engine.mjs build --lane datomic');
  if (image.Config.Labels?.['tx2.build-inputs-sha256'] !== info.laneConf.buildInputsSha256 || datomicSources().sha256 !== info.laneConf.sourceInputsSha256)
    fail('REFUSED', 'Datomic image build inputs differ from current source; rebuild and review the new pin');
  return image;
}
function datomicDiskFloor() {
  const disk = fs.statfsSync(REPO);
  if (disk.bavail * disk.bsize < 5 * 1024 ** 3) fail('REFUSED', 'Host free disk below 5 GiB');
}
async function buildDatomic(config, opts) {
  datomicDiskFloor();
  const runtime = datomicRuntime();
  const isolated = opts['variant-receipt'];
  if (isolated) {
    // [DX-ACT8] Why: a private Java 21 image built from this checkout, so a toy run can prove which gateway bytes it ran.
    // Rejected: moving the shared tag or appending a build event (every other builder's next run would start on it).
    if (!['DX-JVM1', 'DX-CHK1', 'DX-THIN1', 'DX-ACT8', 'DX-ACT10', 'DX-LR2'].includes(opts.holder) || fs.existsSync(isolated))
      fail('REFUSED', 'An isolated JVM build requires the assigned holder and a fresh receipt path');
    // [DX-JVM1] Why: this image build reserves no engine slot and finishes under its ordinary heavy token.
    // Rejected: checking slot admission again after the build has a token (races a pending lease drain).
  } else if (runtime.major !== '21') {
    fail('REFUSED', 'Build the alternate JRE with --variant-receipt and a private tag');
  }
  const root = isolated ? REPO : CONFIG_DIR;
  const download = '/Users/sam/Claude/Projects/triplex-db-2/downloads/datomic-pro-1.0.7745';
  const zip = path.join(download, 'datomic-pro-1.0.7745.zip');
  const dist = path.join(download, 'extracted/datomic-pro-1.0.7745');
  const verification = readJson(path.join(root, 'lab/config/datomic/verification.json'));
  if (sha256File(zip) !== verification.zipSha256) fail('REFUSED', 'Datomic zip checksum differs');
  const peer = path.join(dist, 'peer-1.0.7745.jar');
  const sums = fs.readFileSync(path.join(root, 'lab/config/datomic/SHA256SUMS'), 'utf8');
  if (!sums.includes(`${sha256File(peer)}  peer-1.0.7745.jar`)) fail('REFUSED', 'Datomic extracted peer checksum differs');
  const check = spawnSync('python3', ['-c', `import hashlib,pathlib,sys,zipfile
root=pathlib.Path(sys.argv[2]); archive=zipfile.ZipFile(sys.argv[1]); prefix='datomic-pro-1.0.7745/'
expected={n[len(prefix):]:hashlib.sha256(archive.read(n)).hexdigest() for n in archive.namelist() if n.startswith(prefix) and not n.endswith('/')}
actual={str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob('*') if f.is_file()}
assert actual==expected, 'Extracted Datomic bytes differ from the pinned ZIP'
`, zip, dist], { encoding: 'utf8' });
  if (check.status !== 0) fail('REFUSED', `Datomic extraction verification failed: ${check.stderr}`);
  const gpg = spawnSync('gpg', ['--homedir', path.join(download, 'gnupg'), '--status-fd', '1', '--verify', path.join(root, 'lab/config/datomic/peer.jar.asc'), peer], { encoding: 'utf8' });
  if (gpg.status !== 0 || !gpg.stdout.includes(`VALIDSIG ${verification.fingerprint} `)) fail('REFUSED', 'Datomic peer signature failed');
  const sources = datomicSources(root);
  const distribution = datomicTree(dist);
  const buildInputsSha256 = sha256(JSON.stringify({ sources, distribution, ...(isolated ? { runtime } : {}) }));
  // [DX-CHK1] Why: keep JVM test images and cleanup owned by the combined gate.
  // Rejected: retagging or removing the JVM1 builder's existing image.
  const holder = isolated && opts.holder !== 'DX-JVM1' ? opts.holder : undefined;
  const tag = isolated ? (holder === 'DX-THIN1' ? 'tx2-dxthin-jre' : holder === 'DX-ACT8' ? 'tx2-dxact8-jre' : holder === 'DX-ACT10' ? 'tx2-dxact10-jre' : holder === 'DX-LR2' ? 'tx2-dxlr2-jre' : holder ? 'tx2-dxchk1-jre' : 'tx2-dxjvm1-jre') + runtime.major + ':' + buildInputsSha256.slice(0, 16) : config.lanes.datomic.image;
  const parent = path.join(ENGINE_DIR, 'datomic-build');
  fs.mkdirSync(parent, { recursive: true });
  const context = path.join(parent, `${buildInputsSha256}-${process.pid}-${Date.now()}`);
  try {
    return finishDatomicBuild(config, { context, distribution, dist, gpg, holder, isolated, root, runtime, sources, tag, verification, buildInputsSha256 });
  } finally {
    // [DX-JVM1] Why: stage verified files for this build only. Rejected: retaining a second Datomic distribution for every private build.
    if (isolated) fs.rmSync(context, { recursive: true, force: true });
  }
}

function finishDatomicBuild(config, { context, distribution, dist, gpg, holder, isolated, root, runtime, sources, tag, verification, buildInputsSha256 }) {
  const fileInput = (source, destination, file) => ({ source, destination, manifest: [{ ...file, path: '' }] });
  const staged = stageDatomicContext(context, [
    { source: dist, destination: 'datomic', manifest: distribution },
    { source: path.join(root, 'lab/config/datomic'), destination: 'config', manifest: sources.config },
    { source: path.join(root, 'packages/datomic/gateway'), destination: 'gateway', manifest: sources.gateway },
    fileInput(path.join(root, 'packages/datomic/src/codec-spec.json'), 'gateway/codec-spec.json', sources.codec),
    fileInput(path.join(root, 'lab/config/datomic/Dockerfile'), 'Dockerfile', sources.config.find(f => f.path === 'Dockerfile')),
  ]);
  // [EXP-DA01] Why: ZIP extraction omits executable mode bits; only verified bin files receive the documented 0755 transform. Rejected: preserving arbitrary host executable bits.
  for (const name of fs.readdirSync(path.join(context, 'datomic/bin')))
    if (fs.statSync(path.join(context, 'datomic/bin', name)).isFile()) fs.chmodSync(path.join(context, 'datomic/bin', name), 0o755);
  verifyDatomicContext(context, staged);
  const dockerConfig = path.join(ENGINE_DIR, 'datomic-docker-config');
  const buildxConfig = path.join(ENGINE_DIR, 'datomic-buildx');
  fs.mkdirSync(dockerConfig, { recursive: true });
  fs.mkdirSync(buildxConfig, { recursive: true });
  const result = spawnSync('docker', dockerArgs(['build', '--platform', 'linux/arm64', '--build-arg', `BUILD_INPUTS_SHA256=${buildInputsSha256}`, ...['DATOMIC_BASE=' + runtime.base, 'DATOMIC_JAVA_MAJOR=' + runtime.major, 'DATOMIC_JAVA_VERSION=' + runtime.version].flatMap(arg => ['--build-arg', arg]), ...(holder ? ['--label', 'tx2.lab-holder=' + holder] : []), '-t', tag, context]), { stdio: 'inherit', env: { ...process.env, DOCKER_CONFIG: dockerConfig, BUILDX_CONFIG: buildxConfig } });
  if (result.status !== 0) fail('DOCKER', 'Datomic image build failed');
  if (sources.sha256 !== datomicSources(root).sha256) fail('REFUSED', 'Datomic source changed during build; image not pinned');
  const image = JSON.parse(docker(['image', 'inspect', tag]))[0];
  if (image.Config.Labels?.['tx2.java-major'] !== runtime.major || image.Config.Labels?.['tx2.java-base'] !== runtime.base
    || image.Config.Labels?.['tx2.build-inputs-sha256'] !== buildInputsSha256)
    fail('REFUSED', 'Built image labels do not match the exact Java and input bytes');
  if (isolated) {
    atomicJson(isolated, { imageId: image.Id, imageSize: image.Size, buildInputsSha256,
      sourceInputsSha256: sources.sha256, tag, runtime, context, staged, sources, distribution, verification, ...(holder ? { holder } : {}),
      gpg: { stdout: gpg.stdout, stderr: gpg.stderr } }, { exclusive: true });
    console.log(JSON.stringify({ imageId: image.Id, runtime, receipt: isolated }));
    return;
  }
  Object.assign(config.lanes.datomic, { imageId: image.Id, buildInputsSha256, sourceInputsSha256: sources.sha256 });
  // Update Datomic keys only, preserving existing lane configuration bytes.
  const slotsFile = path.join(root, 'lab/config/slots.json');
  let text = fs.readFileSync(slotsFile, 'utf8');
  for (const key of ['imageId', 'buildInputsSha256', 'sourceInputsSha256']) {
    const value = config.lanes.datomic[key];
    const start = text.indexOf('"datomic":');
    const end = text.indexOf('\n  },\n  "slots"', start);
    let section = text.slice(start, end);
    const pattern = new RegExp(`"${key}": (?:null|"[^"]*")`);
    if (pattern.test(section)) section = section.replace(pattern, `"${key}": "${value}"`);
    else section = section.replace(/\n    }$/, `,\n      "${key}": "${value}"\n    }`);
    text = text.slice(0, start) + section + text.slice(end);
  }
  fs.writeFileSync(slotsFile, text);
  const receipt = { imageId: image.Id, imageSize: image.Size, buildInputsSha256, sourceInputsSha256: sources.sha256, context, staged, sources, distribution, verification, gpg: { stdout: gpg.stdout, stderr: gpg.stderr } };
  atomicJson(path.join(context, 'build-receipt.json'), receipt);
  appendEvent({ event: 'datomic-build', imageId: image.Id, buildInputsSha256 });
  console.log(JSON.stringify({ ...config.lanes.datomic, imageSize: image.Size, receipt: path.join(context, 'build-receipt.json') }, null, 2));
}

function removeJvmImage(opts) {
  if (!['DX-JVM1', 'DX-CHK1', 'DX-THIN1', 'DX-ACT8', 'DX-ACT10', 'DX-LR2'].includes(opts.holder) || typeof opts['variant-receipt'] !== 'string')
    fail('USAGE', 'JVM image removal requires the assigned holder and a variant receipt');
  const runtime = datomicRuntime(readJson(opts['variant-receipt']).runtime?.major);
  const receipt = readVariantReceipt(opts['variant-receipt'], runtime);
  if ((receipt.holder ?? 'DX-JVM1') !== opts.holder) fail('OWNERSHIP', 'Variant receipt belongs to a different holder');
  const raw = docker(['image', 'inspect', receipt.imageId], { allowFail: true });
  if (!raw) return;
  const [image] = JSON.parse(raw);
  const labels = image.Config.Labels;
  const tags = image.RepoTags ?? [];
  const privateRepository = receipt.tag.split(':')[0];
  // [DX-JVM1] Why: only remove the private image pinned by this receipt. Rejected: pruning dangling images or forcing removal from another owner's containers.
  if (image.Id !== receipt.imageId || tags.some(tag => tag !== receipt.tag)
    || image.RepoDigests?.some(digest => digest.split('@')[0] !== privateRepository)
    || (receipt.holder && labels?.['tx2.lab-holder'] !== receipt.holder)
    || labels?.['tx2.java-major'] !== runtime.major || labels?.['tx2.java-base'] !== runtime.base
    || labels?.['tx2.build-inputs-sha256'] !== receipt.buildInputsSha256)
    fail('REFUSED', `Image ${receipt.imageId} does not belong to the private JVM variant receipt (tags: ${tags.length}, digests: ${image.RepoDigests?.length ?? 0})`);
  if (docker(['ps', '-aq', '--filter', 'ancestor=' + image.Id])) fail('REFUSED', 'The private image still has a container');
  docker(['image', 'rm', tags[0] ?? image.Id]);
  if (docker(['image', 'inspect', image.Id], { allowFail: true })) fail('ENGINE', 'The private JVM image remains');
  console.log(JSON.stringify({ imageId: image.Id, removed: true }));
}
async function selftestDatomic(config, opts) {
  datomicDiskFloor();
  const info = slotInfo(config, 'datomic', 'dev');
  const image = assertDatomicImage(info);
  const name = 'tx2-datomic-selftest';
  // [DX-W1] Why: charge indexed diagnostic seeds against the same disk ledger as every other builder.
  // Rejected: letting an ephemeral SQL database inherit a zero-byte forecast.
  const scratchGiB = Number(opts['scratch-gib'] ?? 0);
  if (!Number.isSafeInteger(scratchGiB) || scratchGiB < 0 || scratchGiB > 16) fail('USAGE', 'invalid selftest scratch GiB');
  const holder = defaultHolder(opts);
  // [EXP-DA00] Why: ephemeral tests consume real pool capacity. Rejected: unaccounted docker run --rm.
  await withPool(async ledger => {
    assertMeasureAdmission(holder);
    const all = listTx2Containers({ all: true });
    reconcile(ledger, all);
    if (ledger.reservations.some(e => e.container === name) || inspect(name)) fail('REFUSED', 'Datomic selftest already owned/running');
    const request = { container: name, memBytes: 1.5 * 1024 ** 3, diskForecastBytes: scratchGiB * 1024 ** 3 };
    const verdict = admission({ config, reservations: ledger.reservations, running: all, request, diskUsedBytes: vmDisk(config).usedBytes });
    if (!verdict.ok) fail('REFUSED', `pool refuses selftest: ${verdict.reasons.join('; ')}`);
    ledger.reservations.push({ ...request, holder, lane: 'datomic', slot: 'selftest', cpus: 1, pid: process.pid, state: 'starting', reservedAt: now() });
    appendEvent({ event: 'reserved', container: name, holder });
  });
  try {
    const result = spawnSync('docker', dockerArgs(['run', '--rm', '--name', name, '--network', 'none', '--memory', String(1.5 * 1024 ** 3), '--memory-swap', String(1.5 * 1024 ** 3), '--cpus', '1', ...(scratchGiB ? ['-e', 'TX2_DIAGNOSTIC_SCRATCH_GIB=' + scratchGiB] : []), '--label', 'tx2.managed-by=lab/bin/engine.mjs', '--label', `tx2.holder=${holder}`, image.Id, 'selftest']), { stdio: 'inherit' });
    if (result.status !== 0) fail('ENGINE', 'Datomic selftest failed');
    appendEvent({ event: scratchGiB ? 'datomic-diagnostic-exited' : 'datomic-selftest-pass', imageId: info.laneConf.imageId });
  } finally {
    if (inspect(name)) fail('ENGINE', 'Selftest container remains; reservation retained');
    await withPool(async ledger => { ledger.reservations = ledger.reservations.filter(e => e.container !== name); });
    appendEvent({ event: 'released', container: name, holder });
  }
}

// [DX-W1] Why: release only a staged image in the calling experiment's namespace after its slots close.
// Rejected: a forced removal or pruning the lab VM's shared image cache.
async function removeThinImage(config, opts) {
  const scorecard = opts.holder === 'DX-V01';
  if ((!scorecard && !['DX-THIN1', 'DX-PREP1', 'DX-REAL1', 'DX-RD1', 'DX-CHK1', 'DX-W1', 'DX-JVM1'].includes(opts.holder)) || !opts['image-id'])
    fail('USAGE', 'Image removal needs the assigned holder and exact image id');
  if (scorecard) {
    // [DX-V01] Why: retire only the scorecard's exact staged builds while rotating its two-image budget.
    // Rejected: taking the thin holder identity or pruning a shared cache.
    const root = fs.realpathSync(CONFIG_DIR);
    if (!root.startsWith(path.join(REPO, 'runs', 'DX-V01') + path.sep))
      fail('REFUSED', 'The scorecard build configuration must belong to its worktree');
    const log = fs.readFileSync(path.join(root, 'build.log'), 'utf8');
    const built = JSON.parse(log.slice(log.indexOf('{\n')));
    if (built.imageId !== opts['image-id'] || built.image !== config.lanes.datomic.image)
      fail('REFUSED', 'The scorecard image differs from its build record');
  }
  const info = slotInfo(config, 'datomic', 'dev');
  const tag = info.laneConf.image;
  // [DX-PREP1] Why: a diagnostic retry can discard its exact staged image after the slot exits.
  // Rejected: pruning the image store shared with other builders.
  const ownedTag = {
    'DX-CHK1': /^tx2-datomic:dx-chk1-rolling-[a-f0-9]{8}$/,
    'DX-REAL1': /^tx2-dxthin-managed:real1-[a-f0-9]{16}$/,
    'DX-THIN1': /^tx2-dxthin-(?:managed|native):[a-f0-9]{15,16}$/,
    'DX-V01': /^tx2-dxthin-(?:managed|native):[a-f0-9]{15,16}$/,
    'DX-PREP1': /^tx2-datomic:dx-prep1-(?:lookup-profile|subject-recovery|subject-native-suite)$/,
    'DX-RD1': /^(?:tx2-datomic:dx-rd1-fresh-reads|tx2-dxthin-rd1:[a-f0-9]{16})$/,
     'DX-W1': /^tx2-datomic:dx-w1-[a-z0-9-]+-[a-f0-9]{8}$/,
    // [DX-JVM1] Why: the start-up read gate retires its one staged image after the slot exits.
    'DX-JVM1': /^tx2-datomic:dx-jvm1-startup-read$/,
  }[opts.holder];
  if (!ownedTag.test(tag)) fail('REFUSED', 'Only the holder’s staged image tags may be removed');
  if (info.laneConf.imageId !== opts['image-id']) fail('REFUSED', 'The staged configuration is pinned to a different image');
  await withPool(async ledger => {
    assertMeasureAdmission(opts.holder);
    if (scorecard && !docker(['image', 'inspect', tag], { allowFail: true })) {
      console.log(JSON.stringify({ tag, alreadyAbsent: true }));
      return;
    }
    const image = assertDatomicImage(info);
    if (ledger.reservations.some(r => r.holder === opts.holder)) fail('REFUSED', 'Release the holder’s reservations first');
    const users = docker(['ps', '-a', '--filter', 'ancestor=' + image.Id, '--format', '{{.ID}}']);
    if (users.trim()) fail('REFUSED', 'The pinned image still has a container');
    docker(['image', 'rm', tag]);
    if (docker(['image', 'inspect', tag], { allowFail: true })) fail('ENGINE', 'The staged tag remains');
    appendEvent({ event: 'datomic-staged-image-removed', holder: opts.holder, imageId: image.Id, tag });
    console.log(JSON.stringify({ tag, imageId: image.Id, removed: true }));
  });
}

function recordDatomicJvms(info, eff) {
  if (info.lane !== 'datomic') return;
  const m = inspect(info.container);
  if (!m?.State.Running || m.Image !== eff.effective.imageId
    || m.Config.Labels?.['tx2.config-sha256'] !== eff.sha256)
    fail('REFUSED', 'Datomic runtime identity differs from the launch');
  // [DX-V01] Why: the admitted compact Mac fixture starts JVMs through thin1/slot.ts.
  // Rejected: reading standard-launcher role logs from a fixture that does not produce them.
  if (info.scorecardOutput || (m.Config.Labels?.['tx2.holder'] === 'DX-REAL1' &&
      /^tx2-dxthin-managed:real1-[a-f0-9]{16}$/.test(info.laneConf.image))) {
    process.stderr.write('[lab] Compact Mac fixture: standard-launcher JVM flag readback is unavailable\n');
    return;
  }
  const out = fs.mkdtempSync(path.join(path.dirname(eff.files.entrypoint), 'jvm-'));
  const roles = ['tx', 'gw-w', ...(eff.effective.readerGateway ? ['gw-r'] : [])];
  for (const role of roles) {
    execFileSync('bash', [path.join(REPO, 'lab/experiments/EXP-DX1/jvm1/readback.sh'), m.Id, out, role, 'shared'],
      { env: { ...process.env, DOCKER_HOST: process.env.TX2_DOCKER_HOST ?? DOCKER_HOST }, timeout: 15_000 });
  }
  atomicJson(path.join(out, 'identity.json'), {
    configSha256: eff.sha256, id: m.Id, image: m.Image, startedAt: m.State.StartedAt, roles
  });
  process.stderr.write(`[lab] JVM final flags: ${out}\n`);
}

/** Effective engine configuration: the bytes the container actually runs with. */
export function effectiveConfig(config, info) {
  const dir = path.join(ENGINE_DIR, `${info.lane}-${info.slot}${info.role === 'follower' ? '-ro' : ''}`);
  fs.mkdirSync(dir, { recursive: true });
  // [EXP-X05] A cpuset joins the effective config only when given, so every existing slot keeps its hash.
  const pin = info.cpusetCpus ? { cpusetCpus: info.cpusetCpus } : {};
  if (info.role === 'follower') {
    const yaml = fs.readFileSync(info.configFile);
    const file = path.join(dir, 'config.yaml');
    fs.writeFileSync(file, yaml);
    const effective = {
      lane: 'xtdb', slot: info.slot, role: 'follower', follows: info.writer, ...(info.profile ? { profile: info.profile } : {}), image: info.laneConf.image, configSource: info.configSource,
      configYamlSha256: sha256(yaml), env: { JDK_JAVA_OPTIONS: info.javaOpts }, memBytes: info.memBytes, cpus: info.cpus, ...pin,
      publish: `127.0.0.1:${info.port}:5432`, volume: `${info.volume}:/var/lib/xtdb${info.volumeMode === 'ro' ? ':ro' : ''}`, cmd: ['-f', '/etc/xtdb/config.yaml'],
      health: 'wget -q -O /dev/null http://127.0.0.1:8080/healthz/alive',
    };
    return { effective, sha256: sha256(JSON.stringify(effective)), files: { config: file } };
  }
  if (info.lane === 'xtdb') {
    // Unchanged repo xtdb-config.yaml (pgwire 5432, healthz 8080, local log and storage under
    // /var/lib/xtdb, 512 MiB memory cache). Heap and direct memory come from the slot.
    const yaml = fs.readFileSync(path.join(CONFIG_DIR, 'xtdb-config.yaml'));
    const file = path.join(dir, 'config.yaml');
    fs.writeFileSync(file, yaml);
    const effective = {
      lane: 'xtdb', slot: info.slot, image: info.laneConf.image, configYamlSha256: sha256(yaml),
      env: { JDK_JAVA_OPTIONS: info.javaOpts }, memBytes: info.memBytes, cpus: info.cpus, ...pin,
      publish: `127.0.0.1:${info.port}:5432`, volume: `${info.volume}:/var/lib/xtdb`, cmd: ['-f', '/etc/xtdb/config.yaml'],
      health: 'wget -q -O /dev/null http://127.0.0.1:8080/healthz/alive',
      ...cpusetFields(info),
    };
    return { effective, sha256: sha256(JSON.stringify(effective)), files: { config: file } };
  }
  if (info.lane === 'datomic') {
    const runtime = info.laneConf.variant?.runtime ?? datomicRuntime('21');
    const root = info.laneConf.variant ? REPO : CONFIG_DIR;
    const sources = datomicSources(root);
    const transactor = path.join(dir, 'transactor.properties');
    const entrypoint = path.join(dir, 'entrypoint.sh');
    const jvm = (role, options, cpus, control) => launchOptions(role, parseCpuset(cpus, config.vm.cpus).length,
      options + ' ' + javaCompatibility(runtime.major).join(' '), control);
    fs.copyFileSync(path.join(root, 'lab/config/datomic/transactor.properties'), transactor);
    // [DX-JVM1] Why: bind the launch script separately while keeping the legacy Java 21 image source pin.
    // Rejected: modifying the resident config or mounting the canonical uninstrumented script.
    // [DX-INT1] Why: the compact scorecard uses the verified entrypoint in its own staged context.
    // Rejected: replacing its SQL stack with the standard one-gateway launch.
    const entryRoot = /^tx2-dxthin-(?:managed|rd1):/.test(info.laneConf.image) ? root : REPO;
    fs.copyFileSync(path.join(entryRoot, 'lab/config/datomic/entrypoint.sh'), entrypoint);
    let reader, readerGateway;
    if (info.readerPort !== undefined) {
      const p = info.readerPort;
      if (info.mode !== 'exclusive' || !Number.isInteger(p) || p < 1024 || p > 65535
        || config.forbiddenPorts.includes(p)
        || Object.values(config.slots).some(lane => Object.values(lane).some(s => s.port === p))
        || config.reservedPortRanges.some(r => p >= r.from && p <= r.to))
        fail('CONFIG', 'Invalid dedicated Datomic reader port');
      const pcs = parseCpuset(info.readerCpus, config.vm.cpus);
      if (!info.cpusetCpus || !info.readerOpts || pcs.some(c => !parseCpuset(info.cpusetCpus, config.vm.cpus).includes(c))
        || cpusetOverlap(info.readerCpus, info.txCpus, config.vm.cpus).length
        || cpusetOverlap(info.readerCpus, info.gwCpus, config.vm.cpus).length)
        fail('CONFIG', 'Dedicated Datomic reader requires its own CPUs inside the slot cap');
      reader = path.join(dir, 'dedicated-reader.clj');
      // [DX-STG1] Why: use a separate peer JVM and heap against the identical
      // transactor. Rejected: claiming a second connection isolates gateway GC.
      fs.copyFileSync(new URL('../config/datomic/dedicated-reader.clj', import.meta.url), reader);
      let script = fs.readFileSync(entrypoint, 'utf8');
      if (!script.includes('wait -n "$tx" "$gw" || true')) fail('CONFIG', 'Unknown Datomic slot launcher');
      script = script.replace("gw=''", "gw=''\nreader=''")
        .replace('kill "$tx" 2>/dev/null', '[[ -z "$reader" ]] || kill "$reader" 2>/dev/null || true; kill "$tx" 2>/dev/null')
        .replace('wait -n "$tx" "$gw" || true', [
          'DATOMIC_JAVA_OPTS="$READER_JAVA_OPTS $jvm_flags -Dtriplex.jvm.role=gw-r" taskset -c "$READER_CPUS" bin/run -i /config/dedicated-reader.clj > >(tee "$jvm_dir/gw-r.log") 2>&1 &',
          'reader=$!',
          'wait -n "$tx" "$gw" "$reader" || true',
        ].join('\n'));
      fs.writeFileSync(entrypoint, script);
      const gc = role => ' -Xlog:gc*,safepoint:file=/data/log/' + role + '-gc.log:time,uptimemillis,tags:filecount=0';
      readerGateway = {
        port: p, publish: `127.0.0.1:${p}:8081`, cpus: info.readerCpus,
        opts: jvm('gw-r', info.readerOpts, info.readerCpus) + gc('reader'), writerGc: gc('writer'),
        source: sha256(body), entrypoint: sha256(script),
      };
    }
    let trace;
    if (info.traceRun) {
      if (info.mode !== 'exclusive' || !/^[a-z0-9-]{8,60}$/.test(info.traceRun) || !/^[a-f0-9]{40}$/.test(info.traceSource))
        fail('CONFIG', 'A trace requires a named exclusive run and its committed source');
      const traceDir = path.join(REPO, 'runs', 'engine-traces', info.traceRun);
      if (fs.realpathSync(traceDir) !== traceDir) fail('CONFIG', 'Trace directory must be inside this checkout');
      let script = fs.readFileSync(entrypoint, 'utf8');
      for (const [cpus, role] of [['TX_CPUS', 'tx'], ['GW_CPUS', 'gateway']]) {
        const prefix = 'taskset -c "$' + cpus + '"';
        if (script.split(prefix).length !== 2) fail('CONFIG', 'Unknown Datomic JVM launch site');
        script = script.replace(prefix, 'TRIPLEX_TRACE_PROCESS=' + role + ' TRIPLEX_TRACE_JFR=' + (role === 'tx' ? '1' : '0') + ' ' + prefix);
      }
      fs.writeFileSync(entrypoint, script);
      // [DX-STG1] Why: the two JVMs in a local slot need separate clock-bound records for a real submit-to-function interval. Rejected: charging peer response or socket time to the transaction queue.
      trace = { dir: traceDir, run: info.traceRun, source: info.traceSource, entrypoint: sha256(script) };
    }
    const effective = {
      lane: 'datomic', javaMajor: runtime.major, slot: info.slot, image: info.laneConf.image, imageId: info.laneConf.imageId,
      buildInputsSha256: info.laneConf.buildInputsSha256, sourceInputsSha256: sources.sha256,
      gatewaySourceSha256: sha256(JSON.stringify(sources.gateway)), configMountMode: 'ro',
      entrypointSha256: sha256File(entrypoint),
      transactorOpts: jvm('tx', info.transactorOpts, info.txCpus) + (trace ? ' -XX:StartFlightRecording=name=triplex,settings=/opt/gateway/trace.jfc,dumponexit=false,maxsize=32m -Ddatomic.metricsCallback=triplex.gateway.trace/metrics' : ''), gatewayOpts: jvm('gw-w', info.gatewayOpts, info.gwCpus, info.slot === 'dev' ? 'serial' : 'default') + (readerGateway?.writerGc ?? ''),
      ...(readerGateway ? { readerGateway } : {}),
      ...(trace ? { trace } : {}),
      ...(info.scorecardOutput ? { scorecardOutput: info.scorecardOutput } : {}),
      txCpus: info.txCpus, gwCpus: info.gwCpus, profile: info.slot === 'dev' ? 'dev' : 'exclusive',
      memBytes: info.memBytes, cpus: info.cpus, ...pin,
      publish: `127.0.0.1:${info.port}:8080`, volume: `${info.volume}:/data`,
      health: `bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080; printf "GET /health HTTP/1.0\\r\\n\\r\\n" >&3; head -n 1 <&3 | grep -q "HTTP/1.[01] 200"'`,
    };
    if (cpusetOverlap(info.txCpus, info.gwCpus, config.vm.cpus).length) fail('CONFIG', 'Datomic JVM cpusets overlap');
    if (info.cpusetCpus) {
      const allowed = parseCpuset(info.cpusetCpus, config.vm.cpus);
      for (const cpu of [...parseCpuset(info.txCpus, config.vm.cpus), ...parseCpuset(info.gwCpus, config.vm.cpus)])
        if (!allowed.includes(cpu)) fail('CONFIG', 'Datomic JVM CPUs outside container cpuset');
    }
    return { effective, sha256: sha256(JSON.stringify(effective)), files: { transactor, entrypoint, ...(reader ? { reader } : {}) } };
  }
  // QLever: repo qlever-start.sh with the slot's query memory (-m). Port stays 7019 inside.
  const original = fs.readFileSync(path.join(root, 'qlever-start.sh'), 'utf8');
  if (!/ -m 2G /.test(original)) fail('CONFIG', 'qlever-start.sh no longer has "-m 2G"; update engine.mjs');
  // [EXP-QG1] Why: an exclusive slot can boot an immutable captured index or N-Quads
  // without mutating a running index. Rejected: docker cp over live index files (unsafe).
  const seedFiles = info.qleverSeedDir ? Object.fromEntries(fs.readdirSync(info.qleverSeedDir)
    .filter(name => name === 'seed.nq.gz' || /^triplex\.[a-zA-Z0-9._-]+$/.test(name))
    .sort().map(name => [name, sha256(fs.readFileSync(path.join(info.qleverSeedDir, name)))])) : null;
  if (seedFiles && !seedFiles['seed.nq.gz'] && !seedFiles['triplex.index.pso']) fail('CONFIG', 'seed has neither N-Quads nor a base index');
  const seedDigest = seedFiles ? sha256(JSON.stringify(seedFiles)) : null;
  const seedChecks = seedFiles ? Object.entries(seedFiles).map(([name, hash]) => `${hash}  ${name}`).join('\n') : '';
  const seed = info.qleverSeedDir ? `if [[ -f /data/.qg1-seeded ]]; then
  [[ "$(cat /data/.qg1-seeded)" = "${seedDigest}" ]] || { echo 'seed binding changed' >&2; exit 1; }
else
  [[ ! -f /data/triplex.index.pso ]] || { echo 'seed requires an empty index volume' >&2; exit 1; }
  (cd /seed; sha256sum -c <<'QG1_SUMS'
${seedChecks}
QG1_SUMS
  )
  if [[ -f /seed/seed.nq.gz ]]; then
    cd /data
    printf '%s' '{"num-triples-per-batch":500000}' > /data/qg1-settings.json
    gunzip -c /seed/seed.nq.gz | qlever-index -i triplex -f - -F nq -s /data/qg1-settings.json --stxxl-memory 512M --no-patterns
  else
    cp /seed/triplex.* /data/
  fi
  printf '%s' '${seedDigest}' > /data/.qg1-seeded
fi
` : '';
  const script = original.replace('cd /data\n', `cd /data\n${seed}`).replace(' -m 2G ', ` -m ${info.qleverMemory} `);
  const boundScript = info.qleverSeedDir ? script.replace(' --persist-updates ', ' --rebuild-keep-previous-index-dirs none --persist-updates ') : script;
  const file = path.join(dir, 'start.sh');
  fs.writeFileSync(file, boundScript);
  const effective = {
    ...(info.qleverSeedDir ? { seedDir: info.qleverSeedDir, seedFiles, seedDigest } : {}),
    lane: 'qlever', slot: info.slot, image: info.laneConf.image, startScriptSha256: sha256(boundScript),
    sourceStartScriptSha256: sha256(original), qleverMemory: info.qleverMemory, memBytes: info.memBytes, cpus: info.cpus,
    publish: `127.0.0.1:${info.port}:7019`, volume: `${info.volume}:/data`, volumeInit: 'marker /data/.tx2-volume, chown -R 999:999 /data (image user qlever); no -w (start.sh does cd /data)', entrypoint: ['/bin/bash', '/config/start.sh'],
    health: "curl -fsS -o /dev/null 'http://127.0.0.1:7019/?query=SELECT%20*%20WHERE%20%7B%20%3Fs%20%3Fp%20%3Fo%20%7D%20LIMIT%201'",
    ...cpusetFields(info),
  };
  return { effective, sha256: sha256(JSON.stringify(effective)), files: { startScript: file } };
}

/** Only cpuset slots carry these keys, so a quota slot's effective config (and its sha256) is byte-identical to before. */
function cpusetFields(info) {
  if (regimeOf(info) === 'quota') return {};
  if (regimeOf(info) !== 'cpuset') fail('CONFIG', `${info.lane}-${info.slot}: unknown regime ${info.regime}`);
  const cpus = parseCpuset(info.cpuset, loadSlots().vm.cpus);
  if (info.cpusetCpus && cpusetOverlap(info.cpuset, info.cpusetCpus, loadSlots().vm.cpus).length !== cpus.length) fail('CONFIG', 'measurement and explicit cpusets disagree');
  if (cpus.length !== info.cpus) fail('CONFIG', `${info.lane}-${info.slot}: cpuset "${info.cpuset}" has ${cpuList(info.cpuset).size} vCPUs, cpus is ${info.cpus}`);
  return { regime: 'cpuset', cpuset: info.cpuset };
}

export function runArgs(info, eff, holder) {
  const e = eff.effective;
  const cpu = regimeOf(info) === 'cpuset' ? ['--cpuset-cpus', info.cpuset] : ['--cpus', String(info.cpus)];
  const common = [
    'run', '-d', '--name', info.container, '--restart', 'no',
    '--label', `tx2.lane=${info.lane}`, '--label', `tx2.slot=${info.slot}`, '--label', `tx2.config-sha256=${eff.sha256}`,
    '--label', `tx2.holder=${holder}`, '--label', 'tx2.managed-by=lab/bin/engine.mjs',
    ...(info.role === 'follower' ? ['--label', 'tx2.role=follower', '--label', `tx2.follows=${info.writer}`, '--label', `tx2.follower-profile=${info.profile ?? 'default'}`] : []),
    '--memory', String(info.memBytes), '--memory-swap', String(info.memBytes), ...cpu,
    ...(regimeOf(info) !== 'cpuset' && e.cpusetCpus ? ['--cpuset-cpus', e.cpusetCpus] : []),
    '-p', e.publish, '-v', e.volume,
    '--health-cmd', e.health, '--health-interval', '5s', '--health-timeout', '3s', '--health-start-period', '20s', '--health-retries', '3',
  ];
  if (info.lane === 'datomic')
    return [...common, ...(e.readerGateway ? ['-p', e.readerGateway.publish, '-v', eff.files.reader + ':/config/dedicated-reader.clj:ro', '-e', 'READER_CPUS=' + e.readerGateway.cpus, '-e', 'READER_JAVA_OPTS=' + e.readerGateway.opts] : []), ...(e.trace ? ['-v', e.trace.dir + ':/lab-trace', '-e', 'TRIPLEX_TRACE_DIR=/lab-trace', '-e', 'TRIPLEX_TRACE_LEVEL=summary', '-e', 'TRIPLEX_TRACE_TX_JFR=1', '-e', 'TRIPLEX_TRACE_RUN=' + e.trace.run, '-e', 'TRIPLEX_TRACE_SOURCE=' + e.trace.source, '-e', 'TRIPLEX_TRACE_SLOT=' + info.container] : []), '-v', `${eff.files.transactor}:/config/transactor.properties:ro`, '-v', `${eff.files.entrypoint}:/config/entrypoint.sh:ro`, '-e', `TRANSACTOR_JAVA_OPTS=${e.transactorOpts}`, '-e', `GATEWAY_JAVA_OPTS=${e.gatewayOpts}`,
      ...(e.scorecardOutput ? ['-v', `${REPO}:${REPO}:ro`, '-v', `${e.scorecardOutput}:${e.scorecardOutput}:rw`, '-v', `${info.volume}:/var/tmp`] : []),
      '-e', `TX_CPUS=${e.txCpus}`, '-e', `GW_CPUS=${e.gwCpus}`, '-e', `DATOMIC_PROFILE=${e.profile}`,
      '-e', `GATEWAY_SOURCE_SHA256=${e.gatewaySourceSha256}`, info.laneConf.imageId];
  if (info.lane === 'xtdb')
    return [...common, '-e', `JDK_JAVA_OPTIONS=${info.javaOpts}`, '-v', `${eff.files.config}:/etc/xtdb/config.yaml:ro`, info.laneConf.image, ...e.cmd];
  return [...common, ...(info.qleverSeedDir ? ['-v', `${info.qleverSeedDir}:/seed:ro`] : []), '--platform', 'linux/arm64', '-v', `${eff.files.startScript}:/config/start.sh:ro`, '--entrypoint', '/bin/bash', info.laneConf.image, '/config/start.sh'];
}

const tcpOpen = port => new Promise(resolve => {
  const socket = net.connect({ host: '127.0.0.1', port });
  socket.setTimeout(2000);
  socket.on('connect', () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
  socket.on('timeout', () => { socket.destroy(); resolve(false); });
});

/** Host-side readiness: XTDB container healthz + pgwire port open; QLever answers a SPARQL query. */
export async function probe(info) {
  const c = inspect(info.container);
  if (!c?.State.Running) return { ok: false, why: `container ${c ? c.State.Status : 'absent'}` };
  if (info.lane === 'xtdb') {
    const health = c.State.Health?.Status;
    const open = await tcpOpen(info.port);
    return { ok: health === 'healthy' && open, why: `health=${health} pgwire=${open ? 'open' : 'closed'}` };
  }
  if (info.lane === 'datomic') {
    try {
      const expected = sha256(JSON.stringify(datomicSources(info.laneConf.variant ? REPO : CONFIG_DIR).gateway));
      const peers = [info.endpoint, ...(info.readerPort ? [`http://127.0.0.1:${info.readerPort}`] : [])];
      const results = await Promise.all(peers.map(async endpoint => {
        const response = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(3000) });
        const body = await response.json();
        return { ok: response.ok && body.datomicVersion === '1.0.7745' && body.gatewaySourceHash === expected, status: response.status };
      }));
      return { ok: results.every(r => r.ok), why: `gateway HTTP ${results.map(r => r.status).join('/')}` };
    } catch (error) { return { ok: false, why: `gateway ${error.message}` }; }
  }
  try {
    const response = await fetch(`${info.endpoint}/?query=${encodeURIComponent('SELECT * WHERE { ?s ?p ?o } LIMIT 1')}`,
      { headers: { Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(5000) });
    return { ok: response.ok, why: `sparql HTTP ${response.status}` };
  } catch (error) { return { ok: false, why: `sparql ${error.cause?.code ?? error.message}` }; }
}

async function waitReady(info, timeoutMs = 240_000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    last = await probe(info);
    if (last.ok) return last;
    const c = inspect(info.container);
    if (c && !c.State.Running && c.State.Status === 'exited') fail('ENGINE', `${info.container} exited (code ${c.State.ExitCode}); see: node lab/bin/engine.mjs logs --lane ${info.lane} --slot ${info.slot}`);
    await sleep(2000);
  }
  fail('ENGINE', `${info.container} not ready after ${timeoutMs / 1000}s (${last?.why})`);
}

/**
 * Effective cgroup v2 values as the container sees them (its own cgroup namespace): what Q60c binds into
 * owner.json and PAIR receipts, read back rather than assumed from the docker flags.
 */
export function parseCgroup(text) {
  const [cpuMax, cpuset, cpuWeight, ...rest] = String(text ?? '').split('\n');
  if (!cpuMax || cpuset === undefined) return null;
  const stat = Object.fromEntries(rest.map(line => line.trim().split(/\s+/)).filter(f => f.length === 2 && /^\d+$/.test(f[1])).map(([k, v]) => [k, Number(v)]));
  const out = { cpuMax: cpuMax.trim(), cpuset: cpuset.trim(), cpuWeight: Number(cpuWeight) };
  if (stat.nr_periods !== undefined) Object.assign(out, { usageUsec: stat.usage_usec, nrPeriods: stat.nr_periods, nrThrottled: stat.nr_throttled, throttledUsec: stat.throttled_usec,
    throttledShare: stat.nr_periods ? stat.nr_throttled / stat.nr_periods : 0 });
  return out;
}
export function cgroupOf(container) {
  try {
    return parseCgroup(execFileSync('docker', dockerArgs(['exec', container, 'cat', '/sys/fs/cgroup/cpu.max', '/sys/fs/cgroup/cpuset.cpus.effective', '/sys/fs/cgroup/cpu.weight', '/sys/fs/cgroup/cpu.stat']),
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }));
  } catch { return null; }
}
export function slotCpu(holder, lane, slot) {
  const info = slotInfo(loadSlots(), lane, slot), owner = readOwner(info);
  if (!owner || info.mode !== 'exclusive' || owner.holder !== holder || owner.container !== info.container)
    fail('REFUSED', 'CPU observation requires the current exclusive holder');
  const raw = execFileSync('docker', dockerArgs(['exec', info.container, 'cat', '/proc/stat', '/proc/pressure/cpu', '/sys/fs/cgroup/cpu.stat', '/sys/fs/cgroup/io.stat', '/sys/fs/cgroup/cpu.max']), { encoding: 'utf8', timeout: 10000 });
  const devices = Object.fromEntries(raw.split('\n').filter(l => /^\d+:\d+\s/.test(l)).map(l => {
    const [device,...counters]=l.trim().split(/\s+/);
    return [device,Object.fromEntries(counters.map(c=>{const [k,v]=c.split('=');return [k,Number(v)];}))];
  }));
  return { at: performance.timeOrigin + performance.now(), owner: owner.createdAt, slot: info.container,
    cpu: raw.split('\n').filter(x => /^cpu\d*\s/.test(x)).map(x => x.trim().split(/\s+/).slice(1, 9).map(Number)),
    psiUsec: Number(raw.match(/^some .*total=(\d+)/m)?.[1]), groupUsec: Number(raw.match(/^usage_usec (\d+)/m)?.[1]),
    throttledUsec: Number(raw.match(/^throttled_usec (\d+)/m)?.[1]), devices, quota: raw.trim().split('\n').at(-1) };
}
export function slotGatewayGc(holder, lane, slot) {
  const info = slotInfo(loadSlots(), lane, slot), owner = readOwner(info);
  if (!owner || info.mode !== 'exclusive' || owner.holder !== holder || !owner.readerEndpoint)
    fail('REFUSED', 'Gateway GC observations require the dedicated peer holder');
  return Object.fromEntries(['writer', 'reader'].map(role => [role,
    docker(['exec', info.container, 'tail', '-c', '1048576', `/data/log/${role}-gc.log`]),
  ]));
}
/** VM-wide PSI cpu line, read inside any running container (/proc/pressure is not namespaced). */
function vmPsi(container) {
  try { return execFileSync('docker', dockerArgs(['exec', container, 'cat', '/proc/pressure/cpu']), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).split('\n')[0].trim(); }
  catch { return null; }
}
/** After ready: bind the effective cgroup values into owner.json; warn when a cpuset slot is not what slots.json says. */
function recordCgroup(info) {
  const cgroup = cgroupOf(info.container);
  const owner = readOwner(info);
  if (owner) atomicJson(info.ownerFile, { ...owner, regime: regimeOf(info), cgroup, cgroupAt: now() });
  if (regimeOf(info) === 'cpuset' && (!cgroup || !cgroup.cpuMax.startsWith('max') || cgroup.cpuset !== info.cpuset))
    process.stderr.write(`[lab] WARNING ${info.container}: effective cgroup ${JSON.stringify(cgroup)} is not cpuset ${info.cpuset} without quota\n`);
  return cgroup;
}

function exportsFor(info) {
  if (info.role === 'follower') return `export XTDB_FOLLOWER_URL='${info.endpoint}'\nexport TX2_FOLLOWER_CONTAINER='${info.container}'`;
  const lines = [
    `export ${info.laneConf.envVar}='${info.endpoint}'`,
    ...Object.entries(info.laneConf.integrationEnv).map(([k, v]) => `export ${k}=${v}`),
    `export TRIPLEX_LAB_SLOT_OWNER='${info.ownerFile}'`,
    `export DOCKER_HOST='unix:///Users/sam/.colima/triplex2/docker.sock'  # only for manual docker calls; never the default context`,
  ];
  // The lab QLever server runs with --no-access-check, so no QLEVER_ACCESS_TOKEN is needed.
  return lines.join('\n');
}

function checkIsolatedVolume(info, owner) {
  const standard = info.container + '-data';
  // [DX-THIN1] Why: both generations of private names require their exact owner. Rejected: a prefix check that misses a retained older mount or refuses a stock owner without volume metadata.
  if ((info.volume !== standard || (owner?.volume && owner.volume !== standard)) && owner?.volume !== info.volume)
    fail('REFUSED', 'Isolated volume requires its exact slot owner');
}

/** Acquire (or confirm) the persistent slot lock. dev is a shared resident; s* are exclusive. */
function acquireSlot(info, holder, experiment) {
  fs.mkdirSync(path.dirname(info.lockDir), { recursive: true });
  let created = false;
  try { fs.mkdirSync(info.lockDir); created = true; } catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!created) {
    let owner = readOwner(info);
    for (let i = 0; !owner && i < 25; i++) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); owner = readOwner(info); }
    if (!owner) fail('REFUSED', `${info.lockDir} exists without owner.json; inspect and remove it by hand if abandoned`);
    checkIsolatedVolume(info, owner);
    if (owner.holder !== holder && info.mode !== 'resident')
      fail('REFUSED', `${info.lane}-${info.slot} is held by "${owner.holder}" (${owner.experiment ?? 'no experiment'}) since ${owner.createdAt}`);
    return { owner, created: false };
  }
  const owner = {
    format: OWNER_FORMAT, lane: info.lane, slot: info.slot, mode: info.mode, container: info.container, volume: info.volume,
    endpoint: info.endpoint, port: info.port, holder, experiment: experiment ?? null, pid: process.pid, worktree: REPO, createdAt: now(),
    ...(info.readerPort ? { readerEndpoint: `http://127.0.0.1:${info.readerPort}` } : {}),
  };
  atomicJson(info.ownerFile, owner);
  appendEvent({ event: 'slot-acquired', slot: `${info.lane}-${info.slot}`, holder });
  return { owner, created: true };
}

function releaseSlot(info) {
  fs.rmSync(info.lockDir, { recursive: true, force: true });
  appendEvent({ event: 'slot-released', slot: `${info.lane}-${info.slot}` });
}

async function up(config, info, opts) {
  const holder = defaultHolder(opts);
  if (info.lane === 'datomic') assertDatomicImage(info);
  const slot = acquireSlot(info, holder, opts.exp);
  try {
    const eff = effectiveConfig(config, info);
    const existing = inspect(info.container);
    if (existing && !opts.fresh && existing.Config.Labels?.['tx2.config-sha256'] !== eff.sha256)
      fail('REFUSED', `${info.container} runs config ${existing.Config.Labels?.['tx2.config-sha256']?.slice(0, 12)} but slots.json now gives ${eff.sha256.slice(0, 12)}; rerun with --fresh to recreate (wipes the volume)`);
    if (existing?.State.Running && !opts.fresh) {
      const ready = await waitReady(info, 60_000);
      recordCgroup(info);
      recordDatomicJvms(info, eff);
      process.stderr.write(`[lab] ${info.container} already running (${ready.why})\n`);
      process.stdout.write(exportsFor(info) + '\n');
      return;
    }
    // [EXP-X05] Before --fresh removes anything: a follower (or any other container) on this volume
    // makes this start a second container, and the writer config is read-write, so refuse now.
    assertSingleWriter(info, eff);
    // Reserve atomically before any docker run/start.
    await withPool(async ledger => {
      // [EXP-M01] Q60h: a measurement window freezes pool admission for everyone but the lease holder.
      assertMeasureAdmission(holder);
      const all = listTx2Containers({ all: true });
      reconcile(ledger, all);
      const disk = vmDisk(config);
      const request = { container: info.container, memBytes: info.memBytes, diskForecastBytes: info.diskForecastBytes };
      const verdict = admission({ config, reservations: ledger.reservations, running: all, request, diskUsedBytes: disk.usedBytes });
      ledger.external = verdict.external;
      if (!verdict.ok)
        throw new LabError('REFUSED', `pool refuses ${info.container}: ${verdict.reasons.join('; ')}. Holding: ${verdict.holders.join(', ') || 'nothing'}`);
      ledger.reservations = ledger.reservations.filter(entry => entry.container !== info.container);
      ledger.reservations.push({
        container: info.container, lane: info.lane, slot: info.slot, memBytes: info.memBytes, cpus: info.cpus,
        diskForecastBytes: info.diskForecastBytes, holder, experiment: opts.exp ?? null, pid: process.pid, state: 'starting', reservedAt: now(),
      });
      appendEvent({ event: 'reserved', container: info.container, memAfter: verdict.memAfter, diskAfter: verdict.diskAfter });
    });
    try {
      if (opts.fresh) {
        if (existing) docker(['rm', '-f', info.container]);
        docker(['volume', 'rm', info.volume], { allowFail: true });
        if (docker(['volume', 'inspect', info.volume], { allowFail: true })) fail('ENGINE', `volume ${info.volume} still exists after --fresh removal`);
      }
      assertSingleWriter(info, eff);
      if (existing && !opts.fresh) docker(['start', info.container]);
      else {
        if (info.lane === 'qlever') {
          // The QLever image runs as uid 999 and has no /data, so a new named volume would be
          // root-owned. Give it to uid 999 once instead of running the server as root.
          docker(['volume', 'create', '--label', 'tx2.managed-by=lab/bin/engine.mjs', info.volume]);
          // The marker keeps the volume non-empty: docker copies the mount point's ownership onto an
          // EMPTY named volume at container create, which silently undid the chown (seen 2026-11-07).
          docker(['run', '--rm', '--network', 'none', '-u', '0:0', '-v', `${info.volume}:/data`, '--entrypoint', 'sh', info.laneConf.image,
            '-c', 'echo "tx2 volume initialized for uid 999" > /data/.tx2-volume && chown -R 999:999 /data']);
        }
        docker(runArgs(info, eff, holder));
      }
      const ready = await waitReady(info);
      const cgroup = recordCgroup(info);
      recordDatomicJvms(info, eff);
      await withPool(async ledger => {
        const entry = ledger.reservations.find(item => item.container === info.container);
        if (entry) Object.assign(entry, { state: 'running', pid: null, configSha256: eff.sha256, readyAt: now(), regime: regimeOf(info), cpuset: cgroup?.cpuset ?? null });
      });
      process.stderr.write(`[lab] ${info.container} ready (${ready.why}); cap ${fmtBytes(info.memBytes)}, ${regimeOf(info) === 'cpuset' ? `cpuset ${info.cpuset} (no quota)` : `${info.cpus} CPU quota`}, cgroup cpu.max ${cgroup?.cpuMax ?? '?'}, config ${eff.sha256.slice(0, 12)}\n`);
      process.stdout.write(exportsFor(info) + '\n');
    } catch (error) {
      // Keep the reservation while a container exists (it may hold memory); drop it otherwise.
      if (!inspect(info.container)) await withPool(async ledger => { ledger.reservations = ledger.reservations.filter(e => e.container !== info.container); });
      else await withPool(async ledger => { const e = ledger.reservations.find(item => item.container === info.container); if (e) Object.assign(e, { state: 'failed', pid: null }); });
      throw error;
    }
  } catch (error) {
    if (slot.created && !inspect(info.container)) releaseSlot(info);
    throw error;
  }
}

async function down(config, info, opts) {
  const holder = defaultHolder(opts);
  const owner = readOwner(info);
  checkIsolatedVolume(info, owner);
  if (owner && owner.holder !== holder && !opts.force)
    fail('REFUSED', `${info.lane}-${info.slot} is held by "${owner.holder}"; pass --force only if you own it`);
  // [EXP-X05] A follower outliving its writer would block the next writer start (volumeGuard) and keep
  // its pool reservation; take it down first, explicitly.
  if (info.lane === 'xtdb' && config.lanes.xtdb.follower && inspect(`${info.container}-ro`))
    fail('REFUSED', `${info.container}-ro still exists; run: node lab/bin/engine.mjs down --lane xtdb --slot ${info.slot} --follower`);
  const existing = inspect(info.container);
  if (existing) {
    if (!existing.Config.Labels?.['tx2.managed-by']) fail('REFUSED', `${info.container} was not started by lab/bin/engine.mjs; not stopping it`);
    docker(['stop', '-t', '30', info.container], { allowFail: true });
    docker(['rm', '-f', info.container]);
  }
  // Prove cleanup before releasing anything.
  if (inspect(info.container)) fail('ENGINE', `${info.container} still exists; reservation kept`);
  let volumeNote;
  if (opts['remove-volume']) {
    docker(['volume', 'rm', info.volume], { allowFail: true });
    if (docker(['volume', 'inspect', info.volume], { allowFail: true })) fail('ENGINE', `volume ${info.volume} still exists; reservation kept`);
    volumeNote = 'removed';
  } else volumeNote = docker(['volume', 'inspect', info.volume], { allowFail: true }) ? 'retained' : 'absent';
  await withPool(async ledger => {
    ledger.reservations = ledger.reservations.filter(entry => entry.container !== info.container);
    ledger.retainedVolumes = (ledger.retainedVolumes ?? []).filter(entry => entry.volume !== info.volume);
    if (volumeNote === 'retained')
      ledger.retainedVolumes.push({ volume: info.volume, holder, note: opts.note ?? 'retained by engine down (default)', at: now(), bytes: volumeBytes(config, info.volume) });
  });
  releaseSlot(info);
  appendEvent({ event: 'down', container: info.container, volume: volumeNote });
  process.stderr.write(`[lab] ${info.container} removed; volume ${info.volume} ${volumeNote}; reservation and slot lock released\n`);
}

/**
 * [EXP-X05] Start the slot's read-only follower (R19 1.7). Preconditions, each a refusal:
 * the slot is exclusive and held by this holder (a follower is part of that slot's reservation, never of
 * the shared dev resident); the writer is ready (R19 1.7: LOG and REPLICA_LOG must exist first); the
 * follower config is read-only with the writer's log and storage paths; writer and follower cpusets do
 * not overlap when either is pinned (R19 1.6); volumeGuard passes; the pool admits its memory cap.
 * A follower holds no state of its own (the volume is the writer's and it never writes), so a stopped or
 * differently configured follower container is removed and recreated rather than restarted.
 */
async function followerUp(config, info, fol, opts) {
  const holder = defaultHolder(opts);
  if (info.mode !== 'exclusive') fail('REFUSED', `followers attach only to exclusive slots, not ${info.lane}-${info.slot} (${info.mode})`);
  const owner = readOwner(info);
  if (!owner) fail('REFUSED', `${info.lane}-${info.slot} has no slot lock; start its writer first`);
  if (owner.holder !== holder) fail('REFUSED', `${info.lane}-${info.slot} is held by "${owner.holder}"; a follower belongs to the slot's holder`);
  const writer = inspect(info.container);
  const ready = writer?.State.Running ? await probe(info) : null;
  if (!ready?.ok) fail('REFUSED', `writer ${info.container} is not ready (${ready?.why ?? 'not running'}); R19 1.7: start the follower after the writer has created its logs`);
  const eff = effectiveConfig(config, fol);
  const writerConfig = writer.Mounts.find(mount => mount.Destination === '/etc/xtdb/config.yaml')?.Source;
  if (!writerConfig || !fs.existsSync(writerConfig)) fail('REFUSED', `cannot read the config file ${info.container} runs (${writerConfig ?? 'no /etc/xtdb/config.yaml mount'})`);
  const check = checkFollowerConfig(fs.readFileSync(writerConfig, 'utf8'), fs.readFileSync(eff.files.config, 'utf8'));
  if (!check.ok) fail('REFUSED', `follower config ${fol.configSource}: ${check.reasons.join('; ')}`);
  const writerCpuset = writer.HostConfig.CpusetCpus || null;
  if (writerCpuset || fol.cpusetCpus) {
    const shared = cpusetOverlap(writerCpuset, fol.cpusetCpus, config.vm.cpus);
    if (shared.length) fail('REFUSED', `follower cpuset ${fol.cpusetCpus ?? '(unpinned)'} shares CPUs ${shared.join(',')} with writer cpuset ${writerCpuset ?? '(unpinned)'}`);
  }
  const existing = inspect(fol.container);
  if (existing?.State.Running && existing.Config.Labels?.['tx2.config-sha256'] === eff.sha256) {
    const again = await waitReady(fol, 60_000);
    process.stderr.write(`[lab] ${fol.container} already running (${again.why})\n`);
    process.stdout.write(exportsFor(fol) + '\n');
    return;
  }
  assertSingleWriter(fol, eff);
  await withPool(async ledger => {
    assertMeasureAdmission(holder);
    const all = listTx2Containers({ all: true });
    reconcile(ledger, all);
    const request = { container: fol.container, memBytes: fol.memBytes, diskForecastBytes: 0 };
    const verdict = admission({ config, reservations: ledger.reservations, running: all, request, diskUsedBytes: vmDisk(config).usedBytes });
    ledger.external = verdict.external;
    if (!verdict.ok) throw new LabError('REFUSED', `pool refuses ${fol.container}: ${verdict.reasons.join('; ')}. Holding: ${verdict.holders.join(', ') || 'nothing'}`);
    ledger.reservations = ledger.reservations.filter(entry => entry.container !== fol.container);
    ledger.reservations.push({
      container: fol.container, lane: 'xtdb', slot: info.slot, role: 'follower', follows: info.container, memBytes: fol.memBytes, cpus: fol.cpus,
      diskForecastBytes: 0, holder, experiment: opts.exp ?? owner.experiment ?? null, pid: process.pid, state: 'starting', reservedAt: now(),
    });
    appendEvent({ event: 'reserved', container: fol.container, memAfter: verdict.memAfter, diskAfter: verdict.diskAfter });
  });
  try {
    if (existing) docker(['rm', '-f', fol.container]);
    assertSingleWriter(fol, eff);
    docker(runArgs(fol, eff, holder));
    const up = await waitReady(fol);
    await withPool(async ledger => {
      const entry = ledger.reservations.find(item => item.container === fol.container);
      if (entry) Object.assign(entry, { state: 'running', pid: null, configSha256: eff.sha256, readyAt: now() });
    });
    process.stderr.write(`[lab] ${fol.container} ready (${up.why}); follows ${info.container} on ${eff.effective.volume}; cap ${fmtBytes(fol.memBytes)}, ${fol.cpus} CPU${fol.cpusetCpus ? ` on ${fol.cpusetCpus}` : ''}, config ${eff.sha256.slice(0, 12)}\n`);
    process.stdout.write(exportsFor(fol) + '\n');
  } catch (error) {
    if (!inspect(fol.container)) await withPool(async ledger => { ledger.reservations = ledger.reservations.filter(e => e.container !== fol.container); });
    else await withPool(async ledger => { const e = ledger.reservations.find(item => item.container === fol.container); if (e) Object.assign(e, { state: 'failed', pid: null }); });
    throw error;
  }
}

/** [EXP-X05] Remove the follower and its reservation. The slot lock and the volume stay with the writer. */
async function followerDown(config, info, fol, opts) {
  const holder = defaultHolder(opts);
  const owner = readOwner(info);
  if (owner && owner.holder !== holder && !opts.force)
    fail('REFUSED', `${info.lane}-${info.slot} is held by "${owner.holder}"; pass --force only if you own it`);
  const existing = inspect(fol.container);
  if (existing) {
    if (existing.Config.Labels?.['tx2.role'] !== 'follower') fail('REFUSED', `${fol.container} is not a harness follower; not stopping it`);
    docker(['stop', '-t', '30', fol.container], { allowFail: true });
    docker(['rm', '-f', fol.container]);
  }
  if (inspect(fol.container)) fail('ENGINE', `${fol.container} still exists; reservation kept`);
  await withPool(async ledger => { ledger.reservations = ledger.reservations.filter(entry => entry.container !== fol.container); });
  appendEvent({ event: 'down', container: fol.container, role: 'follower' });
  process.stderr.write(`[lab] ${fol.container} removed; reservation released; ${info.container} and ${info.volume} untouched\n`);
}

async function status(config) {
  const all = listTx2Containers({ all: true });
  const stats = Object.fromEntries(dockerStats().map(row => [row.name, row]));
  const ledger = readJson(POOL_FILE(), { reservations: [], retainedVolumes: [] });
  const rows = [];
  for (const lane of Object.keys(config.slots)) for (const slot of Object.keys(config.slots[lane])) {
    const info = slotInfo(config, lane, slot);
    const c = all.find(item => item.name === info.container);
    const owner = readOwner(info);
    const ready = c?.running ? await probe(info) : null;
    // [EXP-M01] regime and lifetime throttled share (nr_throttled / nr_periods) per running container (R22 section 3).
    const cg = c?.running ? cgroupOf(info.container) : null;
    rows.push({
      slot: `${lane}-${slot}`, port: info.port, cap: `${fmtBytes(info.memBytes)}/${info.cpus}cpu`,
      // The configured regime; "!" marks a running container whose effective cgroup does not match it (made under other config).
      regime: `${regimeOf(info) === 'cpuset' ? `cpuset:${info.cpuset}` : 'quota'}${cg && (regimeOf(info) === 'cpuset') !== cg.cpuMax.startsWith('max') ? '!' : ''}`,
      state: c ? `${c.status}${c.health ? '/' + c.health : ''}` : '-', ready: ready ? (ready.ok ? 'READY' : 'NOT-READY ' + ready.why) : '-',
      throttled: cg ? `${(100 * (cg.throttledShare ?? 0)).toFixed(0)}%${cg.cpuMax.startsWith('max') ? '(noquota)' : ''}` : '-',
      mem: stats[info.container] ? fmtBytes(stats[info.container].memBytes) : '-', holder: owner ? `${owner.holder}${owner.experiment ? ' ' + owner.experiment : ''}` : '-',
    });
    // [EXP-X05] A follower shows as its own row under its slot when its container exists.
    const f = lane === 'xtdb' && config.lanes.xtdb.follower ? all.find(item => item.name === `${info.container}-ro`) : null;
    if (f) {
      const profile = f.labels['tx2.follower-profile'];
      const fol = followerInfo(config, info, profile && profile !== 'default' ? { 'follower-profile': profile } : {});
      const fready = f.running ? await probe(fol) : null;
      rows.push({
        slot: `${lane}-${slot}-ro`, port: fol.port, cap: `${fmtBytes(fol.memBytes)}/${fol.cpus}cpu`, state: `${f.status}${f.health ? '/' + f.health : ''}`,
        ready: fready ? (fready.ok ? 'READY' : 'NOT-READY ' + fready.why) : '-', mem: stats[fol.container] ? fmtBytes(stats[fol.container].memBytes) : '-',
        holder: owner ? `${owner.holder} (follower)` : '-',
      });
    }
  }
  const widths = Object.keys(rows[0]).map(key => Math.max(key.length, ...rows.map(row => String(row[key]).length)));
  const line = values => values.map((value, i) => String(value).padEnd(widths[i])).join('  ');
  console.log(line(Object.keys(rows[0])));
  for (const row of rows) console.log(line(Object.values(row)));
  const disk = vmDisk(config);
  const verdict = admission({ config, reservations: ledger.reservations, running: all, request: { container: '(none)', memBytes: 0, diskForecastBytes: 0 }, diskUsedBytes: disk.usedBytes });
  console.log(`\npool: ${fmtBytes(verdict.memUsed)} of ${fmtBytes(config.pool.memLimitBytes)} reserved; disk ${fmtBytes(disk.usedBytes)} used + ${fmtBytes(verdict.diskForecast)} forecast of ${fmtBytes(config.pool.diskUsedLimitBytes)}`);
  for (const entry of ledger.reservations) console.log(`  reservation ${entry.container} ${fmtBytes(entry.memBytes)} ${entry.cpus}cpu state=${entry.state} holder=${entry.holder}`);
  for (const entry of verdict.external) console.log(`  external    ${entry.container} ${fmtBytes(entry.memBytes)} ${entry.nanoCpus ? entry.nanoCpus / 1e9 + 'cpu' : 'uncapped-cpu'}${entry.uncapped ? ' UNCAPPED (counts as whole VM)' : ''}`);
  for (const entry of ledger.retainedVolumes ?? []) console.log(`  retained volume ${entry.volume} ${fmtBytes(entry.bytes)} holder=${entry.holder} note=${entry.note}`);
  const anyRunning = all.find(c => c.running);
  const psi = anyRunning ? vmPsi(anyRunning.name) : null;
  if (psi) console.log(`vm psi cpu: ${psi}`);
  const lease = readMeasureLease();
  if (lease) console.log(`measurement lease: ${lease.stale ? 'STALE ' : ''}held by "${lease.holder}" (${lease.label}) since ${lease.at}; pool admission frozen for others`);
}

// [DX-LR2] Why: the in-memory gateway gate needs a capped toy JVM with an exact image and pool reservation.
// Rejected: an unmanaged Docker run or borrowing the resident Datomic slot.
async function lr2Gate(config, opts) {
  if (opts.holder !== 'DX-LR2' || (process.env.TX2_DOCKER_HOST ?? DOCKER_HOST) !== DOCKER_HOST)
    fail('REFUSED', 'Use the assigned holder and lab Docker endpoint for the LR2 gate');
  if (opts.step === 'containers') {
    console.log(JSON.stringify(docker(['ps', '-a', '--filter', 'name=^/tx2-dxlr2', '--format', '{{.Names}}']).split('\n').filter(Boolean)));
    return;
  }
  const phases = new Set(['paired', 'suites', 'lr1', 'b2', 'scenarios', 'lines', 'n1']);
  const steps = new Set(['fleet', 'fleet-diagnostic', 'fleet-pg', 'mutation', 'lock-mutation']);
  if (!(phases.has(opts.step) || steps.has(opts.step)) || typeof opts.output !== 'string' ||
      !path.isAbsolute(opts.output) || fs.existsSync(opts.output))
    fail('USAGE', 'Select a gate step and a fresh absolute --output path');
  datomicDiskFloor();
  const variant = readVariantReceipt(opts['variant-receipt']);
  if (variant.holder !== opts.holder) fail('REFUSED', 'The LR2 gate needs its own build receipt');
  assertDatomicImage({ laneConf: { variant } });
  const scripts = path.join(REPO, 'lab/experiments/EXP-DX1');
  const base = '65a851d1b';
  const args = phases.has(opts.step)
    ? [path.join(scripts, 'b2-keys/gate.sh'), opts.output, base]
    : [path.join(scripts, 'lr1/review1/steps.sh'), opts.step, opts.output, variant.imageId];
  const container = 'tx2-dxlr2-' + process.pid;
  const usesPg = ['b2', 'scenarios', 'lines', 'n1', 'fleet-pg'].includes(opts.step);
  const poolEntries = [{ container, memBytes: 2 * 1024 ** 3, diskForecastBytes: 128 * 1024 ** 2 }];
  if (usesPg) poolEntries.push({ container: container + '-pg', memBytes: 1024 ** 3, diskForecastBytes: 128 * 1024 ** 2 });
  const request = {
    container,
    memBytes: poolEntries.reduce((total, entry) => total + entry.memBytes, 0),
    diskForecastBytes: poolEntries.reduce((total, entry) => total + entry.diskForecastBytes, 0),
  };
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let admitted = false;
  try {
    while (!admitted) {
      cancel.signal.throwIfAborted();
      datomicDiskFloor();
      const result = await withPool(ledger => {
        assertMeasureAdmission(opts.holder);
        const live = listTx2Containers({ all: true });
        reconcile(ledger, live);
        const result = admission({ config, reservations: ledger.reservations, running: live, request, diskUsedBytes: vmDisk(config).usedBytes });
        if (result.ok) {
          if (live.some(c => poolEntries.some(entry => entry.container === c.name)))
            fail('REFUSED', 'An LR2 container name is already in use');
          ledger.reservations.push(...poolEntries.map(entry => ({
            ...entry, holder: opts.holder, lane: 'datomic', slot: 'lr2', state: 'starting', cpus: 2, pid: process.pid,
          })));
        }
        return result;
      });
      admitted = result.ok;
      if (!admitted) {
        console.log('LR2 waiting for pool admission: ' + result.reasons.join(', '));
        await sleep(10000);
      }
    }
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
    console.log(JSON.stringify({ step: opts.step, source, image: variant.imageId, inputs: variant.buildInputsSha256, poolEntries }));
    const code = await new Promise((resolve, reject) => {
      const child = spawn('bash', args, { cwd: REPO, signal: cancel.signal, stdio: 'inherit', env: {
        ...process.env, DOCKER_HOST, DX_B2_IMAGE_ID: variant.imageId, DX_LR2_CONTAINER: container,
        DX_LR2_HOLDER: opts.holder, B2_GATE_PHASES: opts.step,
      } });
      child.on('error', error => { if (error.name !== 'AbortError') reject(error); });
      child.on('close', exit => resolve(exit ?? 1));
    });
    process.exitCode = code;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (admitted) {
      for (const entry of poolEntries) {
        const live = inspect(entry.container);
        if (live?.Config.Labels?.['tx2.lab-holder'] === opts.holder) docker(['rm', '-f', '-v', live.Id]);
      }
      await withPool(ledger => {
        ledger.reservations = ledger.reservations.filter(e => e.pid !== process.pid || e.holder !== opts.holder);
      });
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(async () => {
  const { positional, options } = parseArgs(process.argv.slice(2));
  const command = positional[0];
  const config = loadSlots();
  if (command === 'status') return status(config);
  if (command === 'lr2-gate') return lr2Gate(config, options);
  // [DX-AGE1] Why: bind aging to a private pool-admitted SQL stack. Rejected: writing aging data to a shared resident.
  if (command === 'age1') return (await import('../experiments/EXP-DX1/age1/local.mjs')).local(
    options, config, { acquireSlot, releaseSlot, assertMeasureAdmission });
  if (command === 'jvm-replay') fail('USAGE', 'Use jvm-inventory for a short Mac diagnostic and jvm1/server.ts for collector comparisons');
  if (command === 'jvm-inventory') return (await import('../experiments/EXP-DX1/jvm1/inventory.mjs')).inventory(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission });
  // [DX-TAIL1] Why: the split SQL replay needs one pool-admitted private reservation.
  // Rejected: launching the diagnostic against a resident or managing containers in the benchmark.
  if (command === 'tail1') return (await import('../experiments/EXP-DX1/tail1/run.mjs')).runTail(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission });
  // [DX-HA1] Why: destructive process drills need an exclusive, pool-admitted SQL topology. Rejected: killing roles in a resident slot.
  if (command === 'ha1') {
    const { localDrill } = await import('../experiments/EXP-DX1/ha1/local.ts');
    return localDrill(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission, datomicSources });
  }
  // [DX-ACT2] Why: the SQL activation experiment must reserve its small roles in the shared pool and remove only its private volumes. Rejected: launching a bench stack outside the slot manager.
  if (command === 'delta') return (await import('../experiments/EXP-DX1/actv-delta/local.mjs')).local(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission, datomicSources });
  // [DX-ERASE1] Why: storage GC and excision need an owned SQL volume. Rejected: exercising irreversible maintenance on a resident.
  if (command === 'erase1') return (await import('../experiments/EXP-DX1/erase1/local.mjs')).local(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission, datomicTree, datomicSources });
  // [DX-PLAY1] Why: the portable stack uses the same launch code under an exclusive lab reservation.
  // Rejected: running a second private Docker command path without pool admission.
  if (command === 'play1') return (await import('../experiments/EXP-DX1/play1/local.ts')).local(options, config, { acquireSlot, releaseSlot, assertMeasureAdmission });
  if (options.lane === 'datomic' && command === 'build') return buildDatomic(config, options);
  if (options.lane === 'datomic' && ['up', 'selftest'].includes(command)) {
    const runtime = datomicRuntime();
    if (process.env.DX_DATOMIC_IMAGE_RECEIPT) {
      const variant = readVariantReceipt(process.env.DX_DATOMIC_IMAGE_RECEIPT, runtime);
      config.lanes.datomic = { ...config.lanes.datomic, ...variant, image: variant.tag, variant };
    } else if (runtime.major !== '21') fail('REFUSED', 'Java 25 on the Mac requires a verified private build receipt');
  }
  if (options.lane === 'datomic' && command === 'selftest') return selftestDatomic(config, options);
  if (options.lane === 'datomic' && command === 'image-remove') return options['variant-receipt'] ? removeJvmImage(options) : removeThinImage(config, options);
  // [DX-V01] Why: run the existing Linux toy client in the exact owned compact slot.
  // Rejected: VM shell access or running a benchmark with host/guest clocks mixed.
  if (command === 'scorecard-fixture') {
    const info = slotInfo(config, 'datomic', options.slot, process.env.TX2_EXCLUSIVE_VOLUME_ID);
    const owner = readOwner(info), live = inspect(info.container);
    const output = scorecardOutput(options, info);
    const mount = destination => live?.Mounts?.find(m => m.Destination === destination);
    if (owner?.holder !== options.holder || owner?.worktree !== REPO || owner?.volume !== info.volume ||
        !live?.State?.Running || live.Config.Labels?.['tx2.holder'] !== options.holder ||
        mount(REPO)?.Source !== REPO || mount(REPO)?.RW !== false || mount(output)?.RW !== true ||
        mount('/var/tmp')?.Name !== info.volume)
      fail('REFUSED', 'Scorecard fixture requires its active owned stack and exact mounts');
    const configDir = fs.realpathSync(CONFIG_DIR);
    if (!configDir.startsWith(path.join(REPO, 'runs') + path.sep))
      fail('REFUSED', 'Scorecard fixture config must belong to this worktree');
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
    // [DX-INT1] Why: the census must attach inside the admitted compact fixture with verified mounts.
    // Rejected: a separate VM shell or an attachment to a shared resident JVM.
    const census = options['untouched-census'];
    if (census !== undefined && (options.holder !== 'DX-THIN1' || !['4096', '24576'].includes(String(census))))
      fail('REFUSED', 'The untouched census needs its assigned holder and one of the supported short rungs');
    const result = spawnSync('docker', dockerArgs(['exec', '-w', REPO, '-e', 'DX_V01_FIXTURE_SOURCE=' + source,
      '-e', 'DX_V01_MAC_HOLDER=' + options.holder,
      ...(options.holder === 'DX-THIN1' && !census && process.env.DX_V01_MAC_READ_STUDY === '1'
        ? ['-e', 'DX_V01_MAC_READ_STUDY=1'] : []),
      '-e', 'TRIPLEX_DATOMIC_FAST_PATHS=save-wire', live.Id, '/usr/local/bin/node',
      '--no-warnings', '--experimental-transform-types', '--expose-gc', '--max-old-space-size=768',
      'lab/experiments/EXP-DX1/thin1/managed.ts', '--guest', configDir,
      ...(census ? ['int1-untouched-census', String(census), path.join(output, 'census')] :
        ['int1-adopted-proof', '80', path.join(output, 'campaign')])]),
      { stdio: 'inherit', timeout: (census ? 7 : 13) * 60_000 });
    if (result.status !== 0) fail('ENGINE', 'Scorecard fixture failed');
    return;
  }
  if (command === 'cpu-sample') {
    const info = slotInfo(config, options.lane, options.slot, process.env.TX2_EXCLUSIVE_VOLUME_ID);
    const owner = readOwner(info);
    if (info.mode !== 'exclusive' || !options.holder || owner?.holder !== options.holder || owner?.volume !== info.volume) fail('OWNERSHIP', 'A CPU sample requires the active private slot');
    // [DX-ACT1] Why: CPU pressure and throttling need two observations on the same guest and container. Rejected: treating host load average as evidence of VM saturation.
    const stat = docker(['exec', info.container, 'cat', '/proc/stat', '/proc/pressure/cpu', '/sys/fs/cgroup/cpu.stat', '/sys/fs/cgroup/cpu.max']);
    console.log(JSON.stringify({ at: Date.now(), slot: info.container, volume: info.volume, stat }));
    return;
  }
  if (command === 'fault-process' || command === 'memory-process') {
    const info = slotInfo(config, options.lane, options.slot, process.env.TX2_EXCLUSIVE_VOLUME_ID);
    const owner = readOwner(info);
    const role = options.role, action = options.action;
    const managed = inspect(info.container);
    if (info.lane !== 'datomic' || info.mode !== 'exclusive' || !options.holder || owner?.holder !== options.holder
      || owner?.volume !== info.volume || !process.env.TX2_EXCLUSIVE_VOLUME_ID || !managed?.State?.Running
      || !managed.Config?.Labels?.['tx2.managed-by'] || !managed.Mounts?.some(m => m.Name === info.volume))
      fail('OWNERSHIP', 'A role observation requires the active suffixed private slot');
    if (!['transactor', 'write-gateway'].includes(role)) fail('USAGE', 'Select the transactor or write-gateway role');
    if (command === 'memory-process') {
      // [DX-ACT1] Why: separate the two application processes from PostgreSQL without charging shared pages twice. Rejected: treating Docker's total RSS as the never-touched client footprint.
      const readRole = 'set -eu; read -r p < "$1"; case "$p" in ""|*[!0-9]*) exit 1;; esac; test "$p" -gt 1; test "$(awk \'/^PPid:/{print $2}\' "/proc/$p/status")" = 1; printf "%s " "$p"; awk \'/^Rss:/{rss=$2} /^Pss:/{pss=$2} END{if(!rss || !pss)exit 1; print rss, pss}\' "/proc/$p/smaps_rollup"';
      const [pid, rssKiB, pssKiB] = docker(['exec', info.container, 'bash', '-c', readRole, '--', `/run/tx2-${role}.pid`]).trim().split(/\s+/).map(Number);
      if (![pid, rssKiB, pssKiB].every(n => Number.isSafeInteger(n) && n > 0) || pssKiB > rssKiB)
        fail('GUEST_ROLE', 'Missing or invalid guest memory observation');
      console.log(JSON.stringify({ at: Date.now(), holder: owner.holder, slot: info.container, volume: info.volume, containerId: managed.Id, role, pid, rssKiB, pssKiB }));
      return;
    }
    if (!['pause', 'resume'].includes(action))
      fail('USAGE', 'fault-process takes a transactor or write-gateway role and pause or resume action');
    // [DX-ACT1] Why: suspend exactly the managed fixture child so the two native roles can be distinguished. Rejected: signalling a host PID or stopping someone else's engine.
    const checkRole = 'set -eu; read -r p < "$1"; case "$p" in ""|*[!0-9]*) exit 1;; esac; test "$p" -gt 1; test "$(awk \'/^PPid:/{print $2}\' "/proc/$p/status")" = 1; kill "-$2" "$p"; for i in 1 2 3 4 5 6 7 8 9 10; do state=$(awk \'/^State:/{print $2}\' "/proc/$p/status"); case "$2:$state" in STOP:T|CONT:[RSDI]) printf "%s %s\\n" "$p" "$state"; exit 0;; esac; sleep 0.05; done; exit 1';
    const observed = docker(['exec', info.container, 'bash', '-c', checkRole, '--', `/run/tx2-${role}.pid`, action === 'pause' ? 'STOP' : 'CONT']).trim();
    console.log(JSON.stringify({ holder: owner.holder, slot: info.container, volume: info.volume, role, action, observed }));
    return;
  }
  if (!['up', 'down', 'logs'].includes(command)) fail('USAGE', 'usage: engine.mjs up|down|status|logs --lane xtdb|qlever --slot dev|s1|s2|s3 [--fresh] [--follower] [--cpuset-cpus LIST]');
  if (!options.lane || !options.slot) fail('USAGE', '--lane and --slot are required');
  const info = slotInfo(config, options.lane, options.slot, process.env.TX2_EXCLUSIVE_VOLUME_ID);
  if (command === 'up' && options['scorecard-output']) info.scorecardOutput = scorecardOutput(options, info);
  // [EXP-QG1] Why: overrides never reach shared residents; effective bytes bind the run.
  // Rejected: changing slots.json for everyone during a measurement window.
  if (options['qlever-memory'] || options['qlever-seed-dir']) {
    if (info.lane !== 'qlever' || info.mode !== 'exclusive') fail('USAGE', 'QLever overrides require an exclusive QLever slot');
    if (options['qlever-memory']) {
      if (options['qlever-memory'] !== '1000M') fail('USAGE', 'only the experiment memory override 1000M is allowed');
      info.qleverMemory = options['qlever-memory'];
    }
    if (options['qlever-seed-dir']) {
      info.qleverSeedDir = fs.realpathSync(options['qlever-seed-dir']);
      if (!fs.statSync(info.qleverSeedDir).isDirectory()) fail('USAGE', 'seed must be a directory');
    }
  }
  if (options.follower) {
    const fol = followerInfo(config, info, options);
    if (command === 'up') return followerUp(config, info, fol, options);
    if (command === 'down') return followerDown(config, info, fol, options);
    spawnSync('docker', dockerArgs(['logs', '--tail', String(options.tail ?? 200), fol.container]), { stdio: 'inherit' });
    return;
  }
  if (options['cpuset-cpus']) info.cpusetCpus = parseCpuset(options['cpuset-cpus'], config.vm.cpus).join(',');
  if (command === 'up') return up(config, info, options);
  if (command === 'down') return down(config, info, options);
  spawnSync('docker', dockerArgs(['logs', '--tail', String(options.tail ?? 200), info.container]), { stdio: 'inherit' });
});
