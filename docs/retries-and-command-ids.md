---
description: Send a save again after a lost reply without storing it twice, get the first save's receipt back, and catch a command ID that was reused for a different change.
---

# Retries and command IDs

Networks lose replies. Your code sends a save, the connection drops or the request times out, and you cannot tell whether the save committed. With an ordinary SQL table, sending it again can insert the same row a second time, so applications that care build their own guard: an idempotency-key table with a unique index, written in the same transaction as the change, plus code that turns a unique-key violation back into the first result. In Triplex that guard is part of the save. You give a save a command ID, and the store commits each command ID once, in the same commit as the facts.

On this page we follow one form submission through a lost reply and a retry. By the end you will have a small helper that you can call as often as you like for the same change: the first call saves it, and every later call returns the first save's receipt. You will also see what happens when two changes share a command ID by mistake, when two copies of a save arrive at the same moment, and how long the store keeps a command ID.

This page builds on [Saves and receipts](/saves-and-receipts), which introduced command IDs, `transactionByCommand` and preconditions. The SDK examples run against new in-memory stores, so they can save as much as they like. The examples near the end use the playground's local API through the `api` helper and the `S` variable; if this terminal does not have them yet, paste them from the [Introduction](/getting-started).

## The form handler

Our application has a form handler. When a worker submits their onboarding form, the handler saves two facts about the subject in one save: the status becomes `Review`, and a note says `Form received`. We keep those two operations in `form`, built with the same `fact` helper as in Saves and receipts, and `values` reads the current text values of one field:

<<< @/snippets/guide/retries-and-command-ids.ts#helpers

To lose a reply on purpose, we wrap a save so that it runs and commits, and then the caller gets a `Timeout` error instead of the receipt. From the caller's side that is exactly what a dropped connection looks like: the save committed, and the caller was not told.

<<< @/snippets/guide/retries-and-command-ids.ts#lost-reply

## A retry without a command ID

First we retry the way you would against an ordinary table, with no command ID. Send the form, lose the reply, and send it again, the way a job queue or an HTTP client with automatic retries would:

<<< @/snippets/guide/retries-and-command-ids.ts#no-id

```text
Timeout
2 [ 'Form received', 'Form received' ]
```

The first attempt committed and we were told `Timeout`. The retry committed too, at position 2, and now the subject has the note twice. The store saw nothing wrong with the second save: an assert adds a fact, and we asked for the same fact twice. The journal shows two saves for what the worker did once:

<<< @/snippets/guide/retries-and-command-ids.ts#no-id-journal

```text
1 [ ':subject/status', ':subject/note' ]
2 [ ':subject/status', ':subject/note' ]
```

Anything that reads the journal or the [change feed](/change-feed), such as a job that emails the reviewer when a form arrives, would now run twice.

A command ID fixes this, but only if it names the change and not the attempt. Here is a mistake that looks like the fix. This code gives every save a command ID, made fresh each time the save is sent:

<<< @/snippets/guide/retries-and-command-ids.ts#new-id-per-attempt

```text
4 [ 'Called back', 'Called back', 'Form received', 'Form received' ]
```

Two saves again, at positions 3 and 4. The retry carried a new ID, so the store had no way to connect it to the first attempt. Nothing raised an error, which is why this mistake is easy to miss. Make the command ID once, when the change is decided, keep it with the job or the request, and send that same ID on every attempt. A form submission ID, a message ID from your queue, or an ID the client generates before its first try all work.

## A retry with a command ID

Now the same scenario in a new store, with a command ID that belongs to the submission: `form-7f3a`. We build the save once and send it twice:

<<< @/snippets/guide/retries-and-command-ids.ts#with-id

```text
Timeout
CommandAlreadyCommittedError
Command form-7f3a already committed as _tx/01M8Z5M4NDVM03ZZV0BNMV8QK9
[ 'Form received' ] 1
```

