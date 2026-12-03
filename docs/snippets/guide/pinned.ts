import { EntityId, KvTriples, Triples, string, type DatalogQuery } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region save
  const first = yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":person/note", value: string("Log-1") },
    { op: "assert", entityId: subject, attribute: ":person/status", value: string("Review") },
  ]);
  console.log(first.position);
  // #endregion save

  // #region basis
  const query: DatalogQuery = {
    find: ["?attribute", "?value"],
    where: [[subject, "?attribute", "?value"]],
    orderBy: [{ variable: "?attribute", direction: "asc" }],
  };
  const page = yield* store.query(query, { pageSize: 1, includeBasis: true });
  console.log(page.results, page.basis?.recordedPosition, page.nextCursor !== undefined);
  // #endregion basis

  // #region change
  const live = yield* store.entity(subject);
  const status = live.find((fact) => fact.attribute === ":person/status");
  if (!status) throw new Error("The status fact is missing");
  const second = yield* store.transact([
    { op: "retract", id: status.id },
    { op: "assert", entityId: subject, attribute: ":person/status", value: string("Active") },
  ]);
  console.log(second.position);
  // #endregion change

  // #region current
  const now = yield* store.queryAll(query, { includeBasis: true });
  console.log(now.results, now.basis?.recordedPosition);
  // #endregion current

  // #region cursor
  if (page.nextCursor === undefined) throw new Error("Expected a second page");
  const rest = yield* store.query(query, {
    pageSize: 1,
    cursor: page.nextCursor,
    includeBasis: true,
  });
  console.log(rest.results, rest.basis?.recordedPosition);
  // #endregion cursor
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
