// [DX-RT1] SDK-built saves for the row-text check: random rows of every value family (string, ref, integer, number,
// datetime, boolean, json, blob; protected and journal rows; born-retired rows and retirements of older rows), each
// save sent through the real DatomicClient.transact with only its HTTP call replaced: the request body the SDK would
// send is printed with the SDK's own encoder, one JSON line per save ({"lean": bool, "body": ...}), and read by rt1/fuzz.clj, which hands it to
// the gateway's own peer preparation (storage/input-rows and storage/tx-data). Five wire forms: rows mode (legacy
// layout), the compact map (lean), the ordered frame (save-wire), and with TRIPLEX_DATOMIC_FAST_PATHS=row,fresh-texts
// the fast row encoder and fresh texts.
//   node sdk-fuzz.mjs <rows per form> <seed>     (bundled by rt1/run.sh with esbuild)
import { DatomicClient } from "../../../../packages/datomic/src/DatomicClient.js";
import { packValue } from "../../../../packages/datomic/src/rows.js";
import { fastPathEnabled } from "../../../../packages/datomic/src/fastPaths.js";
// The SDK's own request encoder (DatomicClient.requestTraced): JSON.stringify would write -0 as 0.
import { stringifyExact, stringifyNativeExact } from "../../../../packages/datomic/src/codec.js";
import { storedValueDomain, ValueDomains, type TripleRow, type TripleValue } from "../../../../packages/core/dist/runtime/index.js";

const perForm = Number(process.argv[2] ?? 20000);
let seed = Number(process.argv[3] ?? 0x2468ace1) >>> 0 || 1;
const rand = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
};
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
const chars = ['"', "\\", "\0", "\n", "\t", "😀", "\ud800", "\udc00", "-0", "é", "x", "/", " ", "<", "\u007f", " "];
const str = (max = 12) => Array.from({ length: Math.floor(rand() * max) }, () => pick(chars)).join("");
const id = () => `id-${str(6)}-${Math.floor(rand() * 1e9).toString(36)}`;
const numbers = [0, -0, 1, -1, 0.1, 1e21, 2 ** 69, Number.MIN_VALUE, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER,
  Number.MAX_SAFE_INTEGER + 2, -1e-300, 1 / 3, 1e15 + 0.5];
const attributes = [":a/f0", ":a/f1", ":p/secret", ":e/subject", ":subject/account", ":x/" + "y".repeat(40)];
const value = (attribute: string): TripleValue => {
  if (attribute === ":p/secret" || attribute === ":subject/account") return { type: "string", value: str() };
  switch (Math.floor(rand() * 8)) {
    case 0: return { type: "string", value: str(30) };
    case 1: return { type: "ref", value: `acct/a${Math.floor(rand() * 9)}/subject/${str(5)}` };
    case 2: return { type: "integer", value: pick(["0", "-1", "9007199254740993", "-9223372036854775808", "42"]) };
    case 3: return { type: "number", value: pick(numbers) };
    case 4: return { type: "datetime", value: pick([0, -0, 1.7e12, -62135596800000, 1.5]) };
    case 5: return { type: "boolean", value: rand() < 0.5 };
    case 6: return { type: "json", value: { k: str(), n: pick(numbers.filter((n) => !Object.is(n, -0))), a: [str(), null, true] } };
    default:
      return { type: "blob", value: "sha256-" + str(8), mimeType: "text/plain", size: Math.floor(rand() * 1e6),
        ...(rand() < 0.5 ? { filename: str() } : {}) } as TripleValue;
  }
};
const row = (position: number, tx: string, live: boolean): TripleRow | null => {
  const attribute = pick(attributes);
  let packed;
  try {
    packed = packValue(value(attribute), storedValueDomain(ValueDomains.datomic, attribute));
  } catch {
    return null;
  }
  const retired = !live;
  return {
    id: id(), entity_id: rand() < 0.3 ? `acct/a${Math.floor(rand() * 9)}/subject/${str(4)}` : str(10) || "root",
    attribute, ...packed,
    recorded_at: pick([1.7e12, -0, 1.5, 0]), recorded_position: rand() < 0.2 ? Number.MAX_SAFE_INTEGER : position,
    valid_from: pick([1.7e12, -0, -1e15, 3.25]), valid_to: rand() < 0.5 ? null : pick([1.8e12, -0, 4.5]),
    created_by: rand() < 0.5 ? null : str(), entity_type: rand() < 0.5 ? null : pick(["Person", "_Transaction", str()]),
    schema_version: rand() < 0.1 ? Number.MAX_SAFE_INTEGER : 1, tx_id: rand() < 0.2 ? null : tx,
    retracted_at: retired ? pick([1.7e12, -0, 2.5]) : null,
    retracted_position: retired ? position : null, retract_tx_id: retired ? tx : null,
  } as TripleRow;
};
// JSON values of the datomic domain: well-formed and without NUL.
const clean = (s: string) => s.toWellFormed().replaceAll("\0", "x");
const journal = (position: number, tx: string): TripleRow[] => {
  const base = { entity_id: tx, entity_type: "_Transaction", recorded_at: 1.7e12, recorded_position: position,
    valid_from: 1.7e12, valid_to: null, created_by: null, schema_version: 1, tx_id: tx,
    retracted_at: null, retracted_position: null, retract_tx_id: null };
  return [
    { ...base, id: id(), attribute: ":_tx/position", ...packValue({ type: "number", value: position }) },
    { ...base, id: id(), attribute: ":_tx/instant", ...packValue({ type: "datetime", value: 1.7e12 }) },
    { ...base, id: id(), attribute: ":_tx/change",
      ...packValue({ type: "json", value: { op: "assert", tripleId: "t-" + clean(str(3)), attribute: ":p/secret", value: { type: "string", value: clean(str()) } } }) },
  ] as TripleRow[];
};