The first attempt committed at position 1 and its reply was lost, as before. The retry was refused with `CommandAlreadyCommittedError`, and the message names the save that already holds this command ID. The subject has one note, and the store is still at position 1. Here is the same exchange drawn out:

<svg role="img" viewBox="0 0 720 290" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A lost reply and its retry. The first save commits at position 1, but its receipt is lost and the handler gets a timeout. The retry carries the same command ID, writes nothing, and is refused with CommandAlreadyCommittedError, which names the first save.</title>
<defs>
<marker id="rc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
</defs>
<rect x="20" y="8" width="140" height="32" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="90" y="29" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Your handler</text>
<rect x="560" y="8" width="140" height="32" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="630" y="29" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">The store</text>
<line x1="90" y1="40" x2="90" y2="282" style="stroke:var(--vp-c-divider);stroke-width:2"/>
<line x1="630" y1="40" x2="630" y2="282" style="stroke:var(--vp-c-divider);stroke-width:2"/>
<text x="360" y="70" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1. save, command ID form-7f3a</text>
<line x1="92" y1="80" x2="626" y2="80" marker-end="url(#rc-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="620" y="100" text-anchor="end" style="font-size:13px;fill:var(--vp-c-brand-1)">commits at position 1</text>
<text x="500" y="117" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2. receipt lost on the way back</text>
<line x1="628" y1="127" x2="384" y2="127" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:6 4"/>
<line x1="364" y1="119" x2="380" y2="135" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<line x1="364" y1="135" x2="380" y2="119" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<text x="100" y="150" style="font-size:13px;fill:var(--vp-c-text-2)">gets Timeout</text>
<text x="360" y="177" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3. same save, same command ID</text>
<line x1="92" y1="187" x2="626" y2="187" marker-end="url(#rc-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="620" y="207" text-anchor="end" style="font-size:13px;fill:var(--vp-c-brand-1)">nothing written, still at position 1</text>
<text x="360" y="230" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4. CommandAlreadyCommittedError</text>
<line x1="628" y1="240" x2="94" y2="240" marker-end="url(#rc-arrow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="100" y="264" style="font-size:13px;fill:var(--vp-c-text-2)">the error names the first save's txId</text>
</svg>

Follow the handler's line on the left. It never received the first receipt, but the refusal in step 4 tells it that the save exists and which save it is, by its `txId`. Your retry loop can stop there.

You might wonder whether there is a moment when the facts are stored but the command ID is not yet recorded, so that a retry arriving in that moment slips through. There is not. The store checks and records the command ID inside the save itself, so either both are stored or neither is. With a hand-built idempotency table, keeping the key and the change in one transaction is your job; here it comes with every save that has a command ID. We test it with two copies sent at once further down.

## Retrying with `saveOnce`

A refusal is the correct answer from the store, but it is an awkward one for the code that called it. The handler wants a receipt, whether this attempt made the save or an earlier one did. The refusal carries `transactionId`, the ID of the save that committed, and `transaction` reads that save back from the journal. Put the two together and you have a helper that returns a receipt in both cases:

<<< @/snippets/guide/retries-and-command-ids.ts#save-once

The `duplicate` flag tells you which case happened. Send the form a third time, now through `saveOnce`:

<<< @/snippets/guide/retries-and-command-ids.ts#save-once-run

```text
{
  txId: '_tx/01M8Z5M4NDVM03ZZV0BNMV8QK9',
  position: 1,
  duplicate: true
}
```

That is the first save's ID and position, with `duplicate: true`. The handler can answer the worker's browser with the same receipt it would have sent the first time, and nothing new was written.

The other way a request can fail is before it reaches the store at all. This time the timeout happens before the save is sent, so nothing commits. `transactionByCommand` confirms that no save has the command ID, and the next two calls go through `saveOnce`:

<<< @/snippets/guide/retries-and-command-ids.ts#never-sent

