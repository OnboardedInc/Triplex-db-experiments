import { useTypes } from "@/lib/config";
import { ControlHelp, Term } from "@/components/console/term";
// [DX-CON1] Home (DESIGN.md 8.3): what this database is, three ways in, the assistant, and the latest changes.
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Details, Timing } from "@/components/console/details";
import { AnswerLine } from "@/components/console/answer-line";
import { useNewType } from "@/components/console/sheets-context";
import { EmptyState, ErrorAlert, RecordClockNote, Slow } from "@/components/console/states";
import { PageTitle } from "@/components/console/layout";
import { useTool } from "@/hooks/use-tool";
import { accountDescription, useConnection, useDefaults, useTools } from "@/lib/catalogue";
import { n, shortId, time, timeMs } from "@/lib/format";
import type { Feed, Summary } from "@/lib/types";

export function changesWords(tx: Feed["transactions"][number]) {
  const retracts = tx.changes.filter((c) => c.op === "retract").length;
  const asserts = tx.changes.filter((c) => c.op === "assert").length;
  const entities = [...new Set(tx.changes.map((c) => c.entity))];
  const parts = [
    retracts && `${retracts} ${retracts === 1 ? "retract" : "retracts"}`,
    asserts && `${asserts} ${asserts === 1 ? "assert" : "asserts"}`,
  ].filter(Boolean);
  const on =
    entities.length === 1
      ? shortId(entities[0]!)
      : entities.length > 1
        ? `${entities.length} entities`
        : "";
  const hidden =
    tx.totalChanges > tx.changes.length
      ? ` (${tx.changes.length} of ${tx.totalChanges} shown)`
      : "";
  return { counts: parts.join(", ") || "no changes", on, hidden };
}

