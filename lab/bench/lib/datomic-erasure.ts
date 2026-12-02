import { DatomicClient, withDatomicErasureSequence } from "../../../packages/datomic/dist/index.js";
import { runtimeApi } from "./triplex.ts";
import type { CompositionHandle } from "./composition.ts";

export class ErasureChanged extends Error {
  override readonly name = "ErasureFrontierChanged";
}
export type ErasureSource = Pick<CompositionHandle, "backend" | "scopeName">;

// [DX-ERASE1] Why: derived work must verify the current authority independently of its old data pin.
// Rejected: treating the position or the presence of a native handle as an erasure ticket.
// [DX-ERA2] `account` (optional): on a database guarded per account the answer also carries that account's removal
// sequence (accountSeq) and the sequence of entities outside every account (unscopedSeq). Without it, as before.
export async function readErasure(source: Partial<ErasureSource>, account?: string) {
  if (source.backend?.name !== "datomic" || source.backend.url.startsWith("memory://")) return;
  if (!source.scopeName) throw new ErasureChanged("Datomic scope identity is absent");
  const scope = String(runtimeApi.DatabaseScope.test(source.scopeName));
  const client = new DatomicClient(source.backend.url);
  try {
    const db = "s2-" + Buffer.from(scope).toString("base64url");
    const cut = account === undefined
      ? await client.erasureFrontier(db)
      : await client.request<Awaited<ReturnType<DatomicClient["erasureFrontier"]>> & {
          perAccount?: boolean; accountSeq?: number; unscopedSeq?: number;
        }>("GET", `/v2/db/${db}/erasure-frontier?account=${encodeURIComponent(account)}`);
    if (cut.protected) return cut;
  } finally {
    client.close();
  }
}
// [DX-ERA2] With `account` on a database guarded per account, an input read at removal sequence `sequence` is still
// current when no removal published after it touched that account or an entity outside every account. Otherwise (no
// account, or a database-wide database) the sequence must be unchanged, as before.
export async function recheckErasure(source: Partial<ErasureSource>, sequence: number | undefined, account?: string) {
  const current = await readErasure(source, account);
  if (!stampCurrent(current, sequence)) throw new ErasureChanged("Discard the old protected input cut");
  return current;
}
type Frontier = Awaited<ReturnType<typeof readErasure>> & { perAccount?: boolean; accountSeq?: number; unscopedSeq?: number };
/**
 * [DX-ACT11] Whether `sequence`, the removal sequence a writer stored with what it derived, is still current against
 * `current` (readErasure's answer, or undefined on a database with no protection). An answer read for an account on a
 * database guarded per account carries that account's sequence and the unscoped one: then no removal published after
 * `sequence` touched the account or an entity outside every account (DX-ERA2's narrow form). Otherwise the sequence
 * must be unchanged. The rule recheckErasure has applied since DX-ERA2, now shared by the writers that compare a stored
 * stamp with a frontier they read themselves (the notice cursor, the receiver).
 */
export function stampCurrent(current: Frontier | undefined, sequence: number | undefined) {
  const narrow = current?.perAccount === true && sequence !== undefined &&
    Number.isSafeInteger(current.accountSeq) && Number.isSafeInteger(current.unscopedSeq);
  return narrow
    ? sequence! <= current!.seq && current!.accountSeq! <= sequence! && current!.unscopedSeq! <= sequence!
    : current?.seq === sequence;
}
/**
 * [DX-ACT11] The account whose removal sequence guards a held account's derived data on a database guarded per
 * account: the <account> of its subjects' prefix `acct/<account>/` (DX-ERA2's buckets). Undefined for any other store
 * (its subjects are outside every account prefix, so only the database's whole sequence speaks for them).
 */
export const removalAccount = (s: { held?: { account: string; prefix: string } }) =>
  s.held && s.held.prefix === "acct/" + s.held.account + "/" ? s.held.account : undefined;
/**
 * [DX-ACT11] A derived write's ticket: on a database guarded per account (the frontier was read for the account and
 * says so), the ticket names the account, so the gateway refuses the write only for a removal in that account or
 * outside every account; otherwise the database-wide ticket, as before.
 */
export function ticketOf<T extends { seq: number; database: string }>(authority: T | undefined, account: string | undefined) {
  return authority && account !== undefined && (authority as { perAccount?: boolean }).perAccount === true
    ? { ...authority, accounts: [account] as readonly string[] }
    : authority;
}
// [DX-ERA2] `accounts` (optional): the accounts this derived write read; a database guarded per account then refuses
// it only for a removal in one of them. Without it the ticket is the database-wide one, as before.
export function withErasure<A>(
  sequence: number | undefined,
  work: () => A,
  sourceDatabase?: string,
  accounts?: readonly string[],
) {
  return sequence === undefined
    ? work()
    : withDatomicErasureSequence(sequence, work, false, sourceDatabase, accounts);
}

export function verifySameErasureAuthority(
  source: Partial<ErasureSource>,
  recipient: Partial<ErasureSource>,
) {
  if (recipient.backend?.name !== "datomic" || source.backend?.url !== recipient.backend.url)
    throw new ErasureChanged("Recipient cannot verify the source in its commit");
}
