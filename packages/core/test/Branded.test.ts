import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  DatabaseId,
  EntityId,
  TransactionId,
  TripleId,
  isRemovalTransactionId,
  unsafe,
} from "../src/Branded.js";

describe("branded ID constructors", () => {
  it.each([
    [TripleId, unsafe.tripleId, "01ARZ3NDEKTSV4RRFFQ69G5FAV", "invalid"],
    [EntityId, unsafe.entityId, "worker:1", ""],
    [DatabaseId, unsafe.databaseId, "customer-a", "Customer A"],
    [TransactionId, unsafe.transactionId, "_tx/01ARZ3NDEKTSV4RRFFQ69G5FAV", "worker:1"],
  ] as const)(
    "validates %s through native make and unsafe helpers",
    (schema, make, valid, invalid) => {
      expect(schema.make(valid)).toBe(valid);
      expect(make(valid)).toBe(valid);
      expect(Schema.decodeSync(schema)(valid)).toBe(valid);
      expect(() => schema.make(invalid)).toThrow();
      expect(() => make(invalid)).toThrow();
    },
  );
});

// [DX-ACT12] A removal on request is a transaction of the journal; the gateway names it `_tx/erase-<UUID>`.
describe("transaction IDs of the journal", () => {
  const removal = "_tx/erase-5ae9d1a2-4da6-48e3-b52e-75eaca0f1d2e";
  it("accepts a client transaction and a removal, nothing else", () => {
    expect(unsafe.transactionId("_tx/01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(
      "_tx/01ARZ3NDEKTSV4RRFFQ69G5FAV",
    );
    expect(unsafe.transactionId(removal)).toBe(removal);
    expect(Schema.decodeSync(TransactionId)(removal)).toBe(removal);
    for (const bad of [
      "_tx/erase-",
      "_tx/erase-5AE9D1A2-4DA6-48E3-B52E-75EACA0F1D2E",
      "_tx/erase-5ae9d1a2-4da6-48e3-b52e-75eaca0f1d2e/row/0",
      "_tx/01arz3ndektsv4rrffq69g5fav",
      "_tx/erase-01ARZ3NDEKTSV4RRFFQ69G5FAV",
    ])
      expect(() => unsafe.transactionId(bad)).toThrow();
  });
  it("tells a removal from a client transaction", () => {
    expect(isRemovalTransactionId(removal)).toBe(true);
    expect(isRemovalTransactionId("_tx/01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(false);
  });
});
