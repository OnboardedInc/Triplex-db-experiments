---
description: How to define an entity type, commit it as a release, set the live reference, and publish a release in the playground.
---

# Entity types and releases

This page shows how to define an entity type, commit it as a release, and save a record that is checked against the type. It follows [Value types](/value-types) and [Saves and receipts](/saves-and-receipts). The facts saved on earlier pages were not checked against any type.

## Entity types

An **entity type** is a named set of attributes that a record can have. Each attribute has a key and a value type. The type specifies which attributes are required and whether an attribute has one value or many.

<<< @/snippets/guide/entity-types.ts#define

`Attribute` and `EntityType` are exported from `@triplex-build/triplex/config`. An attribute is defined once and can be used by several types. `Attribute.use` sets the requirements that one type places on the attribute.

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

`Attribute.use` accepts `required`, `cardinality` (`"one"` or `"many"`) and `unique`. Uniqueness is declared in the type and is not enforced by the Datomic store in 0.1.

## Releases and references

A **release** is an unchangeable saved set of definitions, such as the `Review` type. A **reference** is a name that points to one release. The Console and these examples use two references, `test` and `live`.

`ConfigStore.commit` saves the definitions as a release and sets a reference to that release. `setRef` sets a reference to an existing release.

<<< @/snippets/guide/entity-types.ts#release

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/entity-types.ts
```

```text
{ label: 'reviews-1', id: 'sha256-...', position: 1 }
```

A release is stored as facts, so a release commit is a save with a receipt and a position. The release ID is a hash of the release's content. To roll back a release, set `live` to an older release. A rollback changes no stored fact.

## A save that is checked against the type

A checked save contains the entity type, the ID of the release that it was checked against, and the rules to enforce.

<<< @/snippets/guide/entity-types.ts#save

```text
{ position: 3, facts: 1 }
```

`Review.outcome.assertion("pending")` returns the attribute key and the typed value. TypeScript refuses a value outside `"pending"` and `"approved"` at compile time.

## Saves that break the type

The store refuses a record without its required attribute with `ConstraintViolationError`.

<<< @/snippets/guide/entity-types.ts#refused

```text
ConstraintViolationError
{
  code: 'required',
  attribute: ':review/outcome',
  message: 'Review requires :review/outcome'
}
```

The store wrote nothing. The store applies the rules only when the save passes `enforce`. A save without `enforce` is not checked against the type.

## Entity types in the Console

The Console tool `define_entity_type` defines a type without code. It commits a new release, sets `test` to the new release, and also sets `live` unless `moveLive` is `false`. The ways to call a Console tool are described in [Console and MCP tools](/console).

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

The `valueType` field is one of `text`, `number`, `integer`, `int64`, `boolean`, `date`, `instant`, `enumOf` or `ref`. An existing attribute keeps its value type.

A fresh playground has no release yet, as the reply from `list_entity_types` shows.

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

## Publish in the playground

**Publish** activates a release for an account. The playground's `publish` action saves a small policy as a release and moves the account's reference in one commit. The policy marks each subject whose status equals `reviewStatus` as `Review required`.

```json
{
  "accountId": "deep-1",
  "personId": "acct/deep-1/pl:00000001",
  "label": "Circuit gate",
  "reviewStatus": "Review"
}
```

The playground published while it loaded its data. The `accounts` action returns the latest of those replies as `firstRelease`. That release used `reviewStatus: "Active"`, so a subject with the status `Review` received the answer `Clear`. The fresh small data set returns the following output, which is trimmed here.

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

The `records` field contains the selected subject's answer, which was read at the receipt's position. The receipt's position is the position of the activation and does not change. The reply's `position` is the position of the latest background write.

After the first answer, a background job reads every subject of the account at the activation position and stores one answer for each subject. To follow the job's progress, call the `release` action repeatedly with the `releaseId`.

| `progress.state` | Meaning                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `writing`        | The job is still running. `written` counts answers stored so far. |
| `complete`       | Every subject of the account has a stored answer.                 |
| `failed`         | The job stopped. `progress.error` names the error.                |

## Publish refusals

| Reply                      | Cause                                                                             |
| -------------------------- | --------------------------------------------------------------------------------- |
| HTTP 409 `PublishBusy`     | A release is committing, or this account is still writing answers. Wait and poll. |
| HTTP 404 `ReleaseNotFound` | The `releaseId` is unknown or belongs to another account.                         |

The playground process holds the progress in memory, so a restart of the playground clears it. Publish under live traffic was not measured in 0.1, as recorded in [Measured results and known limits](/current-state).

## Next page

The next page is [Questions across subjects](/questions). It shows how to ask one question about every record of one kind.