```text
Timeout null
{
  txId: '_tx/01M8Z5M4NKH0KAXYS9ZND3E8J5',
  position: 2,
  duplicate: false
}
{
  txId: '_tx/01M8Z5M4NKH0KAXYS9ZND3E8J5',
  position: 2,
  duplicate: true
}
```

The first retry made the save at position 2, and the next one returned that same save. Compare the two scenarios: in one the first attempt committed, in the other it never arrived, and the handler did the same thing both times. It does not need to know which failure it had. It sends the same save under the same command ID until it gets an answer, and the answer is always one save and its receipt.

## Looking up a command ID

You met `transactionByCommand` in [Saves and receipts](/saves-and-receipts). It matters most when you lose more than the reply. Say a worker process crashes after sending the save and restarts with only its job record, which holds the form's command ID. Before sending anything, it can ask the store whether that command committed:

<<< @/snippets/guide/retries-and-command-ids.ts#lookup

```text
{
  position: 1,
  actor: 'form-handler',
  commandId: 'form-7f3a',
  changes: [ 'assert :subject/status', 'assert :subject/note' ]
}
null
```

We get the journal entry for the command: its position, the `actor` we gave it, the command ID, and the two changes the form made. So the restarted worker can mark the job done without sending anything. For a command ID that no save has, the answer is `null`.

You might read `null` as "the first attempt failed". It means something narrower: no save has committed under that ID yet. If the first attempt could still be on its way, for example from another copy of the worker that has not crashed, do not mark the job as failed. Send the save through `saveOnce` instead. If the other copy commits first, your copy is refused and `saveOnce` returns that copy's receipt, which is the case we test in [Two sends at the same moment](#two-sends-at-the-same-moment).

## A command ID reused for a different change

[Saves and receipts](/saves-and-receipts) showed that the store compares the command ID and nothing else. Inside `saveOnce` that becomes a real problem. Suppose a reviewer rejects the form, and a bug in the handler sends the rejection under the submission's command ID:

<<< @/snippets/guide/retries-and-command-ids.ts#different-body

```text
{
  txId: '_tx/01M8Z5M4NDVM03ZZV0BNMV8QK9',
  position: 1,
  duplicate: true
}
[ 'Form checked', 'Form received' ]
```

`saveOnce` reported success with the receipt of the original submission, and the note `Form rejected` was never saved. This is the dangerous case, because to the store a retry and a different change under the same ID look identical.

The same page showed how to tell them apart: keep a fingerprint of the change in the save's `correlationId`, which the store keeps in the journal entry, and compare it when a command ID comes back refused. Here that becomes `saveOnceChecked`. It hashes the operations and sends the hash with the save. If a refusal names a save with the same hash, it is a genuine retry. If the hash differs, the command ID was reused, and `saveOnceChecked` fails with its own `CommandReused` error. This hash covers the operations only. If other parts of the request are part of what the caller meant, such as preconditions or the actor, put them in the fingerprint as well, and build it from a stable form of the request: `JSON.stringify` gives a different string for the same object with its properties in a different order. A retry that rebuilds its operations in another order would then look like a different change:

<<< @/snippets/guide/retries-and-command-ids.ts#fingerprint

Save an approval under a new command ID, send it again, and then send the rejection under the same ID:

<<< @/snippets/guide/retries-and-command-ids.ts#fingerprint-run

```text
{ position: 3, duplicate: false }
{ position: 3, duplicate: true }
CommandReused - Command form-9c40 already belongs to a different change
```

The first send saved at position 3, the repeat returned that save, and the different change was refused instead of being reported as done. These are the three outcomes `saveOnceChecked` can return when a save is accepted or refused for its command ID:

