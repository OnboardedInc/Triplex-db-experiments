---
description: What attributes, entity types and configuration versions are, how a version is created and then published through the names test and live, what a save records about its version, and what stays the same when the rules change.
---

# Entity types and versions

Up to now a subject could hold any fact with any attribute, and nothing said which attributes a review, or any other type of record, should have. This page adds that description. By the end you will be able to define a type of record, save a set of those definitions as a configuration version, measure a new version against the data you already have before anything uses it, put it into use, and go back to the earlier one. None of those steps rewrites a stored fact, and putting a version into use, or going back, is one call made while the program runs.

If you come from SQL, you are used to the rules living in the table. A column has to exist before you can store a value in it, and changing a rule is an `ALTER TABLE`, usually shipped as a migration alongside the code that needs it and sometimes followed by a backfill of the old rows. The earlier rules are kept, if anywhere, in your migration history. Triplex keeps the rules apart from the facts. A set of rules is saved as a **configuration version** in the same database as the facts, it is never edited afterwards, and it is put into use by pointing a name at it. Publishing a version changes one name and nothing else, so going back to the earlier rules is the same call with the earlier version's ID.

This page is about the ideas, so its examples are short. They are one SDK session against an in-memory store, kept in `docs/snippets/guide/entity-types-and-versions-session.ts`, so positions count up from 1 as we go. Run the file with the same `pnpm -s exec tsx` command as every SDK example in this guide, and it prints the output blocks of this page in order. Along the way we also take a few read-only looks at the playground with the `tool` helper from the [Introduction](/getting-started). The two pages after this one show the two ways to manage entity types in practice: in code, and at runtime.

## Attributes

Every fact names an attribute, such as `:subject/status` in the playground. So far an attribute has only been a name. An **attribute definition** adds the value type the attribute holds. In the SDK each definition is one call; [Manage entity types in code](/entity-types-in-code) goes through all nine constructors, and here we need two:

<<< @/snippets/guide/entity-types-and-versions-session.ts#attributes

```text
:review/note { _tag: 'Prim', v: 1, prim: 'text' }
:review/outcome { _tag: 'Enum', v: 1, values: [ 'approved', 'pending' ] }
```

Each definition is a key and a value type, printed here in the SDK's own form: `Prim` with `text` for text, and `Enum` with the list of strings it allows. The key is the attribute's whole identity. There is no `note` column that belongs to one table; there is one `:review/note`, and any entity type can use it.

Look at the order of the outcome values. We wrote `pending, approved`, and the definition holds `approved, pending`. A definition is identified by a hash of its content, and the values are sorted first, so writing them in the other order gives the same definition. We can check by building the outcome again with the values reversed and comparing the two content IDs:

<<< @/snippets/guide/entity-types-and-versions-session.ts#same-content

```text
sha256-eaa211d3... sha256-eaa211d3...
true
```

The two IDs are equal. This matters later on the page: when a new version contains a definition that has not changed, the store finds it by this ID and does not store it a second time.

## Entity types

An **entity type** names one type of record, such as a review, and lists the attributes that record uses with what it demands of each one: whether the attribute is required, and whether it holds one current value or many. Here is a `Review` that must have an outcome and may have a note. Each demand turns into a rule with its own key, and we print the keys:

<<< @/snippets/guide/entity-types-and-versions-session.ts#type

```text
Review::review/outcome:required
Review::review/outcome:cardinality-1
Review::review/note:cardinality-1
```

We asked for one thing, a required outcome, and got three rules. The two `cardinality-1` rules come from the default that an attribute holds at most one current value. A rule key is the type name, the attribute and the rule joined together, and it is what a refused save reports, as you will see on [Manage entity types in code](/entity-types-in-code).

Because attributes belong to no single type, a second type can use the same attribute and demand something different of it. An `Appeal` must have a note:

<<< @/snippets/guide/entity-types-and-versions-session.ts#shared

