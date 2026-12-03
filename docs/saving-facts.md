---
description: What a save is, what its receipt holds, why one subject's change is one save, and what a refused save returns.
---

# Saving facts

This page saves facts, reads the receipt, replaces a value and shows two refused saves. It builds on [Value types](/value-types), which saved eight facts without explaining the save.

## A save writes its facts together

A **save** is one call that writes one or more facts. The store commits all of them or none of them. A **commit** is one completed save in the store's ordered record.

With the SDK, a save is one call to `Triples.transact`. It takes a list of operations and optional details about the save.

<<< @/snippets/guide/saving.ts#save

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/saving.ts
```

```text
{ txId: '_tx/...', position: 1, facts: 2, retracted: 0 }
```

An operation with `op: "assert"` adds a fact. The example added two facts in one save and got one receipt.

## The receipt confirms the save

A **receipt** is what a save returns once the store has committed it.

| Receipt field | Meaning                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `txId`        | The ID of this save.                                                                                               |
| `position`    | The save's number in the store's order of commits. [Positions and pinned reads](/pinned-reads) uses it.            |
| `instant`     | When the store recorded the save, in milliseconds since January 1, 1970 UTC. The playground calls it `recordedAt`. |
| `triples`     | The facts the save added, each with its assertion ID.                                                              |
| `retracted`   | How many earlier facts the save withdrew.                                                                          |

Positions count up. This was the first save in a new store, so its position is 1.

## One subject's change is one save

Put every fact that one change touches into one `transact` call. A form with ten fields is one save with ten operations. That gives one commit, one receipt and one entry in the [change feed](/change-feed), and a reader never sees half of the change.

The SDK also has `assert` and `retract` for a single fact. Each call is its own commit. Ten calls to `assert` make ten commits and ten positions.

## Replace a value in the same save

To change a value, withdraw the old assertion and add the new one in one save. An operation with `op: "retract"` withdraws an assertion by its ID.

<<< @/snippets/guide/saving.ts#replace

```text
{ position: 2, facts: 1, retracted: 1 }
```

The `preconditions` entry guards the save. `EntityState` lists the assertion IDs you read before preparing the change. If the subject's current assertions differ from that list when the save commits, the whole save fails.

The old value is not deleted. [History](/history) shows it afterwards.

## Give each save a command ID

A **command ID** is a name you choose for one intended save. The store accepts each command ID once. Sending the same save again fails with `CommandAlreadyCommittedError`, and `transactionByCommand` returns the original save.

<<< @/snippets/guide/saving.ts#duplicate

```text
CommandAlreadyCommittedError
{ position: 2, sameSave: true }
```

Use this when a reply goes missing. Look up the command ID, or send the same save again and treat `CommandAlreadyCommittedError` as proof that it committed.

## What a refused save looks like

A save prepared from an old read is refused. The example reuses the assertion IDs it read before the replacement.

<<< @/snippets/guide/saving.ts#stale

```text
TransactionConflictError - Expected entity acct/deep-1/pl:00000001 to have the observed fact set, but another transaction changed it
position: 2
```

Nothing was written. The store's position is still 2. Read the subject again and prepare the save from the new read.

## Save through the playground API

The `save` action wraps the same steps. Send the subject, the `position` from your last `current` read as `expectedPosition`, a new `commandId`, and the fields to change.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-1","changes":{":person/note":"Form received",":person/status":"Review"}}' \
  http://127.0.0.1:4186/api/save
```

Shape of the reply on a fresh playground. Your IDs and times will differ.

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

Sending the exact same request again returns the same receipt with `duplicate: true`. Two other replies are refusals with HTTP status 409.

| Reply code      | Cause                                                             | What to do                                                       |
| --------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `StaleSave`     | The subject changed after the read at `expectedPosition`.         | Read `current` again and send a new save with a new `commandId`. |
| `CommandReused` | The `commandId` already belongs to a save with different content. | Give the new change its own `commandId`.                         |

[Errors](/errors) lists the rest.

## Next

[Two kinds of time](/two-kinds-of-time) explains `validFrom`, `validTo` and the time a save is recorded.
