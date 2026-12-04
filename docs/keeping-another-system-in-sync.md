---
description: Build a small follower that keeps a copy of the store's facts in step through the change feed, survives stops and restarts without missing or repeating a change, and handles corrections, retirements and removals.
---

# Keeping another system in sync

Sooner or later another system needs the same data as the store: a search index, a reporting warehouse, a review queue in another service, a notifier that sends a message when a status changes. With an ordinary SQL database you build that connection yourself. You add triggers, or an outbox table that every write also fills, or a change-data-capture tool that reads the database's write-ahead log into a separate streaming system. The cheap option is to poll for rows with a newer `updated_at`. That misses deleted rows, and it can miss a row that a slow transaction committed after you looked, with an `updated_at` older than the newest one you had already seen.

In Triplex you need none of those. Every commit made through Triplex saves is an entry in the [change feed](/change-feed), numbered by its position, and you can read the feed from any position onwards. (A store whose first data was written some other way, such as by a bulk loader that writes rows directly, may not have that data in the feed; a copy of it starts from an import at a known position and follows the feed from there.) A follower that stores the last position it handled can stop for a minute or a week and carry on from the next commit. On this page we build one, one step at a time. By the end you will have a follower that keeps a copy of the store's facts, resumes after a stop with nothing missed and nothing repeated, survives a crash between writing its rows and storing its cursor, handles corrections and retirements with no extra code, and drops its copy of a value that is removed on request.

## Setup

The examples that save run against the in-memory store, as on the earlier pages, so you can run them as often as you like. They are all in one file, `docs/snippets/guide/keeping-another-system-in-sync.ts`, and one run prints every `text` block on this page, in page order. Run it from the root of your clone:

```sh
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/keeping-another-system-in-sync.ts
```

Later on we follow the playground's feed as well, only by reading it. For that part you need the `tool` shell function from the [Introduction](/getting-started), so paste the helpers from there into your terminal if it is a new one.

This page builds on three earlier ones. [Change feed](/change-feed) introduced the feed and its cursor, [Corrections and retirements](/corrections-and-retirements) showed what a correction stores, and [Positions and pinned reads](/pinned-reads) showed how to read a subject at a position. We use all three here without explaining them again.

## The copy

Our follower keeps a copy of the store in another system. To keep the example short, the other system is a JavaScript `Map` and a cursor, but think of it as a table in your own database with one row per fact. The scenario is a review queue: another service wants to know which subjects are in `Review` today, and it wants to answer that from its own copy without calling the store.

First, a few helpers. `status(n, value, from, to)` builds an assert operation for subject `n`'s status, valid from one date and, if we give one, up to another. Assertion IDs are long and change on every run, so `label` turns each one into `f1`, `f2` and so on, in the order the follower first sees them:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#helpers

Now the copy itself. Each feed entry is one commit, and each change in it is an `assert`, a `retract` or an `erase` of one fact, named by its assertion ID. That gives the follower two rules and nothing else. An assert adds a row under the assertion ID. A retract or an erase removes the row with that ID:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#copy

Storing each row under the assertion ID is the most important choice in this follower. Every fact has its own ID, and every change names the fact it is about, so applying the same change twice leaves the copy exactly as applying it once did. We rely on that when the follower crashes, and near the end of the page we try the obvious alternative, one row per subject and field, and watch it go wrong.

The queue is a question the other service asks its copy. It reads only the copy's rows:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#queue

## The first run

Three subjects arrive at the store, one save each, each with a command ID:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#seed

Before the follower runs, look at what one entry holds. This reads the first entry in the feed:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#entry

```text
1 intake-1 1
assert acct/deep-1/pl:00000001 :subject/status { type: 'string', value: 'Review' } 1578268800000
```

Position 1, the save's command ID `intake-1`, and one change: an assert on subject 1's status, with the value and its valid-from date (January 6, 2020, in milliseconds). A database trigger would hand you the old and new row of one table. The entry hands you the facts the commit added and withdrew, each with its own ID and valid interval, and that is all the copy needs.

The follower's loop reads a page of entries after its cursor, applies them, moves the cursor to the page's `next`, and stops when a page has no `next`:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#catch-up