<svg role="img" viewBox="0 0 720 250" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The three outcomes of saveOnceChecked. If the save commits, it returns its receipt with duplicate false. If the command ID was committed before with the same fingerprint, it returns the first receipt with duplicate true. If it was committed before with another fingerprint, it fails with CommandReused.</title>
<defs>
<marker id="rc-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
</defs>
<rect x="10" y="85" width="230" height="80" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="125" y="112" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">saveOnceChecked</text>
<text x="125" y="134" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">sends the save with its</text>
<text x="125" y="152" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">command ID and fingerprint</text>
<line x1="240" y1="125" x2="396" y2="44" marker-end="url(#rc-flow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="240" y1="125" x2="396" y2="125" marker-end="url(#rc-flow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="240" y1="125" x2="396" y2="206" marker-end="url(#rc-flow)" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<rect x="400" y="12" width="310" height="62" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="555" y="38" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">The save commits</text>
<text x="555" y="60" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">its receipt, duplicate: false</text>
<rect x="400" y="94" width="310" height="62" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="555" y="120" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Committed before, same fingerprint</text>
<text x="555" y="142" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">the first receipt, duplicate: true</text>
<rect x="400" y="176" width="310" height="62" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="555" y="202" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Committed before, other fingerprint</text>
<text x="555" y="224" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">refused with CommandReused</text>
</svg>

The top two boxes both mean the change is stored, and the handler can report success. Only the dashed box is a bug to fix: a new change needs its own command ID. `saveOnceChecked` catches only `CommandAlreadyCommittedError`, so every other refusal, such as a `TransactionConflictError`, reaches the caller unchanged.

The fingerprint only works if every attempt sends the same operations. The easy way to break that is to build the save again on each attempt when the save contains something that changes between attempts, such as the current time. Here the note records when the form was approved, and the retry goes out 10 milliseconds later and builds its operations again:

<<< @/snippets/guide/retries-and-command-ids.ts#fingerprint-rebuilt

```text
{ position: 4, duplicate: false }
CommandReused
{ position: 4, duplicate: true }
```

The first attempt saved at position 4. The rebuilt retry had a different time in its note, so its fingerprint did not match, and `saveOnceChecked` refused a genuine retry as a reused command ID. Nothing was saved twice, but the handler would report a failure for a change that is stored. The last line is the fix: keep the operations of the first attempt next to the command ID, and resend those. Same operations, same fingerprint, and the retry gets the first receipt back. The playground's `save` action uses this same technique, as the last section shows.

## Two sends at the same moment

A double-click, or two workers that pick up the same job, can send the same save twice at once, with no reply lost at all. Start both copies together:

<<< @/snippets/guide/retries-and-command-ids.ts#double-click

```text
[ 'committed at 5', 'CommandAlreadyCommittedError' ]
4 -> 5
```

One copy committed at position 5, the other was refused, and the store moved forward by one position. A hand-built check that looks the key up before it inserts fails here: both requests look, both find nothing, and both insert. Only an atomic claim of the key stops the second one, such as a unique index, a lock held across the check and the insert, or serializable isolation, and then your code still has to turn the second request's failure into the first result. On the Datomic store that 0.1 runs on, the command ID is a unique value checked by the transactor, which applies commits one at a time. The second copy is refused there, and the SDK reports it as the same `CommandAlreadyCommittedError`.

## Retries and preconditions

Most real handlers also guard against stale edits, as in [Saves and receipts](/saves-and-receipts): they read the subject, build the save from what they read, and attach an `EntityState` precondition so the save is refused if the subject changed in between. That raises a question about retries. If the first attempt committed, and then someone else changed the subject before the retry went out, does the retry fail the precondition?

Here the handler replaces the subject's notes with one approval note, under the command ID `form-e5f6`. The first attempt commits and its reply is lost. A colleague then changes the subject's role. Then the retry goes out unchanged:

<<< @/snippets/guide/retries-and-command-ids.ts#stale-retry

```text
CommandAlreadyCommittedError
6 [ 'Form approved by the reviewer' ]
```

It does not fail the precondition. The store checks the command ID before it checks preconditions, so the retry is recognized as a save that already happened. The error's `transactionId` leads to the first attempt's save at position 6, and the approval note is stored. That is the answer you want, because the approval was saved while the subject still matched what the handler had read, and `saveOnce` would turn this refusal into that save's receipt.

A different change built on the same old read is another matter. Send it under a new command ID:

<<< @/snippets/guide/retries-and-command-ids.ts#stale-new

```text
TransactionConflictError
Expected entity acct/deep-1/pl:00000001 to have the observed fact set, but another transaction changed it
```

This one is refused, because the subject changed after the read. Nothing was stored, not even the command ID `form-f7a8`, so if the handler reads again and decides the change still applies, the rebuilt save can keep that ID. [Saves and receipts](/saves-and-receipts) showed such a rebuilt save committing.

The two errors call for opposite responses. This table is the rule to code into a retry loop. Read the middle column first: only the rows where the outcome is unknown are worth sending again unchanged.

| Error                                                       | Was anything stored?       | What the retry loop does                                                                                                                                                                          |
| ----------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CommandAlreadyCommittedError`                              | Yes, by an earlier attempt | Stop. Read the first save and compare it with this change, as `saveOnceChecked` does. Return its receipt if it matches; if it does not, the ID was reused and this change needs a new command ID. |
| `TransactionConflictError`                                  | No                         | Stop retrying. Read again and decide again.                                                                                                                                                       |
| A `Timeout` or lost connection                              | Unknown                    | Send the same save with the same command ID.                                                                                                                                                      |
| A `WriteError` that begins `Transaction outcome is unknown` | Unknown                    | The same as a timeout. This one comes only from the Datomic store.                                                                                                                                |

## How long a command ID is kept

There is no expiry. The store keeps a command ID for as long as the database exists, together with the save that used it. To check that it does not fall out of some window of recent saves, make a thousand saves to another subject and then send the form again:

<<< @/snippets/guide/retries-and-command-ids.ts#long-after

```text
1007 {
  txId: '_tx/01M8Z5M4NDVM03ZZV0BNMV8QK9',
  position: 1,
  duplicate: true
}
```

The store is at position 1007, and the retry still returns the save from position 1. On the Datomic store the command ID is held in a unique index that is never cleared, so a queue that redelivers a message long after it was first sent gets the same answer.

A command ID is unique across the whole database, not per subject. Send a save for subject 2 under `form-7f3a`:

<<< @/snippets/guide/retries-and-command-ids.ts#other-subject

```text
CommandAlreadyCommittedError
```

Refused, even though subject 2 has never been saved. So a command ID has to be unique across everything your application saves into that database. `form-7f3a` works because form IDs are unique, while an ID such as `status-update` would collide with the first save that used it. When two sources of IDs could overlap, prefix them with the kind of change, for example `form:7f3a` and `review:7f3a`.

The guarantee belongs to one database. A different store has never seen the command ID:

<<< @/snippets/guide/retries-and-command-ids.ts#new-store

```text
1
```

The same command ID committed at position 1 in the new store. For the playground this matters after a restart: `pnpm playground stop` removes its database, so the command IDs of an earlier run are gone along with its data. A retry sent to the new run is a first attempt there and can save again, so a retry only helps if it goes to the run it was first sent to.

## Command IDs in the playground API

Every save in the playground already carries a command ID, including the ones that loaded its data. List them for our subject's saves:

```console
$ api history "$S" | jq -r '.records[] | "\(.position)  \(.actor)  \(.commandId)"'
85  playground-seed  seed:edit-1581292800000:0
76  playground-seed  seed:edit-1580688000000:0
69  playground-seed  seed:edit-1580083200000:0
60  playground-seed  seed:edit-1579478400000:0
53  playground-seed  seed:edit-1578873600000:0
6  playground-seed  seed:deep-1:0
```

The program that loaded the data used IDs that start with `seed:`. Saves made through the `save` action get `playground-save:` in front of your command ID instead. That is the prefix rule from the previous section: the loader's IDs and yours come from different places, and the prefixes keep them from colliding.

The `save` action also does the work of `saveOnceChecked` for you. Its description in the OpenAPI document says how to get a receipt back, and the `duplicate` action exists to show it:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths["/api/save", "/api/duplicate"].post.description'
Atomically edit a subject at the observed position. Resend the exact request with the same commandId to recover the receipt.
Submit the same save request twice and return both receipts. The second request reuses the first transaction.
```

`duplicate` takes the same body as `save` and sends it twice, so you can watch a retry without writing a loop. The next requests save to the playground. The other pages print values from a playground that nobody has changed, so if you follow along, run these last, or stop and start the playground afterwards to put its data back. Each attempt in the reply has its receipt and its `duplicate` flag:

```sh
api duplicate '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '.attempts[]'
```

```text
{"receipt":{"txId":"_tx/01M8Z6C7Q10R5KAKRHTX80TGR2","position":90,"recordedAt":1796343209697,"commandId":"docs-retry-1"},"duplicate":false}
{"receipt":{"txId":"_tx/01M8Z6C7Q10R5KAKRHTX80TGR2","position":90,"recordedAt":1796343209697,"commandId":"docs-retry-1"},"duplicate":true}
```

The first attempt made the save and has `duplicate: false`. The second has `duplicate: true` and the same `txId` and `position`, because it returned the first save's receipt. The transaction ID and record time change on a fresh run.

Before it saves, the playground does what `saveOnceChecked` does. It stores your command ID with the `playground-save:` prefix, and it keeps a SHA-256 hash of the subject ID, `expectedPosition` and `changes` as the `correlationId`. The receipt shows the command ID you sent, and the journal shows the stored form and the hash:

```sh
api history "$S" | jq -c '.records[0] | {position, actor, commandId, correlationId}'
```

```text
{"position":90,"actor":"playground","commandId":"playground-save:docs-retry-1","correlationId":"39542aa29961d2a9054ba75c1f73145ffdf6975423712e2d09340bc5a40eb645"}
```

Now send the exact request again, this time through `save`:

```sh
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '{duplicate, position, receipt}'
```

```text
{"duplicate":true,"position":90,"receipt":{"txId":"_tx/01M8Z6C7Q10R5KAKRHTX80TGR2","position":90,"recordedAt":1796343209697,"commandId":"docs-retry-1"}}
```

The reply has `duplicate: true` and the first save's receipt. Look at the request, though: it still says `expectedPosition: 89`, and the subject has changed since position 89, through the first save. A new save built on that read would be refused with `StaleSave`. The retry is not, because the playground looks the command ID up before it checks the position or the subject's facts. This is the playground's version of the order we saw in the SDK, where the command ID is checked before preconditions.

You might wonder whether the order of the fields in `changes` makes a different request. It does not. The playground sorts the fields before it hashes them, so the same request with the status first is still the same request:

```sh
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/status":"Review",":subject/note":"Form received"}}' \
  | jq -c '{duplicate, position}'
```

```text
{"duplicate":true,"position":90}
```

Now change the note and keep the command ID:

```sh
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form rejected",":subject/status":"Review"}}' \
  | jq -c '.error'
```

```text
{"code":"CommandReused","message":"This command ID already belongs to a different save"}
```

That is `CommandReused`, with HTTP status 409, and nothing was written. This is the dashed box from the diagram above.

The mistake that leads here most often is reading again before a retry. The hash includes `expectedPosition`, so a retry that first reads `current` and sends the newer position no longer matches the original request, even with the same changes:

```sh
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":90,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '.error'
```

```text
{"code":"CommandReused","message":"This command ID already belongs to a different save"}
```

`CommandReused` again. This is the playground's form of the rebuilt-retry mistake from the fingerprint section, and the fix is the same: keep the request you sent and resend it with the original expected position and changes.

The API checks a command ID before saving. A playground command ID may contain only letters, digits, `:`, `_` and `-`, up to 100 characters. Send one with a space:

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"form 7f3a","changes":{":subject/note":"Form received"}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.commandId"}
```

The message names the field. Replace the space with `-` or `:` and send it again.

Here is what each reply to a playground `save` means for a retry. Read the last column:

| Reply                                               | What it means                                                                                                               | What to do                                                                         |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 200 with `duplicate: false`                         | This request made the save.                                                                                                 | Done.                                                                              |
| 200 with `duplicate: true`                          | An earlier request with the same command ID and the same content made the save. This is its receipt.                        | Done. Treat it as success.                                                         |
| 409 `CommandReused`                                 | The command ID belongs to a save for a different subject, with a different `expectedPosition`, or with different `changes`. | For a retry, resend the original request. For a new change, use a new `commandId`. |
| 409 `StaleSave`                                     | Nothing was saved, because the subject changed after your read. The command ID was not stored either.                       | Read `current` again and decide again.                                             |
| 400 `InvalidInput`                                  | Nothing was saved, because a field was refused.                                                                             | Fix the field named in the message.                                                |
| A timeout, a lost connection, or 500 `BackendError` | Unknown.                                                                                                                    | Resend the exact request to the same playground run.                               |

## Limits in 0.1

These are the places where the guarantee stops, or where you have to do part of the work yourself:

- **The SDK refuses a repeat instead of returning the receipt.** `transact` fails with `CommandAlreadyCommittedError`. Turning that into a receipt is the job of a helper like `saveOnce`.
- **The store compares only the command ID.** Checking that a retry carries the same change is yours to do, with a fingerprint in `correlationId` as in `saveOnceChecked`.
- **Command IDs are unique across the whole database.** Two kinds of change that draw IDs from different places need a prefix to keep them apart.
- **Lengths differ.** The SDK accepts command IDs of 1 to 1,024 characters, and an empty one is refused with a `WriteError`, as shown in [Saves and receipts](/saves-and-receipts). The playground's `save` accepts 1 to 100 characters from letters, digits, `:`, `_` and `-`.
- **An unknown outcome on the Datomic store.** When the connection to the gateway fails during a save, the SDK tries to settle the outcome itself before it reports anything. It asks the gateway whether that attempt committed. If the gateway cannot yet say, the SDK fences the attempt, which either stops it from ever committing or finds that it already did. An attempt that was fenced before it committed is sent again only when the save is marked safe to replay and its retries are not used up; otherwise the save fails as a refusal. When the SDK cannot settle the question within 45 seconds (the `resolutionTimeoutMs` option of the Datomic store, counted from when the save was first sent), it fails with a `WriteError` whose message begins `Transaction outcome is unknown`. That error carries the save's command ID when the save claimed exactly one, and you look it up with `transactionByCommand` or send the save again through `saveOnce`. So on the real stack, the lost replies this page simulates are the ones between your callers and your handler, plus the case that outlasts those 45 seconds. The in-memory store never returns this error, so no example on this page shows it.
- **A save can be declined by a removal.** On a database with the per-account removal rule, a save that was prepared before a removal it would be affected by can be refused with `ErasureReplayDeclined`, and the gateway remembers the declined command ID, so sending the same save under the same ID is declined again. Read the subject's current state, decide whether the change is still wanted, and if it is, save it under a new command ID.
- **The Console tools make their own command IDs.** `save_facts`, `correct_past_value` and `retire_fact` generate a new command ID for every call, so calling one twice makes two saves. `create_entity` accepts an optional `commandId`, and a repeat is refused with `CommandAlreadyCommitted` instead of returning the first entity. The tools are described in [Console and MCP tools](/console).

The saves on this page each left a journal entry with their command ID and actor, and [Journal and field history](/history) shows how to read those entries back. Every error named here, with what to do about it, is listed in [Error codes](/error-codes).