```text
Appeal::review/note:required
Appeal::review/note:cardinality-1
```

The attribute is the same one, and only the demand differs: `Review` leaves the note optional and `Appeal` requires it. In SQL the two tables would each have their own `note` column, and nothing would connect them.

## Facts saved before any definition

Here is the first place where Triplex behaves differently from a table. An entity type is not a container that facts are put into. A fact carries the name of its type as a plain string, and the store accepts that name whether or not a definition for it exists.

The session starts with no definitions saved at all. `fact(n, attribute, value)` is a small helper in the file that builds one assert for review `n` with `entityType: "Review"` on it. We save review 1 with an outcome and a note, then review 2 with only a note, and count the versions in the store:

<<< @/snippets/guide/entity-types-and-versions-session.ts#before-any-version

```text
1 2 0
```

Two saves, at positions 1 and 2, and zero versions. A SQL database refuses an `INSERT` into a table or column that does not exist. Triplex stored both reviews, including review 2, which has no outcome and so breaks the `Review` we defined above. Nothing checked it, because no save asked for a check.

This is deliberate. The facts never depend on the rules, so you can store data before its shape is settled. As the rest of this page shows, it is also what lets you change the rules without touching a stored fact. The cost is that checking is something each save has to ask for. How a save asks, and what goes wrong when one forgets, is on [Manage entity types in code](/entity-types-in-code).

You might wonder what `entityType: "Review"` on a fact is for, if nothing checks it. It is how the rules find their records: the check of a save, and the report on stored data that we run later on this page, both look up the records of a type by this name on their facts. A record none of whose current facts carries the name is outside that type's rules. Once one fact names the type, though, the rules see the whole record, including any facts on it saved without `entityType`.

## Configuration versions

Definitions in a source file help only the program they are compiled into. To share them with other code, other services and the Console, you save them as a **configuration version**: a complete set of definitions, stored in one commit and never changed afterwards. In the SDK, creating a version is `config.commit`. It takes a label, the definitions, and optionally a name to point at the new version (names are the next section):

<<< @/snippets/guide/entity-types-and-versions-session.ts#create

```text
reviews-1 sha256-23a49927...
3 50
```

The version has our label and an ID, and it was committed at position 3 with 50 facts. The ID is a hash of the version's definitions, its label and the version created before it, so a given ID always means the same set of rules. The SDK's type for a version is `ConfigSnapshot`, which is why the ID is read from `snapshot.id`; in these docs we call it the **configuration version ID**.

A version is stored as facts, so you might wonder where those 50 facts went. Group them by the first three parts of their record IDs:

<<< @/snippets/guide/entity-types-and-versions-session.ts#create-records

```text
{
  '_triplex/config/object': 27,
  '_triplex/config/type': 6,
  '_triplex/config/revision': 14,
  '_triplex/config/snapshot': 1,
  '_triplex/config/ref': 2
}
```

Every record is under `_triplex/config/`. The table says what each prefix holds; the last column is the count from the output above:

| Record prefix              | What its records hold                                                                                               | Facts at position 3 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `_triplex/config/object`   | The definitions themselves, each under its content ID                                                               | 27                  |
| `_triplex/config/type`     | The shapes the SDK checked those definitions against                                                                | 6                   |
| `_triplex/config/revision` | **Definition revisions**: one state of one named definition, such as the `Review` type as it stands in this version | 14                  |
| `_triplex/config/snapshot` | The version itself: its label, the version created before it, and the revisions it uses                             | 1                   |
| `_triplex/config/ref`      | The name `test`, which the same commit pointed at the new version                                                   | 2                   |

None of the records is under `acct/`, and that tells you something you need to know before you design with types: **an entity type belongs to the whole database, not to one account.** Every account sees the same versions, and a type defined once can be used for records in any account.

You might wonder whether creating the same definitions again gives back the same ID. It does not, and we can check without adding a version. `InMemoryConfigStore.commit` works out what `config.commit` would create from the state that `config.load()` returns, and writes nothing:

<<< @/snippets/guide/entity-types-and-versions-session.ts#create-again

```text
same ID: false
same definitions: true
new revisions: 0
versions stored: 1
```

The definitions are the same and no new revision would be needed, but the ID differs, because the version created before it is part of the hash. So two versions can hold identical rules. [Manage entity types in code](/entity-types-in-code) shows how to skip creating a version when nothing has changed. The last line shows that the check wrote nothing: the store still holds one version.

The playground creates versions the same way. While it loaded its data, it ran its account action **Apply policy to account** twice for `deep-1` (more on that action at the end of this page), and each run created a version. Both are in the [change feed](/change-feed), at positions 61 and 77. This reads each commit's actor, the label of the version it created, and its records grouped by prefix:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, actor, label: [.changes[] | select(.attribute == ":triplex/config-data" and (.entity | contains("/snapshot/"))) | .value.label][0], records: ([.changes[].entity | split("/")[0:3] | join("/")] | group_by(.) | map({(.[0]): length}) | add)}'; done
{"position":61,"actor":"triplex/config-store","label":"Circuit 1","records":{"_triplex/config/object":50,"_triplex/config/ref":2,"_triplex/config/revision":28,"_triplex/config/snapshot":1,"_triplex/config/type":6}}
{"position":77,"actor":"triplex/config-store","label":"Circuit 2","records":{"_triplex/config/object":6,"_triplex/config/ref":3,"_triplex/config/revision":4,"_triplex/config/snapshot":1}}
```

Both commits were made by `triplex/config-store`, the same component that created `reviews-1`, and both wrote only `_triplex/config/` records. `Circuit 2` wrote 14 facts against the 87 of `Circuit 1`, because a later version stores only the definitions that changed and refers to the rest by their IDs. We watch that happen when we create our own second version below.

Because a version is a complete set, each definition appears in it once. Here is a mistake that follows directly from sharing an attribute. `Review` and `Appeal` both use `:review/note`, so we try to put both types in one version by joining their definitions:

<<< @/snippets/guide/entity-types-and-versions-session.ts#duplicate-key

```text
DuplicateObjectError
ConfigSnapshot "reviews-and-appeals" contains attribute ":review/note" twice
[ 'reviews-1' ]
```

Refused with `DuplicateObjectError`, and `config.load()` still lists only `reviews-1`, so nothing was written. Look at what was refused: the two `:review/note` definitions are identical, because both types use the same `Note`. The store does not compare them. Within one version each attribute key, and each type name, may appear only once, and that is what makes every type in a version mean the same thing by a key. The fix is to list each definition once. [Manage entity types in code](/entity-types-in-code) builds a small helper that does this and still reports a real conflict, where two definitions of one key differ.

There is no call that edits or deletes a version, and none that removes a name. To change a rule you create another version, and we do that in a moment.

## test and live

A version on its own is not in use by anything. Code finds the version to use through a **name**, a record that points at one version. Triplex's tools use two names, `test` and `live`: `test` for a version you are trying out, and `live` for the version new saves should use. We created `reviews-1` with `ref: "test"`, so look up both names:

<<< @/snippets/guide/entity-types-and-versions-session.ts#refs

```text
test: reviews-1
live: undefined
```

`test` points at `reviews-1` and `live` points at nothing. This is the step that is easy to miss the first time: creating a version does not put it into use.

The `ref` option on `config.commit` moved `test` in the same commit that created the version, which is why position 3 included two `_triplex/config/ref` facts. A name is any string, and `test` and `live` are only the names Triplex's tools use. When the playground created its two versions, it moved a name of its own for the account in the same way. This reads the name each of those commits moved:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, names: [.changes[] | select((.entity | contains("/ref/")) and .attribute == ":triplex/config-key") | .value]}'; done
{"position":61,"names":["playground-deep-1"]}
{"position":77,"names":["playground-deep-1"]}
```

