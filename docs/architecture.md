# Follow a request to durable storage

Triplex 0.1 keeps all accounts in one Datomic database on PostgreSQL storage. The playground starts one PostgreSQL service, one Datomic transactor, and separate read and write gateways. The transactor is the process that orders and commits Datomic transactions.

```text
Console or local API client
              |
         Playground service
          /              \
  Read gateway       Write gateway -> Datomic transactor
          \              |                      |
           +-------------+----------------------+-> PostgreSQL storage
```

## Follow a save and its receipt

The playground service checks the account and subject, reads the expected fact IDs, and sends the save through the TypeScript SDK. The gateway is the service that turns that request into a Datomic transaction. The transactor checks the write and commits the fact changes and their journal in one transaction.

A journal is the stored record of a save, its command identity and the changes it made. PostgreSQL synchronous commit is on for the 0.1 profile. The save returns a `txId` and a Triplex `position` after the commit, and the SDK can look up the journal by transaction or command ID. [SDK guide](/sdk)

## Follow a read and the change feed

The read gateway uses a Datomic view fixed at the requested commit position. It also applies the requested valid time, so a read at a release position can ask what was known about an earlier day. The playground routes subject reads and feed polls to the read gateway. [Pinned reads](/pinned-reads)

The feed reads the committed Datomic log. Its `t` identifies a physical log entry, and each change's `position` identifies the Triplex commit to use when reading the subject. A durable receipt and a feed checkpoint serve different calls. [Change feed](/change-feed)

## Keep account context inside the shared database

The playground chooses one database scope when it starts and seeds every fixture account into that scope. Its request handler checks `accountId` and `personId` before returning or editing the chosen subject. The low-level SDK and gateway serve the shared database, so applications using them directly must supply the correct account context and enforce access in their host. [Subjects, facts and accounts](/concepts)
