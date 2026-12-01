// [DX-RT1 review] The SDK's own journal-text decoder (decodeRowText, packages/datomic dist) on the feed pages that
// rt1r/attack.clj printed (RT1R_CASE lines with "pageTexts"): for each case, how many texts the SDK refuses, and
// whether the edited one is among them. node feed-decode.mjs <attack log>
import { readFileSync } from "node:fs";
import { decodeRowText } from "../../../../packages/datomic/dist/index.js";
for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!line.startsWith("RT1R_CASE ")) continue;
  const c = JSON.parse(line.slice(10));
  const texts = c.feed?.pageTexts;
  if (!texts) continue;
  const refused = texts.map((t) => { try { decodeRowText(t); return null; } catch (e) { return String(e.message).slice(0, 60); } });
  const errors = refused.filter((x) => x !== null);
  console.log("RT1R_FEED_DECODE", JSON.stringify({ edit: c.edit, serverClock: c.serverClock, texts: texts.length, sdkRefused: errors.length, why: [...new Set(errors)] }));
}
