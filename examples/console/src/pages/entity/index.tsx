// [DX-CON1] Entity page (DESIGN.md 8.7): one entity, or one subject, in five views. "Read as subject" pulls the reach.
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnswerLine } from "@/components/console/answer-line";
import { Mono } from "@/components/console/data-table";
import { PageTitle } from "@/components/console/layout";
import { useTool } from "@/hooks/use-tool";
import {
  EmptyState,
  ErrorAlert,
  NotInCatalogue,
  Slow,
  TableSkeleton,
} from "@/components/console/states";
import { recordedWords, toBasis, urlMilliseconds, useBasis, validWords } from "@/lib/basis";
import { useConnection, useTools } from "@/lib/catalogue";
import { n, plural, shortId } from "@/lib/format";
import type { FieldHistory } from "@/lib/types";
import { ControlHelp, Term } from "@/components/console/term";
import { ChangeFactSheet } from "./change-fact-sheet";
import { FactsTab } from "./facts-tab";
import { HistoryTab } from "./history-tab";
import { JournalTab } from "./journal-tab";
import { targetOf, useEntityRead } from "./model";
import { TimeTab } from "./time-tab";
import { DerivationsTab } from "./derivations-tab";

export function EntityPage() {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const tools = useTools();
  const playground = useConnection().data?.playground;
  const requested = targetOf(params);
  // [DX-BLD1] Why: both numbered tools use the connection's subject resolver.
  // Rejected: deriving the ID from the URL, since the playground and imported accounts use different IDs.
  const needsLookup =
    !params.entityId && requested?.subject !== undefined && tools.has("find_subjects");
  const lookup = useTool<{ subjects: { subject: number; subjectId: string }[] }>(
    "find_subjects",
    { account: requested?.account, from: requested?.subject, count: 1 },
    { enabled: needsLookup },
  );
  const resolvedId = lookup.data?.subjects.find((s) => s.subject === requested?.subject)?.subjectId;
  const target = needsLookup
    ? resolvedId && requested
      ? { ...requested, entity: resolvedId }
      : null
    : tools.isSuccess || params.entityId
      ? requested
      : null;
  const { basis, reset } = useBasis();
  const asSubjectParam = search.get("subject") ?? search.get("asSubject");
  const asSubject = asSubjectParam === null ? Boolean(target?.isRoot) : asSubjectParam === "1";
  const read = useEntityRead(target, asSubject);
  const tab = search.get("tab") ?? "facts";
  const selected = search.get("e") ?? target?.entity ?? "";
  const attribute = search.get("attribute") ?? undefined;
  const historyLimit = Number(search.get("limit"));
  const automaticTime = Boolean(
    playground &&
    tab === "time" &&
    !search.has("comparisonPosition") &&
    !search.has("at") &&
    !search.has("atMs") &&
    !search.has("believed") &&
    !search.has("believedAtMs") &&
    !search.has("believedPosition") &&
    !search.has("recordedAt"),
  );
  const firstField = read.facts.find((fact) => fact.entity === selected)?.attribute;
  const changed = useTool<FieldHistory>(
    "field_history",
    {
      entity: selected,
      attribute: attribute ?? firstField,
      chooseChanged: !attribute,
      limit: 1,
      basis: toBasis(basis),
    },
    {
      enabled:
        automaticTime && Boolean(firstField) && tools.accepts("field_history", "chooseChanged"),
    },
  );
  const comparison = automaticTime ? changed.data?.comparison : undefined;
  const [sheet, setSheet] = useState<{ entity: string; attribute?: string } | null>(null);
  const set = (p: Record<string, string | undefined>) =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(p)) v === undefined ? next.delete(k) : next.set(k, v);
        return next;
      },
      { replace: true },
    );

  if (needsLookup && lookup.isError)
    return <ErrorAlert error={lookup.error} onRetry={() => lookup.refetch()} />;
  if ((!tools.isSuccess && !params.entityId) || (needsLookup && lookup.isPending))
    return tools.isError ? (
      <ErrorAlert error={tools.error} />
    ) : (
      <TableSkeleton rows={10} columns={5} />
    );
  if (!target)
    return <EmptyState title={needsLookup ? "No subject with that number." : "No entity named."} />;
  const ns = target.account ? `acct/${target.account}/` : "";
  const entityCount =
    (asSubject ? read.entities : undefined) ?? new Set(read.facts.map((f) => f.entity)).size;
  const sub = target.subject !== undefined ? String(target.subject).padStart(8, "0") : "";
  const editable = (e: string) =>
    tools.accepts("save_facts", "entity") ||
    [`${ns}pl:${sub}`, `${ns}wk:${sub}`, `${ns}i9:${sub}`].includes(e);
  const title =
    target.isRoot && target.subject !== undefined ? (
      <>
        Subject {n(target.subject)} of {target.account}
      </>
    ) : (
      <Mono className="text-lg">{shortId(target.entity)}</Mono>
    );

  if (!read.via && read.ready)
    return <NotInCatalogue tool="read_entity" what="Reading this entity" />;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <PageTitle
        title={title}
        actions={
          <>
            <Mono className="text-muted-foreground">{target.entity}</Mono>
            <div className="flex items-center gap-2">
              <Switch
                id="as-subject"
                checked={asSubject}
                onCheckedChange={(v) => set({ subject: v ? "1" : "0", asSubject: undefined })}
              />
              <Label htmlFor="as-subject">Read as subject</Label>
            </div>
            <Button
              size="sm"
              onClick={() => setSheet({ entity: selected, attribute })}
              disabled={!editable(selected)}
              data-testid="change-fact"
            >
              Change a fact
            </Button>
          </>
        }
      >
        {target.subject !== undefined && !target.isRoot && (
          <>
            Part of{" "}
            <Link
              className="underline underline-offset-4"
              to={`/accounts/${target.account}/subjects/${target.subject}`}
            >
              subject {target.subject} of {target.account}
            </Link>
            .{" "}
          </>
        )}
        {playground ? "See this record’s facts, earlier values and saves." : null}
      </PageTitle>
      <p className="text-muted-foreground text-sm">
        {read.entityType && read.entityType !== "untyped" ? (
          <>
            <Term term="entity type">Entity type</Term> {read.entityType}.
          </>
        ) : playground ? (
          read.data ? (
            <>
              No <Term term="entity type" /> is recorded on these facts.
            </>
          ) : null
        ) : (
          "No entity type: this record came from the bulk import, which did not tag records with a type. Its ID prefix identifies the record family, such as task, profile or file."
        )}
      </p>
      <Tabs value={tab} onValueChange={(t) => set({ tab: t })}>
        <TabsList>
          <TabsTrigger value="facts">Facts</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <ControlHelp help={playground ? "Both time axes" : undefined}>
            <TabsTrigger value="time">Both time axes</TabsTrigger>
          </ControlHelp>
          <ControlHelp help={playground ? "Journal" : undefined}>
            <TabsTrigger value="journal">Journal</TabsTrigger>
          </ControlHelp>
          <TabsTrigger value="derivations">Derivations</TabsTrigger>
        </TabsList>
        <TabsContent value="facts" className="mt-4 space-y-3">
          <Slow show={read.slow} elapsed={read.elapsed}>
            Pulling the subject.
          </Slow>
          {read.isError ? (
            <ErrorAlert error={read.error} onRetry={() => read.refetch()} />
          ) : read.isPending ? (
            <TableSkeleton rows={10} columns={5} />
          ) : (
            <>
              <AnswerLine
                answer={read.data}
                call={read.call}
                recorded={read.basisIgnored ? "Recorded latest" : recordedWords(basis)}
                valid={read.basisIgnored ? "Valid now" : validWords(basis)}
              />
              {read.basisIgnored && (
                <p className="text-muted-foreground text-xs">
                  The basis in the header is not applied here yet: the server's {read.via} reads at
                  the latest position until it takes a basis.
                </p>
              )}
              <p className="text-sm">
                {plural(read.facts.length, "fact")} in {plural(entityCount, "entity", "entities")}
                {!playground && ", "}
                {!playground &&
                  `${plural(read.data?.timing.requests ?? 0, "request")}, one position`}
              </p>
              {read.facts.length === 0 ? (
                <EmptyState
                  title={
                    playground
                      ? "No facts were recorded for this record at the selected position and date."
                      : "This entity has no facts at this basis."
                  }
                >
                  <Button variant="outline" size="sm" onClick={reset}>
                    Back to latest
                  </Button>
                </EmptyState>
              ) : (
                <FactsTab
                  facts={read.facts}
                  root={target.entity}
                  ns={ns}
                  selected={
                    read.facts.some((f) => f.entity === selected) ? selected : target.entity
                  }
                  onSelect={(e) => set({ e })}
                  entityType={read.entityType}
                  canEdit={editable}
                  onEdit={(entity, attr) => setSheet({ entity, attribute: attr })}
                  onHistory={(entity, attr) => set({ tab: "history", e: entity, attribute: attr })}
                />
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          {read.facts.length || attribute ? (
            <HistoryTab
              target={target}
              facts={read.facts}
              entity={selected}
              attribute={attribute}
              limit={
                Number.isInteger(historyLimit) && historyLimit >= 1 && historyLimit <= 2000
                  ? historyLimit
                  : 40
              }
              onChange={(e, a) => set({ e, attribute: a || undefined })}
            />
          ) : (
            <TableSkeleton />
          )}
        </TabsContent>
        <TabsContent value="time" className="mt-4">
          {(read.facts.length || search.has("comparisonPosition")) &&
          !(automaticTime && changed.isFetching) ? (
            <TimeTab
              key={selected}
              target={target}
              facts={read.facts}
              entity={read.facts.some((f) => f.entity === selected) ? selected : target.entity}
              attribute={attribute ?? comparison?.attribute}
              asSubject={
                asSubject &&
                search.has("comparisonPosition") &&
                (search.has("comparisonValid") || search.has("comparisonValidAtMs"))
              }
              at={
                urlMilliseconds(search.get("atMs")) ??
                search.get("at") ??
                comparison?.validAt ??
                undefined
              }
              believedAtMs={urlMilliseconds(search.get("believedAtMs"))}
              believed={
                search.get("believedPosition") ??
                search.get("believed") ??
                (comparison
                  ? String(comparison.position)
                  : automaticTime && read.data
                    ? String(read.data.position)
                    : undefined) ??
                (search.has("recordedAt") && basis.recorded.mode === "recordedAt"
                  ? basis.recorded.at
                  : undefined)
              }
              comparisonPosition={search.get("comparisonPosition") ?? undefined}
              comparisonValid={
                urlMilliseconds(search.get("comparisonValidAtMs")) ??
                search.get("comparisonValid") ??
                undefined
              }
              onChange={(p) =>
                set({
                  ...p,
                  ...("at" in p ? { atMs: undefined } : {}),
                  ...("believed" in p
                    ? {
                        believedAtMs: undefined,
                        believedPosition: undefined,
                        recordedAt: undefined,
                      }
                    : {}),
                })
              }
            />
          ) : (
            <TableSkeleton />
          )}
        </TabsContent>
        <TabsContent value="journal" className="mt-4">
          <JournalTab
            entity={selected}
            entities={asSubject ? [...new Set(read.facts.map((f) => f.entity))] : [selected]}
          />
        </TabsContent>
        <TabsContent value="derivations" className="mt-4">
          {tools.has("evaluate_derivation") ? (
            <DerivationsTab target={target} />
          ) : (
            <NotInCatalogue tool="evaluate_derivation" what="Derivations" />
          )}
        </TabsContent>
      </Tabs>
      {sheet && (
        <ChangeFactSheet
          open={Boolean(sheet)}
          onOpenChange={(v) => !v && setSheet(null)}
          target={target}
          entity={sheet.entity}
          attribute={sheet.attribute}
          facts={read.facts}
        />
      )}
    </div>
  );
}
