---
description: What a save is, what its receipt holds, why one subject's change is one save, and what a refused save returns.
---

# Saves and receipts

This page explains a save and its receipt. It shows how to replace a value, how to name a save with a command ID, and what two refused saves return. It follows [Value types](/value-types), which saved eight facts without explaining the save.

## Saves and commits

A **save** is one call that writes one or more facts. The store commits all of the facts in a save or none of them. A **commit** is one completed save in the store's ordered record of saves.

With the SDK, a save is one call to `Triples.transact`. The call takes a list of operations and optional details about the save.

<<< @/snippets/guide/saving.ts#save

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/saving.ts
```

```text
{ txId: '_tx/...', position: 1, facts: 2, retracted: 0 }
```

An operation with `op: "assert"` adds a fact. The example added two facts in one save and received one receipt.

## Receipts

A **receipt** is the result that a save returns after the store has committed it.

| Receipt field | Meaning                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `txId`        | The ID of this save.                                                                                                                 |
| `position`    | The save's number in the store's order of commits. Reads at a position are described in [Positions and pinned reads](/pinned-reads). |
| `instant`     | When the store recorded the save, in milliseconds since January 1, 1970 UTC. The playground calls it `recordedAt`.                   |
| `triples`     | The facts the save added, each with its assertion ID.                                                                                |
| `retracted`   | How many earlier facts the save withdrew.                                                                                            |

Each commit receives the next higher position. The example's save was the first save in a new store, so its position is 1.

## One save for each change to a subject

Put every fact that one change affects into one `transact` call. For example, a form with ten fields is one save with ten operations. One save produces one commit, one receipt and one entry in the [change feed](/change-feed), and no read can return only part of the change.

The SDK also has `assert` and `retract` methods for a single fact. Each call to these methods is a separate commit, so ten calls to `assert` produce ten commits and ten positions.

## Replacing a value in one save

To change a value, withdraw the old assertion and add the new one in one save. An operation with `op: "retract"` withdraws an assertion by its ID.

<<< @/snippets/guide/saving.ts#replace

```text
{ position: 2, facts: 1, retracted: 1 }
```

The `preconditions` entry makes the save conditional. The `EntityState` precondition lists the assertion IDs that you read before you prepared the change. If the subject's current assertions differ from that list when the save commits, the whole save fails.

The store does not delete the old value. The old value remains readable through the journal and field history, which are described in [Journal and field history](/history).

## Command IDs

A **command ID** is a name that you choose for one intended save. The store accepts each command ID once. A second save with the same command ID fails with `CommandAlreadyCommittedError`, and `transactionByCommand` returns the original save.

<<< @/snippets/guide/saving.ts#duplicate

```text
CommandAlreadyCommittedError
{ position: 2, sameSave: true }
```

Use the command ID when the reply to a save is lost. Look up the command ID with `transactionByCommand`, or send the same save again. A `CommandAlreadyCommittedError` on the second attempt confirms that the first attempt committed.

## Refused saves

The store refuses a save that was prepared from an outdated read. The example reuses the assertion IDs that it read before the replacement.

<<< @/snippets/guide/saving.ts#stale

```text
TransactionConflictError - Expected entity acct/deep-1/pl:00000001 to have the observed fact set, but another transaction changed it
position: 2
```

The store wrote nothing, and its position is still 2. To continue, read the subject again and prepare the save from the new read.

## Saves through the playground API

The `save` action performs the same steps. The request contains the subject, the `position` from your last `current` read as `expectedPosition`, a new `commandId`, and the fields to change.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-1","changes":{":person/note":"Form received",":person/status":"Review"}}' \
  http://127.0.0.1:4186/api/save
```

The following block shows the shape of the reply on a fresh playground. The IDs and times in your reply will differ.

```text
{
  "records": [
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/note",
      "value": "Form received", "validFrom": 1581379200000, "validTo": null,
      "assertionId": "...", "recordedPosition": 90 },
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/status",
      "value": "Review", "validFrom": 1581379200000, "validTo": null,
      "assertionId": "...", "recordedPosition": 90 },
    ... (the subject's other current facts)
  ],
  "receipt": { "txId": "_tx/...", "position": 90, "recordedAt": 1796264950000, "commandId": "docs-note-1" },
  "position": 90,
  "duplicate": false,
  "ok": true
}
```

`changes` accepts `:person/note`, `:person/role` and `:person/status`, and the status must be `Active` or `Review`. Both fields changed in one commit at position 90.

A second request with exactly the same body returns the same receipt with `duplicate: true`. The action can also return two refusals with HTTP status 409.

| Reply code      | Cause                                                             | What to do                                                       |
| --------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `StaleSave`     | The subject changed after the read at `expectedPosition`.         | Read `current` again and send a new save with a new `commandId`. |
| `CommandReused` | The `commandId` already belongs to a save with different content. | Give the new change its own `commandId`.                         |

The other codes that the `save` action can return are listed in [Error codes](/error-codes).

## Next page

The next page is [Valid time and record time](/valid-time-and-record-time). It explains `validFrom`, `validTo` and the time at which the store records a save.
