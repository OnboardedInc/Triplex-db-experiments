---
description: What a position is, how to read a subject at one, and why the answer at a position stays the same.
---

# Positions and pinned reads

By the end of this page you will be able to read a subject exactly as it stood at any earlier save, and you will know why that answer can be trusted to stay the same. This is what lets you attach a number to a decision ("approved, based on position 76") and reproduce what you saw months later, on a database that has kept changing since.

## Positions

A **position** is the store's number for one commit. Every commit, in every account, gets the next number, so there is one sequence of positions for the whole database. You have been seeing them since the first page. Ask the playground where it stands:

```console
$ api current "$S" | jq '.position'
89
```

On a fresh playground the latest position is 89. Every reply states the position it was read at, and every receipt states the position its save committed at. From the journal on the last page we know which positions touched subject 1:

```text
position:   6 ........ 76 ........ 85 ........ 89
            subject    a note      status      latest commit
            created    edit        becomes     in the fresh
                                   Active      playground
```

A position is a number and not a timestamp for a reason. Two saves can share a millisecond, and clocks get adjusted. Two commits never share a position, so "at position 76" means one exact state.

## Pinned reads

A **pinned read** is a read at a position you name. It includes every commit up to and including that position and nothing after it. The Console tool `read_subject` takes the position in `basis`. First read the status with no basis:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/status"}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'
{"position":89,"facts":[{"value":"Active","validFrom":"2020-02-10"}]}
```

`Active`, read at position 89. Now pin the read to position 76, before the save that changed the status:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/status","basis":{"position":76}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'
{"position":76,"basis":"recorded at position 76, valid now","facts":[{"value":"Review","validFrom":"2020-01-06"}]}
```

`Review`. The reply confirms which position it used and that the valid time was still "now". Position 85 is the save that made the change, so pin to that one:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/status","basis":{"position":85}}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'
{"position":85,"facts":[{"value":"Active","validFrom":"2020-02-10"}]}
```

`Active`: a pinned read includes the commit it names. And if you go back before the subject was created at position 6:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/status","basis":{"position":5}}' \
    | jq -c '{position, facts}'
{"position":5,"facts":[]}
```

No facts at all. At position 5 this subject had not been saved yet.

A pinned read still has a valid time. It is the same two-axis grid from [Valid time and record time](/valid-time-and-record-time), with the position standing in for the record time. The playground's `earlier` action takes both, which is how we read "February 11 as of position 76" on that page.

## Why the answer stays the same

Run the pinned read at 76 again, as many times as you like, and it returns `Review`. It will return `Review` next year too. A later save always gets a higher position, and nothing can add a commit at or below a position that already exists. So the set of commits a pinned read includes can never change.

That is the reason to keep a receipt. Say your application approves something after reading a subject. Store the position from that read next to the approval. Later, when the status has changed three more times and someone asks what you were looking at, you read at that position and get the same facts back. No snapshot table, no copy of the data.

There is one exception, and it is deliberate. After a [removal on request](/removal), a read at an earlier position returns a marker in place of the removed value.

When you compare two reads, hold one axis still and move the other. This table says which to hold for each kind of question:

| What you want to compare                        | Keep the same | Change     |
| ----------------------------------------------- | ------------- | ---------- |
| Two dates, as the store stood at one point      | `position`    | `validAt`  |
| What was on record about one date, then and now | `validAt`     | `position` |

## A position that does not exist yet

The mistake to expect is a position that is ahead of the database, usually because it came from a different run of the playground. The latest position is called the **head**. Ask for something past it:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","basis":{"position":9999}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Position 9999 is after the head 89"}
```

The Console refuses and tells you where the head is. The playground API reacts differently to the same mistake, so it is worth knowing: its `earlier` action waits up to two seconds for the position and then returns HTTP status 500 with code `BackendError`, and its `save` action returns HTTP status 409 with code `FuturePosition`.

## Pinned reads with the SDK

With the SDK, a query can tell you the position it read at, and its cursor stays pinned to that position. Start a new in-memory session and save a note and a status for subject 1:

<<< @/snippets/guide/pinned.ts#save

```text
1
```

Run a query for the subject's facts, one row per page, and ask for the basis with `includeBasis`:

<<< @/snippets/guide/pinned.ts#basis

```text
[ { '?attribute': ':person/note', '?value': 'Log-1' } ] 1 true
```

We got the first row, the position the query read at, which is 1, and a cursor for the rest. Before we use the cursor, change the status:

<<< @/snippets/guide/pinned.ts#change

```text
2
```

The store is now at position 2. A new query returns the change:

<<< @/snippets/guide/pinned.ts#current

```text
[
  { '?attribute': ':person/note', '?value': 'Log-1' },
  { '?attribute': ':person/status', '?value': 'Active' }
] 2
```

Now continue the old query with the cursor we kept:

<<< @/snippets/guide/pinned.ts#cursor

```text
[ { '?attribute': ':person/status', '?value': 'Review' } ] 1
```

`Review`, at position 1. The cursor carried the position with it, so the second page belongs to the same state as the first even though the status changed in between. This is what you want when you page through a long result: every page comes from one consistent state, and saves that land while you are paging cannot make you see a row twice or miss one.

With the Datomic client you pin a read directly by passing the position as `basis.recordedPosition` and the valid time as `basis.validAt` to `DatomicClient.rows`. The [SDK reference](/sdk) shows how to build the layer for the Datomic store.

Every example so far used one account. The positions, though, are shared by all of them, which is a good moment to look at what an account is, in [Accounts and IDs](/accounts).
