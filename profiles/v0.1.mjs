import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** @typedef {{value: string, reader: "both" | "reader" | "writer" | "SDK", description: string, record: string}} Setting */
/** @typedef {{name: string, settings: Record<string, Setting>, reader: {server: {cores: number, cpus: string, cacheMiB: 3072}, playground: {cores: number, cacheMiB: 32}, record: string}} ReleaseProfile */

// [DX-PRF1] Why: launchers and documentation read the same checked-in values.
// Rejected: shell assignments and a second Markdown table that can drift from the launcher.
export const releaseProfile = /** @type {ReleaseProfile} */ (
  JSON.parse(readFileSync(new URL("./v0.1.json", import.meta.url), "utf8"))
);

/**
 * @param {"write" | "read"} role
 * @param {{archived?: boolean}} [options]
 * @returns {Record<string, string> & {TX2_RELEASE_PROFILE: string, TX2_RELEASE_GATEWAY_ROLE: string}}
 */
export function gatewayEnvironment(role, { archived = false } = {}) {
  const reader = role === "read" ? "reader" : "writer";
  const env = Object.fromEntries(
    Object.entries(releaseProfile.settings)
      .filter(([, setting]) => setting.reader === "both" || setting.reader === reader)
      .map(([key, setting]) => [key, setting.value]),
  );
  if (archived) env.TX2_ATTRIBUTE_CATALOGUE = "0";
  return { ...env, TX2_RELEASE_PROFILE: releaseProfile.name, TX2_RELEASE_GATEWAY_ROLE: role };
}

export function sdkEnvironment() {
  return Object.fromEntries(
    Object.entries(releaseProfile.settings)
      .filter(([, setting]) => setting.reader === "SDK")
      .map(([key, setting]) => [key, setting.value]),
  );
}

/** @param {string | undefined} override */
export function resolveReadPermits(override) {
  return override || releaseProfile.settings.TX2_READ_PERMITS?.value;
}

// [DX-PRF1] Why: the release card uses the gateway's save options and the SDK's ordered-save setting together.
// Rejected: reusing a fixed comparison arm whose SDK option would mask a change in the profile.
export function serverWriterEnvironment() {
  const writer = gatewayEnvironment("write");
  const sdk = sdkEnvironment();
  const ordered = sdk.TRIPLEX_DATOMIC_ORDERED_SAVES;
  return {
    ...Object.fromEntries(
      ["TX2_SUBJECT_WIDE", "TX2_SUBJECT_HINTS", "TX2_GENERAL_PREFETCH"].flatMap((name) =>
        writer[name] === undefined ? [] : [[name, writer[name]]],
      ),
    ),
    ...sdk,
    ...(ordered === undefined ? {} : { DX_S2_PRODUCT: ordered }),
  };
}

// [DX-PRF1] Why: apply the configured read CPU budget to the launcher and the JVM together.
// Rejected: changing only the container's allocation while the JVM still plans for the old core count.
/** @param {{cores: number, cpus: string | null, flags: string[]}} policy @param {"server" | "playground"} target */
export function applyReaderCpu(policy, target) {
  const { reader } = releaseProfile;
  const cores = reader[target].cores;
  policy.cores = cores;
  if (target === "server") policy.cpus = reader.server.cpus;
  policy.flags = policy.flags.map((flag) =>
    flag.replace(
      /^(-XX:(?:ActiveProcessorCount|ParallelGCThreads)=)\d+$/,
      (_, prefix) => `${prefix}${cores}`,
    ),
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , command, role, copy] = process.argv;
  if (command === "server-permits") {
    console.log(resolveReadPermits(process.env.CARD_PERMITS) ?? "");
  } else if (command === "sdk-env") {
    for (const [key, value] of Object.entries(sdkEnvironment())) console.log(`${key}=${value}`);
  } else if (command === "server-writer") {
    for (const [key, value] of Object.entries(serverWriterEnvironment()))
      console.log(`${key}=${value}`);
  } else if (
    command === "server-gateway" &&
    (role === "read" || role === "write") &&
    (copy === "archived" || copy === "new")
  ) {
    const env = gatewayEnvironment(role, { archived: copy === "archived" });
    // [DX-PRF1] Why: preserve the explicitly paired question arms and permit sweeps in the server session.
    // Rejected: changing both comparison arms to the profile setting.
    if (process.env.DX_CROSS_INDEX === "0" || process.env.DX_CROSS_INDEX === "1")
      env.TX2_CROSS_INDEX = process.env.DX_CROSS_INDEX;
    if (role === "read" && process.env.DX_READ_PERMITS)
      env.TX2_READ_PERMITS = process.env.DX_READ_PERMITS;
    for (const [key, value] of Object.entries(env)) console.log(`${key}=${value}`);
  } else {
    throw new Error(
      "Use server-permits, server-writer, sdk-env or server-gateway read|write archived|new",
    );
  }
}

/** @param {string} markdown */
export function renderReleaseSettings(markdown) {
  if (!markdown.includes("<!-- release-profile -->")) return markdown;
  const { settings, reader } = releaseProfile;
  return markdown.replace(
    "<!-- release-profile -->",
    [
      "| Setting | Value | Component | Effect | Record |",
      "| --- | --- | --- | --- | --- |",
      ...Object.entries(settings).map(
        ([key, s]) =>
          `| \`${key}\` | \`${s.value}\` | ${s.reader} | ${s.description} | ${s.record} |`,
      ),
      `| Read cores | ${reader.server.cores} (CPUs ${reader.server.cpus}); playground ${reader.playground.cores} | JVM and launcher | Set the read gateway's CPU budget. | ${reader.record} |`,
      `| Read object cache | ${reader.server.cacheMiB} MiB; playground ${reader.playground.cacheMiB} MiB | Datomic peer | Cap the read gateway's object cache. | ${reader.record} |`,
    ].join("\n"),
  );
}
