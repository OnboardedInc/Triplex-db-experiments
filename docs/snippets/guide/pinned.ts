import { EntityId, KvTriples, Triples, string, type DatalogQuery } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const session = Effect.gen(function* () {
  const store = yield* Triples;
  // #region helper
  const setStatus = (value: string) =>
    Effect.gen(function* () {
      const live = yield* store.entity(subject);
      const old = live.filter((fact) => fact.attribute === ":subject/status");
      const receipt = yield* store.transact([
        ...old.map((fact) => ({ op: "retract", id: fact.id }) as const),
        { op: "assert", entityId: subject, attribute: ":subject/status", value: string(value) },
      ]);
      return receipt.position;
    });
  // #endregion helper

  // #region save
  const first = yield* store.transact([
    { op: "assert", entityId: subject, attribute: ":subject/note", value: string("Log-1") },
    { op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") },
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
  console.log(yield* setStatus("Active"), yield* store.currentPosition());
  // #endregion change

  // #region current
  const now = yield* store.queryAll(query, { includeBasis: true });
  console.log(now.results, now.basis?.recordedPosition);
  // #endregion current

  // #region cursor
  const cursor = page.nextCursor;
  if (cursor === undefined) throw new Error("Expected a second page");
  const rest = yield* store.query(query, { pageSize: 1, cursor, includeBasis: true });
  console.log(rest.results, rest.basis?.recordedPosition);
  // #endregion cursor

  // #region again
  console.log(yield* setStatus("Done"));
  const again = yield* store.query(query, { pageSize: 1, cursor, includeBasis: true });
  console.log(again.results, again.basis?.recordedPosition);
  // #endregion again

  // #region other-query
  const descending: DatalogQuery = {
    ...query,
    orderBy: [{ variable: "?attribute", direction: "desc" }],
  };
  const refused = yield* Effect.flip(store.query(descending, { pageSize: 1, cursor }));
  if (refused._tag === "PaginationCursorError") console.log(refused.reason, refused.message);
  // #endregion other-query

  // #region other-basis
  const otherDate = { validAt: Date.UTC(2020, 1, 11) };
  const mismatch = yield* Effect.flip(
    store.query(query, { pageSize: 1, cursor, basis: otherDate }),
  );
  if (mismatch._tag === "PaginationCursorError") console.log(mismatch.reason, mismatch.message);
  // #endregion other-basis
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
