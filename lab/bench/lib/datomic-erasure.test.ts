// [DX-ACT11] The stamp rule the Publish line's writers share (datomic-erasure.ts): database-wide equality unless the
// frontier was read for an account on a database guarded per account. Run: node --test --experimental-transform-types
import assert from "node:assert/strict";
import test from "node:test";
import { removalAccount, stampCurrent, ticketOf } from "./datomic-erasure.ts";

const wide = (seq: number) => ({ database: "d", protected: true, seq, erased: {} });
const account = (seq: number, accountSeq: number, unscopedSeq: number) =>
  ({ ...wide(seq), perAccount: true, accountSeq, unscopedSeq });

test("no protection: only an absent stamp is current", () => {
  assert.equal(stampCurrent(undefined, undefined), true);
  assert.equal(stampCurrent(undefined, 0), false);
});

test("database-wide: the stamp must equal the sequence", () => {
  assert.equal(stampCurrent(wide(3), 3), true);
  assert.equal(stampCurrent(wide(4), 3), false);
  assert.equal(stampCurrent(wide(3), undefined), false);
  // a per-account answer read without an account (no accountSeq) is compared as before
  assert.equal(stampCurrent({ ...wide(4), perAccount: true, unscopedSeq: 0 }, 3), false);
});

test("per account: current while no later removal touched the account or the unscoped entities", () => {
  assert.equal(stampCurrent(account(5, 2, 1), 3), true); // removals 4 and 5 were in other accounts
  assert.equal(stampCurrent(account(5, 4, 1), 3), false); // removal 4 touched this account
  assert.equal(stampCurrent(account(5, 2, 5), 3), false); // removal 5 touched an entity outside every account
  assert.equal(stampCurrent(account(5, 5, 0), 5), true);
  assert.equal(stampCurrent(account(5, 0, 0), 6), false); // a stamp from the future is never current
  assert.equal(stampCurrent(account(5, 0, 0), undefined), false);
});

test("the account of a held store, and the ticket that names it", () => {
  assert.equal(removalAccount({}), undefined);
  assert.equal(removalAccount({ held: { account: "account-021", prefix: "acct/account-021/" } }), "account-021");
  assert.equal(removalAccount({ held: { account: "account-021", prefix: "acct/other/" } }), undefined);
  assert.deepEqual(ticketOf(wide(3), "account-021"), wide(3));
  assert.deepEqual(ticketOf(account(3, 0, 0), undefined), account(3, 0, 0));
  assert.deepEqual(ticketOf(account(3, 0, 0), "account-021"), { ...account(3, 0, 0), accounts: ["account-021"] });
  assert.equal(ticketOf(undefined, "account-021"), undefined);
});