Pay attention to the comment on the cursor line. In a real system the rows and the cursor live in the same database, and you write them in the same transaction. Then they can never disagree: either both the rows and the new cursor are stored, or neither is.

<svg role="img" viewBox="0 0 760 210" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The follower's loop: read entries after the stored cursor from the Triplex feed, apply them, and write the rows and the new cursor to your own database in one transaction, then read again from the stored cursor</title>
  <defs>
    <marker id="sync-loop-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="20" y="30" width="210" height="70" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="125" y="58" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Triplex change feed</text>
  <text x="125" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">entries after the cursor</text>
  <rect x="275" y="30" width="210" height="70" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="380" y="58" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Your follower</text>
  <text x="380" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">applies each change</text>
  <rect x="530" y="20" width="210" height="90" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="635" y="45" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Your database</text>
  <text x="635" y="67" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">rows and cursor,</text>
  <text x="635" y="87" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">one transaction</text>
  <line x1="230" y1="65" x2="271" y2="65" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#sync-loop-arrow)"/>
  <line x1="485" y1="65" x2="526" y2="65" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#sync-loop-arrow)"/>
  <path d="M635,110 L635,160 L125,160 L125,104" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#sync-loop-arrow)"/>
  <text x="380" y="185" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">the next read starts after the stored cursor, after a restart too</text>
</svg>

Follow the arrows round once. The only state the follower carries from one turn to the next is the cursor, and it reads that back from the same place it writes its rows.

The follower runs for the first time, with its cursor at 0:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#first-run

```text
first run
   1 assert f1 pl:00000001
   2 assert f2 pl:00000002
   3 assert f3 pl:00000003
cursor 3 in review [ 'pl:00000001', 'pl:00000002' ]
```

Each line starting with a number is one change as the follower applied it: the position of its commit, the operation, the fact's label and the subject. Three commits, three asserts, and the cursor ends at 3, the position of the last commit it handled. The queue already gives the right answer from the copy: subjects 1 and 2 are in `Review`, and subject 3 is `Active`.

## Resuming after a stop

Now the follower stops. Perhaps you deploy a new version of it, or its machine restarts. While it is down, the store keeps taking saves. Subject 2 finishes review and becomes `Active` from February 3, and a fourth subject arrives in `Review`:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#while-stopped

You might wonder how the follower is going to find out about these, since nothing told it. It does not need telling. When it starts again it reads its stored cursor and asks for what came after it. To be sure the copy is right afterwards, we also compare it with the store. `inStep` collects the ID of every fact the store holds as live for our four subjects and checks that the copy holds exactly those IDs. It compares which facts the copy has, not their values or dates, which is enough for this example; a check on a general-purpose copy should compare the value and the valid interval too:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#in-step

Resume:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#resume

```text
resume from 3
   4 retract f2 pl:00000002
   4 assert f4 pl:00000002
   5 assert f5 pl:00000004
cursor 5 in review [ 'pl:00000001', 'pl:00000004' ] in step true
```

The follower read commits 4 and 5 and nothing else. Commits 1 to 3 did not come back, because the cursor said they were done, and nothing after 3 was skipped, because the feed returns every commit after the cursor, in position order. `in step true` is the check: the copy now holds the same live facts as the store, compared by assertion ID.

Look again at commit 4. Subject 2's status change arrived as two changes in one commit: `retract f2`, the old `Review` fact, and `assert f4`, the new `Active` one. The follower did not need to know that this was a status change. It removed one row and added another, and the queue's answer moved with it.

Compare that with a poll on `updated_at`. The follower read two commits, not the whole store: catching up costs the number of commits since the cursor, however large the database is. And because positions are handed out in commit order, a commit can never appear behind a cursor that has already passed it, which is exactly the gap a slow transaction opens in a timestamp poll.

## A stop between the rows and the cursor

The awkward case for any sync code is a crash after the follower has applied a page but before it has stored the new cursor. That cannot happen if you write the rows and the cursor in one transaction, but not every target system has transactions, and a search index usually does not. So we make it happen. Subject 3 is reopened for review, and the follower applies the commit and then stops before its cursor moves:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#crash

