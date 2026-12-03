---
description: How to declare an entity type, commit it as a release, point a reference at it, have saves checked against it, change the rules later without a migration, and read the releases the playground published.
---

# Entity types and releases

By the end of this page you will be able to declare what a record of one kind must contain, have the store refuse a save that breaks those rules, and change the rules later by moving a name from one release to another. A checked save can also record which release it was checked against, so a year from now you can still say which rules a record was written under.

If you come from SQL, the rules live in the table itself. `ALTER TABLE` changes them for every row at once, and the previous version exists only in your migration files. In Triplex a set of rules is a **release**: a set of definitions stored as facts in the same database, never changed after it is committed, and put into use by pointing a name at it. Two releases can sit side by side, and going back to the older one is one call.

Up to now a subject could hold any fact with any attribute. The playground already has a release with a type that describes its subjects, and we look at it near the end of the page. First we build one of our own with the SDK, in memory, so we can save, break and change things freely.

## Entity types

An **entity type** is a named kind of record. It lists the attributes a record of that kind can have, the value type of each, and what the type demands of each attribute: whether it is required, and whether it can hold one value or many.

We define a `Review` with an outcome and a note. `Attribute` and `EntityType` come from `@triplex-build/triplex/config`:

<<< @/snippets/guide/entity-types.ts#define

```text
Review [ 'outcome', 'note' ]
```

The two attributes are defined first, on their own, with a key and a value type. An attribute is defined once for the whole database and can be used by several entity types, so `:review/note` means the same thing wherever it appears. `Attribute.use` then says what this particular type demands of it. Here `outcome` is required and `note` is optional.

The type turns those demands into rules. These rules are what the store checks later, so read them once:

<<< @/snippets/guide/entity-types.ts#rules

```text
Review::review/outcome:required
Review::review/outcome:cardinality-1
Review::review/note:cardinality-1
```

There are three, although we only asked for one. `required` came from `required: true`. The two `cardinality-1` rules came from the default, `cardinality: "one"`, which means a review may hold at most one current outcome and one current note. Each rule has a key made of the type, the attribute and the kind of rule, and you will see these keys again in refusals.

Some attributes need several values at once, such as the tags on a review. Give an attribute `cardinality: "many"` and its cardinality rule goes away. This variation of `Review` swaps the note for tags:

<<< @/snippets/guide/publish-many.ts#many

```text
Review::review/outcome:required
Review::review/outcome:cardinality-1
```

The tag has no rule at all: it is optional, and it may hold any number of values. A save that gives one review two tags is accepted with the rules checked, and all three facts are current afterwards:

<<< @/snippets/guide/publish-many.ts#many-save

```text
1 [ 'pending', 'payroll', 'urgent' ]
```

The type also builds facts for you. Ask it for an outcome:

<<< @/snippets/guide/entity-types.ts#assertion

```text
{
  attribute: ':review/outcome',
  value: { type: 'string', value: 'pending' }
}
```

The `console.log` line prints the attribute key and a typed value, ready to spread into an `assert` operation. The last line is the interesting one: `"rejected"` is not in the list we gave `enumOf`, so TypeScript refuses it at compile time. The `@ts-expect-error` comment is how we keep that line in a file that is type-checked; the build would fail if TypeScript ever stopped objecting. Keep this in mind for later, because it is TypeScript doing that check, not the store.

Each attribute constructor fixes both the TypeScript type you pass and the [value type](/value-types) that gets stored. Look at the right-hand column when you care how a field is kept:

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

Names have a fixed shape. An attribute key is a lowercase keyword with a namespace, and an entity type name is PascalCase. Get either wrong and the constructor throws straight away:

<<< @/snippets/guide/entity-types.ts#names

```text
TypeError: Attribute identity must be a lowercase namespaced keyword such as :employer/name; received review_outcome
TypeError: Entity type identity must be PascalCase; received review
```

Both throw when the module loads, before anything talks to a store, so a misspelt name fails your tests instead of your first save. The fix is in the message: `:review/outcome` and `Review`.

## Releases

A type in your source file does nothing for anyone else yet. To make it a set of rules that other code and other services can use, you commit it as a release. `commit` takes a label, the definitions, and the name of a reference to point at the new release (references are the next section):

<<< @/snippets/guide/entity-types.ts#release

```text
reviews-1 sha256-23a499... 1
```

The release has our label, an ID, and a position. The ID is a hash of the release's content, its label and the release before it, the way a Git commit ID is, so it can never come to mean a different set of rules. The position tells you a commit happened, and this is the part that surprises most readers: a release is stored as facts in the same database as everything else. Look at what this one wrote:

<<< @/snippets/guide/entity-types.ts#release-facts

```text
50 { object: 27, type: 6, revision: 14, snapshot: 1, ref: 2 }
[
  'attribute :review/note',
  'attribute :review/outcome',
  'entity-schema Review'
]
```

Fifty facts, all on records whose IDs start with `_triplex/config/`. The **objects** are the definitions themselves, stored under their content hashes, and the **type** records hold the shapes those definitions were checked against. A **revision** is one version of one named definition, and the list under the counts shows the three this commit created: one per attribute and one for the type. The **snapshot** is the release, and the **ref** is the reference it moved.

