---
description: How a save works, what its receipt tells you, how to replace a value, how command IDs make a retry safe, and how preconditions refuse a save built on a stale read.
---

# Saves and receipts

This page is about the moment a change is written. By the end of it you will be able to save a change so that either all of it is stored or none of it is, and find out afterwards exactly which commit stored it. You will also be able to send a save again after a lost reply without saving it twice, and have the store refuse your save if somebody changed the subject after you read it. With an ordinary database you build each of those yourself, out of a transaction, an audit table, an idempotency key and a version column. In Triplex they are part of the save.

We start again with an empty in-memory store and subject 1. All the SDK examples on this page run in one session, in the order shown, so each position you see follows on from the one before. Two small helpers keep the examples short. `fact` builds an assert operation for our subject with a text value:

<<< @/snippets/guide/saving.ts#helpers

and `values` reads the current text values of one field:

<<< @/snippets/guide/saving.ts#values

## A save and its receipt

A save is one call to `transact` with a list of operations. An operation either adds a fact, which is what `op: "assert"` does, or withdraws facts: `retract` withdraws one fact by its ID, and `retract-pattern` withdraws every fact that matches a pattern. We get to both shortly. Save two facts about our subject and print what comes back:

<<< @/snippets/guide/saving.ts#save

```text
{ txId: '_tx/...', position: 1, facts: 2, retracted: 0 }
```

What comes back is the **receipt**. You only get one after the store has committed the save, so if you hold a receipt, the facts are stored. We shortened `txId` when printing it; the full ID is longer. Here is every field a receipt has. The two you will use most are `txId` and `position`:

| Receipt field | What it holds                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `txId`        | The ID of this save.                                                                                           |
| `position`    | The save's number in the store's order of commits.                                                             |
| `instant`     | When the store recorded the save, in milliseconds since January 1, 1970. The playground calls it `recordedAt`. |
| `triples`     | The facts the save added, each with its own ID.                                                                |
| `retracted`   | How many facts the save withdrew.                                                                              |

Each fact in `triples` carries the save that wrote it. Look at the status fact we saved:

<<< @/snippets/guide/saving.ts#receipt-fact

```text
{
  id: '01M8Z5FR7HB0Q4CKZQXHJA8PEC',
  attribute: ':subject/status',
  sameSave: true,
  recordedAtIsInstant: true,
  validFromIsInstant: true
}
```

There are three things to notice. The fact has its own ID, which we call its assertion ID; you need it to withdraw this exact fact later, and yours will differ from ours. Its `txId` is the receipt's `txId`, so from any fact you can get back to the save that wrote it. And its `recordedAt` and `validFrom` are both the receipt's `instant`. We did not say when the status became true, so it applies from the moment of the save. [Valid time and record time](/valid-time-and-record-time) shows how to give a fact another date.

Going from the save back to everything it changed takes one call. `transaction` returns the store's own record of a save, looked up by its `txId`:

<<< @/snippets/guide/saving.ts#lookup-tx

```text
{
  position: 1,
  sameInstant: true,
  changes: [ 'assert :subject/status', 'assert :subject/note' ]
}
```

The store keeps this record for every save, with the same position and instant as the receipt and a list of the changes the save made. In an ordinary database that list is the audit table you would have to write to in the same transaction. Here nothing extra is written by your code, and the record cannot disagree with the data, because the store writes both in the same commit.

## Positions

Every committed save gets the next position in the store's order. This was the first save in a new store, so it got 1. Save again and ask the store where it stands:

<<< @/snippets/guide/saving.ts#position

```text
2 2
```

The second save got position 2, and `currentPosition` agrees. A position names exactly one commit, so the state of the store at a position includes a known list of saves and nothing else. Keep a receipt's position next to a decision your application makes, and later you can read the store exactly as it was when the decision was made. We do that in [Positions and pinned reads](/pinned-reads).

You might wonder whether each subject has its own positions. It does not: there is one order for the whole store, shared by every subject and every account. The playground shows this. Here are the positions of every save that changed subject 1, newest first, and then the position of the whole store:

```console
$ api history "$S" | jq -c '[.records[].position]'
[85,76,69,60,53,6]
$ api current "$S" | jq '.position'
89
```

Subject 1 was created at position 6 and last changed at 85. The store has moved on to 89 because other subjects were saved after that. So a position tells you which of two saves came first, even when they are about different subjects, but the positions of one subject's saves have gaps between them.

A failed save does not take a position. On the last page we saw that a `NaN` makes the store refuse the whole save. Here one shares a save with a good note:

<<< @/snippets/guide/saving.ts#refused

```text
InvalidTripleError 2
```

The save was refused, and the store still stands at 2. A refused save writes nothing, not even the good note, so the next save that succeeds gets 3.