```text
run that stops before saving its cursor
   6 retract f3 pl:00000003
   6 assert f6 pl:00000003
restart from 5
   6 retract f3 pl:00000003
   6 assert f6 pl:00000003
rows 4 in review [ 'pl:00000001', 'pl:00000003', 'pl:00000004' ] in step true
```

After the restart the cursor still says 5, so commit 6 comes again and the follower applies it a second time. The second pass leaves the copy as it was. Removing `f3` when it is already gone changes nothing, and setting `f6` to the same row again changes nothing. There are still four rows, one live status per subject, and `in step` is still `true`. This is why the copy is keyed by assertion ID: a repeated change is harmless, so the worst a crash can do is cost you a little repeated work.

Here is the whole run so far, commit by commit, with each run of the follower underneath the commits it read:

<svg role="img" viewBox="0 0 900 300" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>Commits 1 to 8 with the follower's runs underneath: the first run reads 1 to 3, the resume reads 4 and 5, a run reads 6 and stops before saving its cursor, the restart reads 6 again, and later runs read 7 and 8</title>
  <text x="20" y="24" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Commits in the feed, by position, with their command IDs</text>
  <rect x="20" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="72" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">1</text>
  <text x="72" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">intake-1</text>
  <rect x="130" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="182" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">2</text>
  <text x="182" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">intake-2</text>
  <rect x="240" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="292" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">3</text>
  <text x="292" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">intake-3</text>
  <rect x="350" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="402" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">4</text>
  <text x="402" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">review-done-2</text>
  <rect x="460" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">5</text>
  <text x="512" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">intake-4</text>
  <rect x="570" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="622" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">6</text>
  <text x="622" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">reopen-3</text>
  <rect x="680" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="732" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">7</text>
  <text x="732" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">fix-1</text>
  <rect x="790" y="36" width="104" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="842" y="60" text-anchor="middle" style="font-size:15px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">8</text>
  <text x="842" y="80" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">withdraw-4</text>
  <rect x="20" y="110" width="324" height="28" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="182" y="129" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">first run, from 0: cursor 3</text>
  <rect x="350" y="146" width="214" height="28" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="457" y="165" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">resume from 3: cursor 5</text>
  <rect x="570" y="182" width="104" height="28" rx="4" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 4"/>
  <text x="622" y="201" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">applied</text>
  <text x="686" y="201" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">stopped, cursor still 5</text>
  <rect x="570" y="218" width="104" height="28" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="622" y="237" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">cursor 6</text>
  <text x="686" y="237" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">restart from 5: 6 again</text>
  <rect x="680" y="254" width="104" height="28" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="732" y="273" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">cursor 7</text>
  <rect x="790" y="254" width="104" height="28" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="842" y="273" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">cursor 8</text>
</svg>

Read the bars from top to bottom. Every commit sits above at least one solid bar, so nothing was missed. Only commit 6 sits above two bars, the dashed run that stopped before saving its cursor and the restart, and keying rows by assertion ID made that second pass harmless. Commits 7 and 8 come later on this page.

## Notifications and other side effects

Some followers do not keep a copy. They act. A notifier that sends a message whenever a subject moves to `Review` cannot take a message back, so applying the same commit twice is no longer harmless. Here is a notifier that handles the page containing commit 6 twice, as it would after the crash above:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#notify-naive

```text
messages sent 2
```

Subject 3 moved to `Review` once, and got two messages. The fix uses the fact that every commit has an ID of its own that never changes. Build a key from the commit's `txId` and the subject, remember the keys you have sent, and skip a key you have seen:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#notify

```text
messages sent 1
```

Same page twice, one message. The `sent` set here lives in memory, and a real notifier has to keep its keys somewhere that survives a restart. That raises a problem a key alone does not solve: sending a message to another system and storing the key in your own database cannot happen in one transaction. Stop after the send and before the store, and the restarted notifier sends again; store first and stop before the send, and the message is never sent. Two designs handle it:

1. Write each message, with its key, to an outbox table in the same transaction as the cursor. A separate sender delivers the outbox rows and marks each one sent. The sender can still deliver a row twice if it stops between the two, so the receiver has to drop repeats.
2. Send directly, and pass the key to the receiving service as its idempotency key, so that the receiver drops a repeat.

