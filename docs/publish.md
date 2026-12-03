---
description: Define an entity type, commit it as a release, move the live reference, and publish a release in the playground.
---

# Entity types and releases

This page defines an entity type, commits it as a release and saves a record the type checks. It builds on [Value types](/value-types) and [Saving facts](/saving-facts). The facts saved so far had no declared shape.

## An entity type declares a record's attributes

An **entity type** is a named set of attributes a record can hold. Each attribute has a key and a value type. The type says which attributes are required and whether an attribute holds one value or many.

<<< @/snippets/guide/entity-types.ts#define

`Attribute` and `EntityType` come from `@triplex-build/triplex/config`. An attribute is defined once and can be used by several types. `Attribute.use` sets what one type requires of it.

| Constructor         | Accepts in TypeScript                 | Stored [value type](/value-types) |
| ------------------- | ------------------------------------- | --------------------------------- |
| `Attribute.text`    | `string`                              | `string`                          |
| `Attribute.number`  | `number`                              | `number`                          |
| `Attribute.integer` | `number`                              | `number`                          |
| `Attribute.int64`   | The result of `integer(...)`          | `integer`                         |
| `Attribute.boolean` | `boolean`                             | `boolean`                         |
| `Attribute.date`    | `string`, a calendar date             | `string`                          |
| `Attribute.instant` | `number` or `Date`                    | `datetime`                        |
| `Attribute.enumOf`  | One of the listed strings             | `string`                          |
| `Attribute.ref`     | The ID of a record of the target type | `ref`                             |

`Attribute.use` takes `required`, `cardinality` (`"one"` or `"many"`) and `unique`. Uniqueness is declared in the type and is not enforced by the Datomic store in 0.1.

## A release is a saved set of definitions

A **release** is an unchangeable saved set of definitions, such as the `Review` type. A **reference** is a name that points to one release. The Console and these examples use two references, `test` and `live`.

`ConfigStore.commit` saves the definitions as a release and points a reference at it. `setRef` moves a reference to an existing release.

<<< @/snippets/guide/entity-types.ts#release

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/entity-types.ts
```

```text
{ label: 'reviews-1', id: 'sha256-...', position: 1 }
```

A release is stored as facts, so committing one is a save with a receipt and a position. The release ID is a hash of its content. Moving `live` back to an older release is how a release is rolled back, and it changes no stored fact.

## Save a record of the type

A save names the type, the release it was checked against and the rules to enforce.

<<< @/snippets/guide/entity-types.ts#save

```text
{ position: 3, facts: 1 }
```

`Review.outcome.assertion("pending")` builds the attribute and typed value. TypeScript refuses a value outside `"pending"` and `"approved"` at compile time.

## What a save that breaks the type returns

A record without its required attribute is refused with `ConstraintViolationError`.

<<< @/snippets/guide/entity-types.ts#refused

```text
ConstraintViolationError
{
  code: 'required',
  attribute: ':review/outcome',
  message: 'Review requires :review/outcome'
}
```

Nothing was written. The rules run only when the save passes `enforce`. A save without it is not checked against the type.

## Define a type in the Console

The Console tool `define_entity_type` does the same without code. It commits a new release, moves `test`, and moves `live` unless `moveLive` is `false`. [The Console and agents](/console) explains how to call Console tools.

```json
{
  "name": "Review",
  "attributes": [
    {
      "key": ":review/outcome",
      "valueType": "enumOf",
      "enumValues": ["pending", "approved"],
      "required": true
    },
    { "key": ":review/note", "valueType": "text" }
  ]
}
```

`valueType` is one of `text`, `number`, `integer`, `int64`, `boolean`, `date`, `instant`, `enumOf` or `ref`. An existing attribute keeps its value type.

A fresh playground has no release yet. `list_entity_types` says so.

```sh
curl --silent -H 'Content-Type: application/json' -d '{}' \
  http://127.0.0.1:4187/api/tools/list_entity_types
```

```text
{
  "ref": "live",
  "release": null,
  "refs": { "test": null, "live": null },
  "types": [],
  "note": "No release on live yet. Define the first entity type.",
  "configurationReads": 1,
  "position": 89,
  ...
}
```

| Tool                   | What it does                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `define_entity_type`   | Commits a release with the type. A concurrent change gives `ConfigurationMoved`.                 |
| `describe_entity_type` | Returns a type's attributes, generated rules and its changes across releases.                    |
| `list_releases`        | Lists releases and where `test` and `live` point.                                                |
| `move_live`            | Points `live` at an existing release and returns a receipt.                                      |
| `create_entity`        | Creates one record of a type in an account. A type outside the live release gives `UnknownType`. |

## Publish a release in the playground

**Publish** activates a release for an account. The playground's `publish` action saves a small policy as a release and moves the account's reference in one commit. The policy flags subjects whose status equals `reviewStatus`.

```json
{
  "accountId": "deep-1",
  "personId": "acct/deep-1/pl:00000001",
  "label": "Circuit gate",
  "reviewStatus": "Review"
}
```

The playground published while it loaded its data. The `accounts` action returns the latest of those replies as `firstRelease`. That release used `reviewStatus: "Active"`, so a status of `Review` got the answer `Clear`. Output from the fresh small data set, trimmed:

```text
{
  "records": [
    { "personId": "acct/deep-1/pl:00000001", "status": "Review", "decision": "Clear" }
  ],
  "receipt": { "txId": "_tx/01M8WVQV3SBTRWM8T1AS8KCAMC", "position": 77, "recordedAt": 1580688000001 },
  "position": 78,
  "releaseId": "sha256-24947946a45f4d477f16885ffada3d8bdcfacb23cd69930019b94ef9e53167c2-77",
  "schema": { "label": "Circuit 2", ... },
  "firstAnswerMs": 65.14624999999069,
  "progress": { "state": "complete", "written": 16, "total": 16,
                "lastWriteMs": 13.43154200000572, "backgroundMs": 48.70808300000499 }
}
```

`records` holds the selected subject's answer, read at the receipt's position. The receipt's position stays at the activation. The reply's `position` follows the latest background write.

After the first answer, a background job reads every subject of the account at the activation position and stores one answer each. Poll the `release` action with the `releaseId` to watch it.

| `progress.state` | Meaning                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `writing`        | The job is still running. `written` counts answers stored so far. |
| `complete`       | Every subject of the account has a stored answer.                 |
| `failed`         | The job stopped. `progress.error` names the error.                |

## What Publish refuses

| Reply                      | Cause                                                                             |
| -------------------------- | --------------------------------------------------------------------------------- |
| HTTP 409 `PublishBusy`     | A release is committing, or this account is still writing answers. Wait and poll. |
| HTTP 404 `ReleaseNotFound` | The `releaseId` is unknown or belongs to another account.                         |

Progress lives in the playground process, so restarting the playground clears it. Publish under live traffic is not measured in 0.1. See [Scorecard and known limits](/current-state).

## Next

[Questions across subjects](/questions) asks about every record of one kind at once.
