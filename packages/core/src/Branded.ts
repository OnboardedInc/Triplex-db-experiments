import { Schema } from "effect";

const TripleIdSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9A-Z]{26}$/)),
  Schema.brand("TripleId"),
);
export const TripleId = Object.assign(TripleIdSchema, {
  decode: (s: string) => Schema.decodeEffect(TripleIdSchema)(s),
});
export type TripleId = typeof TripleIdSchema.Type;

const EntityIdSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.brand("EntityId"),
);
export const EntityId = Object.assign(EntityIdSchema, {
  decode: (s: string) => Schema.decodeEffect(EntityIdSchema)(s),
});
export type EntityId = typeof EntityIdSchema.Type;

export const Attribute = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^:[a-zA-Z_][a-zA-Z0-9_-]*\/[a-zA-Z][a-zA-Z0-9_-]*$/)),
  Schema.brand("Attribute"),
  Schema.annotate({
    identifier: "Attribute",
    description: "Namespaced attribute name in format :namespace/attribute",
  }),
);
export type Attribute = typeof Attribute.Type;

const DatabaseIdSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/)),
  Schema.check(Schema.isMinLength(1)),
  Schema.check(Schema.isMaxLength(64)),
  Schema.brand("DatabaseId"),
);
export const DatabaseId = Object.assign(DatabaseIdSchema, {
  decode: (s: string) => Schema.decodeEffect(DatabaseIdSchema)(s),
});
export type DatabaseId = typeof DatabaseIdSchema.Type;

// [DX-ACT12] A transaction of the store's journal has one of two forms: `_tx/<ULID>`, a transaction a client wrote (the
// SDK makes these, `generateTransactionId`, or the adapter's ordered save identities), and `_tx/erase-<UUID>`, a removal
// on request, which only the Datomic gateway writes (erase.clj `make-entry`: its journal entity, the journal rows' tx_id
// and the removal's command claim). Core already reads a removal as a transaction record whose changes are `erase`
// (transactionMetadata.ts, feed/index.ts, the replica sources); the brand refused its ID, so every read that met a
// removal's transaction failed ("Schema validation failed"). The SDK still makes only the first form.
// Rejected: a separate brand and a union on every read field (Triple.txId, TransactionRecord.txId, the feed's IDs):
// every caller would handle two types for one meaning, the transaction that wrote a row; `isRemovalTransactionId`
// tells them apart where it matters.
const removalTransactionPattern =
  /^_tx\/erase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** [DX-ACT12] Whether a transaction ID names a removal on request (written by the gateway, never by a client). */
export const isRemovalTransactionId = (id: string) => removalTransactionPattern.test(id);
const TransactionIdSchema = EntityId.pipe(
  Schema.check(
    Schema.isPattern(
      /^_tx\/(?:[0-9A-Z]{26}|erase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/,
    ),
  ),
  Schema.brand("TransactionId"),
);
export const TransactionId = Object.assign(TransactionIdSchema, {
  decode: (s: string) => Schema.decodeEffect(TransactionIdSchema)(s),
});
export type TransactionId = typeof TransactionIdSchema.Type;

export const decode = {
  tripleId: TripleId.decode,
  entityId: EntityId.decode,
  attribute: (s: string) => Schema.decodeEffect(Attribute)(s),
  databaseId: DatabaseId.decode,
  transactionId: TransactionId.decode,
};

export const unsafe = {
  tripleId: (s: string) => TripleId.make(s),
  entityId: (s: string) => EntityId.make(s),
  attribute: (s: string) => Schema.decodeSync(Attribute)(s),
  databaseId: (s: string) => DatabaseId.make(s),
  transactionId: (s: string) => TransactionId.make(s),
};