In both, the receiving side is what makes a repeat harmless, and the key built from the commit's `txId` and the subject is what lets it recognise one, because a commit's ID never changes.

## Corrections and retirements in the feed

So far every change has been the present moving forward. A correction is different: it changes what the store says about the past. Suppose subject 1 actually became `Active` on February 3, 2020, and nobody recorded it at the time. We correct the record as [Corrections and retirements](/corrections-and-retirements) showed: withdraw the open-ended `Review`, and save `Review` up to February 3 and `Active` from then on, in one commit. The follower does nothing new:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#correction

```text
   7 retract f1 pl:00000001
   7 assert f7 pl:00000001
   7 assert f8 pl:00000001
Review 2020-01-06 2020-02-03
Active 2020-02-03 open
in review [ 'pl:00000003', 'pl:00000004' ] in step true
```

Commit 7 holds three changes, and the follower applied them with the same two rules. The interesting part is what the copy now holds for subject 1: two rows, `Review` from January 6 to February 3 and `Active` from February 3 onwards. A trigger on an SQL `UPDATE` would have handed you the old row and the new one, and a table that keeps one status per subject has no dates to hand over. Here the copy has the valid intervals, not only the latest value, so it can answer questions about the past from its own rows. Ask it for subject 1's status on January 20 and on March 1, 2020:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#on-a-date

```text
2020-01-20 [ 'Review' ] 2020-03-01 [ 'Active' ]
```

`Review` on January 20 and `Active` on March 1, which is what the corrected record says. The other service can answer "who was in review in January" without calling the store.

There is one trap here for the notifier from the previous section. Its `isReview` test counts every assert of `Review`, and commit 7 has one: the closed copy of subject 1's `Review`, with an end date of February 3. That commit moved subject 1 out of review, and the notifier would announce that it moved in. Looking at the shape of one change does not fix this reliably. An assert of `Review` with no end date can start in the future, or save `Review` again for a subject that was already in review, and an assert with an end date can be the first time a subject entered review. A move into `Review` is a change in the answer: before the commit the subject was not in review on the date you care about, and after it, it is. So compare those two answers. This version replays the feed into a scratch copy and, for each commit after 5, compares each changed subject's status today before and after the commit, next to the loose test:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#notify-correction

```text
commit 6 isReview 1 movedToReview 1
commit 7 isReview 1 movedToReview 0
```

On commit 6, where subject 3 really did move into review, both tests agree. On commit 7 the loose test would send one wrong message and `movedToReview` sends none. Whenever a side effect depends on a value, decide it from the state before and after the commit, on the date you care about, not from one change. In a real notifier the copy you already keep can give both answers: ask it before you apply a commit and again after.

A withdrawal takes a fact out of the live state without saving a new one. Subject 4's intake was recorded by mistake, so its status is withdrawn completely:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#retire

```text
   8 retract f5 pl:00000004
in review [ 'pl:00000003' ] in step true
```

One change, a `retract` with no assert beside it. The copy drops the row, and subject 4 leaves the queue. Retiring a fact from a date is different: it keeps the part of the fact before that date, so it arrives as a `retract` and an assert of the earlier part with an end date, as [Corrections and retirements](/corrections-and-retirements) showed, and the same two rules handle it. In a design built on `updated_at` this is the case that goes missing, because a deleted row has no `updated_at` left to find. Here the withdrawal is an entry like any other.

## A retried save

The writer side can repeat itself too. A client that saved subject 4's intake and lost the reply will send the same save again with the same [command ID](/saves-and-receipts). You might wonder whether that puts a second commit in the feed for the follower to handle. It does not:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#retry

```text
CommandAlreadyCommittedError
cursor before 8 after 8
```

The store refuses the second save with `CommandAlreadyCommittedError` because `intake-4` already committed, and the follower finds nothing new: its cursor stays at 8. A retried save never reaches the feed as a second entry, so followers do not need to remove duplicates that come from writers.

## Rebuilding a copy from the start