type Form = "rows" | "compact" | "ordered" | "fresh";
const forms: Form[] = fastPathEnabled("fresh-texts") ? ["rows", "compact", "fresh"] : ["rows", "compact", "ordered"];
let printed = 0;
for (const form of forms) {
  const client = new DatomicClient("http://127.0.0.1:1", 5000, 64 * 1024 ** 2, { saveWire: form === "ordered" });
  const internal = client as unknown as {
    layouts: Map<string, string>; orderedRowTexts: Set<string>;
    request: (method: string, path: string, body: unknown) => Promise<unknown>;
  };
  const db = "s2-rt1fuzz";
  if (form !== "rows") internal.layouts.set(db, "lean");
  if (form === "ordered") internal.orderedRowTexts.add(db);
  let captured: unknown;
  internal.request = async (_m, _p, body) => {
    captured = body;
    throw new Error("captured");
  };
  let rows = 0;
  for (let n = 0; rows < perForm; n++) {
    const position = 1000 + n;
    const tx = `_tx/${form}-${n}`;
    const size = form === "fresh" ? 32 + Math.floor(rand() * 16) : 1 + Math.floor(rand() * 40);
    const fresh: TripleRow[] = [];
    while (fresh.length < size) {
      const r = row(position, tx, form === "fresh" || form === "ordered" || rand() < 0.85);
      if (r) fresh.push(r);
    }
    if (form !== "fresh" && rand() < 0.3) fresh.push(...journal(position, tx));
    const old: TripleRow[] = form === "fresh" ? [] : Array.from({ length: Math.floor(rand() * 3) }, () => row(position - 5, tx, false)).filter((r): r is TripleRow => r !== null);
    const all = [...fresh, ...old];
    captured = undefined;
    try {
      await client.transact(db, { sourceK: position - 1, position, operationId: `op-${form}-${n}`, attemptId: `at-${n}`,
        rows: all, newIds: fresh.map((r) => r.id), claims: [] });
    } catch (e) {
      if ((e as Error).message !== "captured") throw e;
    }
    if (!captured) throw new Error("no body captured");
    const body = captured as Record<string, unknown>;
    const wire = body["freshTexts"] ? "fresh" : body["rowOrder"] === "assertions-first-v1" ? "ordered" : body["rowMode"] === "texts" ? "compact" : "rows";
    const encoded = (fastPathEnabled("body") ? stringifyNativeExact : stringifyExact)(body);
    process.stdout.write(`{"form":"${form}","wire":"${wire}","lean":${form !== "rows"},"newRows":${fresh.length},` +
      `"protectedRows":${fresh.filter((r) => r.attribute === ":p/secret").length},"body":${encoded}}\n`);
    rows += fresh.length;
    printed++;
  }
}
process.stderr.write(`DX-RT1_SDKFUZZ_PRINTED ${printed} saves, forms ${forms.join(",")}, fastPaths ${process.env["TRIPLEX_DATOMIC_FAST_PATHS"] ?? "none"}\n`);