Because a release is an ordinary commit, it has a receipt and it appears in the [journal](/history) and the [change feed](/change-feed). We find the playground's releases in the feed near the end of the page. It also means that whatever copies your records, a backup or a service following the feed, copies the rules with them.

You might wonder what happens if you commit the same definitions twice. The next example runs in a second in-memory session, with its own positions starting again from 1: it commits `Review` as `reviews-1`, then commits exactly the same definitions again under the label `reviews-1b`. The first line prints how many facts the second commit wrote and how many revisions it created; the second compares the two releases' content and their IDs:

<<< @/snippets/guide/publish-releases.ts#same-content

```text
1 0
true false
```

The second commit wrote one fact, the release record itself, and created no revisions. The content (`rootCid`) of the two releases is identical, so the store keeps the definitions once and both releases point at them. The IDs differ, because the label and the release before it are part of the ID. So a release costs storage only for what changed in it, and two releases with equal `rootCid` values are guaranteed to hold the same rules, whatever they are called.

Every release records the one committed before it, so the releases of a database form one line in commit order. Listing them shows that line:

<<< @/snippets/guide/publish-releases.ts#chain

```text
reviews-1 parent: null
reviews-1b parent: reviews-1
```

The parent is the release committed immediately before, not the one any name pointed at. That is what makes a release ID stable: nothing that happens later can change what `reviews-1b` was built on.

## References

A **reference** is a name that points to one release. It is the only part of the configuration that ever changes: releases stay as they are, and references move between them. The examples use two names, `test` and `live`. We committed to `test`, so look up both:

<<< @/snippets/guide/entity-types.ts#refs

```text
reviews-1
undefined
```

`test` points at our release and `live` points at nothing. This is easy to miss the first time: you commit a release and nothing treats it as current yet. Committing and going live are separate steps on purpose, so you can try a release on `test` before anything depends on it. Point `live` at it with `setRef`:

<<< @/snippets/guide/entity-types.ts#live

```text
reviews-1
```

Moving a reference is a commit too, at position 2. It retracts the reference's old target and asserts the new one, and it fails with `TransactionConflictError` if another writer moved the same reference in between. So when two deploys move `live` at the same moment, one of them is refused instead of quietly replacing the other's choice.

`test` and `live` are only the names these examples chose. Any string works as a reference name, and the store creates the reference the first time you point it somewhere. In the second session, the one with `reviews-1b`, we point a name of our own, `staging`, at `reviews-1b`:

<<< @/snippets/guide/publish-releases.ts#own-ref

```text
reviews-1b
```

You can keep as many names as you have uses for: one per environment, one per customer on a slower upgrade path, or one per account, which is what the playground does near the end of this page.

A reference can only point at a release that exists. Mistype the release ID and the move is refused before anything is written:

<<< @/snippets/guide/publish-releases.ts#unknown-ref

```text
UnknownSnapshotError
Cannot point ref "live" at unknown snapshot sha256-23a4
```

The SDK calls a release a snapshot in its type and error names, so `UnknownSnapshotError` means "no release with this ID". Copy release IDs from a commit result or from `config.load()` rather than typing them.

Because only names move, going back to older rules never needs a down migration: the older release is still stored, and pointing `live` at it again is the same one call. We do exactly that later on this page.

## Checked saves

Now save a review. Review IDs follow the account pattern from the last page, and a helper in the file, `review(n)`, builds them: `review(1)` is `acct/deep-1/review:00000001`. A checked save passes two extra things: `configSnapshot`, the ID of the release it was written under, and `enforce`, the rules to check:

<<< @/snippets/guide/entity-types.ts#save

```text
3 1
```

Committed at position 3, with one fact. The release ID went into the save's journal entry, so read it back:

<<< @/snippets/guide/entity-types.ts#journal

```text
3 reviews-1
```

The save at position 3 remembers that it was written under `reviews-1`. This is what makes changing the rules safe later on: you never have to guess which version of the rules a record was checked against.

### A save that breaks a rule

Try a review that leaves out the required outcome. The examples print refusals with `violations`, a small helper in the same file that prints the error's tag and then the code and message of each violation:

<<< @/snippets/guide/entity-types.ts#refused

```text
ConstraintViolationError
required - Review requires :review/outcome
```

Refused with `ConstraintViolationError`. The violation names the kind of rule and the attribute, and the error also carries the subject, the rule's key and a path, so your program can point at the field that is missing. Nothing was written, and the next save gets position 4.

There is one thing to watch for. The check ran because the save passed `enforce`. Send the same incomplete review without it:

<<< @/snippets/guide/entity-types.ts#unenforced

```text
4 1
```

It committed. The store checks a type only when the save asks it to. That is what lets untyped data live in the same database as typed records; the playground's own saves, for example, do not pass `enforce`. It also means a caller that forgets `enforce` writes whatever it likes, so in your own host put `enforce` inside the one function that saves typed records, and have every caller go through it. We write that function further down.