Sooner or later you add a second follower, or you throw away a search index and rebuild it. A new follower has no cursor, so it starts from 0. You might wonder whether a follower that starts today ends up with the same copy as one that has been running since the first commit, through a stop, a crash and a correction. It does, and we can check. This second follower uses the same two rules, keeps only the assertion IDs, and prints nothing as it goes:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#late

```text
commits 8 rows 4 same rows as the first follower true
```

Eight commits read in one page, four rows, and exactly the same assertion IDs as the first follower holds. The copy depends only on the feed, not on how the follower got through it. That is what makes a rebuild safe, on a store whose commits are all in the feed: drop the copy, set the cursor to 0, and let the follower run. Ask for 1,000 commits a page, the most the SDK returns, so a long replay takes as few calls as possible.

## Following the playground

The in-memory store let us cause every kind of change. The playground lets us read a real feed from a real Datomic database, without changing anything in it. The Console's `change_feed` tool reads the same `transactions` call our follower uses, with a position as its cursor and each change's value included. Ask for the first commit after position 84:

```console
$ tool change_feed '{"after":84,"limit":1}' \
    | jq -c '{after, next, transactions: [.transactions[] | {position, commandId, actor, changes: (.changes | length)}]}'
{"after":84,"next":85,"transactions":[{"position":85,"commandId":"seed:edit-1581292800000:0","actor":"playground-seed","changes":96}]}
```

One commit, at position 85, with 96 changes. It is one of the weekly edits the playground's loader made, and it changed every subject in `deep-1`. `next` is 85, the cursor for the following call. Pick out the changes to subject 1's status:

```console
$ tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[0].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom, validTo}'
{"op":"retract","value":"Review","validFrom":"2020-01-06T00:00:00.000Z","validTo":null}
{"op":"assert","value":"Review","validFrom":"2020-01-06T00:00:00.000Z","validTo":"2020-02-10T00:00:00.000Z"}
{"op":"assert","value":"Active","validFrom":"2020-02-10T00:00:00.000Z","validTo":null}
```

That is the same shape as our commit 7: withdraw the open-ended `Review`, put it back with an end date of February 10, and start `Active` from February 10. The follower we built would apply it with no change. For subject 1, `movedToReview` would correctly send nothing, because its only `Review` in this commit has an end date.

### Reading a subject at the position a change names

Some followers do not copy facts one at a time. A search index usually wants the whole subject as one document, so on each change it reads the subject and indexes what it gets back. The question is which state to read. If you read the subject's latest state, you may index changes that come after your cursor. That does no harm, but your index and your cursor disagree for a while. If you read at the position the entry names, you index exactly what that commit left behind.

