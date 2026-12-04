import type { ReactNode } from "react";
import type { Envelope } from "@/lib/api";
import { ms, plural } from "@/lib/format";

export function Details({ children, label = "Timing" }: { children: ReactNode; label?: string }) {
  return (
    <details className="text-muted-foreground w-full text-xs" data-testid="answer-details">
      <summary className="w-fit cursor-pointer py-1">{label}</summary>
      <div className="flex flex-col gap-2 py-2">{children}</div>
    </details>
  );
}

export function Timing({ answer }: { answer?: Envelope }) {
  const t = answer?.timing;
  if (!t) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
      <span>Store {ms(t.serverMs)}</span>
      {t.consoleMs !== undefined && <span>Console {ms(t.consoleMs)}</span>}
      <span>Round trip {ms(t.roundTripMs)}</span>
      <span>{plural(t.requests, "request")}</span>
    </div>
  );
}
