---
description: Valid time and record time, built up one save at a time, with reads as of a date and as of an earlier save.
---

# Valid time and record time

By the end of this page you will be able to ask two different questions about the past and get two different, correct answers: what was this subject's status on a given date, and what did we have on record about that date at some earlier moment. Most databases can answer neither without extra tables. The second question is the one auditors ask, and it is the reason Triplex stores two times with every fact.

We start with an empty in-memory store and subject 1 again. The dates are all in 2020, so the examples use a small helper that turns a month and a day into milliseconds:

<<< @/snippets/guide/times.ts#helpers

## Valid time

**Valid time** is when a fact is true in the real world. You set it. A fact applies from its `validFrom` up to, but not including, its `validTo`.

Say our subject went into review on January 6. We save that today, and we say when it became true with `validFrom`. Then we read the status as of two different dates by passing `validAt`:

<<< @/snippets/guide/times.ts#first

```text
[ 'Review' ]
[]
```

On January 20 the status is `Review`. On January 1 there is none, because the fact does not apply until January 6. The store did not need to be running on January 6 for this to work. Valid time is a statement about the world, and you can record it late.

A fact with no `validTo` has no end. Check ours:

<<< @/snippets/guide/times.ts#open

```text
true true
```

It starts on January 6 and it is open-ended, so every date after January 6 gets `Review`. That is what a current value is: a fact whose interval has not been closed.

## A second save

On February 10 the subject becomes `Active`. We now know how to change a value from the last page: withdraw the old fact and add the new one in one save. With valid time there is one more step, because `Review` was true for a while and we do not want to lose that. So the save does three things. It withdraws the open-ended `Review`, puts `Review` back with an end date, and adds `Active` from that date:

<<< @/snippets/guide/times.ts#second

```text
1 2
```

Two saves, positions 1 and 2. Now read the status on four dates:

<<< @/snippets/guide/times.ts#valid

```text
[ 'Review' ]
[ 'Review' ]
[ 'Active' ]
[ 'Active' ]
```

January 20 and February 9 are `Review`. February 10 and 11 are `Active`. February 10 itself is `Active` because an interval includes its start and excludes its end.

This is the first thing a table cannot do. An `UPDATE` would have left you with `Active` and nothing else. Here the subject has a status for every date, and you choose the date when you read.

## Record time

Every one of those four reads used everything the store has. But the store did not always have it. Between the first save and the second, it had only been given `Review`.

**Record time** is when the store committed a save. You do not set it. The store sets it on every save, and it is the `instant` on the receipt. A read can go back along this axis too, with `recordedAt`.

Ask the same question twice. The valid time stays on February 11. Only the record time moves, first to the first save and then to the second:

<<< @/snippets/guide/times.ts#recorded

```text
[ 'Review' ]
[ 'Active' ]
```

Same subject, same date, two answers. As recorded after the first save, the status on February 11 was `Review`, because the store had not been given anything else yet. As recorded after the second save, it is `Active`.

This is the part that usually surprises people, and it is what the whole design is for. If a report ran between the two saves and said `Review`, that report was right according to the records at the time, and you can prove it by reading as of that record time. Nothing about the later save changed what the earlier read returns. Put the two axes side by side:

```text
                         Valid January 20    Valid February 11
Recorded at save 1       Review              Review
Recorded at save 2       Review              Active
```

Each read picks one cell of this grid. The pair of times a read uses is called its **basis**, and both fields are optional:

| Basis field  | The question it answers                    | If you leave it out        |
| ------------ | ------------------------------------------ | -------------------------- |
| `validAt`    | What applied at this valid time            | Now                        |
| `recordedAt` | What the store had recorded by this moment | Everything recorded so far |

Record times can tie when two saves land in the same millisecond, so each commit also gets a **position**, its number in the store's order of commits. A position never ties. When a read has to be exact, you use the position, and [Positions and pinned reads](/pinned-reads) shows how.

## Leaving out validFrom

Here is something that is easy to get wrong. If you leave out `validFrom`, the fact applies from the moment of the save, which is today. Save a note without it and read it two ways, once with no basis and once as of February 11, 2020:

<<< @/snippets/guide/times.ts#default

```text
1
0
```

With no basis the note is there. As of February 2020 it is not, because it only became valid when we saved it. When a value seems to be missing from a read of a past date, check whether the save gave it a `validFrom`.

## Both times in the playground

The playground's subject 1 has the same history as our example: `Review` from January 6, then a save at position 85 that made it `Active` from February 10. Its `earlier` action takes a `validAt` in milliseconds and a `position`, so we can read the same grid from real data. The latest position is 89. Read the status as of January 20:

```console
$ api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":89,"validAt":1579478400000}' \
    | jq -c '.records[] | select(.attribute == ":person/status") | {value, validFrom, validTo, recordedPosition}'
{"value":"Review","validFrom":1578268800000,"validTo":1581292800000,"recordedPosition":85}
```

`Review`, valid from January 6 (`1578268800000`) to February 10 (`1581292800000`). Notice `recordedPosition`: this closed-off `Review` was written by save 85, the same save that added `Active`. Now move the valid time to February 11 and keep the position:

```console
$ api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200000}' \
    | jq -c '.records[] | select(.attribute == ":person/status") | {value, validFrom, validTo, recordedPosition}'
{"value":"Active","validFrom":1581292800000,"validTo":null,"recordedPosition":85}
```

`Active`, with no end. Finally keep February 11 and go back to position 76, which is before save 85:

```console
$ api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '.records[] | select(.attribute == ":person/status") | {value, validFrom, validTo, recordedPosition}'
{"value":"Review","validFrom":1578268800000,"validTo":null,"recordedPosition":6}
```

`Review` again, and this time it is the original open-ended fact from save 6. At position 76 the store had not been given `Active` yet. The reply also tells you how that earlier view differs from the current one:

```console
$ api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '.diff[]'
{"entityId":"acct/deep-1/pl:00000001","attribute":":person/note","earlier":"Log-1ho9wmp","current":"Log-11a2vw8"}
{"entityId":"acct/deep-1/pl:00000001","attribute":":person/status","earlier":"Review","current":"Active"}
```

Two fields differ between what was on record at position 76 and what is on record now, and `diff` gives you both versions of each.

The Console has a tool that lays out all three views of one date at once: the current value, the value for that date as known now, and the value for that date as recorded earlier. We call Console tools with the `tool` function from the first page:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":person/status","position":76}' \
    | jq -c '.differences[]'
{"fact":"pl:00000001 :person/status","current":["Active"],"trueThenAsKnownNow":["Active"],"believedThen":["Review"]}
```

`trueThenAsKnownNow` is February 11 using everything recorded so far. `believedThen` is February 11 as it stood at position 76. The tool takes a position or a record time, but not both. Send both and it refuses:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","position":76,"recordedAt":"2020-02-03T00:00:00Z"}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Give recordedAt or position, not both"}
```

So far each save recorded something new. Sometimes what you learn is that an earlier value was wrong. Fixing that without losing what you had on record is next, in [Corrections and retirements](/corrections-and-retirements).