Read subject 1's status at position 84, before the commit, and at 85, the commit's own position:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":84}}' \
    | jq -c '{basis, status: [.facts[] | .value]}'
{"basis":"recorded at position 84, valid now","status":["Review"]}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{basis, status: [.facts[] | .value]}'
{"basis":"recorded at position 85, valid now","status":["Active"]}
```

`Review` before, `Active` at 85. The playground's head is already at 89, four commits later, and the read at 85 still returns that commit's state. A read at a position returns the same answer however many commits come after it, so a follower that is an hour behind still indexes each commit's state exactly, and two followers that read at the same position index the same document. [Positions and pinned reads](/pinned-reads) explains why. The one exception is a removal on request, which we come to at the end of the page.

In the SDK, the `basis` that `entity` and `reach` take has only a record time and a valid time, not a position. To read at a position from code, use the Datomic client's `DatomicClient.rows`, as [Positions and pinned reads](/pinned-reads) shows.

### Following one account

A follower often cares about one account only. The `account` field keeps only that account's changes:

```console
$ tool change_feed '{"after":84,"account":"deep-1"}' | jq -c '{positions: [.transactions[].position], read, next}'
{"positions":[85],"read":5,"next":89}
```

Only commit 85 touched `deep-1`, so it is the only one returned. Look at `read` and `next`, though. The tool read five commits, 85 to 89, and `next` is 89, not 85, so the next call does not read the other accounts' commits again. Now ask from 85, as the follower would if it had stored the position of the last commit it saw instead of `next`:

```console
$ tool change_feed '{"after":85,"account":"deep-1"}' | jq -c '{transactions: (.transactions | length), read, next}'
{"transactions":0,"read":4,"next":89}
```

No transactions, but `next` is 89, not `null`. With a filter, an empty list does not mean you have caught up: four commits were read and none of them was for `deep-1`. Move the cursor to `next` whenever it is not `null`, even when the list is empty, and treat only `next: null` as caught up. A follower that waits for a non-empty list before it moves its cursor reads commits 86 to 89 again on every call.

If a follower has been down for a long time, it can ask for a list of the subjects that changed instead of every change. That is the `summary` field, which [Change feed](/change-feed) walks through.

### Waiting for the next commit

A follower that has caught up has nothing to read, and asking again in a tight loop wastes calls. `waitMs` makes the call wait for a new commit, for up to that many milliseconds:

```console
$ tool change_feed '{"after":89,"waitMs":1500}' \
    | jq -c '{transactions: (.transactions | length), next, waitedFullTime: (.timing.serverMs >= 1500)}'
{"transactions":0,"next":null,"waitedFullTime":true}
```

Nobody saved anything during those 1.5 seconds, so the call waited the full time and came back empty, with `next` set to `null`. Keep your cursor and call again. While it waits, the Console asks the store for one commit, so a call with `waitMs` returns at most one commit and the next call picks up the rest. The SDK takes the same `waitMs` on the Datomic store. The longest wait is 30 seconds, and a longer one is refused:

```console
$ tool change_feed '{"after":89,"waitMs":60000}' | jq -c '.error'
{"code":"InvalidInput","message":"✖ Too big: expected number to be <=30000\n  → at waitMs"}
```

The playground's own `feed` action is another way to follow it. It reads the Datomic log, uses Datomic's log number `t` as its cursor, and leaves values out; [Change feed](/change-feed) walks through it. For a follower like ours the position feed is the simpler choice, because its cursor is the same kind of number that receipts and pinned reads use.

## Mistakes that lose or repeat changes

### Resetting the cursor on an empty page

When a follower has caught up, a page comes back empty and has no `next`:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#empty-page

```text
0 undefined
```

The natural way to write the cursor update in TypeScript is `cursor = page.next ?? 0`, which keeps the type checker quiet. Here is what that does on the empty page:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#lost-cursor

```text
entries returned 8 first 1
```

The cursor went back to 0, and the next call returned all eight commits from the beginning. With our copy keyed by assertion ID the result would still be correct, as the rebuild above showed, but the follower has started a full replay without meaning to, and on a large database that takes hours. A notifier without keys would send every message again. The fix is the one in `catchUp`: move the cursor only when a page has a `next`, and keep it as it is otherwise.

### A cursor from another database

A cursor means something only in the database it came from. Every new playground run creates a new database whose positions start again from 1, so a cursor you stored yesterday can be ahead of today's head. Nothing refuses it:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#other-database

```text
0 undefined head 8
```

```console
$ tool change_feed '{"after":9999}' | jq -c '{error, transactions: (.transactions | length), next, position}'
{"error":null,"transactions":0,"next":null,"position":89}
```

Both answer with an empty page and no error, which is also exactly what an up-to-date follower gets. A read is stricter: on [Positions and pinned reads](/pinned-reads), `read_subject` refused position 9999 with "Position 9999 is after the head 89". A follower that has caught up passes the last position it handled, which is the head itself, and gets an empty page. The feed in 0.1 also answers a cursor above the head with an empty page instead of an error, so it cannot tell you that the cursor came from another database. The follower waits quietly until the new database passes the old number, and then skips every commit up to it.

The fix is to store the database's full ID next to the cursor and check it each time the follower starts:

1. If the ID matches, carry on from the cursor.
2. If it differs, the copy belongs to another database. Clear the copy, or build a fresh one, and then follow the new database from 0.

Resetting the cursor alone is not enough. The old rows carry assertion IDs that the new database never mentions, so no change in its feed will ever remove them. Every Console reply carries the database ID, the feed's included:

```console
$ tool change_feed '{"after":89}' | jq -c '{next, position, database: .database.id[0:24]}'
{"next":null,"position":89,"database":"s2-WyJ0cmlwbGV4LXNjb3BlL"}
```

We cut the ID to its first 24 characters to keep the line short; store and compare the whole of it. Your ID will be different, because every playground run creates its own database.

### A cursor stored as text

If you store the cursor in PostgreSQL in a `bigint` column, the `pg` driver for Node.js returns it as a string unless you configure it otherwise. The type checker cannot see that, because the value comes from the database at run time. The SDK refuses a cursor that is not a number. Convert it with `Number()`, and check that the result is a non-negative safe integer before you send it, so that a damaged value stops your follower with a message that names it:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#bad-requests

```text
ReadError Transaction cursor must be a non-negative integer
after Number() 0 undefined
```

The message is the same one you get for a negative cursor, so when you see it, check the type of the value as well as its sign. The Console makes the same mistake easy in a shell script, where the cursor comes back from a file as text and is easy to quote by accident:

```console
$ tool change_feed '{"after":"85"}' | jq -c '.error'
{"code":"InvalidInput","message":"✖ Invalid input: expected number, received string\n  → at after"}
```

Write the cursor into the JSON without quotes, as in `{"after":85}`.

### Keying the copy by subject and field

Early on we keyed the copy by assertion ID and promised to try the obvious alternative. Here it is: one row per subject and field, where an assert writes the value and a retract deletes the row. We feed it the same eight commits, then retire subject 1's past `Review` period, as you would if it turned out that subject 1 was never in review at all:

<<< @/snippets/guide/keeping-another-system-in-sync.ts#keyed-by-field

```text
keyed by field [
  [ 'pl:00000002 :subject/status', 'Active' ],
  [ 'pl:00000003 :subject/status', 'Review' ],
  [ 'pl:00000001 :subject/status', 'Active' ]
]
keyed by field [
  [ 'pl:00000002 :subject/status', 'Active' ],
  [ 'pl:00000003 :subject/status', 'Review' ]
]
   9 retract f7 pl:00000001
