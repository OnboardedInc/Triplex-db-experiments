import { EntityId, type TransactOp, type TransactionMeta } from "@triplex-build/triplex";

export const playgroundInternalAccount = "playground-internal";
export const discoveryAccount = "triplex";
export const directoryEntry = "console/account/";
export const directoryAttribute = ":account/name";
export const directoryId = (account: string) => `acct/${account}/directory`;
export const directoryEntryId = (account: string) =>
  `acct/${discoveryAccount}/${directoryEntry}${account}`;

export const reservedPlaygroundAccount = (account: string) =>
  ["system", discoveryAccount, "console", "admin", "all", playgroundInternalAccount].includes(
    account,
  );
export const validPlaygroundAccount = (account: string) =>
  /^[a-z0-9-]{1,64}$/.test(account) && /[a-z]/.test(account);

// [DX-CON5] Why: SDK callers and the Console publish the same directory and lookup entry in one
// commit. Rejected: a separate registration save (it leaves a directory invisible if interrupted).
export function registerPlaygroundAccount<A>(
  transact: (ops: TransactOp[], meta: TransactionMeta) => A,
  account: string,
  name: string,
  validFrom: number,
  meta: TransactionMeta,
): A {
  if (!validPlaygroundAccount(account) || reservedPlaygroundAccount(account))
    throw new RangeError("Invalid or reserved playground account ID");
  if (!name.trim() || name.length > 500 || !name.isWellFormed() || name.includes("\0"))
    throw new RangeError("An account name must be text of 1 to 500 characters");
  const entityId = EntityId.make(directoryId(account));
  const entryId = EntityId.make(directoryEntryId(account));
  return transact(
    [
      {
        op: "assert",
        entityId,
        attribute: directoryAttribute,
        value: { type: "string", value: name },
        validFrom,
      },
      {
        op: "assert",
        entityId: entryId,
        attribute: ":playground/directory",
        value: { type: "ref", value: entityId },
        validFrom,
      },
    ],
    {
      ...meta,
      preconditions: [
        ...(meta.preconditions ?? []),
        { _tag: "EntityState", entityId, tripleIds: [] },
        { _tag: "EntityState", entityId: entryId, tripleIds: [] },
      ],
    },
  );
}
