import { DatomicHttpError, type DatomicClient } from "./DatomicClient.js";

// [DX-ACT8, sixth review B1] The gateway refuses a journal page whose text passes its size bound (413
// JournalPageTooLarge, with `maximum`, the transactions that fitted, at least one: a page of one transaction is never
// refused). Every reader of the route gets what it asked for all the same: the caller's limit, or fewer only at the
// feed's real end. Without a refusal each reader sends exactly the request it sent before (the same route, body and
// timeout), one request per page. Rejected: returning the shorter page as the answer (the core's feed readers ask for
// 1,000 and take a shorter page as the end of the feed, so a materialization, a validation checkpoint or a derivation
// would stop at a stale position); a fixed smaller page for every reader.

type Client = Pick<DatomicClient, "request">;
type Body = { after: number; limit: number; waitMs: number } & Record<string, unknown>;
type Transaction = readonly [string, number, ...unknown[]];
export type JournalReply = { declined?: string; head: number; transactions: Transaction[] };

const timeoutFor = (waitMs: number) => Math.max(30_000, waitMs + 5000);

/** One request for a journal page; refused as too large, asked again for the `maximum` that fitted. `asked` is the limit
 * the answered request carried. */
export async function journalRequest<R extends JournalReply>(
  client: Client,
  db: string,
  body: Body,
) {
  for (;;)
    try {
      const reply = await client.request<R>(
        "POST",
        `/v2/db/${db}/transactions`,
        body,
        timeoutFor(body.waitMs),
      );
      return { reply, asked: body.limit };
    } catch (error) {
      const maximum =
        error instanceof DatomicHttpError && error.code === "JournalPageTooLarge"
          ? error.maximum
          : undefined;
      if (
        maximum === undefined ||
        !Number.isSafeInteger(maximum) ||
        maximum < 1 ||
        maximum >= body.limit
      )
        throw error;
      body = { ...body, limit: maximum };
    }
}

/**
 * A plain (unbounded) journal page of `body.limit` transactions after `body.after`, where a page shorter than asked is
 * the feed's end at the gateway's head. Answered whole: that one reply, as before. Refused: the transactions that fitted,
 * then the rest asked for from the last one's position (no wait, the whole remainder each time, itself paged down if
 * refused) until the caller's limit is held or a reply comes back short of what it asked (the end). The reply returned
 * is the last one's, with every transaction held. A declined reply declines the page.
 */
export async function journalPage<R extends JournalReply>(
  client: Client,
  db: string,
  body: Body,
): Promise<R> {
  let last = await journalRequest<R>(client, db, body);
  if (last.reply.declined !== undefined || last.asked === body.limit) return last.reply;
  const transactions = [...last.reply.transactions];
  while (transactions.length < body.limit && last.reply.transactions.length >= last.asked) {
    last = await journalRequest<R>(client, db, {
      ...body,
      after: transactions.at(-1)![1],
      limit: body.limit - transactions.length,
      waitMs: 0,
    });
    if (last.reply.declined !== undefined) return last.reply;
    transactions.push(...last.reply.transactions);
  }
  return { ...last.reply, transactions };
}