keyed by assertion ID [ 'Active' ] in step true
```

Two things went wrong. After eight commits the copy keyed by field already has three rows where the store has four live facts: commit 7 wrote `Review` and then `Active` to the same row, so the `Review` period from January 6 to February 3 is gone and no question about January can be answered. Then commit 9 retracts that past period, and because a retract deletes the subject's whole status row, subject 1 disappears from the copy, although it is still `Active` in the store. The copy keyed by assertion ID removes `f7`, the fact the retract names, keeps `Active`, and stays in step. A change names one fact, so key your copy by the fact.

### Requests the feed refuses

This table collects the refusals and the quiet cases from this page and from [Change feed](/change-feed), with what to do about each:

| Request                                        | What comes back                                                   | What to do                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| SDK `limit` below 1 or above 1,000             | `ReadError`, "Transaction page limit must be between 1 and 1000"  | Ask for 1,000 or fewer and read more pages.                                                  |
| SDK `after` negative, fractional or a string   | `ReadError`, "Transaction cursor must be a non-negative integer"  | Send the `next` you stored, as a number.                                                     |
| SDK `waitMs` above 30,000 on the Datomic store | `ReadError`, "Transaction wait must be between 0 and 30000 ms"    | Wait for 30 seconds at most and call again.                                                  |
| Console `after` as a string                    | `InvalidInput`, "Invalid input: expected number, received string" | Write the number without quotes.                                                             |
| Console `waitMs` above 30,000                  | `InvalidInput`, "Too big: expected number to be <=30000"          | Wait for 30 seconds at most and call again.                                                  |
| A cursor past the head, on any of these        | An empty page with no error                                       | Store the database ID with the cursor and compare it on start; clear the copy if it changed. |
| A cursor set to 0 on an empty page             | Every commit again, from position 1                               | Move the cursor only when a page has a `next`.                                               |
| A filtered Console page with no transactions   | An empty list with a `next`                                       | Move the cursor to `next`; only `next: null` means caught up.                                |

## Removals in the feed

Everything so far keeps every value. A [protected field](/removal) is the exception: its value can be removed on request, and a follower that copies values is holding a copy of it. If the store removes the value and your copy keeps it, the removal has not done its job.

On the Datomic store, a removal is a commit of its own, at the next position, and the SDK's `transactions` feed delivers it like any other. Its actor is `privacy-erasure` and its `txId` starts with `_tx/erase-`. Each change in it has `op: "erase"`, the subject, the attribute, the `tripleId` of the assertion whose value was removed, the valid interval, and an `erasureSeq`, the removal's number in the database's sequence of removals. It never carries a value: the SDK refuses to decode an `erase` change that has one. Those field names are the SDK's. The Console's `change_feed` lists changes without `tripleId` and `erasureSeq`, and the playground's `feed` action calls the assertion's ID `assertionId`, so build a copy keyed by assertion ID, like this one, on the SDK's feed.

That is why `apply` has a third case. An `erase` names the same assertion ID as the assert that added the row, so the follower removes that row, and its copy of the value goes with it:

```ts
case "retract": // The fact was withdrawn: it is history now, not a live fact.
case "erase": // The value was removed on request: drop your copy of it too.
  copy.rows.delete(change.tripleId);
  break;