The opposite case is less obvious: a save that changes nothing still commits. Send an empty list of operations:

<<< @/snippets/guide/saving.ts#empty

```text
3 0 0
```

Position 3, with no facts added and none withdrawn. The store does not skip a save because it is empty, and anything that reads the journal, such as the [change feed](/change-feed), gets an entry for it. If your application can submit a form with no changes, check for that before you call `transact`.

## Several facts in one save

Everything one change touches belongs in one `transact` call. A form with ten fields is one save with ten operations, the same way our first save had two.

The SDK also has `assert`, which saves a single fact and returns that fact rather than a receipt. It is tempting to call it once per field. Try it with a first name and a last name:

<<< @/snippets/guide/saving.ts#separate

```text
5
```

Two calls, and the store moved from 3 to 5: each call made its own commit. To see what that means, list the store's journal, which records every save in order with what it changed. `transactions` returns it, and [Journal and field history](/history) covers it properly. For each save we print its position and the fields it changed:

<<< @/snippets/guide/saving.ts#journal

```text
1 [ ':subject/status', ':subject/note' ]
2 [ ':subject/role' ]
3 []
4 [ ':subject/first-name' ]
5 [ ':subject/last-name' ]
```

Save 1 has both of its facts together. Saves 4 and 5 are one edit split in two. Here are the same five saves in order:

<svg role="img" viewBox="0 0 720 220" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The five saves in commit order. Save 1 holds two facts together. Saves 4 and 5 split one edit, so a read at position 4 sees a first name and no last name.</title>
<text x="72" y="44" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">two facts together</text>
<text x="562" y="38" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">one edit split in two</text>
<rect x="422" y="48" width="276" height="80" rx="10" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:6 4"/>
<rect x="10" y="56" width="124" height="64" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<rect x="150" y="56" width="124" height="64" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<rect x="290" y="56" width="124" height="64" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<rect x="430" y="56" width="124" height="64" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<rect x="570" y="56" width="124" height="64" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="72" y="82" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 1</text>
<text x="72" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">status, note</text>
<text x="212" y="82" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 2</text>
<text x="212" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">role</text>
<text x="352" y="82" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 3</text>
<text x="352" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">nothing</text>
<text x="492" y="82" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 4</text>
<text x="492" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">first name</text>
<text x="632" y="82" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 5</text>
<text x="632" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">last name</text>
<line x1="10" y1="150" x2="700" y2="150" style="stroke:var(--vp-c-divider);stroke-width:2"/>
<line x1="72" y1="120" x2="72" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="212" y1="120" x2="212" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="352" y1="120" x2="352" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="492" y1="128" x2="492" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="632" y1="128" x2="632" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<circle cx="72" cy="150" r="4" style="fill:var(--vp-c-text-2)"/>
<circle cx="212" cy="150" r="4" style="fill:var(--vp-c-text-2)"/>
<circle cx="352" cy="150" r="4" style="fill:var(--vp-c-text-2)"/>
<circle cx="492" cy="150" r="5" style="fill:var(--vp-c-brand-1)"/>
<circle cx="632" cy="150" r="4" style="fill:var(--vp-c-text-2)"/>
<text x="10" y="176" style="font-size:13px;fill:var(--vp-c-text-2)">order of commits</text>
<text x="492" y="180" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">a read at position 4 sees a first name</text>
<text x="492" y="200" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">and no last name</text>
</svg>

Look at the dashed frame. Between saves 4 and 5 the subject has a first name and no last name, a state your application never meant to exist, and a read at position 4 returns exactly that. Everything that reads the journal, including the change feed, also gets two separate entries for what was one edit. Put both names in one `transact` call and you get one commit, one receipt and one journal entry, and no read can land between the two halves.

The playground's own data was saved this way. Its `history` action lists the saves that changed a subject, newest first. Here is the newest save of subject 1, and then the operations it contained:

```console
$ api history "$S" | jq -c '.records[0] | {position, actor, commandId}'
{"position":85,"actor":"playground-seed","commandId":"seed:edit-1581292800000:0"}
$ api history "$S" | jq -c '.records[0].changes[] | [.op, .attribute, .value.value]'
["retract",":subject/note","Log-1ho9wmp"]
["assert",":subject/note","Log-1ho9wmp"]
["assert",":subject/note","Log-11a2vw8"]
["retract",":subject/status","Review"]
["assert",":subject/status","Review"]
["assert",":subject/status","Active"]
```

Save 85 changed the note and the status together: six operations, one commit. You might wonder why each old value is withdrawn and then asserted again. The dates explain it. Here are the three status operations with the date each one starts being true and the date it stops, converted from milliseconds by jq:

```console
$ api history "$S" | jq -c '.records[0].changes[] | select(.attribute == ":subject/status")
    | [.op, .value.value, (.validFrom / 1000 | todate[:10]), (.validTo | if . then . / 1000 | todate[:10] else . end)]'
["retract","Review","2020-01-06",null]
["assert","Review","2020-01-06","2020-02-10"]
["assert","Active","2020-02-10",null]
```

The withdrawn fact said `Review` from January 6 with no end. The save replaced it with `Review` from January 6 to February 10, and added `Active` from February 10. So the second copy is not a duplicate: it records when the old status stopped being true. [Valid time and record time](/valid-time-and-record-time) shows how to write saves like this one. The `actor` and `commandId` in the save are labels that we cover later on this page.

## Replacing a value

Here is the mistake almost everyone makes first. Our subject's status is `Review` and we want it to be `Active`. In a table you would write the new value over the old one, so assert the new status and read it back:

<<< @/snippets/guide/saving.ts#twice

```text
[ 'Active', 'Review' ]
```

Now the subject has two statuses. An assert adds a fact and never replaces one, because the store has no rule that says a subject has only one status. That is not an oversight. Some fields are meant to hold several values: on the last page, one subject's `:subject/shift` held both `day` and `night`, and a list of tags works the same way. For those, adding is exactly what you want. For a status it is not, and the store cannot tell the two apart unless you say which is which. An entity type can say that a field holds at most one value. A save is checked against that rule only when it passes the rule in its `enforce` option, and then a save that would leave two values is refused; [Manage entity types in code](/entity-types-in-code#saves-the-rules-refuse) shows that refusal. A save without `enforce` is not checked, whatever types you have defined. Either way, replacing a value is your job.

To change a value, you state both halves in the same save: withdraw the old fact and add the new one. An operation with `op: "retract"` withdraws one fact by its assertion ID. We read the subject, pick out its status facts, and replace them:

<<< @/snippets/guide/saving.ts#replace

```text
{ facts: 1, retracted: 2 }
[ 'Active' ]
```

One fact added, two withdrawn, and the subject has one status again. Both halves are in one commit, so no read ever sees the subject with no status, or with two.

We said withdraw, not delete. A withdrawn fact stays stored, marked with the moment it was withdrawn. `history` returns every status the subject has had, current or not:

<<< @/snippets/guide/saving.ts#kept

```text
Active withdrawn
Active current
Review withdrawn
```

Both earlier statuses are still there: the `Active` we added by mistake and the original `Review`. This is the difference from an `UPDATE`. The new value takes over, and the old one becomes history instead of disappearing. [Journal and field history](/history) reads that history in detail.

Reading first to find the IDs is not the only way. A `retract-pattern` operation withdraws every fact still on record that matches a pattern, so you can replace a field without reading it:

<<< @/snippets/guide/saving.ts#pattern

```text
1 [ 'Review' ]
```

It withdrew the one current status, and the subject is back to `Review`. A pattern matches on the entity, the attribute and the value, not on dates. A fact whose period has already ended, or one that starts in the future, matches too and is withdrawn with the rest. Every status here applies from its save with no end, so that made no difference, but it will once you save dated facts on the next page.