### Changing a value

This mistake is easy to make if you come from tables. In a table, setting a review's outcome to `approved` overwrites `pending`. Here an `assert` adds a fact, and the old one stays current until something retracts it. So asserting a second outcome breaks the `cardinality-1` rule:

<<< @/snippets/guide/entity-types.ts#second-value

```text
ConstraintViolationError
cardinality - Review.:review/outcome has 2 live values; maximum cardinality is 1
```

The message counts the live values the save would leave: two, where the type allows one. Without `enforce`, this save would have committed and the review would have two outcomes. The fix is to retract the old fact in the same save, as the [corrections page](/corrections-and-retirements) showed for status values:

<<< @/snippets/guide/entity-types.ts#replace

```text
5 [ 'approved' ]
```

One save retracted `pending` and asserted `approved`, so the review holds one outcome, and `pending` stays in the review's history.

### Which records are checked

Every assert in these examples carries `entityType: Review.entityType`. That field is how the store knows a record is a review: a record counts as a `Review` while at least one of its current facts was saved with that entity type. Leave the field out and the rules for `Review` do not apply to the record at all.

Here is the mistake, in the second session again, so the positions are that session's. The same note-only save, for review 9, is sent twice with `enforce`: first with the entity type, then without it:

<<< @/snippets/guide/publish-releases.ts#untyped

```text
ConstraintViolationError
4
```

With the entity type the save was refused, because a review needs an outcome. Without it the save committed at position 4, and review 9 is now a record with a note and no type, which no rule of `Review` looks at. If you build facts with the type's helpers, spread them into operations that also set `entityType`, as every example on this page does, and the check cannot be skipped this way.

The same rule decides what happens when you retract. Save a review with an outcome and a note, then retract only the outcome:

<<< @/snippets/guide/publish-releases.ts#retract-required

```text
required - Review requires :review/outcome
```

Refused. The note is still there and still typed, so the record is still a review, and a review without an outcome breaks `required`. Now retract both facts in one save:

<<< @/snippets/guide/publish-releases.ts#retract-all

```text
6 2
```

Committed at position 6, with two facts retracted. With no current facts left, the record is no longer a review, so there is nothing for `required` to check. Retracting a whole record works under `enforce`; leaving it half-filled does not.

### What the store checks

You might expect `enforce` to refuse an outcome that is not in the list we gave `enumOf`. It does not. Build the fact by hand, without the type's helper, and save it with `enforce`:

<<< @/snippets/guide/entity-types.ts#values

```text
6 { type: 'string', value: 'rejected' }
```

It committed, and the review's outcome is now `rejected`. The store's rules are about the shape of a record: which attributes are present, how many values each holds, and what records they point at. They do not look at the values themselves. This table shows who checks what:

| Rule                                    | Checked by                                 | Code in a refusal  |
| --------------------------------------- | ------------------------------------------ | ------------------ |
| A required attribute is present         | The store, with `enforce`                  | `required`         |
| At most one current value               | The store, with `enforce`                  | `cardinality`      |
| No other record holds the same value    | The store, with `enforce`                  | `unique`           |
| A reference points at the right type    | The store, with `enforce`                  | `reference-target` |
| The value has the attribute's type      | TypeScript, when you use the type's helper | None               |
| The value is one of the listed values   | TypeScript, when you use the type's helper | None               |

So build typed facts with the type's helpers, such as `Review.outcome.assertion`, and the last two rows are covered at compile time. Facts built by hand, or values that arrive as JSON from outside your program, need checking in your own code before you save them. The Console checks them for you, as we see at the end of the page.

The third row is the `unique` option of `Attribute.use`. In the in-memory store it refuses a second record with the same value:

<<< @/snippets/guide/publish-unique.ts#unique

```text
1
unique - Badge.:badge/code must be unique; the value is also used by acct/deep-1/badge:00000002
unique - Badge.:badge/code must be unique; the value is also used by acct/deep-1/badge:00000001
```

The first badge committed at position 1. The second was refused, and there is one violation for each record that would hold the code. Do not rely on `unique` on the Datomic store in 0.1: the Console, which runs on Datomic, reports it as not enforced there, because the store has no index from a type, attribute and value to the records that hold it.

One more limit to know before you turn `enforce` on everywhere. To check a save, the store reads every current record of each type the rules name, not only the records the save touches, because a `unique` or `reference-target` rule can depend on any of them. On Datomic in 0.1, listing the records of a type has no index, so a checked save gets slower as the type gains records. This is why the Console, which we meet at the end of the page, checks its saves another way.

## References between entity types

An attribute made with `Attribute.ref` holds the ID of another record, and the type says which entity type that record must be. This example runs in a fresh in-memory session of its own, where a review points at a `Reviewer`:

<<< @/snippets/guide/publish-references.ts#types

```text
Review::review/outcome:required
Review::review/outcome:cardinality-1
Review::review/reviewer:required
Review::review/reviewer:cardinality-1
Review::review/reviewer:reference-target-Reviewer
```

The last rule is new: `reference-target-Reviewer` says a review's reviewer must be a current record of type `Reviewer`.

