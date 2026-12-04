// [DX-CON1] The basis control's state: the recorded axis and the valid axis, set independently (DESIGN.md 7.1). It
// applies to Data and Query; Journal and Configuration stay current. Kept in the URL (?recorded=..&valid=..) so a link
// opens the same cut, and remembered for the session.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import type { Basis } from "./api";
import { n, time, timeMs } from "./format";

export type Recorded =
  | { mode: "latest" }
  | { mode: "position"; position: number }
  | { mode: "recordedAt"; at: string; milliseconds?: number };
export type Valid = { mode: "now" } | { mode: "date"; date: string; milliseconds?: number };
export type BasisState = { recorded: Recorded; valid: Valid };

const LATEST: BasisState = { recorded: { mode: "latest" }, valid: { mode: "now" } };

export function urlMilliseconds(text: string | null): number | undefined {
  if (!text || !/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) return;
  const ms = Number(text);
  return Number.isFinite(new Date(ms).getTime()) ? ms : undefined;
}

export function parseBasis(params: URLSearchParams): BasisState {
  // [DX-FIX1] Why: older tool replies used their input field names in URLs.
  // Rejected: requiring callers to regenerate saved Console links.
  const legacyInstant = (key: string) => {
    const value = params.get(key);
    if (!value || !/^\d+$/.test(value)) return value;
    const date = new Date(Number(value));
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  };
  const r = params.get("recorded") ?? params.get("position") ?? legacyInstant("recordedAt");
  const v = params.get("valid") ?? legacyInstant("validAt");
  const recordedAtMs = urlMilliseconds(params.get("recordedAtMs"));
  const validAtMs = urlMilliseconds(params.get("validAtMs"));
  // [DX-FIX1] Why: keep exact request numbers alongside ISO values used by the date controls.
  // Rejected: deriving gateway times from the displayed date strings.
  const recorded: Recorded =
    recordedAtMs !== undefined
      ? {
          mode: "recordedAt",
          at: new Date(recordedAtMs).toISOString(),
          milliseconds: recordedAtMs,
        }
      : r && /^\d+$/.test(r)
        ? { mode: "position", position: Number(r) }
        : r && !Number.isNaN(Date.parse(r))
          ? { mode: "recordedAt", at: r }
          : { mode: "latest" };
  const valid: Valid =
    validAtMs !== undefined
      ? { mode: "date", date: new Date(validAtMs).toISOString(), milliseconds: validAtMs }
      : v && !Number.isNaN(Date.parse(v))
        ? { mode: "date", date: v }
        : { mode: "now" };
  return { recorded, valid };
}

export function basisParams(b: BasisState): Record<string, string> {
  const out: Record<string, string> = {};
  if (b.recorded.mode === "position") out["recorded"] = String(b.recorded.position);
  if (b.recorded.mode === "recordedAt") {
    const ms = b.recorded.milliseconds;
    if (ms === undefined) out["recorded"] = b.recorded.at;
    else out["recordedAtMs"] = String(ms);
  }
  if (b.valid.mode === "date") {
    const ms = b.valid.milliseconds;
    if (ms === undefined) out["valid"] = b.valid.date;
    else out["validAtMs"] = String(ms);
  }
  return out;
}

/** The tool input form of a basis; undefined at latest and now. */
export function toBasis(b: BasisState): Basis | undefined {
  const out: Basis = {};
  if (b.recorded.mode === "position") out.position = b.recorded.position;
  if (b.recorded.mode === "recordedAt")
    out.recordedAt = b.recorded.milliseconds ?? new Date(b.recorded.at).toISOString();
  if (b.valid.mode === "date")
    out.validAt = b.valid.milliseconds ?? new Date(b.valid.date).toISOString();
  return Object.keys(out).length ? out : undefined;
}

export const isLatest = (b: BasisState) => b.recorded.mode === "latest" && b.valid.mode === "now";

export function recordedWords(b: BasisState) {
  return b.recorded.mode === "latest"
    ? "Recorded latest"
    : b.recorded.mode === "position"
      ? `Recorded at position ${b.recorded.position.toLocaleString("en-US")}`
      : `Recorded at ${b.recorded.at.replace("T", " ").slice(0, 16)}`;
}
export const validWords = (b: BasisState) =>
  b.valid.mode === "now" ? "Valid now" : `Valid on ${b.valid.date.slice(0, 10)}`;

export type ReadBasis = { recordedPosition?: number; recordedAt?: number; validAt: number };

// [DX-CON4] Why: the reply names both axes of the cut it used.
// Rejected: pinning the envelope's head or the controls' current date.
export function resolvedBasis(cut: ReadBasis) {
  const valid: Valid = {
    mode: "date",
    date: new Date(cut.validAt).toISOString(),
    milliseconds: cut.validAt,
  };
  const recorded: Recorded | undefined =
    cut.recordedAt !== undefined
      ? {
          mode: "recordedAt",
          at: new Date(cut.recordedAt).toISOString(),
          milliseconds: cut.recordedAt,
        }
      : cut.recordedPosition !== undefined
        ? { mode: "position", position: cut.recordedPosition }
        : undefined;
  const utc = (ms: number) => {
    if (ms % 1000 === 0) return `${time(ms)} UTC`;
    if (Number.isInteger(ms)) return `${timeMs(ms)} UTC`;
    const fractional = /\.(\d+)$/.exec(String(ms))?.[1];
    return fractional
      ? `${timeMs(ms)}${fractional} UTC`
      : `${timeMs(ms)} UTC (${ms} milliseconds since epoch)`;
  };
  return {
    pin: recorded && { recorded, valid },
    recorded:
      cut.recordedAt !== undefined
        ? `Recorded at ${utc(cut.recordedAt)}`
        : cut.recordedPosition !== undefined
          ? `Recorded at position ${n(cut.recordedPosition)}`
          : undefined,
    valid: `Valid at ${utc(cut.validAt)}`,
  };
}

type Ctx = { basis: BasisState; setBasis: (b: BasisState) => void; reset: () => void };
const BasisContext = createContext<Ctx>({ basis: LATEST, setBasis: () => {}, reset: () => {} });

export function BasisProvider({ children }: { children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const basis = useMemo(() => parseBasis(params), [params]);
  const setBasis = useCallback(
    (b: BasisState) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("recorded");
          next.delete("valid");
          next.delete("recordedAtMs");
          next.delete("validAtMs");
          next.delete("position");
          next.delete("recordedAt");
          next.delete("validAt");
          for (const [k, v] of Object.entries(basisParams(b))) next.set(k, v);
          return next;
        },
        { replace: false },
      ),
    [setParams],
  );
  const reset = useCallback(() => setBasis(LATEST), [setBasis]);
  return (
    <BasisContext.Provider value={{ basis, setBasis, reset }}>{children}</BasisContext.Provider>
  );
}

export const useBasis = () => useContext(BasisContext);
export { LATEST };