The versions belong to the database, and the name `playground-deep-1` records which of them the account `deep-1` uses. So when the playground wanted one account to follow its own rules, it gave that account its own name, not its own copy of the definitions.

That choice has a consequence you will see if you open the Console against the playground. The Console finds versions by following `test` and `live`, and the playground has set neither, so the Console lists no versions at all, although the feed holds two. `list_releases` is the Console's tool for listing versions; the tool keeps an older name. Here are the two names it reads and the number of versions it found:

```console
$ tool list_releases '{}' | jq -c '{refs, total}'
{"refs":{"test":null,"live":null},"total":0}
```

Both names point at nothing, and the total is 0. In 0.1 the Console works with `test` and `live` only: it starts from the versions those two names point at and follows each one back through its parent. The playground's two versions are reached by neither name, so the Console does not show them.

## Publishing a version

**Publishing** a version means pointing `live` at it. In the SDK that is `config.setRef("live", id)`. `changesAt(p)` is another helper in the file; it reads the changes of the commit at position `p` from the journal, so we can see what publishing wrote:

<<< @/snippets/guide/entity-types-and-versions-session.ts#publish

```text
live: reviews-1
assert :triplex/config-key
assert :triplex/ref-target
```

`live` now points at `reviews-1`. Publishing was a commit of its own, at position 4, and it wrote two facts on the name's record: its key and its target. That is everything publishing writes. It does not copy the definitions, it does not touch the reviews, and it starts no calculation.

Position 4 also confirms that the refused `reviews-and-appeals` attempt wrote nothing: the publish took the next position after `reviews-1`.

Moving `live` changes only the answer that code gets the next time it looks `live` up; nothing in the store reads `live` on its own. In this session we look it up before each save, and the REST routes of the `@triplex-build/triplex-http` package look it up on every request to a path under `latest`, which [Manage entity types at runtime](/entity-types-at-runtime) shows.

A name can only point at a version that exists. Shorten or mistype the ID and the publish is refused before anything is written:

<<< @/snippets/guide/entity-types-and-versions-session.ts#publish-typo

```text
UnknownSnapshotError
Cannot point ref "live" at unknown snapshot sha256-2c7a
```

`UnknownSnapshotError` means there is no version with that ID; the SDK's error names use the word snapshot for a version. Take version IDs from the result of creating the version or from `config.load()`, never from a hand-typed string.

## Creating a version without publishing it

Say every review now needs the name of its reviewer. In SQL this is a migration: add the column, decide what to put in the rows that already exist, and deploy. Here we define the new shape of `Review` and create a second version on `test`:

<<< @/snippets/guide/entity-types-and-versions-session.ts#create-v2

```text
5 [ 'attribute :review/reviewer', 'entity-schema Review' ]
test: reviews-2
live: reviews-1
```

The version was committed at position 5. It created two revisions, one for the new attribute and one for the changed `Review`. The outcome and note definitions did not change, so `reviews-2` points at the revisions `reviews-1` already has instead of storing them again. `test` moved to `reviews-2` and `live` stayed on `reviews-1`, so nothing that reads `live` has changed yet. This is the state after position 5:

<svg role="img" viewBox="0 0 740 300" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>After position 5: test points at reviews-2 and live at reviews-1, and the two versions share the outcome and note definitions</title>
<text x="20" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">names</text>
<text x="190" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">configuration versions</text>
<text x="430" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">definitions (revisions)</text>
<line x1="110" y1="94" x2="184" y2="94" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M182 89 L190 94 L182 99 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="110" y1="194" x2="184" y2="194" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M182 189 L190 194 L182 199 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="330" y1="94" x2="430" y2="54" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="94" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="134" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="94" x2="430" y2="174" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="134" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="174" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="330" y1="194" x2="430" y2="214" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="260" y1="109" x2="260" y2="171" style="stroke:var(--vp-c-text-2);stroke-dasharray:4 3"/>
<path d="M255 171 L260 179 L265 171 Z" style="fill:var(--vp-c-text-2)"/>
<text x="268" y="148" style="font-size:13px;fill:var(--vp-c-text-2)">parent</text>
<rect x="20" y="79" width="90" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="65" y="99" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">test</text>
<rect x="20" y="179" width="90" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="65" y="199" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<rect x="190" y="79" width="140" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="260" y="99" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<rect x="190" y="179" width="140" height="30" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2)"/>
<text x="260" y="199" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="430" y="40" width="290" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="442" y="59" style="font-size:13px;fill:var(--vp-c-text-1)">type Review, second revision</text>
<rect x="430" y="80" width="290" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="442" y="99" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/reviewer</text>
<rect x="430" y="120" width="290" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="139" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/outcome</text>
<rect x="430" y="160" width="290" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="179" style="font-size:13px;fill:var(--vp-c-text-1)">attribute :review/note</text>
<rect x="430" y="200" width="290" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="442" y="219" style="font-size:13px;fill:var(--vp-c-text-1)">type Review, first revision</text>
<rect x="20" y="246" width="14" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="42" y="258" style="font-size:13px;fill:var(--vp-c-text-1)">created by reviews-2</text>
<rect x="230" y="246" width="14" height="14" rx="3" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="252" y="258" style="font-size:13px;fill:var(--vp-c-text-1)">created by reviews-1</text>
<text x="20" y="288" style="font-size:13px;fill:var(--vp-c-text-2)">Creating reviews-2 moved test. live moves only when a version is published.</text>
</svg>

Follow the lines out of each version. `reviews-2` uses four revisions but created only the top two; the outcome and note revisions in the middle are the same ones `reviews-1` uses, found by the content IDs we compared at the start of the page. The dashed arrow is the version created before `reviews-2`, which is part of its ID. The names are the only things that point at a version, and moving a name changes nothing in the versions or the revisions.

Before you publish, you can ask what differs between the version `live` names and the one on `test`:

<<< @/snippets/guide/entity-types-and-versions-session.ts#compare

```text
ObjectAdded attribute :review/reviewer
ObjectChanged entity-schema Review
```

