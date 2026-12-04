---
description: Define attributes and entity types in TypeScript, create and publish configuration versions from your own code, check every save against the version it records, and change or go back on a rule through a pull request.
---

# Manage entity types in code

On the last page we created and published configuration versions with a few SDK calls, and saw that publishing moves a name and rewrites nothing. This page turns those calls into something you would ship. The entity types live in a TypeScript file that is reviewed in pull requests like any other code, your deploy turns that file into a version, and one save function checks every save in your application against the version that is live. By the end you will have watched that function refuse a review with no outcome, refuse a new review with no reviewer after you publish a stricter version, and accept the same review once you publish the earlier version again, all without changing a line of the function.

If you have used an ORM such as Prisma or TypeORM, defining models in code will feel familiar, with one difference that changes how you work. There, the model file produces a migration, and the migration alters tables. Here the model file produces a version: a set of records in the same database, stored next to the versions before it. No table or column changes. Putting a new rule into use is one call that points `live` at the new version, and going back is the same call with the earlier version's ID.

This is the path from the file to a save that we follow down the page:

<svg role="img" viewBox="0 0 800 200" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>From a TypeScript file to a checked save: create a version on test, compare it with live, publish it, and every save reads live and records the version ID</title>
<rect x="20" y="20" width="136" height="96" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="88" y="46" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">TypeScript file</text>
<text x="88" y="72" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Attribute and</text>
<text x="88" y="94" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">EntityType</text>
<line x1="157" y1="68" x2="169" y2="68" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M168 63 L175 68 L168 73 Z" style="fill:var(--vp-c-text-2)"/>
<rect x="176" y="20" width="136" height="96" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="244" y="46" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Create version</text>
<text x="244" y="72" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">config.commit</text>
<text x="244" y="94" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">moves test</text>
<line x1="313" y1="68" x2="325" y2="68" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M324 63 L331 68 L324 73 Z" style="fill:var(--vp-c-text-2)"/>
<rect x="332" y="20" width="136" height="96" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="400" y="46" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Compare</text>
<text x="400" y="72" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">changesBetween</text>
<text x="400" y="94" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">test against live</text>
<line x1="469" y1="68" x2="481" y2="68" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M480 63 L487 68 L480 73 Z" style="fill:var(--vp-c-text-2)"/>
<rect x="488" y="20" width="136" height="96" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="556" y="46" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Publish version</text>
<text x="556" y="72" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">config.setRef</text>
<text x="556" y="94" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">moves live</text>
<line x1="625" y1="68" x2="637" y2="68" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M636 63 L643 68 L636 73 Z" style="fill:var(--vp-c-text-2)"/>
<rect x="644" y="20" width="136" height="96" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="712" y="46" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">Checked save</text>
<text x="712" y="72" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">reads live,</text>
<text x="712" y="94" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">records its ID</text>
<path d="M20 134 L20 142 L156 142 L156 134" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="88" y="166" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">your pull request</text>
<path d="M176 134 L176 142 L624 142 L624 134" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="400" y="166" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">your deploy step</text>
<path d="M644 134 L644 142 L780 142 L780 134" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<text x="712" y="166" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">your application</text>
<text x="400" y="190" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Publishing an earlier version again is the fourth box with an earlier ID.</text>
</svg>

Read the boxes left to right, and then the three labels under them, which say who does each step. The rules are changed only in the first box, where a reviewer sees the change. The middle three boxes are calls your deploy makes, and the last box is the one function your application calls for every save.

Every SDK example on this page runs against the in-memory store, as on the earlier pages. Most of them are one session in `docs/snippets/guide/entity-types-in-code-session.ts`, run in the order shown, so the positions you see follow on from each other. Run it from the root of your clone:

```sh
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/entity-types-in-code-session.ts
```

## Attributes

We use the same two attributes as the last page. `Attribute` and `EntityType` come from `@triplex-build/triplex/config`:

<<< @/snippets/guide/entity-types-in-code-session.ts#attributes

There are nine attribute constructors. Each one fixes two things at once: the TypeScript type your code passes in, and the [value type](/value-types) that is stored. The quickest way to see both is to build one fact with each constructor and print what would be saved. `Attribute.assertion` builds a fact for an attribute without any entity type around it:

<<< @/snippets/guide/entity-types-in-code-session.ts#constructors

```text
:review/note {"type":"string","value":"Waiting for payroll"}
:review/score {"type":"number","value":4.5}
:review/round {"type":"number","value":2}
:review/amount-cents {"type":"integer","value":"125000"}
:review/urgent {"type":"boolean","value":true}
:review/due-on {"type":"string","value":"2026-01-31"}
:review/due-at {"type":"datetime","value":1769878800000}
:review/outcome {"type":"string","value":"pending"}
```

Two lines in that output are easy to get wrong. `:review/round` was made with `Attribute.integer` and it is stored as a `number`, because `integer` here means "a JavaScript number that should be whole". For an exact whole number, such as an amount in cents, use `int64`: it takes the result of `integer(...)` from `@triplex-build/triplex` and stores the digits as text, so nothing is rounded. And `date` stores the calendar date as a plain string, while `instant` turns a `Date` into milliseconds and stores a `datetime`.

Here are all nine in one table. Read the right-hand column when you are choosing a constructor for a field:

| Constructor         | You pass                              | Stored as  | Pick it for                                            |
| ------------------- | ------------------------------------- | ---------- | ------------------------------------------------------ |
| `Attribute.text`    | `string`                              | `string`   | Names, codes, notes                                    |
| `Attribute.number`  | `number`                              | `number`   | Measurements and scores, where rounding is acceptable  |
| `Attribute.integer` | `number`                              | `number`   | Small counts you treat as JavaScript numbers           |
| `Attribute.int64`   | The result of `integer(...)`          | `integer`  | Money in cents, account numbers, anything kept exactly |
| `Attribute.boolean` | `boolean`                             | `boolean`  | Yes or no                                              |
| `Attribute.date`    | `string`, a calendar date             | `string`   | A day with no time, such as a due date                 |
| `Attribute.instant` | `number` or `Date`                    | `datetime` | A moment, such as when a review was signed             |
| `Attribute.enumOf`  | One of the listed strings             | `string`   | A fixed set of states, such as an outcome              |
| `Attribute.ref`     | The ID of a record of the target type | `ref`      | A link to another record; we use one further down      |

You might look for the other two value types, `json` and `blob`, in that table. There is no constructor for them in Triplex 0.1, so an entity type cannot declare a `json` or `blob` attribute. You can still save those values as facts, but no type's rules cover them.

An attribute key has a fixed shape: a colon, a namespace, a slash and a name, each made of lowercase letters, digits, `-` and `_`, and each starting with a letter. Get it wrong and the constructor throws:

<<< @/snippets/guide/entity-types-in-code-session.ts#attribute-name

```text
TypeError: Attribute identity must be a lowercase namespaced keyword such as :employer/name; received review_outcome
```

The constructor runs when your module loads, before anything talks to a store, so a malformed key fails your tests and never reaches a save. The fix is in the message: `:review/outcome`.

If your team will also edit these types in the Console, choose keys the Console accepts too. The Console allows only lowercase letters, digits and `-` in a key, so it rejects `_`. It also reserves two keys, `:subject/account` and `:subject/member`, and every key that begins with `:_`, `:tenant/`, `:triplex`, `:f/`, `:db/` or `:console/`. The SDK checks neither of those rules, so a key that works in code can be one the Console refuses to edit.

## Entity types

An entity type names the attributes a record of that kind uses, under property names of your choosing, and says what it demands of each. This `Review` requires an outcome and allows a note:

<<< @/snippets/guide/entity-types-in-code-session.ts#define

```text
Review [ 'outcome', 'note' ]
```

The property names, `outcome` and `note`, are the names your TypeScript code uses. Facts are always saved under the attribute key, such as `:review/outcome`. The property names are stored with the type's definition, though, so renaming one produces a new revision of the type even when no attribute changed.

`Attribute.use` takes three options, and each option you set becomes a rule with its own key. The last page showed the three rules `Review` produces. This table lists every option and the rule behind it, so you can predict the rules of any type you write:

| Option in `Attribute.use`              | Default      | Rule it adds                                        | What the rule refuses                                   |
| -------------------------------------- | ------------ | --------------------------------------------------- | ------------------------------------------------------- |
| `required: true`                       | `false`      | `Review::review/outcome:required`                   | A record of the type with no current value              |
| `cardinality: "one"`                   | `"one"`      | `Review::review/outcome:cardinality-1`              | A second current value                                  |
| `cardinality: "many"`                  |              | No rule                                             | Nothing: any number of current values                   |
| `unique: true`                         | `false`      | `Badge::badge/code:unique`                          | Another record of the same type holding the same value  |
| An attribute made with `Attribute.ref` | Always added | `Review::review/reviewer:reference-target-Reviewer` | A value that is not a current record of the target type |

Change one option and watch the rules change. Here the note is replaced by tags, which hold many values:

<<< @/snippets/guide/entity-types-in-code-session.ts#many

```text
Review::review/outcome:required
Review::review/outcome:cardinality-1
```

The tag attribute adds no rule at all: it is optional, and it can hold any number of values.

