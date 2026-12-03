---
description: How to define an entity type, commit it as a release, set the live reference, save a record that is checked against the type, and publish a release in the playground.
---

# Entity types and releases

By the end of this page you will be able to say what a record is allowed to contain, have the store refuse a save that breaks that, and change the rules later without rewriting old data. If you have run a schema migration on a large table you know why the last part is worth having: here a new version of the rules is a new release that sits beside the old one, and going back is one call.

## Entity types

Until now a subject took any fact we gave it. An **entity type** is a named set of attributes a record can have, with a value type for each, and it says which attributes are required.

We define a `Review` with two attributes. `Attribute` and `EntityType` come from `@triplex-build/triplex/config`:

<<< @/snippets/guide/entity-types.ts#define

```text
Review [ 'outcome', 'note' ]
```

An attribute is defined once, with its key and type, and can be used by several entity types. `Attribute.use` adds what this particular type demands of it, here that `outcome` is required. It also takes `cardinality`, `"one"` or `"many"`, and `unique`.

The type now builds facts for you. Ask it for an outcome:

<<< @/snippets/guide/entity-types.ts#assertion

```text
{
  attribute: ':review/outcome',
  value: { type: 'string', value: 'pending' }
}
```

The first line gives the attribute key and a typed value, ready to drop into an assert operation. The second line is the interesting one. `"rejected"` is not in the list we gave `enumOf`, and TypeScript refuses it at compile time. The `@ts-expect-error` comment is how we keep that line in a file that is type-checked: it would fail the build if TypeScript ever stopped objecting. So a whole class of bad values never reaches the store.

Each attribute constructor fixes both the TypeScript type you pass and the [value type](/value-types) that gets stored. Check the right-hand column when you care how a field is kept:

| Constructor         | You pass                              | Stored as  |
| ------------------- | ------------------------------------- | ---------- |
| `Attribute.text`    | `string`                              | `string`   |
| `Attribute.number`  | `number`                              | `number`   |
| `Attribute.integer` | `number`                              | `number`   |
| `Attribute.int64`   | The result of `integer(...)`          | `integer`  |
| `Attribute.boolean` | `boolean`                             | `boolean`  |
| `Attribute.date`    | `string`, a calendar date             | `string`   |
| `Attribute.instant` | `number` or `Date`                    | `datetime` |
| `Attribute.enumOf`  | One of the listed strings             | `string`   |
| `Attribute.ref`     | The ID of a record of the target type | `ref`      |

One limit: `unique` is declared in the type, but the Datomic store does not enforce it in 0.1.

## Releases and references

A type in your source file does nothing for anyone else. To make it the rule, you commit it as a **release**: a saved set of definitions that can never change afterwards. `commit` takes a label, the definitions, and the name of a reference to point at the new release:

<<< @/snippets/guide/entity-types.ts#release

```text
reviews-1 sha256-... 1
```

The release has our label, an ID that is a hash of its content, and a position. That last one is worth a second look. A release is stored as facts, so committing one is a save like any other, with a receipt, and it shows up in history and the feed like any other.

A **reference** is a name that points to one release. The examples use two, `test` and `live`. We committed to `test`. Look up both:

<<< @/snippets/guide/entity-types.ts#refs

```text
reviews-1
undefined
```

`test` points at our release and `live` points at nothing. This catches most newcomers the first time: you commit a release and nothing treats it as current. Committing and going live are separate steps, on purpose, so you can try a release before anyone depends on it. Point `live` at it with `setRef`:

<<< @/snippets/guide/entity-types.ts#live

```text
reviews-1
```

## A save that is checked

Now save a review. The save names the entity type, the release it was written under, and the rules to enforce:

<<< @/snippets/guide/entity-types.ts#save

```text
3 1
```

It committed. Try a review that leaves out the required `outcome`:

<<< @/snippets/guide/entity-types.ts#refused

```text
ConstraintViolationError
required - Review requires :review/outcome
```

Refused with `ConstraintViolationError`, and the violation says which rule and which attribute. Nothing was written.

There is one thing to watch for. The check runs because the save passed `enforce`. Send the very same incomplete record without it:

<<< @/snippets/guide/entity-types.ts#unenforced

```text
4 1
```

It committed. The store only checks a type when the save asks it to, which is what lets untyped data, like the playground's subjects, be stored in the same database. In your own host, build `enforce` into the one function that saves typed records, so no caller can leave it out.

## Changing the rules

Requirements change. Say reviews now need a `reviewer`. In a table this is where you write a migration. Here you define the new shape and commit it as a second release:

<<< @/snippets/guide/entity-types.ts#second

```text
reviews-2 reviews-1
```