```

The type of `change.op` is `"assert" | "retract" | "erase"`. If your `switch` ends with a `default` branch that assigns `change.op` to a variable of type `never`, the type checker refuses any `switch` that leaves `erase` out, which is a cheap way to make sure no follower forgets it.

What `erase` does to your copy depends on what kind of follower you built:

| Follower                                 | What it does with an `erase`                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A copy keyed by assertion ID, like ours  | Deletes the row with that ID. The rest of the subject's rows stay.                                   |
| A search index that reads whole subjects | Reads the subject again and replaces its document, so the indexed text no longer holds the value.    |
| A notifier                               | Usually nothing, since a message already sent cannot be recalled. Do not send the value in messages. |

The second row is where the exception from earlier comes in. A removal is the one thing that changes the answer at a position that already exists: after it, a read at a position from before the removal returns the removal marker, `{ type: "erased", ... }`, where the value used to be. [Protected fields and removal on request](/removal) shows that marker. So a search index that re-reads the subject gets the marker, not the text, even if it reads at an old position. The same goes for a follower that replays the feed from before a removal: a change's `value` has the type of a read value, which includes the marker, so handle it and never treat it as text.

We cannot show a removal entry with real output on this page. The in-memory store has no removals, and the playground keeps its one removal example in a separate small database that neither its `feed` action nor the Console's `change_feed` reads.

## Limits in 0.1

These are the limits that apply to a follower in Triplex 0.1:

- **Durable processing was not measured.** The 0.1 tests checked that 1,260 changes arrived in order at each database size, and timed how long a commit took to appear in the feed. They did not measure how long a follower takes to store its work and cursor, or a resume after a follower crashes. [Measured results and known limits](/current-state) has the numbers.
- **Replay from an older cursor on an aged database needs a check.** The large test database was built by an aging load that left irregular entries in its older journal. Replaying through them from a saved cursor still needs a recovery check, so do not rely on a cursor saved before the end of that load. The check is listed in the [Roadmap](/roadmap).
- **Cursors across a machine loss were not checked.** The failover drill counted lost saves and checked that reads kept running. Whether feed cursors saved before the failover still work afterwards is the next check listed in [Measured results and known limits](/current-state).
- **The in-memory store ignores `waitMs` and does not check it.** It returns at once, empty or not, and accepts a wait longer than 30 seconds that the Datomic store refuses. Test your wait value against the Datomic store or the Console.
- **Page sizes differ by route.** The SDK returns up to 1,000 commits per page. The Console's `change_feed` accepts a `limit` up to 1,000 but returns at most 200, so stop on `next`, never on a page shorter than your `limit`. The playground's `feed` action returns up to 40 log entries.
- **Cursors do not survive a new playground run**, as we saw above. Each run is a new database.
- **The playground cannot show a removal in the feed**, as described in [Removals in the feed](#removals-in-the-feed).

You now have every piece of a follower: a cursor stored with the work, changes applied by assertion ID, side effects keyed by commit and decided from the state before and after each commit, and a read at the position a change names when you need a whole subject. For each call and field in one place, see the [SDK reference](/sdk) and [Console and MCP tools](/console).
