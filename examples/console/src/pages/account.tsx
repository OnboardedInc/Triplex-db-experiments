import { Term } from "@/components/console/term";
// [DX-CON1] Account page (DESIGN.md 8.6): find a subject by its number. SubjectsList is also the Subject type's
// Entities tab, so subjects are listed the same way wherever they are listed.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AnswerLine } from "@/components/console/answer-line";
import { DataTable, Mono } from "@/components/console/data-table";
import { PageTitle } from "@/components/console/layout";
import { EmptyState, ErrorAlert, Refused, TableSkeleton } from "@/components/console/states";
import { useTool } from "@/hooks/use-tool";
import { basisParams, recordedWords, toBasis, useBasis, validWords } from "@/lib/basis";
import { accountDescription, useConnection, useTools } from "@/lib/catalogue";
import { n, time } from "@/lib/format";
import type { FindSubjects, SubjectRow } from "@/lib/types";

const PAGE = 50;

export function AccountPage() {
  const { account = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const connection = useConnection();
  const tools = useTools();
  const selected = params.get("subjects");
  const subjectNumbers = selected?.split(",") ?? [];
  const showSelection =
    tools.has("read_many_subjects") &&
    subjectNumbers.length > 0 &&
    subjectNumbers.length <= 16 &&
    subjectNumbers.every((value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)));
  const r = connection.data?.roster.find((x) => x.account === account);
  if (connection.data && !r)
    return (
      <Refused
        reason={`There is no account named ${account}. Choose one of ${connection.data.roster.map((x) => x.account).join(", ")}.`}
      />
    );
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageTitle
        title={account}
        actions={
          r &&
          (!connection.data?.playground || r.subjects > 0) && (
            <span className="text-muted-foreground text-sm tabular-nums">
              {n(r.subjects)} subjects
              {r.subjects
                ? `, numbers ${n(r.firstSubject)} to ${n(r.lastSubject ?? r.firstSubject + r.subjects - 1)}`
                : ""}
            </span>
          )
        }
      >
        {connection.data?.playground && (
          <>
            Browse the example subjects in this <Term term="account" />
            {r ? ` (${accountDescription(r)})` : ""}.
          </>
        )}
      </PageTitle>
      {connection.data?.playground && r?.subjects === 0 ? (
        <EmptyState title="This account has no subjects." />
      ) : showSelection ? (
        <SelectedSubjects account={account} subjects={subjectNumbers.map(Number)} />
      ) : (
        <SubjectsList
          account={account}
          from={params.get("from")}
          setFrom={(f) => setParams((p) => (p.set("from", String(f)), p))}
        />
      )}
    </div>
  );
}

type SelectedSubject = Pick<SubjectRow, "subject" | "subjectId" | "status"> & {
  entities: number;
  facts: number;
};

function SelectedSubjects({ account, subjects }: { account: string; subjects: number[] }) {
  const { basis } = useBasis();
  const { accepts } = useTools();
  const answer = useTool<{ subjects: SelectedSubject[] }>("read_many_subjects", {
    account,
    subjects,
    basis: accepts("read_many_subjects", "basis") ? toBasis(basis) : undefined,
  });
  const search = new URLSearchParams(basisParams(basis)).toString();
  const columns: ColumnDef<SelectedSubject, unknown>[] = [
    {
      accessorKey: "subjectId",
      header: "Subject",
      cell: ({ row }) => (
        <Link to={{ pathname: `/accounts/${account}/subjects/${row.original.subject}`, search }}>
          <Mono>{row.original.subjectId}</Mono>
        </Link>
      ),
    },
    { accessorKey: "status", header: "Status" },
    { accessorKey: "entities", header: "Entities" },
    { accessorKey: "facts", header: "Facts" },
  ];
  if (answer.isError) return <ErrorAlert error={answer.error} onRetry={() => answer.refetch()} />;
  if (!answer.data) return <TableSkeleton rows={subjects.length} columns={4} />;
  return (
    <>
      <AnswerLine
        answer={answer.data}
        call={answer.call}
        recorded={recordedWords(basis)}
        valid={validWords(basis)}
      />
      <DataTable columns={columns} data={answer.data.subjects} rowKey={(row) => row.subjectId} />
    </>
  );
}

