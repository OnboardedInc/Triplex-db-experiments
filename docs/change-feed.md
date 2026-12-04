---
description: How to read the store's commits in order, keep a cursor, resume after a restart, and tell the SDK's position cursor from the playground's log-number cursor.
---

# Change feed

By the end of this page you will be able to keep another system in step with Triplex, such as a search index, a cache or a queue of notifications, by reading only what changed since you last looked. You will also be able to stop your reader, start it again, and have it carry on from exactly where it stopped.

If you have done this against an ordinary table, you probably polled for rows with an `updated_at` newer than the last one you saw. That works until two saves share a timestamp, or a save that started earlier commits after your query ran, and then a change goes missing without anyone noticing. Timestamps do collide here: on [Positions and pinned reads](/pinned-reads) we found 46 playground commits with the same record time. Triplex gives every commit the next position instead, and the **change feed** is the list of commits in position order. Read it from where you stopped, in order, and you see each commit once, with none skipped. Two conditions come with that. The feed lists the commits that Triplex saves wrote to its journal, so data put into the database by other means, such as a bulk loader that writes rows directly, may not be in it, and a copy of such a store has to start from an import rather than from position 0. And a reader that stops after doing its work but before storing its cursor reads those commits again when it starts; [Restarting a reader](#restarting-a-reader) shows how to make that harmless.

There are three ways to read the feed, and this page goes through all three: the SDK's `transactions` call, the playground's `feed` action and the Console's `change_feed` tool. They differ in the kind of cursor they take, and sending the wrong kind is the mistake to watch for. We start with the SDK, because its feed is the simplest.

## The feed and its cursor

A **cursor** marks how far you have read. In the SDK the cursor is a position: you pass it as `after`, and you get back the commits that came after it.

The SDK examples on this page use the in-memory store, so they can save as much as they like. We need a helper that sets one subject's status, and three saves, one per subject, each with a command ID:

<<< @/snippets/guide/feed.ts#helpers

<<< @/snippets/guide/feed.ts#saves

Read the feed from the beginning, two commits at a time. `after: 0` means everything after position 0, which is everything:

<<< @/snippets/guide/feed.ts#first

```text
1 intake-1 [ 'acct/deep-1/pl:00000001' ]
2 intake-2 [ 'acct/deep-1/pl:00000002' ]
next: 2
```

Two commits, in the order they were saved, each with its position, its command ID and the subject it changed. `next` is the cursor for the following call: the position of the last commit on the page. Send it back as `after`:

<<< @/snippets/guide/feed.ts#second

```text
[ 3 ] next: 3
```

Only one commit was left, so the page is shorter than the limit and `next` moves to 3. Ask again from 3:

<<< @/snippets/guide/feed.ts#empty

```text
0 next: undefined
```

An empty page and no `next` means you are up to date. An empty page does not move your cursor, so you keep the 3 you have and ask again later. Make a fourth save and repeat exactly the same call:

<<< @/snippets/guide/feed.ts#later

```text
[ 'intake-4' ] next: 4
```

The reply holds the one new commit, not all four that the store now has. A reader that asks every few seconds gets back only what changed in those few seconds, however large the store grows. Here are the four calls we made, drawn against the commits:

<svg role="img" viewBox="0 0 760 250" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>Four feed calls against commits 1 to 4: after 0 returns 1 and 2 with next 2, after 2 returns 3 with next 3, after 3 returns nothing and no next, and after 3 again, once commit 4 exists, returns 4 with next 4</title>
  <text x="20" y="43" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Commits</text>
  <text x="580" y="43" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Cursor to keep</text>
  <rect x="200" y="20" width="80" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="240" y="43" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">1</text>
  <rect x="290" y="20" width="80" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="330" y="43" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">2</text>
  <rect x="380" y="20" width="80" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="420" y="43" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">3</text>
  <rect x="470" y="20" width="80" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:5 3"/>
  <text x="510" y="43" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4</text>
  <text x="510" y="74" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">saved after call 3</text>
  <text x="20" y="110" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">after: 0, limit: 2</text>
  <rect x="200" y="92" width="170" height="26" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="285" y="110" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">returns 1, 2</text>
  <text x="580" y="110" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">next: 2</text>
  <text x="20" y="150" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">after: 2, limit: 2</text>
  <rect x="380" y="132" width="80" height="26" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="420" y="150" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">returns 3</text>
  <text x="580" y="150" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">next: 3</text>
  <text x="20" y="190" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">after: 3</text>
  <rect x="470" y="172" width="80" height="26" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:5 3"/>
  <text x="510" y="190" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">empty</text>
  <text x="580" y="190" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">no next: keep 3</text>
  <text x="20" y="230" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">after: 3, again</text>
  <rect x="470" y="212" width="80" height="26" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="510" y="230" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">returns 4</text>
  <text x="580" y="230" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">next: 4</text>
</svg>

Read each row from left to right: the request, the commits it returned, and the cursor you keep afterwards. The third row is the one to remember. An empty page leaves the cursor where it was, which is why the fourth call, the same request sent again, finds commit 4.

## What a feed entry holds

Each entry in the feed is one whole commit. Look at the one the last call returned, position 4. We kept the receipt that the fourth save returned, so we can compare the two:

<<< @/snippets/guide/feed.ts#entry

```text
{
  position: 4,
  commandId: 'intake-4',
  actor: 'intake',
  sameSaveAsReceipt: true,
  sameRecordTime: true
}
{
  op: 'assert',
  entityId: 'acct/deep-1/pl:00000004',
  attribute: ':subject/status',
  value: { type: 'string', value: 'Review' }
}
```

The entry's `txId` and its record time, `instant`, are the ones on the receipt, so a feed entry and a receipt are two views of the same commit. `actor` and `commandId` are whatever the save passed in its options. Each change names the subject, the field and, in the SDK, the full typed value.

You might wonder what a replacement looks like, since Triplex keeps the old value. Retract subject 1's `Review` and assert `Active` in one save, then read the feed from where we are:

<<< @/snippets/guide/feed.ts#replace

```text
retract acct/deep-1/pl:00000001 { type: 'string', value: 'Review' }
assert acct/deep-1/pl:00000001 { type: 'string', value: 'Active' }
next: 5
```

The feed shows both halves: a `retract` that carries the old value and an `assert` with the new one. A change log built from a table usually gives you the new row only. Here a reader can tell that the status went from `Review` to `Active` without keeping its own copy of what the status used to be.

A save can also change several subjects at once. It is still one commit, so it is still one entry:

<<< @/snippets/guide/feed.ts#together

```text
6 intake-6-7 [ 'acct/deep-1/pl:00000006', 'acct/deep-1/pl:00000007' ]
```

Position 6 holds the changes to subjects 6 and 7 together. If your reader applies one whole entry at a time, its copy never has subject 6 updated and subject 7 not, which is the same promise the save itself made.

So far every change has been about the present. You might wonder where a save about the past goes, such as a correction to last January, and whether it lands back in January, where a reader that only reads forward would never look. It does not, and the next example shows where it goes. It uses a fresh in-memory store and a `status` helper that also takes the dates the fact is valid for, the way [Valid time and record time](/valid-time-and-record-time) showed:

<<< @/snippets/guide/change-feed-entries.ts#helpers

Save subject 1 as `Review` from January 6, 2020, and subject 2 as `Review` from January 20. Then, as the third save, correct subject 1: it really became `Active` on February 3. Read the feed after position 2:

<<< @/snippets/guide/change-feed-entries.ts#backdated

```text
3 retract Review 2020-01-06 to open
3 assert Review 2020-01-06 to 2020-02-03
3 assert Active 2020-02-03 to open
```

The correction is position 3, the newest entry, even though every date in it is in January or February 2020. The feed is in the order the store recorded things, not in the order of the dates they describe. That is what makes a forward-only reader safe: a correction to any date in the past arrives as the next entry, so a reader never has to go back and look for it. Each change also carries its valid interval, `validFrom` and `validTo`, so the reader knows which dates the change is about. The correction itself is three changes, which [Corrections and retirements](/corrections-and-retirements) explains: the open-ended `Review` is withdrawn, `Review` comes back with an end date, and `Active` starts.

Each change names its fact as well, in `tripleId`: the ID of the fact it added or withdrew. It is the same ID a read returns, so you can match a change to a fact. Read subject 1's status on March 1 and compare its ID with the last change above:

<<< @/snippets/guide/change-feed-entries.ts#fact-id

```text
true
```

Now a case that polling a table by `updated_at` gets wrong. Subject 2's intake was recorded by mistake, so we withdraw its status and save nothing in its place:

<<< @/snippets/guide/change-feed-entries.ts#retire

```text
4 [ 'retract acct/deep-1/pl:00000002' ]
subject 2 now: 0 facts
```

Position 4 is a single `retract`. If this were a `DELETE` on a table that you polled by `updated_at`, the row would be gone and there would be no timestamp left to find, so the reader would keep the old status for good. In the feed, the withdrawal is an entry like any other.

## Refused and repeated saves

We go back to the first store now, where the newest commit is position 6. The feed lists commits, so a save that the store refused leaves nothing in it. Try a save whose precondition is out of date: it names subject 1's `Review` fact, which the replacement at position 5 already withdrew.

<<< @/snippets/guide/feed.ts#refused

```text
TransactionConflictError
0 6
```

The save is refused with `TransactionConflictError`. The page after our cursor is empty and the current position is still 6. A reader never has to ask whether an entry really happened: if it is in the feed, it committed.

A repeated save behaves the same way. Send the save with command ID `intake-2` again, as a client would after a timeout:

<<< @/snippets/guide/feed.ts#repeat

```text
CommandAlreadyCommittedError
1
```

The store refuses the repeat with `CommandAlreadyCommittedError`, and the feed still holds one commit with that command ID. A client that retries a save cannot make a reader apply it twice. [Saves and receipts](/saves-and-receipts) covers command IDs in full.

## Restarting a reader

Here is the mistake that causes real trouble. Your reader restarts, its cursor lived only in memory, and it starts again from 0:

<<< @/snippets/guide/feed.ts#restart

```text
[ 1, 2, 3, 4, 5, 6 ]
```

Every commit comes back, including the ones the reader already handled. The feed did what you asked. It keeps no record of how far each reader has got, because only the reader knows when its own work is really done. That same behaviour is useful when it is deliberate. A reader you add next year, such as a second search index, starts from 0 and gets the whole history, and two readers at different cursors never affect each other. For a reader that restarts by accident, two habits make it harmless.

The first is to store the cursor in the same write as the work it covers. If your search index lives in PostgreSQL, write the new cursor in the same database transaction as the index rows. Then the two cannot disagree: either both are saved or neither is.

The second is to make applying an entry safe to repeat, for the cases where the work and the cursor cannot go in one write. Positions only go up, so a reader can remember the last position it applied and skip anything at or below it:

<<< @/snippets/guide/feed.ts#idempotent

```text
apply apply apply apply apply apply
skip skip skip skip skip skip
```

The first pass applies all six commits. The second pass reads the same six from position 0 and skips every one of them, so reading a page twice does no harm.

## A reader loop

Put together, a reader is a short loop: read a page, apply it, store the cursor, and stop when a page comes back without `next`. To see it page through more than one page, start a new reader from 0 on a store with five commits, two commits per page:

<<< @/snippets/guide/change-feed-reader.ts#catch-up

```text
after 0 -> [ 1, 2 ] store 2
after 2 -> [ 3, 4 ] store 4
after 4 -> [ 5 ] store 5
after 5 -> [] up to date
```

Each line is one request. The reader stores a cursor after every page, not once at the end, so if it stops after the second page it loses nothing and repeats nothing: it starts again from 4. The fourth request finds nothing, and the loop ends with 5 stored. A real reader would use a larger `limit`; the default is 100.

The same loop resumes a reader that already has a cursor. Back in the first store, start from the cursor we held before the refused save, 6, with one more save made first:

<<< @/snippets/guide/feed.ts#loop

```text
apply 7 intake-5
resume after 7
```

The loop finds the one new commit, applies it and stops at the empty page that follows. `resume after 7` is the cursor it would store. Run it again a minute later and it starts from 7.

The `transactions` call takes three fields. The last column says what each one accepts:

| Request field | What it does                                                                                        | Accepted values                          |
| ------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `after`       | Returns commits strictly after this position.                                                       | 0 or more. Defaults to 0.                |
| `limit`       | The most commits one page holds.                                                                    | 1 to 1,000. Defaults to 100.             |
| `waitMs`      | How long the call may wait for a new commit when there is none yet. The in-memory store ignores it. | 0 to 30,000 milliseconds. Defaults to 0. |

`waitMs` is the one field where the in-memory store and the Datomic store behave differently, and it can catch you out in tests. Ask the in-memory store to wait 50 seconds when there is nothing new:

<<< @/snippets/guide/change-feed-reader.ts#in-memory-wait

```text
0 entries, returned at once: true
```

It neither waits nor checks the number. The Datomic store waits for a new commit, and refuses a value above 30,000 with a `ReadError` whose message is `Transaction wait must be between 0 and 30000 ms`. So a test against the in-memory store will not catch a `waitMs` that is too large. We see a real wait in the playground below.

This page gives you the loop. [Keeping another system in sync](/keeping-another-system-in-sync), after the Getting started pages, builds a complete follower on it: a copy that survives a crash between writing its rows and storing its cursor, notifications that are sent once, and the handling of corrections and removals.

## Mistakes with the SDK cursor

Two more mistakes come up often enough to show. The first is to use a time as the cursor, perhaps because the reader used to track `updated_at`:

<<< @/snippets/guide/feed.ts#clock

```text
0 next: undefined
current position: 7
```

No error, and no commits. `Date.now()` is a number in the trillions, far past position 7, and there are no commits after it to return. A reader that does this looks healthy and never sees a change. The cursor is always a position: one you got from `next`, or from a receipt.

The second is a request outside the limits in the table above. Those are refused with a `ReadError`, and the message says which limit:

<<< @/snippets/guide/feed.ts#limits

```text
ReadError - Transaction page limit must be between 1 and 1000
ReadError - Transaction cursor must be a non-negative integer
```

## The feed in the playground

The playground's `feed` action reads the same commits from the real Datomic database, with one difference you need to keep in mind: its cursor is not a position. Datomic writes every transaction to its own log and numbers the entries in order. The number is called `t`, and the `feed` action takes it as a string of digits named `fromT`.

Call it with no cursor:

```console
$ api feed '{}' | jq -c '{fromT, nextT, entries: (.records | length), position}'
{"fromT":"4949","nextT":"4949","entries":0,"position":89}
```

With no `fromT`, the action starts right after the newest log entry, so the page is empty and `nextT` equals `fromT`. `position` is 89, the playground's current position, in the same reply. Starting at the end suits a reader that only cares about what happens from now on. For anything else, pass a cursor. Start a little earlier in the log:

```console
$ api feed '{"fromT":"4940"}' | jq -c '.records[] | {t, kind, reason}'
{"t":"4942","kind":"commit","reason":null}
{"t":"4946","kind":"skipped","reason":"non-triplex"}
{"t":"4947","kind":"skipped","reason":"non-triplex"}
{"t":"4948","kind":"skipped","reason":"non-triplex"}
```

Four log entries. We asked from 4940 and the first one is 4942, because log numbers skip values: there are no entries at 4940 or 4941. Only the first entry is a Triplex commit. The other three are `skipped` with the reason `non-triplex`, meaning Datomic wrote something to its log that was not a Triplex save. There is nothing in them for you to apply, but your cursor still moves past them.

### The cursors `fromT` and `nextT`

The SDK's `after` is exclusive: `after: 88` starts at position 89. The playground's `fromT` is inclusive: it starts at the log number you send. Compare a call from 4942 with one from 4943:

```console
$ api feed '{"fromT":"4942"}' | jq -c '{ts: [.records[].t], nextT}'
{"ts":["4942","4946","4947","4948"],"nextT":"4949"}
$ api feed '{"fromT":"4943"}' | jq -c '{ts: [.records[].t], nextT}'
{"ts":["4946","4947","4948"],"nextT":"4949"}
```

From 4942, the commit at 4942 is the first entry. From 4943, it is gone. To make the inclusive start work, `nextT` is one more than the last entry on the page, 4949 after 4948, so sending it back starts at the first entry you have not seen. As long as you send back the `nextT` you were given, none of this matters. It matters when you are tempted to build a cursor by hand: adding 1 to the last log number you saw is right for the playground, and adding 1 to the last position you saw would skip a commit in the SDK.

### Reading the whole log

The playground returns at most 40 log entries per page. Start from `"0"` and look at the first page:

```console
$ api feed '{"fromT":"0"}' | jq -c '{entries: (.records | length), firstT: .records[0].t, nextT}'
{"entries":40,"firstT":"1000","nextT":"3853"}
```

Forty entries and a `nextT` to continue from. The log itself starts at 1000, so `"0"` is a safe way to say "from the beginning". To read everything, follow `nextT` until a page comes back empty. This shell function does that and prints every entry on a line of its own. Paste it into the terminal where you defined `api`:

```sh
feed_all() {
  local t=0 page
  while page=$(api feed "{\"fromT\":\"$t\"}") && [ "$(jq '.records | length' <<<"$page")" -gt 0 ]; do
    jq -c '.records[]' <<<"$page"
    t=$(jq -r '.nextT' <<<"$page")
  done
}
```

Count what it prints:

```console
$ feed_all | jq -sc '{entries: length, commits: (map(select(.kind == "commit")) | length), skipped: (map(select(.kind == "skipped")) | length)}'
{"entries":101,"commits":89,"skipped":12}
```

101 log entries, which took three pages of at most 40 and a fourth, empty call to learn that there was nothing more. 89 of them are commits, one for each of the playground's 89 positions.

### Log numbers and positions

Every commit in the playground's log carries its Triplex position, so the same function can find the log entries behind our subject's six saves:

```console
$ feed_all | jq -c 'select(.kind == "commit" and any(.transaction.changes[]; .entity == "acct/deep-1/pl:00000001")) | {t, positions: .transaction.positions}'
{"t":"1239","positions":["6"]}
{"t":"4776","positions":["53"]}
{"t":"4797","positions":["60"]}
{"t":"4863","positions":["69"]}
{"t":"4884","positions":["76"]}
{"t":"4930","positions":["85"]}
```

These are positions 6, 53, 60, 69, 76 and 85, the six saves that the `history` action listed in the [Introduction](/getting-started), and next to each one the log number it was written at. Now read the end of the log from 4930, the commit at position 85, and print both numbers for every entry:

```console
$ api feed '{"fromT":"4930"}' | jq -c '.records[] | {t, kind, positions: .transaction.positions}'
{"t":"4930","kind":"commit","positions":["85"]}
{"t":"4933","kind":"commit","positions":["86"]}
{"t":"4936","kind":"commit","positions":["87"]}
{"t":"4939","kind":"commit","positions":["88"]}
{"t":"4942","kind":"commit","positions":["89"]}
{"t":"4946","kind":"skipped","positions":null}
{"t":"4947","kind":"skipped","positions":null}
{"t":"4948","kind":"skipped","positions":null}
```

Here are the same entries drawn side by side, with the `nextT` this page returns:

<svg role="img" viewBox="0 0 760 230" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The last entries of the playground's Datomic log: commits at log numbers 4930, 4933, 4936, 4939 and 4942 carry positions 85 to 89, entries 4946 to 4948 are skipped, and 4949 is the nextT where the next entry will go</title>
  <text x="20" y="20" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic log numbers (t), which the playground's feed action pages through</text>
  <rect x="20" y="32" width="74" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="57" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4930</text>
  <text x="57" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">commit</text>
  <rect x="102" y="32" width="74" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="139" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4933</text>
  <text x="139" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">commit</text>
  <rect x="184" y="32" width="74" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="221" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4936</text>
  <text x="221" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">commit</text>
  <rect x="266" y="32" width="74" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="303" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4939</text>
  <text x="303" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">commit</text>
  <rect x="348" y="32" width="74" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="385" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4942</text>
  <text x="385" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">commit</text>
  <rect x="430" y="32" width="74" height="48" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="467" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">4946</text>
  <text x="467" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">skipped</text>
  <rect x="512" y="32" width="74" height="48" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="549" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">4947</text>
  <text x="549" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">skipped</text>
  <rect x="594" y="32" width="74" height="48" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="631" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">4948</text>
  <text x="631" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">skipped</text>
  <rect x="676" y="32" width="74" height="48" rx="6" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 3"/>
  <text x="713" y="52" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4949</text>
  <text x="713" y="70" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">nextT</text>
  <line x1="57" y1="80" x2="57" y2="128" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="139" y1="80" x2="139" y2="128" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="221" y1="80" x2="221" y2="128" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="303" y1="80" x2="303" y2="128" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="385" y1="80" x2="385" y2="128" style="stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <rect x="20" y="128" width="74" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="57" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">85</text>
  <rect x="102" y="128" width="74" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="139" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">86</text>
  <rect x="184" y="128" width="74" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="221" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">87</text>
  <rect x="266" y="128" width="74" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="303" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">88</text>
  <rect x="348" y="128" width="74" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="385" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">89</text>
  <text x="20" y="190" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Triplex positions, which the SDK and the Console's change_feed page through</text>
  <text x="20" y="215" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">fromT "4942" and after: 88 both start at the same commit, position 89.</text>
</svg>

Look at the two rows of numbers. Positions go up by one with every commit, while log numbers jump by three between these commits and have entries that are not commits at all. That is why you never work out a log number from a position or the other way round. Each kind of cursor comes from its own feed, and goes back to the same feed.

### The fields of a commit entry

Now look at what a commit entry holds, leaving its changes out for the moment:

```console
$ api feed '{"fromT":"4940"}' | jq -c '.records[0].transaction | del(.changes)'
{"positions":["89"],"txIds":["_tx/01M8Z58HTDDK1Z321619NS0E1D"],"commandIds":["seed:load"],"operationId":"8bba4ba4-d76f-4a93-b819-9e874df71f98","stamp":"1796342040397","stampStatus":"decided"}
```

`positions`, `txIds` and `commandIds` identify the commit the same ways the SDK does. They are lists because the format allows one log entry to carry several commits; in the playground every commit has a log entry of its own. `operationId` is the gateway's own ID for the write. `stamp` is the commit's record time in milliseconds, and `stampStatus: "decided"` says it is final. Compare it with the Console's view of the same commit:

```console
$ tool change_feed '{"after":88,"limit":1}' | jq -c '.transactions[0] | {position, txId, recordedAt}'
{"position":89,"txId":"_tx/01M8Z58HTDDK1Z321619NS0E1D","recordedAt":"2026-12-03T23:54:00.397Z"}
```

Both replies show the same `txId`. The stamp `1796342040397` in milliseconds is `2026-12-03T23:54:00.397Z`. The stamp on your playground will be different.

### Changes in the playground feed

Now the changes. Here are the ones that position 85 made to our subject's status, with the dates turned from milliseconds into days:

```console
$ api feed '{"fromT":"4930"}' \
    | jq -c '.records[0].transaction.changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, assertionId, validFrom: (.validFrom / 1000 | todate[0:10]), validTo: (if .validTo then (.validTo / 1000 | todate[0:10]) else null end)}'
{"op":"retract","assertionId":"01M8Z58CW45XEYDHRTQXCR6RDW","validFrom":"2020-01-06","validTo":null}
{"op":"assert","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z7","validFrom":"2020-01-06","validTo":"2020-02-10"}
{"op":"assert","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z8","validFrom":"2020-02-10","validTo":null}
```

This is the save that moved our subject from `Review` to `Active` on February 10, 2020, and it shows up as three changes, the same shape as the correction we made in the SDK earlier on this page. The `retract` withdraws the old `Review`, which had no end date. The first `assert` puts `Review` back with an end date of February 10, and the second asserts `Active` from February 10 with no end date. The old fact is never edited: it is replaced by a copy with an end date, and the feed shows each step. [Corrections and retirements](/corrections-and-retirements) explains why the store works this way.

What is missing is the value. A playground feed entry tells you which facts changed, but not what they say. To get the value, read the subject at the entry's position, which is a [pinned read](/pinned-reads):

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '.facts[] | {id, value, validFrom: .validFrom[0:10], validTo}'
{"id":"01M8Z58HNNPM9RATE7YG87K0Z8","value":"Active","validFrom":"2020-02-10","validTo":null}
```

The fact's `id`, `01M8Z58HNNPM9RATE7YG87K0Z8`, is the `assertionId` of the last change above, so you can match a change in the feed to the exact fact that a read returns. And because the read names position 85, you get the value as that commit left it, even if the subject has changed again since.

The playground's feed leaves values out on purpose. Some values have to be removable when someone asks, and a copy of each value in every feed entry would be one more place to remove it from. With only IDs in the feed, removing a value never requires changing the feed. For the same reason the format has a third kind of change besides `assert` and `retract`: `erase`, which records a removal. No commit in the playground's feed has one, and removals get their own page, which comes next.

### Long polling with `waitMs`

A reader that is up to date can ask the action to wait for the next commit instead of returning an empty page straight away. `waitMs` says how long, up to 2,000 milliseconds in the playground. With nothing being saved, compare the time the playground spent on a call with a two-second wait and on one without:

```console
$ api feed '{"waitMs":2000}' | jq -c '{entries: (.records | length), totalMs: (.timings.totalMs | floor)}'
{"entries":0,"totalMs":2003}
$ api feed '{}' | jq -c '{entries: (.records | length), totalMs: (.timings.totalMs | floor)}'
{"entries":0,"totalMs":6}
```

The first call waited the whole two seconds, because nothing was saved in that time, and then returned an empty page. A new log entry at or after `fromT` that arrives during the wait ends it early. That entry need not be a Triplex commit, so a wait that ends early can still bring back only skipped entries. A reader that loops with `waitMs` makes one request every two seconds while the store is quiet, instead of a steady stream of requests that return empty pages. Ask for a longer wait than the playground allows and the request is refused:

```console
$ api feed '{"waitMs":5000}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.waitMs"}
```

Here are the fields of a `feed` reply in one place. The first three are the ones a reader loop uses:

| Field                  | What it is                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nextT`                | The cursor to send as `fromT` on the next request. It equals `fromT` when the page is empty.                                                                      |
| `t`                    | The log number of one entry.                                                                                                                                      |
| `kind`                 | `commit` for a Triplex commit. `skipped`, with `reason: "non-triplex"`, has nothing to apply.                                                                     |
| `positions`            | The Triplex positions in the entry, as strings of digits.                                                                                                         |
| `txIds`, `commandIds`  | The save IDs and command IDs. A playground save with `commandId` `docs-note-1` appears as `playground-save:docs-note-1`.                                          |
| `operationId`          | The gateway's ID for the write.                                                                                                                                   |
| `stamp`, `stampStatus` | The record time in milliseconds, and `decided` once it is final.                                                                                                  |
| `changes`              | Each fact added or withdrawn: `op`, `entity`, `attribute`, `assertionId`, the valid interval and its `position`. No value.                                        |
| `position`             | The playground's position, read immediately before it polled the log, for comparison with the positions in the entries. A commit returned by a wait can be newer. |

## Cursor mistakes in the playground

Because the SDK and the playground take different cursors, the most common mistake is to send one where the other belongs. Send position 89 as `fromT`, meaning "after the last commit I saw":

```console
$ api feed '{"fromT":"89"}' | jq -c '{firstT: .records[0].t, firstPositions: ([.records[] | select(.kind == "commit") | .transaction.positions[0]][0:3]), nextT}'
{"firstT":"1000","firstPositions":["1","2","3"],"nextT":"3853"}
```

No error. Log number 89 is before the start of the log, so you get the log from the beginning, starting with positions 1, 2 and 3. A reader that makes this mistake applies the whole history again. The opposite mistake is harder to notice: a log number the log has not reached yet.

```console
$ api feed '{"fromT":"99999"}' | jq -c '{ok, fromT, nextT, entries: (.records | length), position}'
{"ok":true,"fromT":"99999","nextT":"99999","entries":0,"position":89}
```

`ok` is `true`, the page is empty and `nextT` stays 99999. A reader holding this cursor reports that it is up to date, and keeps reporting it while every commit from 4949 up to 99998 goes past unread. Both mistakes look like a working reader. Keep the two kinds of cursor in separate, clearly named places, and only ever send a `nextT` back as `fromT`.

Some cursors are refused outright. `fromT` must be a string, made only of digits, with no leading zero, and small enough for a signed 64-bit integer:

```console
$ api feed '{"fromT":4940}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
$ api feed '{"fromT":"04940"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
$ api feed '{"fromT":"yesterday"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
$ api feed '{"fromT":"9999999999999999999"}' | jq -c '.error'
{"code":"InvalidCursor","message":"The native cursor exceeds a signed 64-bit tick"}
$ curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' \
    -d '{"fromT":"9999999999999999999"}' http://127.0.0.1:4186/api/feed
400
```

The first three fail the input check, which accepts a string of digits only. The number `4940` without quotes is the easiest one to send by accident, because a log number looks like a number. The fourth passes the input check, since it is nineteen digits, and is then refused by the log with its own code, `InvalidCursor`. All of them come back with HTTP status 400.

## The feed in the Console

The Console's `change_feed` tool is the feed to use when you are exploring, from the `tool` helper or from an agent through MCP. It runs the SDK's `transactions` call against the playground's Datomic store, so its cursor is a position, as in the SDK, and its changes include their values. Ask for the latest commit:

```console
$ tool change_feed '{"limit":1}' | jq -c '.transactions[] | {position, commandId, actor, changes}'
{"position":89,"commandId":"seed:load","actor":"playground-seed","changes":[{"op":"assert","entity":"acct/playground-internal/load:00000001","attribute":":subject/note","value":"Ready","validFrom":"2020-02-11T00:00:00.000Z","validTo":null}]}
$ tool change_feed '{"limit":1}' | jq -c '{after, next, position}'
{"after":88,"next":89,"position":89}
```

That is position 89, the commit we found at log number 4942, this time with its value, `Ready`. Without `after`, the tool shows the latest commits, as many as `limit` asks for, which is why `after` came back as 88. Name your own starting position and you get everything after it:

```console
$ tool change_feed '{"after":85}' | jq -c '[.transactions[] | {position, actor}]'
[{"position":86,"actor":"playground-seed"},{"position":87,"actor":"playground-seed"},{"position":88,"actor":"playground-seed"},{"position":89,"actor":"playground-seed"}]
```

Positions 86 to 89. Pass `next` back as `after` to continue, as in the SDK.

Because the Console's changes carry values, it can show position 85 without a second read. Here are the same three status changes for our subject that the playground's feed gave us as IDs only:

```console
$ tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[0].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom: .validFrom[0:10], validTo: (.validTo | if . then .[0:10] else null end)}'
{"op":"retract","value":"Review","validFrom":"2020-01-06","validTo":null}
{"op":"assert","value":"Review","validFrom":"2020-01-06","validTo":"2020-02-10"}
{"op":"assert","value":"Active","validFrom":"2020-02-10","validTo":null}
```

Now the retract says which value it withdrew, `Review`, and the two asserts say `Review` and `Active`. For reading a commit by eye, this is quicker than the playground's feed followed by a pinned read. For a program that has to keep up with removals, the playground's IDs-only format is the one designed for that, as we saw above.

### Filtering by account and actor

Every entry names the actor that saved it. Before filtering by actor, it helps to know which actors there are. Read all 89 commits in one page and count them by actor:

```console
$ tool change_feed '{"after":0,"limit":200}' | jq -c '{read, actors: ([.transactions[].actor] | group_by(.) | map({actor: .[0], commits: length}))}'
{"read":89,"actors":[{"actor":"playground-publish","commits":2},{"actor":"playground-seed","commits":85},{"actor":"triplex/config-store","commits":2}]}
```

The seed loader wrote 85 commits. The other four belong to the playground's two runs of **Apply policy to account**, which wrote two commits each: one by `triplex/config-store`, which stores the configuration version that holds the policy, and one by `playground-publish`, which stores the answers. We filter by one of them below.

The tool can also narrow the feed to one account. Ask for `deep-1` after position 80:

```console
$ tool change_feed '{"after":80,"account":"deep-1"}' \
    | jq -c '{read, next, transactions: [.transactions[] | {position, changes: (.changes | length), totalChanges}]}'
{"read":9,"next":89,"transactions":[{"position":81,"changes":6,"totalChanges":21},{"position":82,"changes":6,"totalChanges":24},{"position":83,"changes":6,"totalChanges":24},{"position":84,"changes":9,"totalChanges":27},{"position":85,"changes":96,"totalChanges":96}]}
```

Look at `read` and `next` first. The tool read nine commits, 81 to 89, and kept the five that changed something in `deep-1`. Commits 81 to 84 also changed subjects in other accounts, so the tool keeps only this account's changes, and `totalChanges` tells you how many the whole commit had. `next` is 89 even though the last commit shown is 85, so the next call does not read 86 to 89 again only to drop them. `actor` filters the same way. Ask for `playground-publish` after position 60, two commits at a time:

```console
$ tool change_feed '{"after":60,"limit":2,"actor":"playground-publish"}' \
    | jq -c '{read, positions: [.transactions[].position], next}'
{"read":2,"positions":[62],"next":62}
```

Two commits read, 61 and 62, and one kept: 61 was the `triplex/config-store` half of the same run. [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) explains what a run writes. With `entity`, the tool lists one subject's commits, newest first; [Journal and field history](/history) uses it that way.

### The summary of changed subjects

A cache usually does not need every commit. It needs to know which subjects to refresh. With `summary`, the tool answers that question directly:

```console
$ tool change_feed '{"after":84,"summary":true,"account":"deep-1"}' \
    | jq -c '{after, transactionsRead, complete, subjectsChanged, first: .subjects[0]}'
{"after":84,"transactionsRead":5,"complete":true,"subjectsChanged":16,"first":{"subject":"deep-1 / 1","account":"deep-1","root":"acct/deep-1/pl:00000001","transactions":1,"factsChanged":6,"lastPosition":85}}
```

Since position 84, all 16 subjects in `deep-1` changed, in the one commit at 85. The first in the list is our subject, with six facts changed: the three status changes we looked at, and three of the same kind for its note. Ask from 85 instead and the answer is that nothing in the account has changed since:

```console
$ tool change_feed '{"after":85,"summary":true,"account":"deep-1"}' \
    | jq -c '{after, transactionsRead, complete, subjectsChanged}'
{"after":85,"transactionsRead":4,"complete":true,"subjectsChanged":0}
```

Four commits were read, 86 to 89, and none of them touched `deep-1`. A summary reads at most ten pages of 1,000 commits. When it stops at that limit, `complete` is `false` and the reply says which position to ask from next. That can happen even when the tenth page happened to reach the head, in which case the next request comes back empty.

A summary needs a starting point, and the tool refuses one without it:

```console
$ tool change_feed '{"summary":true}' | jq -c '.error'
{"code":"InvalidInput","message":"Changed since needs after, the position to look back to"}
```

And here is the Console's version of the cursor mix-up, a log number sent as a position:

```console
$ tool change_feed '{"after":4949}' | jq -c '{after, read, transactions: (.transactions | length), next, position}'
{"after":4949,"read":0,"transactions":0,"next":null,"position":89}
```

As a position, 4949 is far past 89, so the reply is empty and there is no error. `position: 89` in the same reply is the clue: a cursor larger than the current position cannot have come from this feed.

## The SDK, the playground and the Console compared

The three feeds differ in their cursor and in what a change carries. Check the first three rows before you write a reader against any of them:

|                     | SDK `transactions`                                                       | Playground `feed`                  | Console `change_feed`                                                                           |
| ------------------- | ------------------------------------------------------------------------ | ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| Cursor              | A position, `after`                                                      | A log number, `fromT`, as a string | A position, `after`                                                                             |
| Where a page starts | Strictly after `after`                                                   | At `fromT` itself                  | Strictly after `after`; with `entity`, strictly before `before`, newest first                   |
| Cursor to send next | `next`                                                                   | `nextT`                            | `next`; with `entity`, `nextBefore`                                                             |
| Up to date when     | There is no `next`, for a cursor from this database at or below the head | `nextT` equals `fromT`             | `next` is `null`, for a cursor from this database at or below the head                          |
| Without a cursor    | Position 0, the beginning                                                | The end of the log                 | The latest `limit` commits                                                                      |
| Values in changes   | Yes                                                                      | No; read at the entry's position   | Yes                                                                                             |
| Page size           | 100 by default, at most 1,000                                            | 40                                 | 20 by default, at most 200                                                                      |
| Longest wait        | 30,000 ms (ignored in memory)                                            | 2,000 ms                           | 30,000 ms, and a waiting request returns at most one commit; `entity` and `summary` do not wait |
| Filters             | None                                                                     | None                               | `account`, `actor`, `entity`, `summary`                                                         |

## Known limits

The 0.1 tests measured the feed's order and speed, but not its recovery. These are the results to know before you rely on it:

- **Order.** The 0.1 tests used two databases: a fresh one of about 430 million Datomic records, and an aged copy of about one billion. On each, 1,260 changes were read back from the feed and checked against the order they were saved in. All of them matched.
- **Speed.** The time from sending a save to a reader seeing it in the feed had a 99th percentile of 98.303 ms on the fresh database. On the aged database it was 30.6 ms with 256 readers, and 288.767 ms across the whole test workload.
- **Not measured.** How long a reader takes to store its work and its cursor durably, and resuming a reader after a crash. The 0.1 tests measured how the feed delivers commits, not how a reader recovers. The habits in [Restarting a reader](#restarting-a-reader), storing the cursor with the work or making a repeated entry harmless, are what keep a reader correct after a crash, and a measurement would not replace them.
- **Old cursors on the aged database.** The aged database's log starts with older, irregular entries, and replaying through them still needs a recovery check. Until it is done, do not rely on a cursor saved there before the aging load finished.

[Measured results and known limits](/current-state) has the full numbers and the checks still to run.

Every page so far has shown the store keeping every value it was given, and the feed keeping every change for good. Some values have to be removable when the subject asks, and that is the reason the playground's feed carries IDs instead of values and has an `erase` change. The next page shows what a removal does to reads and to the feed: [Protected fields and removal on request](/removal).