A release has to contain everything its definitions point at. Commit the `Review` type and forget the `Reviewer`:

<<< @/snippets/guide/publish-references.ts#dangling

```text
DanglingRefError
attribute ":review/reviewer" references entity-schema "Reviewer", which is not in this snapshot
```

The commit is refused before anything is written, because a release whose rules point at a type it does not contain could not be checked. Releases are complete sets, never partial updates. Include both types and it commits:

<<< @/snippets/guide/publish-references.ts#both

```text
reviews-3 1
```

The saves in this file pass `enforce` with the rules of both types. Save a review whose reviewer does not exist:

<<< @/snippets/guide/publish-references.ts#dangling-save

```text
reference-target - Review.:review/reviewer references acct/deep-1/reviewer:00000001, which is not a live Reviewer
```

Refused, and the message names the ID that has no current `Reviewer` behind it. You do not have to save the reviewer first and the review second. The check looks at what the whole save would leave behind, so a save that creates both is accepted:

<<< @/snippets/guide/publish-references.ts#together

```text
2 3
```

One commit at position 2 with three facts: the reviewer's name and the review's outcome and reviewer.

## Changing the rules

Say every review now needs the name of its reviewer. In a table this is where you write a migration, decide what to put in the old rows, and run it against everything at once. Here we define the new shape and commit it as a second release, back in our first session:

<<< @/snippets/guide/entity-types.ts#second

```text
[ 'attribute :review/reviewer', 'entity-schema Review' ]
reviews-2 reviews-1
```

The commit created two revisions: one for the new attribute and one for the changed `Review` type. `:review/outcome` and `:review/note` did not change, so `reviews-2` reuses their existing revisions instead of storing them again. `test` moved to `reviews-2`, and `live` still points at `reviews-1`, so nothing that reads `live` has changed yet. This is the state of the configuration after that commit:

<svg role="img" viewBox="0 0 760 270" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>After the second commit: test points at reviews-2 and live at reviews-1, and the two releases share the revisions of the outcome and note attributes</title>
<text x="20" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">references</text>
<text x="200" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">releases</text>
<text x="430" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">revisions</text>
<line x1="110" y1="94" x2="194" y2="94" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M192 89 L200 94 L192 99 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="110" y1="194" x2="194" y2="194" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M192 189 L200 194 L192 199 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="330" y1="94" x2="430" y2="54" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="94" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="134" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="174" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="134" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="174" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="214" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="265" y1="109" x2="265" y2="179" style="stroke:var(--vp-c-text-2);stroke-dasharray:4 3"/>
<text x="273" y="148" style="font-size:13px;fill:var(--vp-c-text-2)">parent</text>
<rect x="20" y="79" width="90" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="65" y="99" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">test</text>
<rect x="20" y="179" width="90" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="65" y="199" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<rect x="200" y="79" width="130" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="265" y="99" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<rect x="200" y="179" width="130" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2)"/>
<text x="265" y="199" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="430" y="40" width="310" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="442" y="59" style="font-size:13px;fill:var(--vp-c-text-1)">type Review, second revision</text>
<rect x="430" y="80" width="310" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="442" y="99" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/reviewer</text>
<rect x="430" y="120" width="310" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="139" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/outcome</text>
<rect x="430" y="160" width="310" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="179" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/note</text>
<rect x="430" y="200" width="310" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="219" style="font-size:13px;fill:var(--vp-c-text-1)">type Review, first revision</text>
<rect x="20" y="242" width="14" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="42" y="254" style="font-size:13px;fill:var(--vp-c-text-1)">created by reviews-2</text>
<rect x="230" y="242" width="14" height="14" rx="3" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="252" y="254" style="font-size:13px;fill:var(--vp-c-text-1)">created by reviews-1</text>
</svg>

Follow the lines out of each release. `reviews-2` uses four revisions and created only the top two; the outcome and note revisions in the middle are the same ones `reviews-1` uses. The references are the only parts that point at a release. Moving one changes which release the code following that name uses, and changes nothing in the releases or revisions.

Before you move `live`, you can ask what changed between the release it names and the one you are about to put live:

<<< @/snippets/guide/entity-types.ts#diff

```text
ObjectAdded attribute :review/reviewer
ObjectChanged entity-schema Review
```

One attribute was added and one type changed. That is the list to review before a release goes live, the way you would read a migration before running it, and it comes from the stored releases themselves rather than from files someone has to keep in step. The Console's `list_releases` tool gives the same list when you pass it two release IDs in `compare`.

### A host that follows live

Now for the function we promised earlier. Instead of compiling one set of rules into the code, it reads the release that `live` points at, collects that release's rules, and saves with them:

<<< @/snippets/guide/entity-types.ts#host

Every save through `saveTyped` is checked against whatever `live` names at that moment, and records which release that was. When `live` points at nothing, as it did right after our first commit, the function fails with `NoLiveRelease`, a one-line tagged error defined at the top of the file, instead of saving unchecked. Save a review without a reviewer, then move `live` to `reviews-2` and try another, then move it back and try again:

<<< @/snippets/guide/entity-types.ts#host-run

```text
8
ConstraintViolationError
required - Review requires :review/reviewer
11
```

The same function, with no change to its code, accepted the first review under `reviews-1`, refused the second under `reviews-2` because it has no reviewer, and accepted it once `live` was back on `reviews-1`. Going live and rolling back are both a single `setRef`, and neither one touches a review.

### Records saved under the old rules

You might wonder what happens to review 1, which was saved before reviewers existed. Under `reviews-2` it breaks the new rule. Move `live` forward and add a note to it:

<<< @/snippets/guide/entity-types.ts#old-records

```text
13
```

It committed. A checked save is refused only when it adds a violation or makes one worse, and review 1 was missing its reviewer before this save as well as after it. So adding a required attribute does not block saves to the records you already have. You can keep working on them and fill the gaps when it suits you.

To find those gaps, evaluate the new release's rules against what is stored, without saving anything:

<<< @/snippets/guide/entity-types.ts#audit

```text
acct/deep-1/review:00000001 required :review/reviewer
acct/deep-1/review:00000002 required :review/outcome
acct/deep-1/review:00000002 required :review/reviewer
acct/deep-1/review:00000003 required :review/reviewer
acct/deep-1/review:00000004 required :review/reviewer
acct/deep-1/review:00000005 required :review/reviewer
```

Every review lacks a reviewer, and review 2, the one we saved without `enforce`, also lacks an outcome. This is the list a migration would have had to deal with all at once. Here you can work through it record by record, while both releases stay available.

### Which rules each save used

Finally, move `live` back to `reviews-1` and read the journal of three reviews, with the release each save recorded:

<<< @/snippets/guide/entity-types.ts#rollback

```text
reviews-1
acct/deep-1/review:00000001 3:reviews-1 5:reviews-1 13:reviews-2
acct/deep-1/review:00000004 8:reviews-1
acct/deep-1/review:00000005 11:reviews-1
```

Review 1 was saved three times, twice under `reviews-1` and once under `reviews-2`, and its journal says so even though `live` has since moved back. This diagram puts the whole session on one line, with where each reference pointed after every commit and the release each save recorded:

<svg role="img" viewBox="0 0 780 270" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Positions 1 to 14 of the review session: where test and live pointed, and the release each save recorded</title>
<text x="20" y="34" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="130" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="176" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2</text>
<text x="222" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3</text>
<text x="268" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4</text>
<text x="314" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5</text>
<text x="360" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">6</text>
<text x="406" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">7</text>
<text x="452" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">8</text>
<text x="498" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">9</text>
<text x="544" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">10</text>
<text x="590" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">11</text>
<text x="636" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">12</text>
<text x="682" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">13</text>
<text x="728" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">14</text>
<text x="20" y="78" style="font-size:13px;fill:var(--vp-c-text-1)">test</text>
<rect x="107" y="60" width="276" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="245" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="383" y="60" width="368" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="567" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<text x="20" y="122" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<text x="130" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">none</text>
<rect x="153" y="104" width="322" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="314" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="475" y="104" width="46" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<rect x="521" y="104" width="92" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="567" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="613" y="104" width="92" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="659" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<rect x="705" y="104" width="46" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="20" y="166" style="font-size:13px;fill:var(--vp-c-text-1)">saves</text>
<text x="20" y="194" style="font-size:13px;fill:var(--vp-c-text-2)">review</text>
<circle cx="222" cy="161" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<circle cx="268" cy="161" r="9" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<circle cx="314" cy="161" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<circle cx="360" cy="161" r="9" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<circle cx="452" cy="161" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<text x="521" y="166" text-anchor="middle" style="font-size:15px;fill:var(--vp-c-text-2)">×</text>
<circle cx="590" cy="161" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<circle cx="682" cy="161" r="9" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<text x="222" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="268" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2</text>
<text x="314" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="360" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3</text>
<text x="452" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4</text>
<text x="521" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">refused</text>
<text x="590" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5</text>
<text x="682" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<rect x="20" y="226" width="14" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.35;stroke:var(--vp-c-brand-1)"/>
<text x="42" y="238" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="140" y="226" width="14" height="14" rx="3" style="fill:var(--vp-c-text-2);fill-opacity:0.25;stroke:var(--vp-c-text-2)"/>
<text x="162" y="238" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<circle cx="267" cy="233" r="7" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<text x="282" y="238" style="font-size:13px;fill:var(--vp-c-text-1)">a save that recorded no release</text>
</svg>

Read the bottom row against the two above it. A save's colour is the release it recorded, which is the release `live` named at the time for every save that went through `saveTyped`. The dashed circles at 4 and 6 are the two saves that recorded no release: the unchecked review 2, and the hand-built `rejected` outcome, which passed `enforce` but no `configSnapshot`. The positions without a save are the two commits and the five reference moves.

## Releases in the playground

The playground uses the same machinery, and one of its releases contains a type that describes its subjects. The `accounts` action returns, under `firstRelease`, the reply from the last release the playground published while it loaded its data, and that reply includes the release's compiled types:

```console
$ api accounts '{}' | jq -c '.firstRelease.schema | {label, types: [.entities[].entityType]}'
{"label":"Circuit 2","types":["Person"]}
$ api accounts '{}' | jq -c '.firstRelease.schema.entities[0].attributes[] | {key, required, cardinality}'
{"key":":person/name","required":true,"cardinality":"one"}
{"key":":person/note","required":false,"cardinality":"one"}
{"key":":person/role","required":false,"cardinality":"one"}
{"key":":person/status","required":true,"cardinality":"one"}
```

These are the attributes you have been reading since the first page: a subject must have a name and a status, may have a note and a role, and holds at most one current value of each. The playground's saves do not pass `enforce`, so this type describes the subjects without checking saves to them.

### Publish

The playground's **Publish** action commits a release for one account. The release holds that type and a small policy, which is a definition with a label and a `reviewStatus`. Publish then reads every subject of the account and stores one answer each: `Review required` when the subject's status equals `reviewStatus`, and `Clear` otherwise. It replies as soon as the release is committed, with the answer for the one subject named in the request, and a background job stores the answers for the whole account afterwards, sixteen subjects to a commit. `deep-1` has sixteen subjects, so its answers take one commit.

The playground published twice for `deep-1` while it loaded its data. Both releases are in the [change feed](/change-feed), each followed by the commit that stored its answers:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":2}" | jq -c '.transactions[] | {position, actor, totalChanges}'; done
{"position":61,"actor":"triplex/config-store","totalChanges":87}
{"position":62,"actor":"playground-publish","totalChanges":16}
{"position":77,"actor":"triplex/config-store","totalChanges":14}
{"position":78,"actor":"playground-publish","totalChanges":16}
```

The commits at 61 and 77 have the actor `triplex/config-store`, the same component that committed our `reviews-1`. The commits at 62 and 78 each store 16 answers, one for every subject of `deep-1`. The two releases carry different policies:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, policy: first(.changes[] | select(.attribute == ":triplex/config-data" and .value.kind == "playground-policy") | .value.attrs)}'; done
{"position":61,"policy":{"label":"Circuit 1","reviewStatus":"Review"}}
{"position":77,"policy":{"label":"Circuit 2","reviewStatus":"Active"}}
```

`Circuit 1` flags subjects in `Review`, and `Circuit 2` flags subjects that are `Active`.