To choose between the two: withdraw by ID when the save depends on the value you saw, because then you can make the save conditional on that exact fact still being current, as we do under [Preconditions](#preconditions), and when the field has dated facts you want to keep. Use a pattern when every fact on record for the field should go, whatever it is and whatever its dates.

One more case is easy to get wrong. Withdraw a fact that is already withdrawn. Our first status, `Review`, was withdrawn two saves ago, so send its ID again:

<<< @/snippets/guide/saving.ts#retract-again

```text
{ position: 9, retracted: 0 }
```

This is not an error. The save committed at position 9 and withdrew nothing. The store treats an ID that is no longer current, or that never existed, as nothing to do. So when a withdrawal matters, check `retracted` on the receipt, or add the `TripleLive` precondition shown under [Preconditions](#preconditions), which turns this case into a refusal.

## Command IDs

Suppose you send a save and the connection drops before the reply arrives. You do not know whether it committed, and if it did and you send it again, you have saved twice. A **command ID** settles this. It is a name you choose for one intended change, such as `note-0001` or the ID of a form submission, and the store commits each command ID once.

Give a save a command ID and an `actor`, run it, and then run the very same save again:

<<< @/snippets/guide/saving.ts#command

```text
10 CommandAlreadyCommittedError
Command note-0001 already committed as _tx/01M8Z5FR83G9FFYDWAWY0SYQJ6
true 10
```

The first attempt committed at position 10. The second was refused with `CommandAlreadyCommittedError`, and the store is still at 10. Look at what the error carries: its message names the save that already committed, and its `transactionId` is the first receipt's `txId`. So a retry with the same command ID cannot store the change twice. Either it commits, or it tells you that a save with this command ID has already committed, and which save that was.

You might expect the store to compare the content as well. It does not. Reuse the command ID for a different note:

<<< @/snippets/guide/saving.ts#command-content

```text
CommandAlreadyCommittedError false
```

Refused in the same way, and the subject never got the note `Form rejected`. The store checks only the ID. That is what makes a retry safe, and it also means two different changes must never share an ID. It also means `CommandAlreadyCommittedError` tells you that the ID is taken, not that your change is stored. If there is any chance the ID was used for a different change, look the save up, as we do below, and compare its changes with yours before you treat your change as done.

A command ID is not tied to one subject either. Send the same ID with a note for subject 2, which has never been saved in this store:

<<< @/snippets/guide/saving.ts#command-scope

```text
CommandAlreadyCommittedError 10
```

Refused again, and nothing was written. Every subject and every account in a database shares one set of command IDs. So build a command ID from something that identifies the change across your whole system, such as a form submission ID, and never from something that repeats, such as a field name, a subject's own ID or today's date. If several systems save to the same database, put the system's name at the front. The playground does that: every command ID it receives gets `playground-save:` in front of it.

After a lost reply you can also ask instead of resending. `transactionByCommand` returns the save for a command ID, or `null` if no save has it:

<<< @/snippets/guide/saving.ts#lookup

```text
{
  position: 10,
  actor: 'docs',
  sameSave: true,
  changes: [ 'assert :subject/note' ]
}
null
```

We got the original save back, with its position, the `actor` we gave it, and the change it made. A command ID that no save has returns `null`. That means no save with that ID had committed when you asked. It does not prove the first attempt failed: on Datomic, an attempt whose outcome is unknown can still be settling. So the next step after a `null` is to send the save again with the same command ID. If the first attempt did commit in the meantime, the resend is refused with `CommandAlreadyCommittedError` instead of storing the change a second time.

The `actor` is a label for who made the save. The store also writes it on each fact the save added, as the fact's `createdBy`, unless an operation gives a `createdBy` of its own:

<<< @/snippets/guide/saving.ts#created-by

```text
docs
```

So when someone asks who set a value, the answer is on the fact itself, and you do not need a separate audit table to find it.

If you want to tell a genuine retry apart from a reused ID, keep a fingerprint of the change with the save. The `correlationId` option is free text that the store keeps with the save, and `transactionByCommand` returns it:

<<< @/snippets/guide/saving.ts#correlation

```text
11 true
```

The playground's `save` action does exactly this. It keeps a hash of each request as the `correlationId`, and when a command ID arrives a second time, it compares the hashes to decide between returning the original receipt and refusing the request. We look at both outcomes at the end of this page.

A command ID must be between 1 and 1,024 characters. The mistake you are most likely to make is an empty one, usually from a variable that was never set:

<<< @/snippets/guide/saving.ts#command-empty

```text
WriteError - Command ID must contain between 1 and 1024 characters
```

This one is a `WriteError`, and like every refusal on this page, it stores nothing.

The Datomic store that 0.1 runs on has one more case. If it cannot confirm whether a save committed, for example because the connection to Datomic failed after the save was sent, the save fails with a `WriteError` whose message begins `Transaction outcome is unknown`. That is the lost reply from the start of this section, reported by the store itself. With a command ID you resolve it the same way: look the command ID up with `transactionByCommand` before you send the save again. The in-memory store never returns this error, so we cannot show it here. The Feature guide [Retries and command IDs](/retries-and-command-ids) builds these pieces into a retry helper that returns the first save's receipt, and tests two copies of one save sent at the same moment.

## Preconditions

The last problem is two users editing the same subject. Both read it, and one of them saves first. In an ordinary SQL table the second `UPDATE` then writes over the first, and neither user is told; the last write wins unless you add a version column to the row yourself and check it in every update. In Triplex you make the save conditional on what you read, with a **precondition**, and the store checks it as part of the save. There are two kinds.

An `EntityState` precondition lists the IDs of every fact on record for one subject, meaning every fact that has not been withdrawn. If that set of IDs has changed by the time the save commits, because a fact was added to the subject or withdrawn from it, the whole save is refused.

The list has to be complete, and `entity` does not give you all of it. `entity` returns the facts true now, so it leaves out a fact whose period has already ended and one that starts in the future, and the store counts both. Build the list from `history` instead, keeping the facts that have not been withdrawn. The check also covers only the one record you name, not the placements or tasks under it; a save that depends on several records needs one `EntityState` for each.

We will try it with two editors, Ana and Ben. They open subject 1's form at the same moment. Opening the form keeps the list of facts on record for the precondition, then the current facts to show. Each holds a read taken at position 11, and both show the role `Crew`:

<<< @/snippets/guide/saving.ts#editors-read

```text
[ 'Crew' ] [ 'Crew' ] 11
```

Both forms save with the same code. It withdraws the current role facts in the read it is given, adds the new role, and carries an `EntityState` precondition built from the list of facts on record in that same read:

<<< @/snippets/guide/saving.ts#save-role

Ben saves first and changes the role to `Senior crew`:

<<< @/snippets/guide/saving.ts#ben-saves

```text
12 [ 'Senior crew' ]
```

Nothing had changed since Ben's read, so his precondition held and the save committed at position 12. Now Ana saves `Lead` from her read, which still shows `Crew`:

<<< @/snippets/guide/saving.ts#stale

```text
TransactionConflictError
Expected entity acct/deep-1/pl:00000001 to have the observed fact set, but another transaction changed it
acct/deep-1/pl:00000001
[ 'Senior crew' ] 12
```

Ana's save was refused with `TransactionConflictError`. The role is still Ben's `Senior crew` and the store is still at position 12, so nothing of Ana's was written. The error also carries the subject as its `entityId`, which is the third line, so your program can tell which subject to read again without parsing the message.

This is the case a SQL table gets wrong unless you add the version column. There, Ana's `UPDATE` would run after Ben's, the row would say `Lead`, and nothing would show that `Senior crew` had ever been saved. Leaving the precondition out in Triplex would not be right either. Ana's save would withdraw the `Crew` fact that Ben had already withdrawn, which withdraws nothing, as we saw in [Replacing a value](#replacing-a-value), and the subject would end up with two roles. The precondition turns both of those silent outcomes into an error that Ana's form can show her.

The fix is always the same: read again, look at what changed, and build the save from the fresh read. Ana's form reads the subject again and shows her `Senior crew`. She decides that `Lead` is still right, and the form sends the save with the same command ID, `role-0002`, as the refused attempt:

<<< @/snippets/guide/saving.ts#fresh

```text
[ 'Senior crew' ]
13 [ 'Lead' ]
```

The fresh read showed Ben's value, and the save committed at position 13. The role ends up as `Lead`, the value Ana tried to save the first time, but this time she replaced `Senior crew` after seeing it, instead of erasing it without either of them knowing. Here is the whole exchange in order:

<svg role="img" viewBox="0 0 700 240" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Ana and Ben both read subject 1 at position 11. Ben saves Senior crew at position 12. Ana's save from her old read is refused and the position stays at 12. Ana reads again and saves Lead at position 13.</title>
<line x1="78" y1="65" x2="687" y2="65" style="stroke:var(--vp-c-divider);stroke-width:1"/>
<line x1="78" y1="145" x2="687" y2="145" style="stroke:var(--vp-c-divider);stroke-width:1"/>
<text x="10" y="70" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Ben</text>
<text x="10" y="150" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Ana</text>
<rect x="78" y="40" width="144" height="50" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="150" y="61" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">reads</text>
<text x="150" y="80" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">role: Crew</text>
<rect x="78" y="120" width="144" height="50" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="150" y="141" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">reads</text>
<text x="150" y="160" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">role: Crew</text>
<rect x="233" y="40" width="144" height="50" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="305" y="61" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">saves, committed</text>
<text x="305" y="80" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">role: Senior crew</text>
<rect x="388" y="120" width="144" height="50" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="460" y="141" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">saves, refused</text>
<text x="460" y="160" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">role: Lead</text>
<rect x="543" y="120" width="144" height="50" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="615" y="141" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">reads, saves</text>
<text x="615" y="160" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">role: Lead</text>
<line x1="78" y1="200" x2="687" y2="200" style="stroke:var(--vp-c-divider);stroke-width:2"/>
<text x="10" y="224" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="150" y="224" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">11</text>
<text x="305" y="224" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">12</text>
<text x="460" y="224" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">still 12</text>
<text x="615" y="224" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">13</text>
</svg>

Read the boxes from left to right. The solid frames are the two saves that committed, and the dashed frame is Ana's first save, the only step after the reads that leaves the position where it was.

This is the part most readers do not expect: the refused attempt did not use up its command ID. A refused save writes nothing, not even the record of its command ID, so the retry of the same intended change can keep the same ID.

`EntityState` is strict. A fact added to or withdrawn from the subject's record refuses the save, even for a field you did not touch. For a form that edits the subject as a whole, that is what you want. When you are replacing one value, a narrower check is often better. A `TripleLive` precondition names one fact the save withdraws, and requires only that this fact is still current.

Here we read the status, someone else then changes the note, and we replace the status on condition that the status we read is still current:

<<< @/snippets/guide/saving.ts#live

```text
15 [ 'Active' ]
```

The note changed in between, at position 14, and our save still committed at 15, because the status we read was still current. With `EntityState` the change to the note would have refused it. Now send the same save again. The status we read is the one our last save withdrew:

<<< @/snippets/guide/saving.ts#live-stale

```text
TransactionConflictError
Expected live triple <id>, but another transaction changed it
true
[ 'Active' ]
```

This time it is refused. We replaced the fact's ID in the message with `<id>` when printing, and the `true` on the third line shows that the error's `tripleId` is the status fact we read. This is the guard promised in the section on replacing a value: without the precondition, this save would have committed, withdrawn nothing, and added a second status.

A `TripleLive` precondition must name a fact that the same save withdraws. Leave out the `retract` operation and the store refuses the save:

<<< @/snippets/guide/saving.ts#live-missing

```text
WriteError - Transaction precondition <id> must have a matching retract operation
```

Here are the two kinds side by side. Read the last column to choose between them:

| Precondition  | What it compares                                        | The save is refused when                             | Use it for                               |
| ------------- | ------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------- |
| `EntityState` | Every fact on record for one record, whatever its dates | A fact was added to that record or withdrawn from it | A form that edits the subject as a whole |
| `TripleLive`  | One fact that the same save withdraws                   | That fact is no longer current                       | Replacing one value that you read        |

## Refused saves

Every refusal on this page ended the same way: an error, nothing written, and the position unchanged. The diagram shows the path a save takes through the store:

<svg role="img" viewBox="0 0 720 296" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A save goes through five checks. If all pass, it commits, takes the next position and returns a receipt. If any fails, an error comes back, nothing is written and the position does not move.</title>
<defs>
<marker id="sr-save-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
</defs>
<rect x="10" y="52" width="160" height="110" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="90" y="92" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Your save</text>
<text x="90" y="116" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">operations</text>
<text x="90" y="136" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">and options</text>
<line x1="170" y1="107" x2="206" y2="107" marker-end="url(#sr-save-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<rect x="210" y="20" width="270" height="174" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="345" y="48" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Checks</text>
<text x="228" y="76" style="font-size:13px;fill:var(--vp-c-text-1)">values can be stored exactly</text>
<text x="228" y="100" style="font-size:13px;fill:var(--vp-c-text-1)">no reserved names</text>
<text x="228" y="124" style="font-size:13px;fill:var(--vp-c-text-1)">command ID valid and unused</text>
<text x="228" y="148" style="font-size:13px;fill:var(--vp-c-text-1)">preconditions still hold</text>
<text x="228" y="172" style="font-size:13px;fill:var(--vp-c-text-1)">no new violation, with enforce</text>
<line x1="480" y1="107" x2="536" y2="107" marker-end="url(#sr-save-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="508" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">all pass</text>
<rect x="540" y="52" width="170" height="110" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="625" y="80" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">Commit</text>
<text x="625" y="104" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">takes next position</text>
<text x="625" y="126" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">writes the facts</text>
<text x="625" y="148" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">returns a receipt</text>
<line x1="345" y1="194" x2="345" y2="230" marker-end="url(#sr-save-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="356" y="217" style="font-size:13px;fill:var(--vp-c-text-2)">any one fails</text>
<rect x="150" y="234" width="390" height="54" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="345" y="256" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Error returned. Nothing written.</text>
<text x="345" y="276" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">The position does not move.</text>
</svg>

Every check happens before anything is written, so a save is either committed whole or not at all. The last check runs only when you pass the `enforce` option, with the rules you want checked, and it refuses a save that would add a violation of one of those rules or make an existing one worse. A violation that was already there and that the save does not touch does not refuse it. [Manage entity types in code](/entity-types-in-code#checked-saves) covers it. One check we have not tried yet is reserved names. Attribute names that start with `:triplex/` or `:_tx/`, and IDs that start with `_triplex/`, belong to the store itself. The actor and command ID you give a save, for example, are stored under `:_tx/` names. A save that writes to one is refused:

<<< @/snippets/guide/saving.ts#reserved

```text
WriteError - Write targets reserved Triplex system namespace: attribute :_tx/actor
```

This protects the record of each save. No save, by mistake or on purpose, can change the actor or command ID that the store recorded for another save.

Here are the refusals you will meet most often when you save through the SDK. Read the last column first: only `CommandAlreadyCommittedError` means a save with your command ID is already stored, and for every other refusal you change the save before you send it again. `transact` can also fail with a `ReadError`, when the store cannot read what it needs for its checks, and the Datomic store has outcomes of its own; [Error codes](/error-codes) lists them with what to do about each.

| Error                          | Why the save was refused                                                                                                             | What to do                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `InvalidTripleError`           | A value the store cannot keep exactly, as listed in [Value types](/value-types).                                                     | Fix the value.                                                                                                                                         |
| `TransactionConflictError`     | A precondition no longer holds. `entityId` or `tripleId` names what changed.                                                         | Read again and build a new save from the fresh read.                                                                                                   |
| `CommandAlreadyCommittedError` | The command ID already belongs to a committed save.                                                                                  | If the ID was used for this change only, treat the change as done. Otherwise compare the original save, from `transactionByCommand`, with your change. |
| `ConstraintViolationError`     | The save passed rules in its `enforce` option and would add a violation of one of them, or make an existing one worse.               | Change the save so that it keeps the rule.                                                                                                             |
| `WriteError`                   | An empty or over-long command ID, a `TripleLive` precondition without its `retract`, a reserved name, or an outcome that is unknown. | Read the message. For an unknown outcome, look the command ID up before resending.                                                                     |

A save is meant for one change, not for loading data in bulk. On the Datomic store, the request that carries one save can be at most 4 MiB, and a larger one is refused before it is sent.

## Saves through the playground API

The playground's `save` action puts everything on this page into one request. It replaces the fields you name, the way we did by hand, and sends the save with a command ID made from yours and an `EntityState` precondition built from the position you read at. Ask the API's description which fields a request needs:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.required'
["accountId","subjectId","commandId","expectedPosition","changes"]
```

and which fields `changes` can set:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.changes.properties'
{":subject/role":{"type":"string","minLength":1,"maxLength":160},":subject/status":{"type":"string","enum":["Active","Review"]},":subject/note":{"type":"string","minLength":1,"maxLength":500}}
```

So a playground save can change the role, the status and the note, and the status must be `Active` or `Review`. The `commandId` has its own rule:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.commandId'
{"type":"string","minLength":1,"maxLength":100,"pattern":"^[A-Za-z0-9:_-]+$"}
```

That is stricter than the SDK: at most 100 characters, and only letters, digits, `:`, `_` and `-`, so a form submission ID usually fits and a sentence does not. The `expectedPosition` is the `position` from your last read of the subject:

```console
$ api current "$S" | jq '.position'
89
```

This save sets the note and the status in one commit. Run it on your own fresh playground. The example prints the receipt and the two fields saved.

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
    | jq -c '{ok, position, receipt, duplicate, saved: [.records[] | select(.attribute == ":subject/note" or .attribute == ":subject/status") | {attribute, value}]}'
{"ok":true,"position":90,"receipt":{"txId":"_tx/01M8Z6NFSN7TY636F7QMKFHMW6","position":90,"recordedAt":1796343512885,"commandId":"docs-note-1"},"duplicate":false,"saved":[{"attribute":":subject/note","value":"Form received"},{"attribute":":subject/status","value":"Review"}]}
```

The save committed at position 90. The transaction ID and record time change on a fresh run. The full reply has these fields.

| Reply field | What it holds                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `ok`        | `true` when the save is stored.                                                                      |
| `receipt`   | The save's `txId`, `position` and `recordedAt`, and the `commandId` you sent, without the prefix.    |
| `position`  | The save's position.                                                                                 |
| `records`   | The facts of the subject's root record, read at the save's position and the playground's today.      |
| `duplicate` | `false` when this request made the save, and `true` when it returned the receipt of an earlier save. |
| `timings`   | How long the request took, and where the time went.                                                  |

The `duplicate` field is how the playground answers a resend. Before it does anything else, the playground looks up your command ID. If a save already has it, the playground compares a hash of the subject ID, the `expectedPosition` and the `changes` with the hash it kept as that save's `correlationId`:

- If they match, the request is a resend of a save that committed. You get the original receipt with `duplicate: true`, and nothing new is written. This works even though the subject has changed since your read, because the change is your own save. So a resend after a lost reply never comes back as `StaleSave`.
- If they differ, you get `CommandReused`. That includes the same changes with a newer `expectedPosition`: once you have read again and built a new request, it is a new change and needs a new `commandId`.

The `duplicate` action submits the same save twice and includes each attempt's receipt and `duplicate` flag in `attempts`. Run it on your own playground to see a save and its retry.

Run the remaining requests on the same playground. Each is refused before writing. The first is a status outside the two allowed values. Here is the whole reply, apart from its timings:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-status-1","changes":{":subject/status":"Done"}}' \
    | jq -c 'del(.timings)'
{"records":[],"receipt":null,"position":null,"ok":false,"error":{"code":"InvalidInput","message":"Invalid request.changes.:subject/status"}}
```

A refused request has `ok: false`, no receipt and no position, and an `error` with a `code` and a `message`. The message gives the path to the field that was refused. Every refusal with a 400, 404 or 409 status is decided before anything is written. From here on we print only the `error`.

Earlier the SDK committed an empty save at position 3. The playground refuses one:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-empty-1","changes":{}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.changes"}
```

That is the check we suggested you add in your own code: a form submitted with no changes never reaches the store. A command ID with a space in it is refused the same way:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs note 1","changes":{":subject/note":"Form received"}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.commandId"}
```

The next mistake is sending a subject under the wrong account. The subject's ID starts with `acct/deep-1/`, but here the request names the account `wide-2`:

```console
$ api save '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-wrong-account-1","changes":{":subject/note":"Form received"}}' \
    | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

The last two are about the position. A position the database has not reached yet usually means you copied it from a different playground:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"docs-ahead-1","changes":{":subject/note":"Form received"}}' \
    | jq -c '.error'
{"code":"FuturePosition","message":"The requested save position is ahead of this database"}
```

and a position from before the subject existed is refused as stale:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":0,"commandId":"docs-before-1","changes":{":subject/note":"Form received"}}' \
    | jq -c '.error'
{"code":"StaleSave","message":"This subject did not exist at the supplied position"}
```

Each example uses its own command ID. For a valid request about a known subject, the playground looks up the command ID before checking the position. If you reused `docs-note-1` after running the complete save above, the two position examples would return `CommandReused`.

When the subject changes after your read, the API returns the same `StaleSave` code with the message `The subject's facts changed after this read. Read current values and retry.` This can come from the `TransactionConflictError` we saw in [Preconditions](#preconditions), and also from a write conflict inside Datomic, so read again before you retry either way. The position is still 90.

```console
$ api current "$S" | jq '.position'
90
```

The `api` helper prints only the body. To see the HTTP status as well, ask curl for it. This is the `FuturePosition` request again:

```console
$ curl --silent --output /dev/null --write-out '%{http_code}\n' -H 'Content-Type: application/json' \
    -d '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"docs-ahead-1","changes":{":subject/note":"Form received"}}' \
    http://127.0.0.1:4186/api/save
409
```

Using a new command ID with the position from before the completed save also gets `StaleSave`. This time the subject exists at position 89, and the message reports that its facts changed.

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-stale-1","changes":{":subject/note":"Form received"}}' | jq -c '.error'
{"code":"StaleSave","message":"The subject's facts changed after this read. Read current values and retry."}
```

Here are the codes that `save` can return about the save itself, with their HTTP status. Your program should branch on the code, not on the message:

| Status | Code              | Why it happens                                                                                                                    | What to do                                                                                                                                                                    |
| ------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `InvalidInput`    | A field is missing, too long or not allowed, such as a status other than `Active` or `Review`.                                    | Fix the field named in the message.                                                                                                                                           |
| 404    | `AccountNotFound` | The `accountId` is not one of the playground's accounts.                                                                          | Check the account ID with `accounts`.                                                                                                                                         |
| 404    | `SubjectNotFound` | The `subjectId` is not a subject in that account.                                                                                 | Check the account and subject IDs.                                                                                                                                            |
| 409    | `FuturePosition`  | `expectedPosition` is ahead of the database.                                                                                      | Read `current` again and use its `position`.                                                                                                                                  |
| 409    | `StaleSave`       | The subject changed after the read at `expectedPosition`, or did not exist at that position.                                      | Read `current` again and send a new save. The refused one stored nothing, its `commandId` included.                                                                           |
| 409    | `CommandReused`   | The `commandId` already belongs to a save with different content.                                                                 | Give the new change its own `commandId`.                                                                                                                                      |
| 500    | `BackendError`    | Something in the stack failed. This can happen after the save committed, for example while the playground reads the subject back. | Send the exact same request again with the same `commandId`. If the save committed, you get its receipt with `duplicate: true`; if not, the request is handled as a new save. |

The first six codes are refusals: nothing was written. `BackendError` is the one code that does not tell you whether the save happened, and it has `receipt: null` and `position: null` even when the save did commit. That is the lost reply from [Command IDs](#command-ids), and the same command ID resolves it. These are the same ideas we met in the SDK: a precondition that no longer holds, a command ID that is already taken, and an outcome you settle by resending with the same ID. The codes that any action can return, such as a request that is too large, are in [Error codes](/error-codes).

Every fact we saved on this page applied from the moment of its save, apart from the playground's save 85, whose dates we only glanced at. A fact can say when it became true and when it stopped being true, and that is the subject of [Valid time and record time](/valid-time-and-record-time).
