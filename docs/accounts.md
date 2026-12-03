---
description: How accounts scope subjects in one database, how IDs carry the account, and what a wrong account returns.
---

# Accounts

This page explains what an account is and how subject IDs carry it. It builds on [Subjects and facts](/concepts), where every request named an `accountId` beside the subject.

## An account groups subjects

An **account** is one customer's set of subjects. Triplex 0.1 keeps every account in one Datomic database. Accounts share one sequence of [positions](/pinned-reads) and one [change feed](/change-feed).

The playground has five invented accounts. The `accounts` action lists them.

```sh
curl --silent -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4186/api/accounts
```

Output from the fresh small data set, reformatted and trimmed:

```text
{
  "records": [
    { "id": "deep-1", "name": "Quorvex 1", "shape": "deep", "people": 16 },
    { "id": "wide-2", "name": "Quorvex 2", "shape": "wide", "people": 160 },
    { "id": "small-3", "name": "Quorvex 3", "shape": "small", "people": 4 },
    { "id": "small-4", "name": "Quorvex 4", "shape": "small", "people": 5 },
    { "id": "small-5", "name": "Quorvex 5", "shape": "small", "people": 7 }
  ],
  "receipt": null,
  "position": 89,
  "earlyPosition": 46,
  "earlyAt": 1578268800000,
  "currentAt": 1581379200000,
  ...
  "ok": true
}
```

The `people` field counts subjects. A deep account has few subjects with many facts each. A wide account has many subjects with few facts each. `currentAt` is the valid time the playground uses as "now", and `earlyPosition` and `earlyAt` are the defaults of the `earlier` action.

## The subject ID carries the account

Every ID in an account starts with `acct/<account>/`. The account is the subject's namespace.

```text
acct/deep-1/pl:00000001              subject 1 of account deep-1
acct/deep-1/pl:00000001/custom:1     a record that subject owns
acct/deep-1/directory                the account's own directory record
acct/wide-2/pl:00000001              subject 1 of account wide-2
```

The part after the account names the kind of record and its number. `pl:` followed by eight digits is a subject's root record in the playground.

In your own application, use the IDs your host assigns and keep the account in them. A save for one subject stays inside one account.

## The other IDs you will meet

| ID           | Example                          | Who assigns it                           | Introduced in                               |
| ------------ | -------------------------------- | ---------------------------------------- | ------------------------------------------- |
| Subject ID   | `acct/deep-1/pl:00000001`        | Your application                         | [Subjects and facts](/concepts)             |
| Assertion ID | `01M8WVQVBHK0RG5QHRZR6KRRKR`     | The store, for each stored fact          | [Subjects and facts](/concepts)             |
| Save ID      | `_tx/01M8WVQVBGCXD2T517SDGJ55ES` | The store, for each commit               | [Saving facts](/saving-facts)               |
| Command ID   | `docs-note-1`                    | Your application, for each intended save | [Saving facts](/saving-facts)               |
| Position     | `89`                             | The store, in commit order               | [Positions and pinned reads](/pinned-reads) |

Subject IDs and attribute names are kept permanently, even after a [removal on request](/removal). Keep personal data out of both.

## What a wrong account returns

The playground checks that the subject belongs to the account before it reads or saves. A subject from another account is refused.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"wide-2","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/current
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"PersonNotFound","message":"Choose a person in this account"}}
```

An account that does not exist is refused with a different code.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"nope","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/current
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"AccountNotFound","message":"Choose a fixture account"}}
```

Both replies have HTTP status 404.

## Your host checks access

The playground's check is part of the playground. The SDK and the gateway do not know which caller may see which account. A host that uses the SDK directly must check the caller's accounts before it reads or saves. A **host** is the application that runs the SDK for its users.

## Next

[Entity types and releases](/publish) gives records a declared shape.
