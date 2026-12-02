import { readFileSync } from "node:fs";

/** @typedef {{value: string, reader: "both" | "reader" | "writer", description: string, record: string}} Setting */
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