/** The subjects of one account by number, 50 a page, with a "go to subject" box; each row opens the subject. */
export function SubjectsList({
  account,
  from: fromParam,
  setFrom,
}: {
  account: string;
  from: string | null;
  setFrom: (from: number) => void;
}) {
  const navigate = useNavigate();
  const connection = useConnection();
  const r = connection.data?.roster.find((x) => x.account === account);
  const first = r?.firstSubject ?? 0;
  const last = r ? (r.lastSubject ?? r.firstSubject + r.subjects - 1) : 0;
  const from = Math.max(first, Number(fromParam ?? first) || first);
  const [go, setGo] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const count = r ? Math.min(PAGE, last - from + 1) : PAGE;
  const subjects = useTool<FindSubjects>(
    "find_subjects",
    { account, from, count },
    { enabled: Boolean(r) && count > 0 },
  );

  if (connection.data?.playground && r?.subjects === 0)
    return <EmptyState title="This account has no subjects." />;

  const columns: ColumnDef<SubjectRow, unknown>[] = [
    {
      accessorKey: "subject",
      header: "Subject",
      cell: (c) => (
        <Link
          className="tabular-nums underline-offset-4 hover:underline"
          to={`/accounts/${account}/subjects/${c.row.original.subject}`}
        >
          {c.row.original.subject}
        </Link>
      ),
    },
    {
      accessorKey: "subjectId",
      header: connection.data?.playground ? "Subject ID" : "Root entity",
      cell: (c) => (
        <Link to={`/accounts/${account}/subjects/${c.row.original.subject}`}>
          <Mono>{c.row.original.subjectId}</Mono>
        </Link>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: (c) =>
        c.row.original.status ? <Badge variant="outline">{c.row.original.status}</Badge> : null,
    },
    ...(!connection.data?.playground ? [{ accessorKey: "placements", header: "Placements" }] : []),
    {
      accessorKey: "lastRecordedAt",
      header: "Last recorded",
      cell: (c) => (
        <span className="tabular-nums">{time(c.row.original.lastRecordedAt, false)}</span>
      ),
    },
  ];

  const open = () => {
    if (!/^\d+$/.test(go)) return setRefusal("Give a subject number.");
    const num = Number(go);
    if (!r || num < first || num > last)
      return setRefusal(
        `${account} has subjects ${first} to ${last}. ${num} is outside the account's range.`,
      );
    setRefusal(null);
    navigate(`/accounts/${account}/subjects/${num}`);
  };

  return (
    <div className="space-y-4">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          open();
        }}
      >
        <span className="text-sm">Go to subject</span>
        <Input
          className="w-32 tabular-nums"
          inputMode="numeric"
          value={go}
          onChange={(e) => setGo(e.target.value.trim())}
          placeholder={String(first)}
          data-testid="go-subject"
        />
        <Button type="submit" size="sm">
          Open
        </Button>
      </form>
      {refusal && <Refused reason={refusal} />}
      {subjects.isError ? (
        <ErrorAlert error={subjects.error} onRetry={() => subjects.refetch()} />
      ) : (
        <>
          <AnswerLine
            answer={subjects.data}
            call={subjects.call}
            recorded="Recorded latest"
            valid="Valid now"
          />
          {subjects.isPending ? (
            <TableSkeleton rows={8} columns={5} />
          ) : (
            <DataTable
              columns={columns}
              data={subjects.data?.subjects ?? []}
              rowKey={(s) => String(s.subject)}
              dense
            />
          )}
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground tabular-nums">
              {r && r.subjects > 0 && (
                <>
                  Subject numbers {n(first)} to {n(last)} ·{" "}
                </>
              )}
              {n(r?.subjects ?? 0)} total subjects
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={from <= first}
                onClick={() => setFrom(Math.max(first, from - PAGE))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={from + PAGE > last}
                onClick={() => setFrom(from + PAGE)}
              >
                Next
              </Button>
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Subjects are listed by account and number. A protected value is never looked up by its
            value. This list always reads the latest data.
          </p>
        </>
      )}
    </div>
  );
}
