---
description: How accounts share one database, how an ID contains its account, which ID types the store uses, and what a request with the wrong account returns.
---

# Accounts and IDs

This page explains what an account is, how a subject ID contains its account, and which other IDs the store uses. It follows [Subjects and facts](/concepts), in which every request contained an `accountId` with the subject ID.

## Accounts

An **account** is one customer's set of subjects. Triplex 0.1 keeps every account in one Datomic database. Accounts share one sequence of [positions](/pinned-reads) and one [change feed](/change-feed).

The playground has five invented accounts, and the `accounts` action lists them.

```sh
curl --silent -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4186/api/accounts
```

The fresh small data set returns the following output, which is reformatted and trimmed here.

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

The `people` field is the number of subjects. A deep account has few subjects with many facts each, and a wide account has many subjects with few facts each. The `currentAt` field is the valid time that the playground uses as the current time, and `earlyPosition` and `earlyAt` are the default inputs of the `earlier` action.

## The account in a subject ID

Every ID in an account starts with `acct/<account>/`. The account is the subject's namespace.

```text
acct/deep-1/pl:00000001              subject 1 of account deep-1
acct/deep-1/pl:00000001/custom:1     a record that subject owns
acct/deep-1/directory                the account's own directory record
acct/wide-2/pl:00000001              subject 1 of account wide-2
```

The part of the ID after the account contains the kind of record and its number. In the playground, `pl:` followed by eight digits is the ID of a subject's root record.

In your own application, use the IDs that your host assigns, and include the account in each ID. A save for one subject writes to one account only.

## ID types

| ID           | Example                          | Who assigns it                           | Introduced in                               |
| ------------ | -------------------------------- | ---------------------------------------- | ------------------------------------------- |
| Subject ID   | `acct/deep-1/pl:00000001`        | Your application                         | [Subjects and facts](/concepts)             |
| Assertion ID | `01M8WVQVBHK0RG5QHRZR6KRRKR`     | The store, for each stored fact          | [Subjects and facts](/concepts)             |
| Save ID      | `_tx/01M8WVQVBGCXD2T517SDGJ55ES` | The store, for each commit               | [Saves and receipts](/saves-and-receipts)   |
| Command ID   | `docs-note-1`                    | Your application, for each intended save | [Saves and receipts](/saves-and-receipts)   |
| Position     | `89`                             | The store, in commit order               | [Positions and pinned reads](/pinned-reads) |

The store keeps subject IDs and attribute names permanently, even after a [removal on request](/removal). Do not put personal data in a subject ID or an attribute name.

## Requests with the wrong account

The playground checks that the subject belongs to the account before it reads or saves. It refuses a subject from another account.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"wide-2","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/current
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"PersonNotFound","message":"Choose a person in this account"}}
```

The playground refuses an account that does not exist with a different code.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"nope","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/current
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"AccountNotFound","message":"Choose a fixture account"}}
```

Both replies have HTTP status 404.

## Access checks in the host

A **host** is the application that runs the SDK for its users. The account check described above is implemented in the playground. The SDK and the gateway do not check which caller may read which account, so a host that uses the SDK directly must check the caller's accounts before it reads or saves.

## Next page

The next page is [Entity types and releases](/publish). It shows how to declare the attributes that a record can have.
