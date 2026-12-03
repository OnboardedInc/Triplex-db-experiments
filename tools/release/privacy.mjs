import { isIP } from "node:net";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const genericEmail = "noreply@openai.com";
const escapePattern = (value) => value.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");

function ipv4Allowed(address) {
  return /^127\.|^(?:192\.0\.2|198\.51\.100|203\.0\.113)\./.test(address);
}

function ipv6Allowed(address) {
  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  if (normalized === "::1" || /^2001:db8(?=:)/.test(normalized)) return true;
  const mapped = normalized.match(/^::ffff:([a-f0-9]+):([a-f0-9]+)$/);
  if (!mapped) return false;
  const first = Number.parseInt(mapped[1], 16);
  const second = Number.parseInt(mapped[2], 16);
  return ipv4Allowed([first >> 8, first & 255, second >> 8, second & 255].join("."));
}

function versionContext(line, index, value) {
  const before = line.slice(0, index);
  const after = line.slice(index + value.length);
  return (
    /(?:^|[\s"'=/@:+(])v$/i.test(before) ||
    /(?:^|[\s{,])["']?(?:version|specifier|node-version)["']?\s*[:=]\s*["']?$/i.test(before) &&
      /^(?:[-+][\w.-]+)?(?:[\s"',)}]|$)/.test(after)
  );
}

// [DX-EXP1] Why: inspect decoded forms while keeping diagnostics on their source line.
// Rejected: logging a matching excerpt (it can contain the value the scan is meant to keep out).
function decodedForms(line) {
  const json = (input) => input
    .replace(/\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, a, b) =>
      /^(?:000[ad]|0[ad])$/i.test(a ?? b) ? " " : String.fromCharCode(Number.parseInt(a ?? b, 16)))
    .replace(/\\([/@.:])/g, "$1");
  const percent = (input) => input.replace(/%([0-9a-f]{2})/gi, (_, hex) => {
    const char = Number.parseInt(hex, 16);
    return char >= 32 && char <= 126 ? String.fromCharCode(char) : " ";
  });
  const html = (input) => input.replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (_, value) => {
    const code = value[0].toLowerCase() === "x" ? Number.parseInt(value.slice(1), 16) : Number(value);
    return code >= 32 && code <= 126 ? String.fromCharCode(code) : " ";
  });
  const decoded = json(html(percent(line)));
  return new Set([line, json(line), percent(line), html(line), decoded, html(percent(decoded))]);
}

const rules = {
  "home-path": /(?:[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|\/(?:Users|home)\/|(?:^|[\s"'=(])~\/|(?:^|[\s"'=(])\/root\/(?=[\w.]))[^\s"'`<>,;)}]*/gi,
  "socket-path": /(?:unix:(?:\/\/)?[\\/][\w.~%-][^\s"'`<>,;)|]*|(?:[A-Z]:)?(?:[\\/][\w.-]+)+\.sock\b|[\\/](?:docker_engine|containerd\.sock)\b)/gi,
  "evidence-path": /(?:^|[\s"'`(])(?:\.\.?\/)*(?:lab\/|qualification\/)?evidence\/[A-Z]{2,}-[\w.-]+(?:\/[\w.-]+)*/g,
  "machine-name": /\b(?:[a-z][\w-]*(?:-MacBook|-Mac-Mini|-iMac|-ThinkPad|\.internal\b|\.local\b|\.lan\b|\.corp\b|\.home\.arpa\b)[\w.-]*|(?:DESKTOP|LAPTOP)-[a-z0-9]{6,})\b/gi,
  "credential": /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk_(?:live|test)_[\w]{12,}|sk-(?:proj-|svcacct-)?[\w-]{20,}|xox[baprs]-[\w-]{12,}|AIza[\w-]{30,}|npm_[a-z0-9]{30,}|eyJ[\w-]+\.[\w-]+\.[\w-]{8,})\b|(?:https?|postgres(?:ql)?|redis):\/\/[^\/\s:@]+:[^\/\s@]+@|(?:\b(?:bearer|basic)\s+)[\w~+./=-]{16,}(?=["'`\s;,)]|$)|\b(?:api[-_]?key|access[-_]?key|client[-_]?secret|auth[-_]?token|password|secret|token)\b["']?\s*[:=]\s*["'](?=[\w+./=-]{12,}["'])(?=[^"']*\d)[\w+./=-]+["']/gi,
};

function matches(line, dictionary) {
  const findings = [];
  for (const [rule, pattern] of Object.entries(rules)) {
    for (const match of line.matchAll(pattern)) findings.push({ rule, match });
  }
  for (const match of line.matchAll(/[a-z0-9.!#$%&'*+=?^_`{|}~-]+@(?:[a-z0-9-]+\.)+(?:xn--[a-z0-9-]+|[a-z]{2,63})\b/gi)) {
    const value = match[0].toLowerCase();
    if (value !== genericEmail) findings.push({
      rule: "email",
      match,
      mandatory: value === "noreply@anthropic.com" || value.endsWith(".local"),
    });
  }
  for (const match of line.matchAll(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g)) {
    const decimal = match[0].split(".").map(Number).join(".");
    if (isIP(decimal) === 4 && !ipv4Allowed(decimal) && !versionContext(line, match.index, match[0]))
      findings.push({ rule: "ipv4", match });
  }
  for (const match of line.matchAll(/(?<![\w:])(?:[\da-f]{0,4}:){2,7}(?:\d{1,3}(?:\.\d{1,3}){3}|[\da-f]{0,4})(?![\w:])/gi)) {
    if (isIP(match[0]) === 6 && !ipv6Allowed(match[0])) findings.push({ rule: "ipv6", match });
  }
  for (const match of line.matchAll(/\b(?:https?|wss?):\/\/[^\s"'`<>)]+/gi)) {
    try {
      const normalized = new URL(match[0]).hostname;
      if (isIP(normalized) !== 4 || ipv4Allowed(normalized)) continue;
      const host = match[0].slice(match[0].indexOf("://") + 3).split(/[/?#]/)[0].split("@").at(-1).split(":")[0];
      if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host))
        findings.push({ rule: "ipv4", match: { 0: host, index: match.index + match[0].indexOf(host) } });
    } catch {
      // Text excerpts and template URL prefixes may be incomplete.
    }
  }
  if (dictionary) {
    for (const match of line.matchAll(dictionary)) findings.push({ rule: "private-value", match });
  }
  return findings;
}

export function makeScanner(allow, privateValues, issue) {
  const dictionary = privateValues.length
    ? new RegExp([...privateValues].sort((a, b) => b.length - a.length).map(escapePattern).join("|"), "gi")
    : undefined;
  const exceptions = new Set(allow.map(({ path, rule, value }) => JSON.stringify([path, rule, value])));
  function findings(line, path, permit) {
    const result = new Map();
    for (const decoded of decodedForms(line)) {
      for (const { rule, match, mandatory } of matches(decoded, dictionary)) {
        if (permit && !mandatory && exceptions.has(JSON.stringify([path, rule, match[0]]))) continue;
        if (!result.has(rule)) result.set(rule, match.index + 1);
      }
    }
    return result;
  }
  return {
    safePath(path) {
      return /[\x00-\x1f\x7f]/.test(path) || findings(path, path, false).size
        ? `[path sha256:${sha256(path).slice(0, 16)}]`
        : path;
    },
    path(path) {
      for (const [rule, column] of findings(path, path, true)) issue(rule, path, 1, "filename", column);
    },
    text(path, content) {
      for (const [index, line] of content.split(/\r?\n/).entries()) {
        for (const [rule, column] of findings(line, path, true)) issue(rule, path, index + 1, "", column);
      }
    },
  };
}

export const privacyRules = new Set([...Object.keys(rules), "email", "ipv4", "ipv6", "private-value"]);

const record = (value) => value && typeof value === "object" && !Array.isArray(value);
const strings = (value) => record(value) && Object.values(value).every((entry) => typeof entry === "string");
const keys = (value, names) => record(value) && Object.keys(value).sort().join(" ") === names;
const seedEntity = (value) => keys(value, "facts id") && typeof value.id === "string" &&
  Array.isArray(value.facts) && value.facts.every((fact) =>
    Array.isArray(fact) && (fact.length === 2 || fact.length === 3) &&
    fact.every((part) => typeof part === "string"));

function validateFixture(path, bytes, fixture, checksum, issue) {
  let content;
  try {
    content = utf8.decode(gunzipSync(bytes, { maxOutputLength: 25_000_000 }));
  } catch {
    issue("fixture-format", path, 1);
    return;
  }
  if (sha256(bytes) !== fixture.sha256 || checksum !== `${fixture.sha256}  ${path.split("/").at(-1)}\n`)
    issue("fixture-digest", path, 1);
  try {
    const data = JSON.parse(content);
    if (!keys(data, "accounts currentAt earlyAt release seed version") ||
        data.version !== fixture.version || data.seed !== fixture.seed ||
        !Number.isSafeInteger(data.earlyAt) || !Number.isSafeInteger(data.currentAt) ||
        data.earlyAt >= data.currentAt || !keys(data.release, "label reviewStatus") ||
        !strings(data.release) || !Array.isArray(data.accounts) ||
        data.accounts.length !== fixture.accounts.length) throw new Error();
    for (const [index, account] of data.accounts.entries()) {
      const expected = fixture.accounts[index];
      if (!keys(account, "catalog clients count id jobTypes name shape subjects") ||
          account.id !== expected.id || account.name !== expected.name || account.shape !== expected.shape ||
          account.count !== expected.subjects || !Number.isSafeInteger(account.clients) ||
          !Number.isSafeInteger(account.jobTypes) || !Array.isArray(account.catalog) ||
          account.catalog.length !== expected.catalog || !account.catalog.every(seedEntity) ||
          !Array.isArray(account.subjects) || account.subjects.length !== expected.subjects ||
          !account.subjects.every((subject) => keys(subject, "edits id name owned") &&
            typeof subject.id === "string" && typeof subject.name === "string" &&
            Array.isArray(subject.owned) && subject.owned.every(seedEntity) &&
            Array.isArray(subject.edits) && subject.edits.every((edit) =>
              keys(edit, "changes validAt") && Number.isSafeInteger(edit.validAt) && strings(edit.changes))))
        throw new Error();
    }
  } catch {
    issue("fixture-schema", path, 1);
  }
  return content;
}

export function scanFiles(files, fixture, scanner, issue) {
  const texts = new Map();
  for (const [path, { bytes }] of files) {
    scanner.path(path);
    if (path === fixture?.path) {
      const checksum = files.get(fixture.checksum)?.bytes.toString("utf8");
      const content = validateFixture(path, bytes, fixture, checksum, issue);
      if (content !== undefined) scanner.text(path, content);
      continue;
    }
    let content;
    try {
      content = utf8.decode(bytes);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(content)) throw new Error();
    } catch {
      issue("unknown-binary", path, 1);
      continue;
    }
    scanner.text(path, content);
    texts.set(path, content);
  }
  return texts;
}