`test` moved to `reviews-2`. `live` is still `reviews-1`, and everything already saved is untouched. Go live with the new release, then change your mind and go back:

<<< @/snippets/guide/entity-types.ts#rollback

```text
reviews-2
reviews-1
1
```

`live` went to `reviews-2` and back to `reviews-1`, and the review we saved is still there with its one fact. A rollback moves a name. It does not rewrite or delete any fact, and because each typed save recorded the release it was written under, you can always tell which rules applied to which record.

## Entity types in the Console

You can do all of this without code. The Console tool `define_entity_type` commits a release, moves `test`, and moves `live` too unless you pass `moveLive: false`. This input defines the same `Review`:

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

`valueType` takes the same names as the constructors: `text`, `number`, `integer`, `int64`, `boolean`, `date`, `instant`, `enumOf` or `ref`. An attribute that already exists keeps the value type it was first given.

We have not run that on the playground, so it has no release yet. Ask it:

```console
$ tool list_entity_types '{}' | jq -c '{refs, types, note}'
{"refs":{"test":null,"live":null},"types":[],"note":"No release on live yet. Define the first entity type."}
```

Both references are empty, and the note tells you what to do next. These are the tools you will use once there is a type. The right-hand column says what each one does and the refusal to expect:

| Tool                   | What it does                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `define_entity_type`   | Commits a release with the type. A concurrent change gives `ConfigurationMoved`.                 |
| `describe_entity_type` | Returns a type's attributes, generated rules and its changes across releases.                    |
| `list_releases`        | Lists releases and where `test` and `live` point.                                                |
| `move_live`            | Points `live` at an existing release and returns a receipt.                                      |
| `create_entity`        | Creates one record of a type in an account. A type outside the live release gives `UnknownType`. |

## Publish in the playground

The playground uses the same machinery for something larger. **Publish** activates a release for an account. Its `publish` action saves a small policy as a release and moves the account's reference in one commit. The policy marks every subject whose status equals `reviewStatus` as `Review required` and every other subject as `Clear`.

The playground published twice while it loaded its data, and the `accounts` action keeps the reply to the latest one under `firstRelease`. Look at it:

```console
$ api accounts '{}' \
    | jq -c '.firstRelease | {label: .schema.label, records, receipt: .receipt.position, position, progress: .progress.state}'
{"label":"Circuit 2","records":[{"personId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"receipt":77,"position":78,"progress":"complete"}
```

That release used `reviewStatus: "Active"`. Subject 1 was `Review` at the time, so its answer was `Clear`. The receipt is at position 77, and the answer was read at exactly that position. This is a pinned read in use: the first answer is guaranteed to match the release that produced it, whatever saves arrive a moment later.

After that first answer, a background job reads every subject of the account at the activation position and stores one answer each. The `release` action reports on it. Keep the release ID in a variable and ask:

```console
$ R=$(api accounts '{}' | jq -r '.firstRelease.releaseId')
$ api release "{\"accountId\":\"deep-1\",\"personId\":\"acct/deep-1/pl:00000001\",\"releaseId\":\"$R\"}" \
    | jq -c '{records, progress: {state: .progress.state, written: .progress.written, total: .progress.total}}'
{"records":[{"personId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"progress":{"state":"complete","written":16,"total":16}}
```

All 16 answers are written and the state is `complete`. While a job is still running you see one of the other states:

| `progress.state` | What it means                                                     |
| ---------------- | ----------------------------------------------------------------- |
| `writing`        | The job is still running. `written` counts answers stored so far. |
| `complete`       | Every subject of the account has a stored answer.                 |
| `failed`         | The job stopped. `progress.error` names the error.                |

Ask about a release that does not exist and you get a refusal:

```console
$ api release '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","releaseId":"sha256-nope"}' \
    | jq -c '.error'
{"code":"ReleaseNotFound","message":"Choose a release from this account"}
```

To publish a release of your own, send the `publish` action a subject, a label and a `reviewStatus`:

```sh
api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Review"}'
```

That one changes the playground, so we leave it for you to run. Two refusals are worth knowing before you do:

| Reply                      | Why it happens                                                                    |
| -------------------------- | --------------------------------------------------------------------------------- |
| HTTP 409 `PublishBusy`     | A release is committing, or this account is still writing answers. Wait and poll. |
| HTTP 404 `ReleaseNotFound` | The `releaseId` is unknown or belongs to another account.                         |

Two limits to keep in mind. Progress is held in the playground process, so restarting the playground clears it. And Publish under live traffic was not measured in 0.1, as recorded in [Measured results and known limits](/current-state).

Publish asked one thing of every subject in an account. Asking your own questions across all subjects is next, in [Questions across subjects](/questions).