export function HomePage() {
  const connection = useConnection();
  const tools = useTools();
  const summary = useTool<Summary>("database_summary", {});
  const types = useTypes();
  const feed = useTool<Feed>("change_feed", { limit: 5 });
  const openNewType = useNewType();
  const defaults = useDefaults();
  const firstAccount = defaults.account;
  const [picked, setChosenAccount] = useState<string | undefined>();
  const chosenAccount = picked ?? firstAccount;
  const s = summary.data;
  const playground = connection.data?.playground;

  if (connection.isError)
    return (
      <div className="mx-auto max-w-3xl">
        <PageTitle title="Triplex Console" />
        <EmptyState
          title="Not connected"
          description={
            <>
              Run <code className="font-mono">bash demo/connect.sh</code>, then reload.
            </>
          }
        />
        <div className="mt-4">
          <ErrorAlert
            error={connection.error}
            hint={
              (connection.error as { detail?: { file?: string } }).detail?.file && (
                <div className="font-mono text-xs">
                  Connection file:{" "}
                  {(connection.error as { detail?: { file?: string } }).detail?.file}
                </div>
              )
            }
          />
        </div>
      </div>
    );

  const figures: [string, string | undefined, string | undefined][] = [
    [
      playground ? "Initial facts loaded" : "Records",
      s && n(s.recordsAtBringUp),
      playground || !s
        ? undefined
        : `counted at bring-up${s.serverReadyAt ? " " + time(s.serverReadyAt, false).slice(11) : ""}, not live`,
    ],
    ["Subjects", s && n(s.subjects), undefined],
    ["Accounts", s && n(s.accounts), undefined],
    [
      "Head position",
      s && n(s.head),
      s &&
        (playground
          ? `${n(s.transactionsSinceSeal)} positions since the playground loaded`
          : `${n(s.transactionsSinceSeal)} since the seal`),
    ],
    [
      "Entity types",
      !tools.has("list_entity_types")
        ? "not yet"
        : types.data
          ? String(types.data.types.length)
          : undefined,
      types.data?.release
        ? `in version ${types.data.release.label}`
        : tools.has("list_entity_types")
          ? types.data
            ? "no configuration version yet"
            : undefined
          : "configuration tools pending",
    ],
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PageTitle title="Triplex Console">
        {playground
          ? "Explore example worker records, the changes saved to them, and the rules that describe them."
          : `One Triplex database on Datomic with PostgreSQL storage. ${connection.data?.label}.`}
      </PageTitle>

      <section className="space-y-2">
        {summary.isError ? (
          <ErrorAlert error={summary.error} onRetry={() => summary.refetch()} />
        ) : (
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {figures.map(([label]) => (
                    <TableHead key={label}>
                      {playground && label === "Head position" ? (
                        <Term term="latest position">Head position</Term>
                      ) : playground && label === "Accounts" ? (
                        <Term term="account">Accounts</Term>
                      ) : playground && label === "Entity types" ? (
                        <Term term="entity type">Entity types</Term>
                      ) : (
                        label
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="hover:bg-transparent">
                  {figures.map(([label, value, note]) => (
                    <TableCell key={label} className="align-top">
                      {value === undefined ? (
                        <Skeleton className="h-7 w-24" />
                      ) : (
                        <div className="text-2xl font-semibold tabular-nums">{value}</div>
                      )}
                      <div className="text-muted-foreground mt-1 text-xs">{note ?? " "}</div>
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
        <AnswerLine answer={s} call={summary.call} hideTiming={Boolean(playground)} />
      </section>

      <section>
        {!playground && <h2 className="mb-3 text-sm font-medium">Start here</h2>}
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Ask a question</CardTitle>
              <CardDescription>
                {playground
                  ? "Try a query on a subject’s facts."
                  : "Triplex Datalog on any subject, at any position."}
              </CardDescription>
            </CardHeader>
            <CardFooter className="mt-auto">
              <Button asChild>
                <Link to="/query">Open Query</Link>
              </Button>
            </CardFooter>
          </Card>
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Browse the data</CardTitle>
              <CardDescription>
                {s
                  ? playground
                    ? `${n(s.subjects)} subjects across ${n(s.accounts)} accounts`
                    : `${s.accounts} accounts of ${n(Math.round(s.subjects / Math.max(1, s.accounts)))} subjects`
                  : "The accounts and their subjects"}
                , and the types you define.
              </CardDescription>
            </CardHeader>
            <CardFooter className="mt-auto">
              <div className="flex w-full items-center gap-2">
                <Select value={chosenAccount} onValueChange={setChosenAccount}>
                  <SelectTrigger className="h-9 flex-1" data-testid="home-account">
                    <SelectValue placeholder="Choose an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {defaults.accounts.map((a) => (
                      <SelectItem key={a.account} value={a.account}>
                        {a.account} (
                        {playground ? accountDescription(a) : `${n(a.subjects)} subjects`})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button asChild variant="outline" disabled={!chosenAccount}>
                  <Link to={`/accounts/${chosenAccount ?? ""}`}>Open</Link>
                </Button>
              </div>
            </CardFooter>
          </Card>
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Define an entity type</CardTitle>
              <CardDescription>
                Name it, add attributes, create and publish a version, then add entities from a
                form.
              </CardDescription>
            </CardHeader>
            <CardFooter className="mt-auto">
              <Button variant="outline" onClick={() => openNewType()}>
                New entity type
              </Button>
            </CardFooter>
          </Card>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
        <div>
          <h2 className="text-sm font-medium">Ask your assistant the same things</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {playground
              ? defaults.subject === undefined
                ? "Try a request from the tool catalogue."
                : `For example, “Show the facts for subject ${defaults.subject} of ${firstAccount}.”`
              : `For example: "What did we believe about subject ${defaults.subject ?? 0} of ${firstAccount ?? "an account"} on 1 June 2025?"`}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/assistant">See what to ask</Link>
        </Button>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">Latest changes</h2>
          <ControlHelp help={playground ? "Journal" : undefined}>
            <Button asChild variant="outline" size="sm">
              <Link to="/journal">Open Journal</Link>
            </Button>
          </ControlHelp>
        </div>
        <Slow show={feed.slow && !feed.data} elapsed={feed.elapsed}>
          Reading the journal.
        </Slow>
        {feed.isError ? (
          <ErrorAlert error={feed.error} onRetry={() => feed.refetch()} />
        ) : (
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    {playground ? <Term term="position">Position</Term> : "Position"}
                  </TableHead>
                  <TableHead>
                    {playground ? <Term term="record time">Record time</Term> : "Record time"}
                  </TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Changed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feed.isPending
                  ? Array.from({ length: 3 }, (_, i) => (
                      <TableRow key={i}>
                        {Array.from({ length: 4 }, (_, j) => (
                          <TableCell key={j}>
                            <Skeleton className="h-5" />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : [...(feed.data?.transactions ?? [])].reverse().map((tx) => {
                      const w = changesWords(tx);
                      return (
                        <TableRow key={tx.position}>
                          <TableCell className="tabular-nums">{n(tx.position)}</TableCell>
                          <TableCell className="tabular-nums">{timeMs(tx.recordedAt)}</TableCell>
                          <TableCell>
                            {tx.actor ?? (playground ? "Actor not recorded" : "bulk import")}
                          </TableCell>
                          <TableCell>
                            <span
                              className={
                                /^\d+ entities$/.test(w.on) ? "text-xs" : "font-mono text-xs"
                              }
                            >
                              {w.on}
                            </span>{" "}
                            <span className="text-muted-foreground ml-2 text-xs">{w.counts}</span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
              </TableBody>
            </Table>
          </div>
        )}
        <RecordClockNote
          playground={connection.data && Boolean(playground)}
          first={s?.recordTimeRange?.first}
          last={s?.recordTimeRange?.lastAtBringUp}
        />
        <AnswerLine
          answer={feed.data}
          call={feed.call}
          label="Head"
          hideTiming={Boolean(playground)}
        />
        {playground && (s || feed.data) && (
          <Details>
            <Timing answer={s} />
            <Timing answer={feed.data} />
          </Details>
        )}
      </section>
    </div>
  );
}