Each line is the change, then what sort of definition changed (`attribute`, or `entity-schema`, which is the SDK's name for an entity type definition), then its key. Here one attribute was added and one type changed. This is the list you would review before publishing, the way you would read a migration before running it. It is calculated from the two stored versions, so nobody has to keep a separate migration file in step with the code. Because each version is a complete set, a definition you leave out of the next version shows up in this list as `ObjectRemoved`; [Manage entity types in code](/entity-types-in-code) shows that happening.

You can also ask what each version makes of the data you already have. `GraphConstraint.evaluate` checks a version's rules about the shape of each record (which attributes are required, how many values each may hold, uniqueness and references) against the facts stored at a position you choose, and lists every record that breaks one, without saving anything. It does not check that each stored value has its attribute's value type; that is a separate check, `EntityValidation.revalidate`, shown on [Manage entity types in code](/entity-types-in-code#checking-values-from-outside-your-program). We run `evaluate` for both versions:

<<< @/snippets/guide/entity-types-and-versions-session.ts#evaluate

```text
reviews-1
  acct/deep-1/review:00000002 required :review/outcome
reviews-2
  acct/deep-1/review:00000001 required :review/reviewer
  acct/deep-1/review:00000002 required :review/outcome
  acct/deep-1/review:00000002 required :review/reviewer
```

This is the part that usually surprises readers. The same stored facts give a different answer under each version: under `reviews-1` only review 2 has a gap, its missing outcome, and under `reviews-2` both reviews also lack a reviewer. The rules are applied to the facts when you ask, not written into them, so you can measure a version against real data before anything uses it. In SQL, this list is what you would have to resolve before the migration could run. Here it is a report, and both versions stay available while you work through it.

One limit applies to that report in 0.1. `evaluate` reads every current record of each type the rules name, found by the `entityType` on their facts. In memory that lookup is indexed, but the Datomic store has no index from an entity type to its records and has to scan for them, so on a large database treat `evaluate` as an occasional report, not something to call before every save.

Now publish `reviews-2`:

<<< @/snippets/guide/entity-types-and-versions-session.ts#publish-v2

```text
live: reviews-2
retract :triplex/ref-target
assert :triplex/config-key
assert :triplex/ref-target
```

Three facts this time, at position 6. `live` already had a target, so the old one is retracted and the new one asserted. The two reviews that break `reviews-2` are still stored exactly as they were; publishing does not refuse, fix or remove them.

## The version recorded on a save

A save can record which version it was written under. Pass the version's ID as `configSnapshot`, and the store keeps it in the save's [journal](/history) entry. Here we save review 3 under the version `live` points at, then read the journal entry back and look the ID up:

<<< @/snippets/guide/entity-types-and-versions-session.ts#save-records

```text
7 sha256-6dc79790... reviews-2
```

The save at position 7 recorded the ID of `reviews-2`. A year from now, after `live` has moved several times, that entry still says which rules review 3 was written under, and you never have to work it out from deploy dates.

The store records the value you give it and does not look it up. That allows a mistake that is easy to make: passing the version's label instead of its ID.

<<< @/snippets/guide/entity-types-and-versions-session.ts#save-label

```text
8 reviews-2
undefined
```

The save committed at position 8 and recorded the string `reviews-2`. Looking that string up as a version finds nothing, and no error warned us when we saved. Pass `snapshot.id` instead, and take it from the same lookup of `live` that gave you the rules you are applying, so the ID on the save names the rules you actually used. The store does not compare the ID with `live` when it commits. If someone publishes between your lookup and your save, the save still records the version you looked up, which is correct: those were the rules it was written under. An ID kept in a constant is different, because it goes on naming the old version after every later publish while the rest of your code may have moved on.

Recording a version is also not the same as being checked against it. `configSnapshot` only labels the save; the check is a separate option, `enforce`. Review 4 has no reviewer, which `reviews-2` requires, and it was stored anyway. [Manage entity types in code](/entity-types-in-code) shows how to derive both options from the same version, so that a save records exactly the rules it was checked under.

## Publishing an earlier version again

Suppose `reviews-2` turns out to be wrong and you want the old rules back. With SQL that is a down migration. Here `reviews-1` is still stored, unchanged, so you publish it again with the same call. To show that the cost of publishing does not depend on how much data you have, we first save 500 more reviews:

<<< @/snippets/guide/entity-types-and-versions-session.ts#publish-again

```text
9 500
live: reviews-1
retract :triplex/ref-target
assert :triplex/config-key
assert :triplex/ref-target
```

The 500 reviews went in at position 9, and publishing `reviews-1` again at position 10 wrote the same three facts as publishing `reviews-2` did at position 6, when the store held two reviews. Publishing moves one name, so it costs the same with 2 reviews as with 504.

Now save one more review, number 505, under the version `live` names, and list every save in the session with the version it recorded:

<<< @/snippets/guide/entity-types-and-versions-session.ts#journal

```text
1 acct/deep-1/review:00000001 no version
2 acct/deep-1/review:00000002 no version
7 acct/deep-1/review:00000003 reviews-2
8 acct/deep-1/review:00000004 "reviews-2", not a version ID
9 500 reviews reviews-2
11 acct/deep-1/review:00000505 reviews-1
```

The first two saves recorded no version, because there was none. Saves 7 and 9 recorded `reviews-2`, and save 11, made after we published `reviews-1` again, recorded `reviews-1`. Save 8 is the label mistake from above. Publishing the earlier version changed what the next save recorded, and left every earlier entry as it was.

Save 9 also shows the difference between recording and checking once more. Its 500 reviews recorded `reviews-2`, and not one of them has a reviewer, because each was saved with an outcome only. The journal tells you which rules a save claimed; only `enforce` makes the store hold the save to them.

This diagram puts the whole session on one line:

<svg role="img" viewBox="0 0 740 290" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Positions 1 to 11 of the session: where test and live pointed after each commit, and the version each save recorded</title>
<text x="20" y="34" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="100" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="158" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2</text>
<text x="216" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3</text>
<text x="274" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4</text>
<text x="332" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5</text>
<text x="390" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">6</text>
<text x="448" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">7</text>
<text x="506" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">8</text>
<text x="564" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">9</text>
<text x="622" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">10</text>
<text x="680" y="34" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">11</text>
<text x="20" y="78" style="font-size:13px;fill:var(--vp-c-text-1)">test</text>
<text x="129" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">none</text>
<rect x="187" y="60" width="116" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="245" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="303" y="60" width="406" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="506" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<text x="20" y="122" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<text x="158" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">none</text>
<rect x="245" y="104" width="116" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="303" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="361" y="104" width="232" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="477" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<rect x="593" y="104" width="116" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.22;stroke:var(--vp-c-brand-1)"/>
<text x="651" y="122" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<text x="20" y="166" style="font-size:13px;fill:var(--vp-c-text-1)">saves</text>
<circle cx="100" cy="161" r="9" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<circle cx="158" cy="161" r="9" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<circle cx="448" cy="161" r="9" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<circle cx="506" cy="161" r="9" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<circle cx="564" cy="161" r="9" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<circle cx="680" cy="161" r="9" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<text x="20" y="194" style="font-size:13px;fill:var(--vp-c-text-2)">review</text>
<text x="100" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1</text>
<text x="158" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">2</text>
<text x="448" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3</text>
<text x="506" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4</text>
<text x="564" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5 to 504</text>
<text x="680" y="194" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">505</text>
<text x="20" y="228" style="font-size:13px;fill:var(--vp-c-text-2)">action</text>
<text x="216" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">create</text>
<text x="274" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<text x="332" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">create</text>
<text x="390" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<text x="622" y="228" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">publish</text>
<rect x="20" y="254" width="14" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.35;stroke:var(--vp-c-brand-1)"/>
<text x="42" y="266" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-1</text>
<rect x="140" y="254" width="14" height="14" rx="3" style="fill:var(--vp-c-text-2);fill-opacity:0.25;stroke:var(--vp-c-text-2)"/>
<text x="162" y="266" style="font-size:13px;fill:var(--vp-c-text-1)">reviews-2</text>
<circle cx="267" cy="261" r="7" style="fill:none;stroke:var(--vp-c-text-2);stroke-dasharray:3 2"/>
<text x="282" y="266" style="font-size:13px;fill:var(--vp-c-text-1)">a save that recorded no version ID</text>
</svg>

Read the saves row against the two rows above it. Each save's colour is the version it recorded, which for saves 7, 9 and 11 is the version `live` named at that moment. The dashed circles are the saves that recorded no version ID: reviews 1 and 2, saved before any version existed, and review 4, which recorded a label. The positions with no save are the two creates and the three publishes.

## Stored facts after a rule change

We have now created two versions and published three times. Here is what none of that did.

The stored facts were not rewritten. Read review 1, which was saved at position 1 before any version existed, and check each current fact against that first save:

<<< @/snippets/guide/entity-types-and-versions-session.ts#unchanged

```text
:review/note Waiting on documents saved at 1
:review/outcome pending saved at 1
[ 'reviews-1', 'reviews-2' ]
```

Both of review 1's facts are the ones saved at position 1. It still has no reviewer, although `reviews-2` requires one and `live` pointed at `reviews-2` from position 6 to position 10. And both versions are still stored, so either one can be published again whenever you want.

You might also wonder what happens to stored values if a later version gives an attribute a different value type. Create a `reviews-3` in which `:review/note` holds numbers, and read review 1's note:

<<< @/snippets/guide/entity-types-and-versions-session.ts#retype

```text
reviews-3 { type: 'string', value: 'Waiting on documents' }
```

The SDK created the version, and the stored note is still the string it was. A fact keeps the value type it was saved with, and no version converts it, so after this change `:review/note` would hold text in old facts and numbers in new ones. The Console refuses this change with `AttributeTypeFixed`, as [Manage entity types at runtime](/entity-types-at-runtime#changing-an-attribute-s-value-type) shows. In code nothing stops you, so give the new meaning a new attribute key instead.

This table puts the comparison with a SQL schema change in one place. The right-hand column is what this page showed:

| When the rules change                  | In a SQL database                                        | In Triplex 0.1                                                                                   |
| -------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A new required field                   | `ALTER TABLE`, then a default or a backfill for old rows | A new version; old records stay as they are, and `evaluate` lists the gaps                       |
| The stored data                        | Rewritten by the migration                               | Not touched: review 1 still holds the facts saved at position 1                                  |
| Tables and columns                     | Added or changed                                         | None: a version writes only records under `_triplex/config/`                                     |
| Putting the change into use            | Running the migration, usually as part of a deploy       | Publishing: two facts on one name the first time, three after that, with 2 reviews stored or 504 |
| Going back                             | A down migration                                         | Publishing the earlier version again                                                             |
| Which rules a record was written under | Not recorded                                             | In the save's journal entry, when the save passes the configuration version ID                   |

## Managing entity types in code or at runtime

Everything on this page used a handful of calls: create a version, publish it, list the versions, compare two of them, and check one against the stored facts. There are two ways to make those calls, and they write the same records, so the choice is about who changes the rules and how the change is reviewed. The table compares the two on exactly that:

|                               | In code                                              | At runtime                                                                     |
| ----------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Where definitions are written | TypeScript files, with `Attribute` and `EntityType`  | The Console's page and tools, or SDK calls with definitions built from data    |
| Who changes them              | Engineers, through pull requests                     | Operators, or customers defining their own record types, while the system runs |
| What you get                  | Typed helpers, checked by the TypeScript compiler    | A new type in use with no deploy and no schema migration                       |
| Read next                     | [Manage entity types in code](/entity-types-in-code) | [Manage entity types at runtime](/entity-types-at-runtime)                     |

The calls themselves are the same either way. `config.commit`, `config.setRef`, `config.load` and `InMemoryConfigStore.changesBetween` are ordinary calls that a running service can make; what differs is whether the definitions they receive were written in a source file or built from data someone entered. What the SDK does not include is a screen or a tool for anyone who does not write code, and it has no HTTP route that creates or publishes a version.

The Console adds those: a form for a new type whose **Create version** button creates the version, a **Versions** tab on the **Configuration** page, and tools for agents. An inactive version has a **Publish version** button, or **Publish this version again** if the Console knows it was published before. Creating a version with a new type is `define_entity_type`, listing versions is `list_releases`, and publishing is `move_live` with the configuration version ID as `versionId`. The tool also accepts `snapshotId`. As we saw, the Console works with the names `test` and `live` only. Its type definitions, like the SDK's, belong to the whole database: `define_entity_type` takes no account, while `create_entity`, which creates one record of a type, does.

One more action is easy to confuse with publishing. The playground's account action **Apply policy to account**, the one that created `Circuit 1` and `Circuit 2`, does three things: it creates a version that holds a policy and moves that account's name to it in the same commit, returns the answer for the subject named in the request at once, and then stores an answer for every subject in the account, including the named subject. It calculates every answer from the facts at the policy activation position. Publishing calculates nothing; it only moves `live`. Applying a policy has its own section at the end of [Manage entity types at runtime](/entity-types-at-runtime).

We start with the first way. [Manage entity types in code](/entity-types-in-code) defines `Review` in TypeScript, uses the typed helpers that come with it, and has the store check each save against the version it records.