Look at the sizes, though: 87 facts for the first release and 14 for the second. The second release contains the same type as the first, and only the policy changed. The revisions each commit created show where the difference went:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, revisions: [.changes[] | select((.entity | contains("/revision/")) and .attribute == ":triplex/config-key") | .value]}'; done
{"position":61,"revisions":[":person/name",":person/note",":person/role",":person/status","Person","deep-1"]}
{"position":77,"revisions":["deep-1"]}
```

The first release created six revisions: four attributes, the type, and the policy for `deep-1`. The second created one, for the policy. This is the same reuse we saw with `reviews-2`, on real data: a release writes new definitions and revisions only for what changed, and refers to everything else by ID, so its size follows what changed rather than everything it contains.

Publish moves a reference too. It is not `test` or `live` but one per account, `playground-deep-1`, moved in the same commit that records the release:

```console
$ tool change_feed '{"after":76,"limit":1}' | jq -c '.transactions[0].changes[] | select(.entity | contains("/ref/")) | {op, attribute, value: (.value | sub("sha256-(?<h>.{8}).*"; "sha256-\(.h)..."))}'
{"op":"retract","attribute":":triplex/ref-target","value":"_triplex/config/snapshot/sha256-2061762c..."}
{"op":"assert","attribute":":triplex/config-key","value":"playground-deep-1"}
{"op":"assert","attribute":":triplex/ref-target","value":"_triplex/config/snapshot/sha256-24947946..."}
```

The reference's old target, `Circuit 1`, is retracted and the new one, `Circuit 2`, is asserted. A reference is a record with two facts, and moving it is a retraction and an assertion like any other. Here is the whole sequence for `deep-1`:

<svg role="img" viewBox="0 0 760 250" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The playground's two releases for deep-1 at positions 61 and 77, their answers at 62 and 78, and the reference playground-deep-1</title>
<rect x="15" y="20" width="170" height="140" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="25" y="44" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">position 61</text>
<text x="25" y="70" style="font-size:13px;fill:var(--vp-c-text-1)">Release Circuit 1</text>
<text x="25" y="92" style="font-size:13px;fill:var(--vp-c-text-1)">reviewStatus Review</text>
<text x="25" y="118" style="font-size:13px;fill:var(--vp-c-text-2)">87 facts</text>
<text x="25" y="140" style="font-size:13px;fill:var(--vp-c-text-2)">6 new revisions</text>
<rect x="200" y="20" width="170" height="140" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="210" y="44" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 62</text>
<text x="210" y="70" style="font-size:13px;fill:var(--vp-c-text-1)">Answers stored</text>
<text x="210" y="92" style="font-size:13px;fill:var(--vp-c-text-1)">16 subjects</text>
<text x="210" y="118" style="font-size:13px;fill:var(--vp-c-text-2)">read at position 61</text>
<rect x="385" y="20" width="170" height="140" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="395" y="44" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">position 77</text>
<text x="395" y="70" style="font-size:13px;fill:var(--vp-c-text-1)">Release Circuit 2</text>
<text x="395" y="92" style="font-size:13px;fill:var(--vp-c-text-1)">reviewStatus Active</text>
<text x="395" y="118" style="font-size:13px;fill:var(--vp-c-text-2)">14 facts</text>
<text x="395" y="140" style="font-size:13px;fill:var(--vp-c-text-2)">1 new revision</text>
<rect x="570" y="20" width="170" height="140" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="580" y="44" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">position 78</text>
<text x="580" y="70" style="font-size:13px;fill:var(--vp-c-text-1)">Answers stored</text>
<text x="580" y="92" style="font-size:13px;fill:var(--vp-c-text-1)">16 subjects</text>
<text x="580" y="118" style="font-size:13px;fill:var(--vp-c-text-2)">read at position 77</text>
<line x1="15" y1="176" x2="740" y2="176" style="stroke:var(--vp-c-divider);stroke-width:2"/>
<path d="M740 171 L750 176 L740 181 Z" style="fill:var(--vp-c-divider)"/>
<text x="15" y="200" style="font-size:13px;fill:var(--vp-c-text-2)">reference playground-deep-1</text>
<rect x="15" y="210" width="370" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="200" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">points to Circuit 1</text>
<rect x="385" y="210" width="355" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="562" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">points to Circuit 2</text>
</svg>

Time runs left to right. Each release is followed by one commit of answers, and those answers were read at the release's own position, not at the moment they were stored. The reference moved once, at 77, in the same commit as the second release.

### Reading a release's answers

Now the rest of the reply that `accounts` keeps under `firstRelease`:

```console
$ api accounts '{}' | jq -c '.firstRelease | {label: .schema.label, releaseId, receipt: .receipt.position, position, records, progress: .progress.state}'
{"label":"Circuit 2","releaseId":"sha256-24947946a45f4d477f16885ffada3d8bdcfacb23cd69930019b94ef9e53167c2-77","receipt":77,"position":78,"records":[{"personId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"progress":"complete"}
```

A playground release ID is the release's content ID, a hyphen, and the position it was committed at. The receipt is the commit at 77, the answer was stored at 78, and subject 1 was `Review`, which `Circuit 2` does not flag, so its answer is `Clear`.

The `release` action reads one subject's answer from any release of the account. It takes the account, a subject and a release ID; the examples add the release ID to `S` with jq so the subject stays the one we have followed all along. Ask for subject 1 under `Circuit 2`:

```console
$ R2=$(api accounts '{}' | jq -r '.firstRelease.releaseId')
$ api release "$(jq -c --arg r "$R2" '. + {releaseId: $r}' <<<"$S")" \
    | jq -c '{records, position, progress: (.progress | {state, written, total})}'
{"records":[{"personId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"position":78,"progress":{"state":"complete","written":16,"total":16}}
```

All 16 answers are written and the state is `complete`. The older release is still there to ask. Build its ID from the feed, then ask the same question:

```console
$ R1=$(tool change_feed '{"after":60,"limit":1}' | jq -r '.transactions[0] | "\(.configSnapshot)-\(.position)"')
$ echo "$R1"
sha256-2061762c45e0d06e0e0e7d9a0660094bf7519e90239ee23b3cfd02b78a1f7be0-61
$ api release "$(jq -c --arg r "$R1" '. + {releaseId: $r}' <<<"$S")" | jq -c '{label: .schema.label, records, position}'
{"label":"Circuit 1","records":[{"personId":"acct/deep-1/pl:00000001","status":"Review","decision":"Review required"}],"position":62}
```

Same subject, same status, different answer: `Circuit 1` flags `Review`, so subject 1 was `Review required` under it. Publishing `Circuit 2` did not overwrite the answers of `Circuit 1`. Both sets stay readable, each tied to the release that produced it.

Each answer is also tied to the release's position, and subject 2 shows why that matters. Here are its answers under both releases, then its status at position 77 and now:

```console
$ for r in "$R1" "$R2"; do api release "$(jq -c --arg r "$r" '. + {releaseId: $r, personId: "acct/deep-1/pl:00000002"}' <<<"$S")" | jq -c '.records[0]'; done
{"personId":"acct/deep-1/pl:00000002","status":"Active","decision":"Clear"}
{"personId":"acct/deep-1/pl:00000002","status":"Active","decision":"Review required"}
$ api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002","position":77,"validAt":1581379200000}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'
{"position":77,"status":["Active"]}
$ api current '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002"}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'
{"position":89,"status":["Review"]}
```

Subject 2 is `Review` today, but both answers say `Active`, because that was its status at the positions the releases read. The `earlier` read confirms it: at position 77, with the playground's current valid time, the status was `Active`. A save after the release does not change an answer the release already gave. Publish relies on a [pinned read](/pinned-reads) here: it fixes its position at the release's receipt and reads every subject there, so all 16 answers describe one state of the account, even though they were stored in a later commit.

`progress.state` says where the background job that stores the answers has got to:

| `progress.state` | What it means                                                     |
| ---------------- | ----------------------------------------------------------------- |
| `writing`        | The job is still running. `written` counts answers stored so far. |
| `complete`       | Every subject of the account has a stored answer.                 |
| `failed`         | The job stopped. `progress.error` names the error.                |

### Refused requests

A release belongs to its account. Ask `wide-2` about a release of `deep-1` and the playground refuses with HTTP 404:

```console
$ api release "{\"accountId\":\"wide-2\",\"personId\":\"acct/wide-2/pl:00000001\",\"releaseId\":\"$R2\"}" | jq -c '.error'
{"code":"ReleaseNotFound","message":"Choose a release from this account"}
```

A release ID that does not exist at all gets the same reply.

The other refusal you are likely to meet comes from `reviewStatus`, which accepts only the two statuses the playground uses, `Active` and `Review`. Here is a publish asking for `Pending`, followed by the head position:

```console
$ api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Pending"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.reviewStatus"}
$ api accounts '{}' | jq -c '{position}'
{"position":89}
```

Refused with HTTP 400, and the head is still 89, so nothing was committed: the API checks the request before it starts a release.

### Publishing a release of your own

A valid publish names a subject, a label and a `reviewStatus`. It changes the playground, so we leave it for you to run:

```sh
api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Review"}'
```

The reply has the same shape as `firstRelease`, with `progress.state` at `writing` and `written` at 0. Poll `release` with the new `releaseId` until it says `complete`. Two refusals to know about before you do:

| Reply                      | Why it happens                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| HTTP 409 `PublishBusy`     | A release is committing for any account, or this account is still writing answers. Wait and retry. |
| HTTP 404 `ReleaseNotFound` | The `releaseId` is unknown or belongs to another account.                                           |

Two limits apply to Publish in 0.1. The playground keeps its list of releases, with their progress, in its own process. The two releases it published while loading are restored when it restarts, but one you publish yourself is not, and `release` then answers `ReleaseNotFound` for it, although the release and its stored answers stay in the database as facts. And Publish under live traffic was not measured, as recorded in [Measured results and known limits](/current-state).

## Entity types in the Console

The Console can define types and move `live` without any code. Ask it what types are live:

```console
$ tool list_entity_types '{}' | jq -c '{refs, types, note}'
{"refs":{"test":null,"live":null},"types":[],"note":"No release on live yet. Define the first entity type."}
$ tool list_releases '{}' | jq -c '{refs, releases, total}'
{"refs":{"test":null,"live":null},"releases":[],"total":0}
```

No types and no releases, although we read two of them a moment ago. The Console finds releases by following `test` and `live`, and the playground's Publish moved its own reference, `playground-deep-1`, which the Console does not follow. So on a fresh playground the Console's list starts empty. Asking it to describe a type then fails:

```console
$ tool describe_entity_type '{"name":"Person"}' | jq -c '.error'
{"code":"NoRelease","message":"No release on live yet"}
```

The tool `define_entity_type` commits a release with a type and moves `test`, and it moves `live` too unless you pass `moveLive: false`. This input defines our `Review`:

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

`valueType` takes the same names as the constructors: `text`, `number`, `integer`, `int64`, `boolean`, `date`, `instant`, `enumOf` or `ref`. Each new release starts from the one `test` points at and replaces only the type you name, so the other types carry over, the same way `reviews-2` reused what had not changed. An attribute that already exists keeps the value type it was first given, and asking for a different one is refused with `AttributeTypeFixed`. The tools that change the database refuse to run unless the Console is connected to a working copy, and the playground's Console is one.

These are the tools you will use once there is a type. The right-hand column says what each one does and the refusal to expect:

| Tool                   | What it does                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `define_entity_type`   | Commits a release with the type. If someone else commits a release in between, it rebuilds once; a second clash gives `ConfigurationMoved`. |
| `describe_entity_type` | Returns a type's attributes, its rules with how each is checked, and its revisions across releases.              |
| `list_releases`        | Lists releases and where `test` and `live` point. With `compare`, lists what changed between two releases.       |
| `move_live`            | Points `live` at an existing release and returns a receipt. `live` already there gives `AlreadyLive`.            |
| `create_entity`        | Creates one record of a type in an account. A type outside the live release gives `UnknownType`.                 |

The Console does not use `enforce`, for the cost reason given under [What the store checks](#what-the-store-checks), and it checks the values that `enforce` leaves alone. `create_entity` checks each value against its attribute's value type and listed values before it saves, as well as required attributes and cardinality, so the `rejected` outcome we saved through the SDK would be refused there. It checks that a reference points at a record with current facts, and, for types defined in the Console, that the record has the right type. For the playground's subjects it can only check that they exist, because the loader saved them without an entity type. It does not check `unique`.

We have now seen Publish ask one question of every subject in an account and keep the answers. Next we ask our own questions across all the subjects of an account, in [Questions across subjects](/questions).