`unique` is the one option that looks at other records. This file, `entity-types-in-code-unique.ts`, runs in its own in-memory session. It saves two badges with the same code and passes the rules in the transaction option `enforce`, which we come to under [Checked saves](#checked-saves):

<<< @/snippets/guide/entity-types-in-code-unique.ts#unique

```text
Badge::badge/code:required
Badge::badge/code:cardinality-1
Badge::badge/code:unique
1
unique - Badge.:badge/code must be unique; the value is also used by acct/deep-1/badge:00000002
unique - Badge.:badge/code must be unique; the value is also used by acct/deep-1/badge:00000001
```

The first badge committed at position 1. The second was refused, with one violation for each badge that would hold `B-100`. To check that, the store read every current badge, not only the one being saved; we come back to that cost at the end of the page.

### Mistakes in a type definition

Three mistakes in `EntityType.make` are caught when the module loads. Each attempt below is one of them:

<<< @/snippets/guide/entity-types-in-code-session.ts#type-mistakes

```text
TypeError: Entity type identity must be PascalCase; received review
TypeError: Entity attribute alias schema is reserved by the EntityType API
TypeError: Entity type Review uses :review/note more than once; one global attribute may have only one usage in an entity type
```

The first is the name: a type name is PascalCase, such as `Review` or `VehicleCheck`. The second needs an explanation. The object `EntityType.make` returns has properties of its own, `entityType`, `schema`, `node`, `nodes`, `attributes` and `constraints`, and your attribute handles sit on the same object, as `Review.outcome`. So none of those six words can be a property name; call the field `form` or `shape` instead of `schema`. The third says a type can use one attribute only once. If a review needs two notes with different meanings, they are two attributes, such as `:review/note` and `:review/comment`.

## Typed helpers

Defining a type in code gives you one thing the Console cannot: the TypeScript compiler knows the type. Every property is a handle with an `assertion` method that builds a fact, with the attribute key and a correctly typed value:

<<< @/snippets/guide/entity-types-in-code-session.ts#assertion

```text
{
  attribute: ':review/outcome',
  value: { type: 'string', value: 'pending' }
}
```

The printed fact is ready to spread into an `assert` operation, as every save on this page does. The two lines after the `console.log` are mistakes, and each carries a `// @ts-expect-error` comment, which is how a type-checked file keeps a line that must not compile. Delete the two comments and run the type check, and TypeScript reports:

```text
error TS2345: Argument of type '"rejected"' is not assignable to parameter of type '"pending" | "approved"'.
error TS2551: Property 'outcom' does not exist on type 'EntityType<"Review", { readonly outcome: Use<Definition<":review/outcome", "pending" | "approved">, true, "one">; readonly note: Use<Definition<":review/note", string>, false, "one">; }>'. Did you mean 'outcome'?
```

In a document store, a misspelt field name saves a new field that nothing reads, and nothing tells you. Here neither mistake compiles. Look at the type in the second message: the compiler knows that `outcome` is required, holds one value, and is one of two strings, all taken from the definition you wrote, with no generated code in between.

That check belongs to TypeScript alone. At run time `assertion` converts the value into its stored form and nothing more: an outcome of `rejected` passed in from untyped code becomes a stored string like any other. So a value that reaches your program as JSON, from a form or another service, has not been checked against the definition yet. We deal with that under [Checking values from outside your program](#checking-values-from-outside-your-program).

The handles also carry the type's demands as ordinary values, which is useful when you build a form or validate an API request from the same definition:

<<< @/snippets/guide/entity-types-in-code-session.ts#handle

```text
:review/outcome true one
:review/note false one
```

`assertion` takes a second argument with a `validFrom`, for a fact that has been true since a date other than now. The interval is covered on [Valid time and record time](/valid-time-and-record-time):

<<< @/snippets/guide/entity-types-in-code-session.ts#valid-from

```text
{
  attribute: ':review/note',
  value: { type: 'string', value: 'Waiting for payroll' },
  validFrom: 1767571200000
}
```

The number is 5 January 2026 in milliseconds.

You might also look for a typed repository that reads and writes whole records of a type. `@triplex-build/triplex/entity` declares one, `Repository` and `Writer`, but in Triplex 0.1 every call to them fails with `NotImplementedError`. Build operations with the handles, as this page does.

## Creating a version

A type in a source file helps only the program it is compiled into. To share it with other services, the Console and later deploys, your deploy creates a configuration version from it. `Review.nodes` lists the definitions the type contributes:

<<< @/snippets/guide/entity-types-in-code-session.ts#nodes

```text
attribute :review/note
attribute :review/outcome
entity-schema Review
```

There are three definitions: the two attributes the type uses, and the type itself, which the SDK calls an `entity-schema`. The type's rules are stored inside its definition. Pass the list to `config.commit` to create the version, and point `test` at it in the same commit:

<<< @/snippets/guide/entity-types-in-code-session.ts#commit

```text
reviews-1 sha256-23a499... 1
reviews-1 undefined
```

The version `reviews-1` was created at position 1, and the second line shows `test` pointing at it and `live` at nothing. The SDK calls the version a snapshot, so its configuration version ID is `first.snapshot.id`. As the last page showed from its record IDs, a version belongs to the whole database, not to one account, so every account can use the same versions. Which rules a particular save is checked against is still that save's own choice, as the next section shows.

## Checked saves

A version on its own checks nothing. A save is checked only when it passes the rules to check, in the transaction option `enforce`, and it records a version only when it passes the configuration version ID in `configSnapshot`. Both should come from the same version, and the simplest way to make sure they do is to have every save in your application go through one function:

<<< @/snippets/guide/entity-types-in-code-session.ts#save-typed

`saveTyped` reads the version `live` points at, collects every rule in it with `GraphConstraint.collect`, and saves with both options taken from that one version. Because it looks `live` up on every call, a publish changes what the next save is checked against, with no restart of your application.

`live` still points at nothing, so try the function now, with review 1 and an outcome of `pending`:

<<< @/snippets/guide/entity-types-in-code-session.ts#no-live

```text
NoLiveVersion 0
```

The save failed with `NoLiveVersion`, a one-line tagged error defined in the file, and review 1 has 0 facts. Creating a version did not put it into use, and the function refuses to save unchecked while nothing is published. If your application could start before your deploy has ever published a version, this is the error it reports, and publishing is the fix.

## Publishing a version

Publishing is the same call it was on the last page, `config.setRef("live", id)`:

<<< @/snippets/guide/entity-types-in-code-session.ts#publish

```text
reviews-1 reviews-1
```

`setRef` returns the version it published, and `live` now resolves to `reviews-1`. Send review 1 through `saveTyped` again, unchanged, and read its journal entry back. `labelOf` is a small helper in the file that looks a configuration version ID up in `config.load()`:

<<< @/snippets/guide/entity-types-in-code-session.ts#save-run

```text
3 true reviews-1
```

The save committed at position 3, after the commit that created the version and the one that published it. Its journal entry holds the ID of `reviews-1`, the version whose rules it was checked against.

The publish call is the same whichever way you manage types. What changes when the types live in code is where the call sits. Put it in your deploy, after the version is created and its changes have been read, or behind a manual approval step, rather than in your application's start-up code, so that publishing stays a decision someone makes.

You might wonder what happens when two deploys publish at the same moment, for example two services that both run the deploy step as they start. When `live` already points at a version, a publish replaces the fact that says where it points, and it commits only if that fact is still the one it read. The very first publish has no such fact to check, so two deploys that both publish while `live` points at nothing can both commit, and the later one wins. This file, `entity-types-in-code-race.ts`, runs its own session in which every write waits 20 milliseconds, so that two publishes overlap on purpose. `live` starts on `reviews-1`, and two deploys publish `reviews-2` and `reviews-3` at once:

<<< @/snippets/guide/entity-types-in-code-race.ts#race

```text
published reviews-2
TransactionConflictError
live: reviews-2
```

The first publish won and the second failed with `TransactionConflictError`, so `live` names the version one deploy chose, and the losing deploy hears about it. Treat that error in a deploy as "someone else published first": read `live` again, and decide whether your version should still replace it.

## Saves the rules refuse

Now a review with a note and no outcome, through the same `saveTyped`. `violations` is a helper in the file that prints the error's tag and each violation's code and message; after it we print three fields of the first violation, and then count review 2's facts:

<<< @/snippets/guide/entity-types-in-code-session.ts#refused

```text
ConstraintViolationError
required - Review requires :review/outcome
{
  constraintKey: 'Review::review/outcome:required',
  subject: 'acct/deep-1/review:00000002',
  path: '$[":review/outcome"]'
}
0
```

The save was refused with `ConstraintViolationError`, and review 2 has no facts, so nothing was written. Each violation names the rule by the key we saw under [Entity types](#entity-types), the subject it is about, and a path to the attribute, so your program can point a form at the field that is missing.

If you come from tables, the next mistake is the one you will make first. To change review 1's outcome to `approved`, you send an assert of the new value:

<<< @/snippets/guide/entity-types-in-code-session.ts#second-value

```text
ConstraintViolationError
cardinality - Review.:review/outcome has 2 live values; maximum cardinality is 1
```

An assert adds a fact; it does not overwrite the old one. The save would have left review 1 with two current outcomes, and the `cardinality-1` rule refused it. The fix is to retract the old fact in the same save, as [Corrections and retirements](/corrections-and-retirements) showed:

<<< @/snippets/guide/entity-types-in-code-session.ts#replace

```text
4 [ 'approved' ]
```

One save at position 4 retracted `pending` and asserted `approved`, so review 1 has one outcome, and `pending` stays in its history. Without `enforce`, the first attempt would have been accepted, and review 1 would now hold two outcomes with nothing to say which is right.

### What a checked save checks

It helps to know exactly where the checks stop, because two of the gaps produce no error. The first is the `entityType` on each assert. A record counts as a `Review` only while at least one of its current facts was saved with `entityType: "Review"`. Send the note-only save from above for review 3, through `saveTyped`, with that field left out:

<<< @/snippets/guide/entity-types-in-code-session.ts#untyped

```text
5
```

It committed at position 5, although review 3 has no outcome. Without the entity type, review 3 is a record with a note and no type, and no rule of `Review` looks at it. If you always spread a handle's `assertion` into an operation that also sets `entityType`, as the other saves on this page do, this cannot happen by accident.

The second gap is values. `enforce` checks the shape of a record: which attributes are present and how many values each holds. It compares values for two rules only: `unique` looks for another record holding the same value, and a reference rule checks the type of the record the value points at. It does not check that a value has the attribute's value type or is one of an enum's listed values. Build a fact by hand, without the handle, with an outcome that is not in the list:

<<< @/snippets/guide/entity-types-in-code-session.ts#unlisted

```text
6 { type: 'string', value: 'rejected' }
```

It committed at position 6, and review 4's outcome is now `rejected`, a value `Review` does not allow. This table shows who checks what; the last two rows are the next section:

| What is checked                         | Checked by                                  | Code in a violation |
| --------------------------------------- | ------------------------------------------- | ------------------- |
| A required attribute is present         | The store, with `enforce`                   | `required`          |
| At most one current value               | The store, with `enforce`                   | `cardinality`       |
| No other record holds the same value    | The store, with `enforce`                   | `unique`            |
| A reference points at the right type    | The store, with `enforce`                   | `reference-target`  |
| The value has the attribute's type      | TypeScript, when you use the handle         | None                |
| The value is one of the listed values   | TypeScript, when you use the handle         | None                |
| Both of the last two, for outside input | `TypeSchema`, in your code, before the save | None                |
| Both of the last two, after the save    | `EntityValidation.revalidate`               | `schema`            |

### Checking values from outside your program

The definition you wrote for the compiler can also check a value while the program runs. `Review.schema` is the type's shape as data, keyed by attribute key, and `TypeSchema.compile` from `@triplex-build/triplex/config` turns it into a decoder, an Effect `Schema`. Here are four request bodies as they might arrive from a form, each printed as `accepted` or with the decoder's message on one line:

<<< @/snippets/guide/entity-types-in-code-session.ts#decode

```text
accepted
Expected "approved" | "pending" at [":review/outcome"]
Missing key at [":review/outcome"]
Expected ":review/outcome" | ":review/note" at [":review/outcom"]
```

The first body is accepted. The second is the `rejected` outcome that `enforce` let through a moment ago, refused here with the allowed values. The third has no outcome, which `enforce` would also have refused, but this check refuses it before any save is attempted. The fourth has a misspelt key, the run-time version of the TypeScript error above, and the decoder names the two keys it accepts. So one definition gives you both checks: the compiler for values your code writes, and this decoder for values that arrive while it runs. The decoder returns `unknown`, because it is built from data at run time, so after it accepts a body you still build the facts with the handles as before. The REST routes on [Manage entity types at runtime](/entity-types-at-runtime#serve-the-new-type) run the same kind of check on every request.

For values that got in before you added the check, such as review 4's `rejected`, use `EntityValidation.revalidate`. `EntityValidation` is a service in `@triplex-build/triplex/config`; the session file provides it with `EntityValidation.layer` next to the config store. `revalidate` checks every record of every type in the version a name points at, values included:

<<< @/snippets/guide/entity-types-in-code-session.ts#revalidate

```text
acct/deep-1/review:00000004 schema $[":review/outcome"] Expected "approved" | "pending"
{ checked: 2, factsUpTo: 6, storedAt: 7 }
```

It found review 4's `rejected` outcome and reported it with the code `schema`. It checked two records, reviews 1 and 4: review 2 was refused and never stored, and review 3 has no type. `storedAt` shows that the run stored its results as facts, in a commit of its own at position 7, so the result of a check is itself on record: later you can ask which records were invalid under which version. `factsUpTo` is the position of the last save the run found in the journal before it started checking. The checks then read the latest facts, not the facts at that position, so a save that commits while `revalidate` runs can show up in the results without being counted in `factsUpTo`. If you need the results to describe exactly the facts at `factsUpTo`, run `revalidate` while your application's saves are paused. `revalidate` reads every record of every type in the version and pages through the whole journal to find `factsUpTo`, so in Triplex 0.1 treat it as a tool for tests and small stores; it has not been measured on Datomic.

### Pinning a version without enforcing it

A save can pass `configSnapshot` without `enforce`. It looks like a checked save in the code, and it records a version in the journal, but nothing is checked. Here is review 5, with a note and no outcome, saved that way:

<<< @/snippets/guide/entity-types-in-code-session.ts#pin-only

```text
8 reviews-1
```

It committed at position 8, and its journal entry says it was written under `reviews-1`. The journal records exactly what the save passed; it never says that a check took place. The trouble comes when someone reads it later: review 5 breaks `reviews-1`, which requires an outcome, and a reader who takes the recorded version as proof that the save was checked will be wrong. So do not treat `configSnapshot` on its own as evidence of enforcement. The last page showed the related mistake of recording a label instead of an ID. Both go away when no code in your application calls `transact` with `configSnapshot` directly, and every typed save goes through a function like `saveTyped`.

## Changing a rule

Every review now needs the name of its reviewer. In the codebase, that is a pull request that edits the type:

<<< @/snippets/guide/entity-types-in-code-session.ts#v2

The pull request is where the change is reviewed. What the deploy does with it is the next function. It creates a version on `test` only when the definitions changed, and prints what changed against `live`:

<<< @/snippets/guide/entity-types-in-code-session.ts#create-version

`InMemoryConfigStore.commit` is the calculation that `config.commit` makes before it writes anything. Called on the state that `config.load()` returns, it tells you what the version would be, without saving it. A version's `rootCid` identifies its definitions alone, not its label, so equal `rootCid` values mean equal rules. Run the deploy, then run it again with the same definitions:

<<< @/snippets/guide/entity-types-in-code-session.ts#create-run

```text
ObjectAdded attribute :review/reviewer
ObjectChanged entity-schema Review
reviews-2 reviews-1
unchanged: test already holds these definitions as reviews-2
```

The first run created `reviews-2` on `test`, and printed the two changes against `live`: one attribute added and one type changed. `live` still points at `reviews-1`, so no save has changed yet. The second run found the same definitions already on `test` and created nothing. Without that check, every deploy would create a new version with a new ID even when no rule changed, and your list of versions would fill with copies.

`ObjectChanged entity-schema Review` says that `Review` changed, but not how. `ConfigNode.diff` walks the two versions' definitions and prints the path of each part that differs. We skip the line for the version's root, which always differs:

<<< @/snippets/guide/entity-types-in-code-session.ts#diff

```text
Added config/attribute::review/reviewer
Changed config/entity-schema:Review
Added config/entity-schema:Review/constraint:Review::review/reviewer:required
Added config/entity-schema:Review/constraint:Review::review/reviewer:cardinality-1
```

Now the change reads as a list of rules: `Review` gained a required reviewer, which holds one value. These lines are what to put in front of whoever approves publishing, in place of a migration to read. They are calculated from the stored versions, so they show what will change in the database, not what someone remembered to write down.

Before you publish, ask what the new rules make of the records you already have. `GraphConstraint.evaluate` checks a set of rules against the stored facts and saves nothing:

<<< @/snippets/guide/entity-types-in-code-session.ts#audit

```text
acct/deep-1/review:00000001 required :review/reviewer
acct/deep-1/review:00000004 required :review/reviewer
acct/deep-1/review:00000005 required :review/outcome
acct/deep-1/review:00000005 required :review/reviewer
```

Every typed review lacks a reviewer, and review 5, the one pinned without enforcing, also lacks the outcome that `reviews-1` already required. A SQL migration would have to settle all of these before it could add a `NOT NULL` column. Here the list is a report, and you decide when to work through it.

## Publishing the next version

Publish `reviews-2` and try a new review, review 6, without a reviewer:

<<< @/snippets/guide/entity-types-in-code-session.ts#publish-next

```text
ConstraintViolationError
required - Review requires :review/reviewer
```

The new rule applies from the moment `live` moved, and `saveTyped` did not change. Now the question the audit raises: review 1 has no reviewer either, so can it still be saved? Add a note to it:

<<< @/snippets/guide/entity-types-in-code-session.ts#old-records

```text
11
```

It committed at position 11. A checked save is refused only when it adds a violation or makes an existing one worse, and review 1 was missing its reviewer before this save as well as after it. So publishing a stricter version does not lock the records you already have. You can keep working on them and fill the gaps from the audit list as it suits you.

## Publishing an earlier version again

Say `reviews-2` turns out to be wrong, because reviewers are not assigned until later. The fix is to publish `reviews-1` again. In a deploy script you usually do not have its ID in a variable, so look it up by label in `config.load()`, then save review 6, which was refused a moment ago:

<<< @/snippets/guide/entity-types-in-code-session.ts#rollback

```text
reviews-1
13
```

`live` is back on `reviews-1`, and review 6, with no reviewer, committed at position 13 through the same `saveTyped`. Nothing about `reviews-2` was deleted; it is still stored and can be published again later. A label is any string you choose, and nothing stops two versions sharing one, so `find` returns the first match. When you can, store the configuration version ID your deploy published and go back by ID.

Finally, read the journal of reviews 1 and 6, with the version each save recorded:

<<< @/snippets/guide/entity-types-in-code-session.ts#journal

```text
acct/deep-1/review:00000001 3:reviews-1 4:reviews-1 11:reviews-2
acct/deep-1/review:00000006 13:reviews-1
```

Review 1 was saved three times, twice under `reviews-1` and once under `reviews-2`, and its journal still says so after `live` moved back. Review 6 was saved once, under `reviews-1`. Here is the whole session for those two reviews, with where `live` pointed at each position:

<svg role="img" viewBox="0 0 780 290" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Positions 1 to 13 of the session: live points at reviews-1, then reviews-2, then reviews-1 again; review 1 is saved at 3 and 4 under reviews-1 and at 11 under reviews-2; review 6 is refused under reviews-2 and saved at 13 under reviews-1</title>
<text x="16" y="30" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="120" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="170" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2</text>
<text x="220" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3</text>
<text x="270" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4</text>
<text x="320" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5</text>
<text x="370" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">6</text>
<text x="420" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">7</text>
<text x="470" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">8</text>
<text x="520" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">9</text>
<text x="570" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">10</text>
<text x="620" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">11</text>
<text x="670" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">12</text>
<text x="720" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">13</text>
<text x="16" y="70" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<text x="120" y="70" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">none</text>
<rect x="146" y="52" width="398" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="345" y="70" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="546" y="52" width="98" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="595" y="70" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<rect x="646" y="52" width="98" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="695" y="70" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<text x="16" y="120" style="font-size:13px;fill:var(--vp-c-text-1)">review 1</text>
<line x1="220" y1="115" x2="720" y2="115" style="stroke:var(--vp-c-divider);stroke-width:1"/>
<circle cx="220" cy="115" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<circle cx="270" cy="115" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<circle cx="620" cy="115" r="9" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<text x="16" y="170" style="font-size:13px;fill:var(--vp-c-text-1)">review 6</text>
<line x1="589" y1="159" x2="601" y2="171" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<line x1="601" y1="159" x2="589" y2="171" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<circle cx="720" cy="165" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<text x="16" y="212" style="font-size:13px;fill:var(--vp-c-text-2)">action</text>
<text x="120" y="230" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">create</text>
<text x="170" y="212" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<text x="520" y="230" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">create</text>
<text x="570" y="212" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<text x="670" y="212" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<circle cx="23" cy="267" r="7" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<text x="38" y="272" style="font-size:13px;fill:var(--vp-c-text-1)">saved under reviews-1</text>
<circle cx="223" cy="267" r="7" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<text x="238" y="272" style="font-size:13px;fill:var(--vp-c-text-1)">saved under reviews-2</text>
<line x1="418" y1="261" x2="430" y2="273" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<line x1="430" y1="261" x2="418" y2="273" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<text x="440" y="272" style="font-size:13px;fill:var(--vp-c-text-1)">refused, nothing written</text>
</svg>

Read each review's row against the `live` row above it. Every mark sits under the version that `live` named at that moment, and that is the version the save checked and recorded. Review 6 is the clearest case: refused while `live` named `reviews-2`, saved after `reviews-1` was published again, with no change to the save in between. The positions with no mark are the other reviews' saves, the revalidation run at 7, and the creates and publishes. So a year from now you can answer "which rules applied when this was written?" from the journal, without reconstructing deploy history.

## Several entity types in one version

So far each version held one type. A real application has more than one, and types share attributes. The next examples run in a second session of their own, in `entity-types-in-code-several.ts`, so positions start again from 1. An `Appeal` shares `:review/note` with `Review`:

<<< @/snippets/guide/entity-types-in-code-several.ts#types

The last page showed what happens when you join `Review.nodes` and `Appeal.nodes` into one array: the commit is refused with `DuplicateObjectError`, because `:review/note` appears twice, even though both copies are the same definition. The fix is a small helper that keeps one copy of each definition and refuses two different definitions under one key:

<<< @/snippets/guide/entity-types-in-code-several.ts#definitions

With it, the two types commit:

<<< @/snippets/guide/entity-types-in-code-several.ts#both

```text
reviews-1 1
[
  'attribute :appeal/reason',
  'attribute :review/note',
  'attribute :review/outcome',
  'entity-schema Appeal',
  'entity-schema Review'
]
```

The version committed at position 1 of this session and created five revisions: three attributes, with `:review/note` once, and the two types. The helper's own check is for the case where two files disagree. Here a `Comment` type defines `:review/note` as a number:

<<< @/snippets/guide/entity-types-in-code-several.ts#conflict

```text
DefinedTwice
attribute :review/note is defined twice with different contents
```

The helper stops before anything reaches the store, and its message names the definition to agree on.

### A version is the complete set

The next mistake gives no error at all, which is why it is the one to watch for. Say a pull request changes only `Appeal`: it gains a reason code. The deploy builds the version from the type that changed, `AppealV2.nodes`, and we compare the result with `reviews-1`:

<<< @/snippets/guide/entity-types-in-code-several.ts#partial

```text
ObjectAdded attribute :appeal/reason-code
ObjectRemoved attribute :review/outcome
ObjectChanged entity-schema Appeal
ObjectRemoved entity-schema Review
```

The commit succeeded and moved `test`, and the new version has no `Review` in it. A version is not a patch on the one before; it is exactly the definitions you passed. `:review/outcome` went with `Review`, while `:review/note` stayed, because `Appeal` still uses it. Publish this version and every save that takes its rules from `live` stops checking reviews, because there are no review rules left to check. Here are the three versions side by side:

<svg role="img" viewBox="0 0 770 330" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Three versions side by side: appeals-2, built from AppealV2.nodes only, is missing type Review and :review/outcome, while appeals-2b, built from both types, keeps them</title>
<text x="135" y="26" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">reviews-1</text>
<text x="135" y="46" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">definitions(Review, Appeal)</text>
<rect x="30" y="62" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="42" y="81" style="font-size:13px;fill:var(--vp-c-text-1)">:appeal/reason</text>
<rect x="30" y="134" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="42" y="153" style="font-size:13px;fill:var(--vp-c-text-1)">:review/note</text>
<rect x="30" y="170" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="42" y="189" style="font-size:13px;fill:var(--vp-c-text-1)">:review/outcome</text>
<rect x="30" y="206" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="42" y="225" style="font-size:13px;fill:var(--vp-c-text-1)">type Appeal</text>
<rect x="30" y="242" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="42" y="261" style="font-size:13px;fill:var(--vp-c-text-1)">type Review</text>
<text x="385" y="26" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">appeals-2</text>
<text x="385" y="46" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">AppealV2.nodes only</text>
<rect x="280" y="62" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="292" y="81" style="font-size:13px;fill:var(--vp-c-text-1)">:appeal/reason</text>
<rect x="280" y="98" width="210" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="292" y="117" style="font-size:13px;fill:var(--vp-c-text-1)">:appeal/reason-code</text>
<rect x="280" y="134" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="292" y="153" style="font-size:13px;fill:var(--vp-c-text-1)">:review/note</text>
<rect x="280" y="170" width="210" height="28" rx="4" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:4 3"/>
<text x="292" y="189" style="font-size:13px;fill:var(--vp-c-text-2)">:review/outcome, missing</text>
<rect x="280" y="206" width="210" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="292" y="225" style="font-size:13px;fill:var(--vp-c-text-1)">type Appeal</text>
<rect x="280" y="242" width="210" height="28" rx="4" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:4 3"/>
<text x="292" y="261" style="font-size:13px;fill:var(--vp-c-text-2)">type Review, missing</text>
<text x="635" y="26" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">appeals-2b</text>
<text x="635" y="46" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">definitions(Review, AppealV2)</text>
<rect x="530" y="62" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="542" y="81" style="font-size:13px;fill:var(--vp-c-text-1)">:appeal/reason</text>
<rect x="530" y="98" width="210" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="542" y="117" style="font-size:13px;fill:var(--vp-c-text-1)">:appeal/reason-code</text>
<rect x="530" y="134" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="542" y="153" style="font-size:13px;fill:var(--vp-c-text-1)">:review/note</text>
<rect x="530" y="170" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="542" y="189" style="font-size:13px;fill:var(--vp-c-text-1)">:review/outcome</text>
<rect x="530" y="206" width="210" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="542" y="225" style="font-size:13px;fill:var(--vp-c-text-1)">type Appeal</text>
<rect x="530" y="242" width="210" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="542" y="261" style="font-size:13px;fill:var(--vp-c-text-1)">type Review</text>
<rect x="20" y="290" width="14" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="42" y="302" style="font-size:13px;fill:var(--vp-c-text-1)">added or changed since reviews-1</text>
<rect x="330" y="290" width="14" height="14" rx="3" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<text x="352" y="302" style="font-size:13px;fill:var(--vp-c-text-1)">in reviews-1, missing from this version</text>
</svg>

Follow the `type Review` row across. It is present in `reviews-1`, missing from `appeals-2`, and back in `appeals-2b`, the version built from both types:

<<< @/snippets/guide/entity-types-in-code-several.ts#complete

```text
ObjectAdded attribute :appeal/reason-code
ObjectChanged entity-schema Appeal
```

Now the only differences from `reviews-1` are the ones the pull request made. To keep this mistake out of your deploys, keep one list of every type in your application, and build every version from that list with a helper such as `definitions`. A pull request that adds a type then changes that list, where a reviewer can see it, and the `createVersion` step from [Changing a rule](#changing-a-rule) prints an `ObjectRemoved` line if a type ever goes missing.

### Types that point at each other

A type with an `Attribute.ref` attribute names the type it points at, and the version must contain that type too. Here a review gains a required reviewer, which must be a `Reviewer` record, and we forget to list `Reviewer`:

<<< @/snippets/guide/entity-types-in-code-several.ts#dangling

```text
Review::review/reviewer:reference-target-Reviewer
DanglingRefError
attribute ":review/reviewer" references entity-schema "Reviewer", which is not in this snapshot
assigned-1 4
```

The ref adds the `reference-target-Reviewer` rule, and the first commit was refused with `DanglingRefError`, because a version whose rules point at a missing type could never be checked. Listing `Reviewer` fixes it, and `assigned-1` committed at position 4 in this session.

## When to manage entity types in code

Everything on this page is an SDK call your own code makes. The other way to do the same work is through the Console, on [Manage entity types at runtime](/entity-types-at-runtime). Both write the same records into the same database, so the choice is about who changes the rules and how a change is checked. The rows that usually decide it are the first two:

|                                    | In code (this page)                                         | At runtime, in the Console                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Who changes the rules              | Engineers, in a pull request                                | Operators, or customers defining their own record types                                                                               |
| When a change takes effect         | After a deploy creates and publishes the version            | When someone publishes the version, either with **Also publish this version** when creating it or with **Publish version** afterwards |
| What checks a value                | The TypeScript compiler, and `TypeSchema` for outside input | The Console's `create_entity`, before it saves                                                                                        |
| What a new version contains        | The full list of types your code builds it from             | The version `test` points at, with one type replaced                                                                                  |
| Changing an attribute's value type | Allowed; the old facts keep their old type                  | Refused with `AttributeTypeFixed`                                                                                                     |
| Key rules                          | The key shape only                                          | The key shape, no `_`, and reserved prefixes                                                                                          |

Choose code when your rules belong to your application: they change with features, a reviewer should see each change next to the code that uses it, and you want the compiler to catch a misspelt attribute or a value outside the list. Choose the Console when the operators or customers who define a type are not the engineers who deploy your application.

If you use both on one database, one row of that table matters more than the others. The Console builds each new version from the version `test` points at, or from the latest version it can find when `test` points at nothing, and replaces the type it is defining together with that type's attribute definitions. It keeps your code's types only if they are in that base version, and it finds versions only by following `test` and `live` back through their parents, so a version your deploy created without pointing either name at it, or at a later version built on it, is one the Console never sees. Your deploy builds each version from its own list, so it drops any type that was defined in the Console, exactly as `appeals-2` dropped `Review` above. On a shared database, keep one base version that `test` points at, build every change from it in both places, and have your deploy replace only the types your code owns, leaving the Console's types as they are.

Two costs to know before you run `saveTyped` against Datomic in Triplex 0.1. Every save with `enforce` reads every current record of each type its rules name, which is why the badge example read every badge. And `saveTyped` calls `resolveRef` on every save, which loads the whole configuration by reading its records by entity type; on Datomic in 0.1 that is a scan of every record. The Console avoids the scan: it follows `test` and `live` back through their parents to find the IDs of the configuration records, then runs the same load with its reads limited to those IDs. Neither cost has been measured as part of the results in [Measured results and known limits](/current-state).

That is the first way to manage entity types. The second defines a new type while the system is running, through the Console's page and tools, and has records of that type saved seconds later with no deploy and no schema migration. It is on [Manage entity types at runtime](/entity-types-at-runtime).
