import assert from "node:assert/strict";

export type Receipt = { position: number; txId: string };
type Commit = { commandIds: readonly string[]; positions: readonly string[]; txIds: readonly string[] };
type TaggedLong = { t: string; v: string };
type StoredClaim = {
  commandId?: string;
  txId: string | null;
  receipt?: { status: string; position?: TaggedLong; txId?: string; t?: TaggedLong };
};

export async function indexStoredCommit(
  stored: Map<string, Receipt>,
  t: string,
  commit: Commit,
  claim: (commandId: string) => Promise<StoredClaim>,
) {
  // [TH3R-3] Why: each member's claim was checked to be among the commit's coordinates, not that the members' claims
  // differ; two members claiming one position or one transaction ID would each pass. Rejected: a check over the whole
  // index only (it would not name the commit).
  const claimedPositions = new Set<number>(), claimedTxIds = new Set<string>();
  for (const commandId of commit.commandIds) {
    assert(!stored.has(commandId), `Duplicate stored command ${commandId} at t=${t}`);
    // [DX-TH3] Why: the feed's three lists are independently ordered, and a logical member has its own receipt.
    // Rejected: zipping the arrays or using the first coordinate for every member (both can assign another save's receipt).
    if (commit.commandIds.length === 1 && commit.positions.length === 1 && commit.txIds.length === 1) {
      stored.set(commandId, { position: Number(commit.positions[0]), txId: commit.txIds[0]! });
      continue;
    }
    const found = await claim(commandId);
    const receipt = found.receipt;
    assert(found.commandId === commandId && receipt?.status === "committed" && receipt.t?.t === "long"
      && receipt.t.v === t && receipt.position?.t === "long" && commit.positions.includes(receipt.position.v)
      && found.txId && receipt.txId === found.txId && commit.txIds.includes(found.txId),
    `Stored claim ${commandId} does not match log commit at t=${t}`);
    const position = Number(receipt.position.v), txId = found.txId!;
    assert(!claimedPositions.has(position), `Two members of the commit at t=${t} claim position ${position}`);
    assert(!claimedTxIds.has(txId), `Two members of the commit at t=${t} claim transaction ID ${txId}`);
    claimedPositions.add(position); claimedTxIds.add(txId);
    stored.set(commandId, { position, txId });
  }
}

export function receiptDifferences(
  results: readonly { command: string; outcome: string; position?: number; txId?: string }[],
  stored: ReadonlyMap<string, Receipt>,
): string[] {
  const differences: string[] = [];
  for (const result of results) {
    const receipt = stored.get(result.command);
    if (result.outcome === "ok" && receipt && (receipt.position !== result.position || receipt.txId !== result.txId))
      differences.push(result.command);
  }
  return differences;
}
