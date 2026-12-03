---
description: How accounts share one database, how an ID carries its account, which other IDs you meet, and what a request with the wrong account returns.
---

# Accounts and IDs

By the end of this page you will know how one database holds every customer's subjects, how to tell which account a record belongs to by looking at its ID, and what your own application has to check that the store does not. That last part matters: it is the difference between a demo and something you can put real customers on.

## Accounts

An **account** is one customer's set of subjects. Triplex 0.1 keeps every account in one Datomic database. The playground has five invented accounts, and the `accounts` action lists them:

```console
$ api accounts '{}' | jq -c '.records[] | {id, shape, people}'
{"id":"deep-1","shape":"deep","people":16}
{"id":"wide-2","shape":"wide","people":160}
{"id":"small-3","shape":"small","people":4}
{"id":"small-4","shape":"small","people":5}
{"id":"small-5","shape":"small","people":7}
```

The `people` field is the number of subjects. The `shape` tells you what kind of account it is: `deep-1` is deep, with 16 subjects that each have many facts, and `wide-2` is wide, with 160 subjects that each have few.

One database for everyone means there is one sequence of [positions](/pinned-reads) and one [change feed](/change-feed) for all accounts. You can see that from the reply itself:

```console
$ api accounts '{}' | jq -c '{position, earlyPosition, currentAt}'
{"position":89,"earlyPosition":46,"currentAt":1581379200000}
```

Position 89 is the head of the whole database, not of one account. The practical benefit is that a read at one position is consistent across accounts, so you can compare two accounts at exactly the same moment. The other two fields are the playground's own settings: `currentAt` is the valid time it treats as "now" (February 11, 2020), and `earlyPosition` is the default position of the `earlier` action.

## The account in an ID

The ID is what keeps the accounts apart. Every ID in an account starts with `acct/<account>/`. List the first two subjects of `wide-2`:

```console
$ api people '{"accountId":"wide-2","limit":2}' | jq -c '.records[]'
{"id":"acct/wide-2/pl:00000001","name":"Vexari 1FKU4QG"}
{"id":"acct/wide-2/pl:00000002","name":"Vexari 0I1LR1M"}
```

`acct/wide-2/pl:00000001` and `acct/deep-1/pl:00000001` are both "subject 1", in different accounts, and the prefix is the only thing that tells them apart. Read the parts of an ID like this:

```text
acct/deep-1/pl:00000001              subject 1 of account deep-1
acct/deep-1/pl:00000001/custom:1     a record that subject owns
acct/deep-1/directory                the account's own directory record
acct/wide-2/pl:00000001              subject 1 of account wide-2
```

After the account comes the kind of record and its number. The Console tool `list_kinds` shows which kinds an account has and how many IDs of each:

```console
$ tool list_kinds '{"account":"deep-1"}' | jq -c '.kinds[] | {prefix, shape, ids}'
{"prefix":"client:","shape":null,"ids":2}
{"prefix":"directory","shape":null,"ids":1}
{"prefix":"employer:","shape":null,"ids":1}
{"prefix":"form:","shape":"form:{8 digits}","ids":8}
{"prefix":"form:","shape":null,"ids":200}
{"prefix":"job-type:","shape":null,"ids":2}
{"prefix":"pl:","shape":"pl:{8 digits}","ids":16}
{"prefix":"pl:","shape":null,"ids":2076}
```

Look at the two `pl:` lines. The prefix `pl:` covers 2,076 IDs, because it matches the root records and everything under them. The shape `pl:{8 digits}` matches only the 16 root records, which are the subjects themselves. We use that shape a lot in [Questions across subjects](/questions).

In your own application you choose the IDs. Keep the account in them the same way, and keep one subject's save inside one account.

## What the store checks, and what it does not

The playground checks that a subject belongs to the account you name. Ask account `wide-2` for a subject of `deep-1`:

```console
$ api current '{"accountId":"wide-2","personId":"acct/deep-1/pl:00000001"}' \
    | jq -c '.error'
{"code":"PersonNotFound","message":"Choose a person in this account"}
```

Refused, with HTTP status 404. An account that does not exist gets a different code:

```console
$ api current '{"accountId":"nope","personId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"AccountNotFound","message":"Choose a fixture account"}
```

It would be easy to conclude that the store enforces accounts. It does not. Those checks are in the playground. Go down a level to the SDK, and an account is only part of a string. Save a status for "subject 1" in two accounts:

<<< @/snippets/guide/accounts.ts#two

```text
1 2
```

Two saves, positions 1 and 2: one sequence, two accounts. Each ID reads back its own value:

<<< @/snippets/guide/accounts.ts#read

```text
[ { type: 'string', value: 'Review' } ]
[ { type: 'string', value: 'Active' } ]
```

Now save to an account nobody ever created:

<<< @/snippets/guide/accounts.ts#unchecked

```text
3
```

It committed. The SDK and the gateway do not check which caller may read which account, and they have no list of accounts. A **host** is the application that runs the SDK for its users, and this check is the host's job: before any read or save, confirm that the caller is allowed into the account in the ID.

## ID types

You have now met five kinds of ID. Here they are in one place, with who assigns each one and where it was introduced:

| ID           | Example                          | Who assigns it                           | Introduced in                               |
| ------------ | -------------------------------- | ---------------------------------------- | ------------------------------------------- |
| Subject ID   | `acct/deep-1/pl:00000001`        | Your application                         | [Subjects and facts](/concepts)             |
| Assertion ID | `01M8WVQVBHK0RG5QHRZR6KRRKR`     | The store, for each stored fact          | [Subjects and facts](/concepts)             |
| Save ID      | `_tx/01M8WVQVBGCXD2T517SDGJ55ES` | The store, for each commit               | [Saves and receipts](/saves-and-receipts)   |
| Command ID   | `docs-note-1`                    | Your application, for each intended save | [Saves and receipts](/saves-and-receipts)   |
| Position     | `89`                             | The store, in commit order               | [Positions and pinned reads](/pinned-reads) |

One warning about the two you choose. Subject IDs and attribute names are kept permanently, even after a [removal on request](/removal). Never put personal data, such as an email address, in either of them.

Up to now a subject could hold any fact we cared to save. Next we give records a declared set of attributes and have the store check them, in [Entity types and releases](/publish).
