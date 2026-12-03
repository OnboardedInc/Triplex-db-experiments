---
description: What a save is, what its receipt gives you, how to replace a value, how command IDs make retries safe, and what a refused save looks like.
---

# Saves and receipts

By the end of this page you will be able to save a change so that it is all there or not there at all, prove afterwards that it happened, retry it safely when the network drops your reply, and avoid overwriting somebody else's change. These are the things you normally build yourself around a database, with transactions, an audit table and an idempotency key. Here they are part of the save.

We start again with an empty in-memory store and subject 1.

## A save and its receipt

A save is one call that writes one or more facts. With the SDK that call is `transact`, and it takes a list of operations. Save two facts and print what comes back:

<<< @/snippets/guide/saving.ts#save

```text
{ txId: '_tx/...', position: 1, facts: 2, retracted: 0 }
```

What comes back is the **receipt**. It is your proof that the store committed the save, and it has a few fields you will use all the time:

| Receipt field | What it tells you                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `txId`        | The ID of this save.                                                                                 |
| `position`    | The save's number in the store's order of commits.                                                   |
| `instant`     | When the store recorded the save, in milliseconds. The playground API calls this field `recordedAt`. |
| `triples`     | The facts the save added, each with its assertion ID.                                                |
| `retracted`   | How many earlier facts the save withdrew.                                                            |

`position` is 1 because this is the first save in a new store. A **commit** is one completed save, and every commit gets the next number. Save once more and check:

<<< @/snippets/guide/saving.ts#position

```text
2 2
```

The second save got position 2, and `currentPosition` agrees that 2 is where the store now stands. Positions are worth keeping. Store a receipt's position next to a decision your application makes, and later you can read exactly what the store held at that moment. We do that in [Positions and pinned reads](/pinned-reads).

## One save for each change

We put two facts in the first save on purpose. The rule is simple: everything one change touches goes into one `transact` call. A form with ten fields is one save with ten operations.

The SDK also has `assert`, which saves a single fact. It is tempting to call it once per field. Try it with two fields and watch the position:

<<< @/snippets/guide/saving.ts#separate

```text
4
```

The position went from 2 to 4. Two calls made two commits. That matters for two reasons. Between the two commits, a reader could see the first name without the last name. And anything that follows changes, such as the [change feed](/change-feed), gets two unrelated events where there was one edit. With one `transact` call you get one commit, one receipt and one feed entry, and nobody ever reads half of your change.

## Replacing a value

Here is the mistake almost everyone makes first. The status is `Review` and we want it to be `Active`. In a table you would write the new value over the old one. So assert the new status and read it back:

<<< @/snippets/guide/saving.ts#twice

```text
[ 'Active', 'Review' ]
```

Now the subject has two statuses. Asserting adds a fact. It does not replace anything, because the store has no rule that says a subject has only one status.

To change a value you say both halves: withdraw the old assertion and add the new one, in the same save. An operation with `op: "retract"` withdraws an assertion by its ID. We read the subject, pick out the status facts, and replace them:

<<< @/snippets/guide/saving.ts#replace

```text
{ facts: 1, retracted: 2 }
[ 'Active' ]
```

One fact added, two withdrawn, and the subject has one status again. Because both halves are in one save, there is no moment when the subject has no status or two.

Notice we said withdraw, not delete. The old `Review` is still stored, and a later page reads it back. That is the difference from an `UPDATE`: the new value takes over, and the old one becomes history instead of disappearing.

## Command IDs

Suppose you send a save and the connection drops before the reply arrives. You do not know whether it committed, and if you send it again and it had, you have saved twice. A **command ID** settles this. It is a name you choose for one intended save, and the store accepts each command ID once.

Give a save a command ID, run it, and then run the very same save again:

<<< @/snippets/guide/saving.ts#command

```text
7 CommandAlreadyCommittedError
```

The first attempt committed at position 7. The second failed with `CommandAlreadyCommittedError` and wrote nothing. So a retry is always safe: either it commits, or it tells you the first attempt already did.

You can also ask directly. `transactionByCommand` returns the save for a command ID, or `null` if there is none:

<<< @/snippets/guide/saving.ts#lookup

```text
{ position: 7, actor: 'docs', sameSave: true }
null
```

We got the original save back, with its position and the `actor` we named, which is a label for who made the save. A command ID we never used returns `null`. So after a lost reply you have two ways to find out what happened, and neither can save twice.

## Refused saves

The last problem is two users editing the same subject. You read it, someone else changes it, and then you save on top of a state that no longer exists. A table lets the second write win silently. Here you can make your save conditional on what you read.

Earlier, in the replace example, we kept the facts we read in `before`. The subject has changed since then. Try a save that says "only if the subject still has exactly those facts":

<<< @/snippets/guide/saving.ts#stale

```text
TransactionConflictError
Expected entity acct/deep-1/pl:00000001 to have the observed fact set, but another transaction changed it
[ 'Crew' ]
```

The save is refused with `TransactionConflictError`, and the role is still `Crew`: nothing was written. The `EntityState` precondition lists the assertion IDs you saw, and if the subject's current facts are not exactly that list when the save commits, the whole save fails.

The fix is always the same. Read again, look at what changed, and prepare the save from the fresh read:

<<< @/snippets/guide/saving.ts#fresh

```text
8
```

That one commits, at position 8.

## Saves through the playground API

The playground's `save` action does all of this for you in one request: the replace, the command ID and the precondition. You give it the subject, the `position` of your last `current` read as `expectedPosition`, a `commandId`, and the fields to change:

```sh
api save '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-1","changes":{":person/note":"Form received",":person/status":"Review"}}'
```

We have not run this one for you, because it changes the playground and the later pages print values from a fresh one. If you run it, the reply has this shape, with your own IDs and times:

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

Both fields changed in one commit at position 90, and there is the receipt. Send exactly the same request again and you get the same receipt back with `duplicate: true`.

One refusal is safe to try, because the API checks the request before it touches the database. The status only takes `Active` or `Review`, so send something else:

```console
$ api save '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-2","changes":{":person/status":"Done"}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.changes.:person/status"}
$ api current "$S" | jq '.position'
89
```

The request was refused and the position is still 89. The other refusals you will meet from `save` are about timing, and both come back with HTTP status 409:

| Reply code      | Why it happens                                                    | What to do                                                       |
| --------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `StaleSave`     | The subject changed after the read at `expectedPosition`.         | Read `current` again and send a new save with a new `commandId`. |
| `CommandReused` | The `commandId` already belongs to a save with different content. | Give the new change its own `commandId`.                         |

They are the same two ideas we saw with the SDK: a precondition that no longer holds, and a command ID that is already taken. The rest of the codes are in [Error codes](/error-codes).

Every fact we saved on this page applied "from now on". A fact can also say when it applies, and that is the subject of [Valid time and record time](/valid-time-and-record-time).
