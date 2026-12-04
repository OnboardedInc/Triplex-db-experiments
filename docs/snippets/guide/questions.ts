import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const session = Effect.gen(function* () {
  const store = yield* Triples;

  // #region seed
  const statuses = ["Active", "Review", "Review", "Active", "Review"];
  yield* store.transact(
    statuses.flatMap((status, index) => {
      const entityId = EntityId.make(`acct/deep-1/pl:0000000${index + 1}`);
      return [
        { op: "assert", entityId, attribute: ":subject/status", value: string(status) },
        {
          op: "assert",
          entityId,
          attribute: ":subject/name",
          value: string(`Vexari ${index + 1}`),
        },
      ] as const;
    }),
  );
  // #endregion seed

  // #region list
  const page = yield* store.query(
    {
      find: ["?subject", "?name"],
      where: [
        ["?subject", ":subject/status", "Review"],
        ["?subject", ":subject/name", "?name"],
      ],
      orderBy: [{ variable: "?subject", direction: "asc" }],
    },
    { pageSize: 2, includeBasis: true },
  );
  console.log(page.results);
  console.log({ position: page.basis?.recordedPosition, more: page.nextCursor !== undefined });
  // #endregion list

  // #region count
  const counts = yield* store.queryAll({
    find: ["?status", "?subjects"],
    where: [["?subject", ":subject/status", "?status"]],
    aggregate: [["count", "?subject", "?subjects"]],
  });
  console.log(counts.results);
  // #endregion count

  // #region malformed
  const malformed = yield* Effect.flip(
    store.queryAll({
      find: ["?status"],
      where: [["?subject", ":subject/status", "?status"]],
      aggregate: [["count", "?subject", "?subjects"]],
    }),
  );
  console.log(malformed._tag, "-", malformed.message);
  // #endregion malformed
});

await Effect.runPromise(session.pipe(Effect.provide(KvTriples.layer)));
