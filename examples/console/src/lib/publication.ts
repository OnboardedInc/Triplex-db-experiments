import type { Release } from "./types";

export function publishVersionLabel(version: Pick<Release, "refs" | "wasPublished">) {
  if (version.refs.includes("live")) return null;
  return version.wasPublished ? "Publish this version again" : "Publish version";
}
