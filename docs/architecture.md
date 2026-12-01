# How Triplex reads and saves facts

Triplex 0.1 keeps all accounts in one Datomic database backed by PostgreSQL. The playground starts one PostgreSQL service, one Datomic transactor and separate read and write gateways. The transactor is the process that orders and commits storage transactions. A gateway is a service that handles requests from the TypeScript SDK. [TypeScript SDK](/sdk)

```text
Local client -> Playground service -> Write gateway -> Datomic transactor
                       |                                       |
                       +------------> Read gateway            |
                                             |                 |
                                             v                 v
                                             PostgreSQL storage
```

## A save writes the facts and journal in one commit

1. **Check the account and subject.** The playground reads the expected assertion IDs, then sends the save through the TypeScript SDK. [Subjects, facts and accounts](/concepts)
2. **Commit the save.** The write gateway prepares the Datomic transaction. The transactor checks the write and commits the facts and their journal together. The journal records the save and its changes, including the command ID when supplied.
3. **Return the receipt.** The 0.1 profile keeps PostgreSQL synchronous commit on so PostgreSQL waits for the local write to be durable before acknowledging it. The save returns `txId` and a Triplex `position`. The SDK can look up the journal entry by transaction or command ID. [Release profile](/profile)

## A pinned read uses a named position and valid time

The playground sends subject reads and feed polls to the read gateway. For a pinned read, the gateway uses a Datomic view fixed at the requested commit. It applies the requested valid time too, so a read can ask what the store knew at a release position about an earlier day. [Pinned reads](/pinned-reads)

The change feed scans the committed Datomic log in order. Its `t` identifies a storage transaction. Each change's `position` identifies the Triplex commit to use when reading that subject. Save the feed's cursor to resume scanning the log. [Change feed](/change-feed)

## The host checks access in the shared database

The playground seeds every account fixture into the same database scope, the store's database identity. Its handlers check `accountId` and `personId` before reading or editing the subject. The fixture's historical field name `personId` holds a subject ID. Hosts that use the SDK and gateway directly must check which accounts callers may access. [Subjects, facts and accounts](/concepts)
