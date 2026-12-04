// [DX-CON1] Both time axes tab (DESIGN.md 8.7): three views of one date side by side. With read_entity: three reads of
// the entity, each with its own basis, position and store time. Without it: read_subject_at for a loader-built subject.
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AnswerLine } from "@/components/console/answer-line";
import { AskAssistant } from "@/components/console/ask-assistant";
import { Mono } from "@/components/console/data-table";
import { EmptyState, ErrorAlert, NotInCatalogue, TableSkeleton } from "@/components/console/states";
import { useTool } from "@/hooks/use-tool";
import { callTool, type Answer, type Basis } from "@/lib/api";
import { urlMilliseconds } from "@/lib/basis";
import { useConnection, useTools } from "@/lib/catalogue";
import { day, ms, n, shortId } from "@/lib/format";
import { beforeLastChange } from "@/lib/session";
import type { AtView, Fact, ReadAt, ReadEntity } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Term } from "@/components/console/term";
import { Details, Timing } from "@/components/console/details";
import type { Target } from "./model";

function Controls({
  attributes,
  attribute,
  showAll,
  date,
  believed,
  onChange,
}: {
  attributes: string[];
  attribute: string | undefined;
  showAll?: boolean;
  date: string;
  believed: string;
  onChange: (p: Record<string, string | undefined>) => void;
}) {
  const playground = useConnection().data?.playground;
  const [dateDraft, setDateDraft] = useState(date);
  const [believedDraft, setBelievedDraft] = useState(believed);
  const applyBelieved = () => {
    if (believedDraft !== believed) onChange({ believed: believedDraft || undefined });
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm">Attribute</span>
      <Select
        value={attribute ?? (showAll ? "*" : "")}
        onValueChange={(a) => onChange({ attribute: a === "*" ? undefined : a })}
      >
        <SelectTrigger className="h-8 w-64 font-mono text-xs" data-testid="time-attribute">
          <SelectValue placeholder="Choose an attribute" />
        </SelectTrigger>
        <SelectContent>
          {showAll && <SelectItem value="*">All changed fields</SelectItem>}
          {attributes.map((a) => (
            <SelectItem key={a} value={a} className="font-mono text-xs">
              {a}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-sm">
        {playground ? <Term term="valid time">Valid on</Term> : "Valid on"}
      </span>
      <Input
        type="date"
        className="h-8 w-40"
        value={dateDraft}
        data-testid="time-date"
        onChange={(e) => {
          setDateDraft(e.target.value);
          if (e.target.value) onChange({ at: e.target.value });
        }}
      />
      <span className="text-sm">{playground ? <Term term="Believed at" /> : "Believed at"}</span>
      <Input
        className="h-8 w-44 tabular-nums"
        value={believedDraft}
        placeholder="position or record time"
        data-testid="time-believed"
        onChange={(e) => setBelievedDraft(e.target.value)}
        onBlur={applyBelieved}
        onKeyDown={(e) => e.key === "Enter" && applyBelieved()}
      />
      <span className="text-muted-foreground text-xs">
        a position, or a record time inside the database's range
      </span>
    </div>
  );
}

const valuesOf = (
  facts: { attribute: string; value: unknown }[] | undefined,
  attribute?: string,
) => {
  const list = (facts ?? []).filter((f) => f.attribute === attribute).map((f) => String(f.value));
  return list.length ? list.join(", ") : "no value";
};

export function TimeTab(props: {
  target: Target;
  facts: Fact[];
  entity: string;
  attribute?: string;
  asSubject?: boolean;
  at?: string | number;
  believed?: string;
  believedAtMs?: number;
  comparisonPosition?: string;
  comparisonValid?: string | number;
  onChange: (p: Record<string, string | undefined>) => void;
}) {
  const tools = useTools();
  if (tools.has("read_entity")) return <ByEntity {...props} />;
  if (props.target.subject === undefined)
    return <NotInCatalogue tool="read_entity" what="Both time axes for this entity" />;
  return <BySubject {...props} />;
}

function useDefaults(
  facts: Fact[],
  entity: string,
  attribute?: string,
  at?: string | number,
  believed?: string,
  believedAtMs?: number,
) {
  const connection = useConnection().data;
  const attributes = [
    ...new Set([
      ...facts.filter((f) => f.entity === entity).map((f) => f.attribute),
      ...(attribute ? [attribute] : []),
    ]),
  ].sort();
  const chosen = attribute ?? attributes[0];
  // Default "believed at": just before the entity's latest change, so a correction shows the earlier belief.
  const positions = facts
    .filter((f) => f.entity === entity)
    .map((f) => f.recordedPosition ?? f.position ?? 0);
  const latest = positions.length ? Math.max(...positions) : 0;
  const fallback = latest > 0 ? latest - 1 : (beforeLastChange() ?? connection?.sealed?.head);
  const believedText =
    believedAtMs === undefined
      ? (believed ?? (fallback !== undefined ? String(fallback) : ""))
      : Number.isInteger(believedAtMs)
        ? new Date(believedAtMs).toISOString()
        : String(believedAtMs);
  // [DX-FIX1] Why: a tool link can identify a valid instant within a day.
  // Rejected: changing an exact timestamp to the date control's default noon.
  const preciseAt = typeof at === "string" ? (urlMilliseconds(at) ?? at) : at;
  const linkedAt = preciseAt === undefined ? NaN : new Date(preciseAt).getTime();
  const date = (
    Number.isFinite(linkedAt)
      ? new Date(linkedAt)
      : new Date(connection?.playground?.validAt ?? Date.now())
  )
    .toISOString()
    .slice(0, 10);
  const position =
    believedAtMs === undefined && /^\d+$/.test(believedText) ? Number(believedText) : undefined;
  const recordedAt =
    position === undefined
      ? (believedAtMs ??
        urlMilliseconds(believedText) ??
        (Number.isNaN(Date.parse(believedText)) ? undefined : new Date(believedText).toISOString()))
      : undefined;
  return {
    connection,
    attributes,
    chosen,
    believedText,
    date,
    position,
    recordedAt,
    validAt:
      typeof preciseAt === "number"
        ? preciseAt
        : typeof at === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(at) && Number.isFinite(linkedAt)
          ? new Date(linkedAt).toISOString()
          : at === undefined && connection?.playground
            ? connection.playground.validAt
            : new Date(date + "T12:00:00Z").toISOString(),
  };
}

function comparisonRows(views: Fact[][]) {
  const rows = new Map<
    string,
    { key: string; entity: string; attribute: string; values: unknown[][] }
  >();
  for (const [i, facts] of views.entries()) {
    for (const { entity, attribute, value } of facts) {
      const key = JSON.stringify([entity, attribute]);
      let row = rows.get(key);
      if (!row) {
        row = { key, entity, attribute, values: views.map(() => []) };
        rows.set(key, row);
      }
      row.values[i]!.push(value);
    }
  }
  return [...rows.values()]
    .sort((a, b) => a.entity.localeCompare(b.entity) || a.attribute.localeCompare(b.attribute))
    .map((row) => ({
      ...row,
      changed: new Set(row.values.map((values) => JSON.stringify(values))).size > 1,
    }));
}

function ByEntity({
  target,
  facts,
  entity,
  attribute,
  asSubject,
  at,
  believed,
  believedAtMs,
  comparisonPosition,
  comparisonValid,
  onChange,
}: Parameters<typeof TimeTab>[0]) {
  const d = useDefaults(facts, entity, attribute, at, believed, believedAtMs);
  const believedBasis = {
    validAt: d.validAt,
    ...(d.position !== undefined
      ? { position: d.position }
      : d.recordedAt !== undefined
        ? { recordedAt: d.recordedAt }
        : {}),
  };
  const position =
    comparisonPosition && /^\d+$/.test(comparisonPosition) ? Number(comparisonPosition) : undefined;
  const correction = position !== undefined && comparisonValid === undefined;
  const later = { position, validAt: d.validAt };
  const bases: Array<Basis | undefined> = correction
    ? [believedBasis, later]
    : [
        position === undefined ? undefined : { position, validAt: comparisonValid },
        later,
        believedBasis,
      ];
  const calls = bases.map((basis) => ({
    name: "read_entity",
    input: { entity: asSubject ? target.entity : entity, basis, asSubject: asSubject || undefined },
  }));
  const results = useQueries({
    queries: calls.map((c) => ({
      queryKey: ["tool", c.name, c.input],
      queryFn: ({ signal }) => callTool<ReadEntity>(c.name, c.input, signal),
      retry: false,
    })),
  }) as {
    data?: Answer<ReadEntity>;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => void;
  }[];
  const dayWords = new Date(d.date + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const failed = results.find((r) => r.isError);
  const all = results.every((r) => r.data);
  const views = results.map((r) => (asSubject ? r.data?.subject?.facts : r.data?.facts) ?? []);
  // [DX-FIX1] Why: every cut of a subject includes its reach, with a separate value per entity and field.
  // Rejected: grouping child facts under the root or collapsing two children that share a field.
  const rows = comparisonRows(views);
  const differs = rows.filter((row) => row.changed);
  const chosen = asSubject ? attribute : d.chosen;
  const shown = chosen ? rows.filter((row) => row.attribute === chosen) : differs;
  const attrs = asSubject
    ? [...new Set([...d.attributes, ...rows.map((row) => row.attribute)])].sort()
    : d.attributes;
  const headers = correction
    ? ["Before correction", "After correction"]
    : [
        "Now",
        `True on ${dayWords}, as known now`,
        `Believed at ${d.position !== undefined ? `position ${n(d.position)}` : d.believedText} about ${dayWords}`,
      ];
  return (
    <div className="space-y-3">
      <Controls
        attributes={attrs}
        attribute={chosen}
        showAll={asSubject === true}
        date={d.date}
        believed={d.believedText}
        onChange={onChange}
      />
      {failed ? (
        <ErrorAlert error={failed.error} onRetry={() => results.forEach((r) => r.refetch())} />
      ) : !all ? (
        <TableSkeleton rows={4} columns={4} />
      ) : (
        <>
          <div className="overflow-hidden rounded-md border" data-testid="time-table">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-48" />
                  {headers.map((h) => (
                    <TableHead key={h} className="whitespace-normal">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((row) => (
                  <TableRow key={row.key} className="hover:bg-transparent">
                    <TableCell>
                      {asSubject && (
                        <Mono className="block break-all">
                          {row.entity === target.entity ? shortId(row.entity) : row.entity}
                        </Mono>
                      )}
                      <Mono>{row.attribute}</Mono>
                    </TableCell>
                    {row.values.map((values, i) => (
                      <TableCell
                        key={i}
                        className={cn(
                          "w-1/4 text-base whitespace-normal break-all",
                          row.changed && i === row.values.length - 1 && "font-semibold",
                        )}
                      >
                        <Mono className="text-sm">
                          {values.length ? values.map(String).join(", ") : "no value"}
                        </Mono>
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow className="hover:bg-transparent">
                  <TableCell className="text-muted-foreground">Position</TableCell>
                  {results.map((r, i) => (
                    <TableCell key={i} className="tabular-nums">
                      {n(r.data!.position)}
                    </TableCell>
                  ))}
                </TableRow>
                {!d.connection?.playground && (
                  <>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="text-muted-foreground">Store</TableCell>
                      {results.map((r, i) => (
                        <TableCell key={i} className="tabular-nums">
                          {ms(r.data!.timing.serverMs)}
                        </TableCell>
                      ))}
                    </TableRow>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="text-muted-foreground">Round trip</TableCell>
                      {results.map((r, i) => (
                        <TableCell key={i} className="tabular-nums">
                          {ms(r.data!.timing.roundTripMs)}
                        </TableCell>
                      ))}
                    </TableRow>
                  </>
                )}
                <TableRow className="hover:bg-transparent">
                  <TableCell className="text-muted-foreground">Ask</TableCell>
                  {calls.map((c, i) => (
                    <TableCell key={i}>
                      <AskAssistant call={c} />
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>
          {d.connection?.playground && (
            <Details>
              {headers.map((header, i) => (
                <div key={header}>
                  {header}
                  <Timing answer={results[i]?.data} />
                </div>
              ))}
            </Details>
          )}
          <p className="text-sm" data-testid="time-summary">
            {d.connection?.playground && differs.length === 0 ? (
              "No field changed between these views."
            ) : (
              <>
                {n(differs.length)} of {n(rows.length)}{" "}
                {rows.length === 1 ? "field differs" : "fields differ"} between the views.
              </>
            )}
          </p>
          {!correction && views[2]?.length === 0 && (
            <p className="text-muted-foreground text-xs">
              Nothing was recorded about this entity at that position or record time.
              {!d.connection?.playground &&
                ` Record time on this database runs from ${d.connection?.recordTimeRange?.first?.slice(0, 16).replace("T", " ")} and runs about a year ahead of wall time.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function BySubject({
  target,
  facts,
  entity,
  attribute,
  at,
  believed,
  believedAtMs,
  onChange,
}: Parameters<typeof TimeTab>[0]) {
  const tools = useTools();
  const d = useDefaults(facts, entity, attribute, at, believed, believedAtMs);
  const ns = target.account ? `acct/${target.account}/` : "";
  const input = {
    account: target.account,
    subject: target.subject,
    at: String(d.validAt),
    attribute: d.chosen,
    position: tools.accepts("read_subject_at", "position") ? d.position : undefined,
    recordedAt: d.recordedAt === undefined ? undefined : String(d.recordedAt),
  };
  const q = useTool<ReadAt>("read_subject_at", input, { enabled: Boolean(d.chosen) });
  const pick = (list: AtView[] | undefined) =>
    (list ?? []).filter((f) => f.entity === shortId(entity, ns) || f.entity === entity);
  const v = q.data
    ? [pick(q.data.current), pick(q.data.trueThenAsKnownNow), pick(q.data.believedThen)]
    : undefined;
  const dayWords = new Date(d.date + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return (
    <div className="space-y-3">
      <Controls
        attributes={d.attributes}
        attribute={d.chosen}
        date={d.date}
        believed={d.believedText}
        onChange={onChange}
      />
      {q.isError ? (
        <ErrorAlert error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <TableSkeleton rows={3} columns={4} />
      ) : !v ? (
        <EmptyState title="Choose an attribute." />
      ) : (
        <>
          <AnswerLine answer={q.data} call={q.call} />
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-48" />
                  <TableHead>Now</TableHead>
                  <TableHead>True on {dayWords}, as known now</TableHead>
                  <TableHead>
                    Believed at{" "}
                    {d.position !== undefined
                      ? `position ${n(d.position)}`
                      : day(q.data?.believedAsRecordedAt)}{" "}
                    about {dayWords}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="hover:bg-transparent">
                  <TableCell>
                    <Mono>{d.chosen}</Mono>
                  </TableCell>
                  {v.map((x, i) => (
                    <TableCell key={i} className="w-1/4 whitespace-normal break-all">
                      <Mono className="text-sm">{valuesOf(x, d.chosen)}</Mono>
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <p className="text-sm">
            Across the subject's <Mono>{d.chosen}</Mono> facts, {n(q.data!.differences.length)}{" "}
            differ between the three views. The three reads ran in one tool call; its store time is
            their sum.
          </p>
        </>
      )}
    </div>
  );
}
