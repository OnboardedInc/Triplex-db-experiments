---
description: How to define a new entity type while the system runs, check it on test, publish it, create records of it, change it and publish the earlier version again, from the SDK or the Console, and how the playground applies a policy to an account.
---

# Manage entity types at runtime

By the end of this page you will be able to add a new type of record to a system that is already running: define it, check it, put it into use, create records of it, change it, and go back to the earlier definition, without stopping anything. You want this when whoever decides what a record holds is not the team that deploys your code. A customer who wants to track its own certifications, or an operator who adds a field to a checklist, should not have to wait for your next deploy.

If you come from SQL, a new type of record means a new table. You write a migration with `CREATE TABLE` or `ALTER TABLE`, get it reviewed, deploy it, backfill the rows that need a value, and restart the services that were built against the old columns. In Triplex 0.1 an entity type is a definition stored as facts in the same database as your records, so adding one is a commit and putting it into use is a second commit. Nothing in storage changes shape. In the lean layout the playground uses, an ordinary fact is stored as one packed row whose contents carry its attribute name, such as `:certification/name`, so a new type adds configuration facts and no Datomic attribute per field. [How a fact is stored](/architecture#how-a-fact-is-stored) explains the layout, including the other forms a protected fact takes. Here are the two paths side by side, with the positions from the example we run on this page:

<svg role="img" viewBox="0 0 760 230" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Adding a type of record: five steps of review and deploys in SQL, against three commits in one running process in Triplex 0.1</title>
<text x="20" y="22" style="font-size:13px;fill:var(--vp-c-text-2)">A new type of record in SQL</text>
<rect x="20" y="34" width="128" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="84" y="56" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Write a</text>
<text x="84" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">migration</text>
<rect x="168" y="34" width="128" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="232" y="56" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review the</text>
<text x="232" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">pull request</text>
<rect x="316" y="34" width="128" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="380" y="56" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Deploy the</text>
<text x="380" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">new build</text>
<rect x="464" y="34" width="128" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="528" y="56" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Run</text>
<text x="528" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">ALTER TABLE</text>
<rect x="612" y="34" width="128" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="676" y="56" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Backfill</text>
<text x="676" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">old rows</text>
<line x1="151" y1="60" x2="161" y2="60" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M160 55 L166 60 L160 65 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="299" y1="60" x2="309" y2="60" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M308 55 L314 60 L308 65 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="447" y1="60" x2="457" y2="60" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M456 55 L462 60 L456 65 Z" style="fill:var(--vp-c-text-2)"/>
<line x1="595" y1="60" x2="605" y2="60" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M604 55 L610 60 L604 65 Z" style="fill:var(--vp-c-text-2)"/>
<text x="20" y="122" style="font-size:13px;fill:var(--vp-c-text-2)">A new entity type in Triplex 0.1, in one running process</text>
<rect x="20" y="134" width="165" height="52" rx="5" style="fill:var(--vp-c-brand-1);fill-opacity:0.12;stroke:var(--vp-c-brand-1)"/>
<text x="102" y="156" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Create version</text>
<text x="102" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 1</text>
<rect x="205" y="134" width="165" height="52" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="287" y="156" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Check it on test</text>
<text x="287" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">reads only</text>
<rect x="390" y="134" width="165" height="52" rx="5" style="fill:var(--vp-c-brand-1);fill-opacity:0.12;stroke:var(--vp-c-brand-1)"/>
<text x="472" y="156" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Publish version</text>
<text x="472" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 2</text>
<rect x="575" y="134" width="165" height="52" rx="5" style="fill:var(--vp-c-brand-1);fill-opacity:0.12;stroke:var(--vp-c-brand-1)"/>
<text x="657" y="156" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">First record</text>
<text x="657" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 3</text>
<line x1="188" y1="160" x2="198" y2="160" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M197 155 L203 160 L197 165 Z" style="fill:var(--vp-c-brand-1)"/>
<line x1="373" y1="160" x2="383" y2="160" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M382 155 L388 160 L382 165 Z" style="fill:var(--vp-c-brand-1)"/>
<line x1="558" y1="160" x2="568" y2="160" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M567 155 L573 160 L567 165 Z" style="fill:var(--vp-c-brand-1)"/>
<text x="20" y="214" style="font-size:13px;fill:var(--vp-c-text-2)">No table change, no deploy and no restart between position 1 and position 3</text>
</svg>

Read the two rows from left to right. The top row is work done by your team and by deploys, and every service waits for the last box. The bottom row is three commits made by a process that keeps running, and the shaded boxes are the only ones that write anything.

[Entity types and versions](/entity-types-and-versions) explained the ideas behind the bottom row, and [Manage entity types in code](/entity-types-in-code) went through the same steps with types written in TypeScript and deployed with your code. This page does them with types that arrive as data while the program runs. Everything that writes runs through the SDK against an in-memory store, in two files you can run from the root of your clone:

```sh
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/entity-types-at-runtime-define.ts
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/entity-types-at-runtime-http.ts
```

Each file is one session, so the positions in its output follow on from each other. We use the playground's Console for what it can show without changing your data.

## Entity types from data

In code you write `EntityType.make("Review", ...)` with names you typed yourself. At runtime the names arrive as data: from a form in your product, an API request, or a row in an admin table. The SDK's constructors take ordinary strings, so a small function can turn that kind of input into an entity type. This one accepts the same shape as the Console's `define_entity_type` tool, cut down to five value types:

<<< @/snippets/guide/entity-types-at-runtime-input.ts#input

Here is the input for the type we follow on this page, a certification that a worker holds, such as a forklift licence:

<<< @/snippets/guide/entity-types-at-runtime-input.ts#certification

Build the type from it, then print its name and the rules it produced:

<<< @/snippets/guide/entity-types-at-runtime-define.ts#build

```text
Certification
Certification::certification/name:required
Certification::certification/name:cardinality-1
Certification::certification/status:required
Certification::certification/status:cardinality-1
Certification::certification/expires:cardinality-1
```

None of these names existed when the program was compiled, and the rules are the ones a type written in code would get: the name and the status are required, and each of the three attributes holds at most one current value. From here on, a type built from data and a type built in code produce the same definitions, and the store treats them the same way.

Because the names now come from outside, a mistake in them shows up while the program runs, not when it starts. The constructors check the shape of each name and throw a `TypeError`:

<<< @/snippets/guide/entity-types-at-runtime-define.ts#bad-name

```text
TypeError: Entity type identity must be PascalCase; received certification
TypeError: Attribute identity must be a lowercase namespaced keyword such as :employer/name; received certification name
```

In code, these errors stop your module from loading, so you fix the name before anything ships. At runtime the same error belongs to whoever sent the input. Catch it and reply with a refusal that says what to change, such as "a type name is PascalCase, such as Certification", instead of letting the request fail with a server error.

The SDK checks the shape of a name and nothing more. Try an attribute key with an underscore and one in the `:subject/` namespace:

<<< @/snippets/guide/entity-types-at-runtime-define.ts#loose-names

```text
accepted
```

Both were accepted. `:certification/issued_on` is a valid keyword for the SDK, and the SDK reserves no namespaces. The Console refuses both examples. It allows lowercase letters, digits and hyphens in keys, and it reserves `:subject/account`. The Console's full list is under [Names the Console refuses](#names-the-console-refuses). If your product lets customers name their own attributes, decide on rules like these and check them before you call the SDK.

## Create a version on test

A type that exists only inside your process is invisible to every other process. To make it a set of rules other code can use, create a **configuration version** from it, and point `test` at the version so you can check it before it is in use. `commit` takes a label, the definitions, and the name to point at the new version:

<<< @/snippets/guide/entity-types-at-runtime-define.ts#create

```text
certifications-1 sha256-5571cc49... 1
test: certifications-1
live: undefined
```

The version `certifications-1` was committed at position 1, and the long hash is its **configuration version ID**. `test` points at it and `live` points at nothing, so no code that follows `live` knows about certifications yet. That is the reason creating and publishing are separate steps: you get to look at a new version before anything depends on it.

### Which account a definition belongs to

You might wonder which account the new type belongs to. It belongs to none of them. [Entity types and versions](/entity-types-and-versions#configuration-versions) showed that a version's records all sit under `_triplex/config/`, with no `acct/` in their IDs, so a database holds one configuration that every account shares. Once a version with `Certification` is published, every account can create certifications.

At runtime this has a consequence you need to plan for. If two customers each define a type called `Certification`, they are defining the same type. The Console builds each new version from the one on `test` and replaces the type with the name you give, so the second customer's definition replaces the first one's for every account. If you define types through the Console, give customer-defined types names that cannot collide, for example with a prefix per customer, because the Console reads only the shared names `test` and `live` and has no way to pick an account's own version. The other way is a name per account that points at that account's version, as the playground does in [Applying a policy to an account](#applying-a-policy-to-an-account), but then your host has to choose the right name for each account's requests itself: the SDK lets you point any name at a version, and nothing in 0.1 does the choosing for you.

## Read a version back without its code

Now ask the store for the version `test` points at, and describe it with `ConfigApi.compile` from the SDK's HTTP package. This reads only what is stored. It never sees the `Certification` value we built a moment ago:

<<< @/snippets/guide/entity-types-at-runtime-define.ts#read-back

```text
Certification certifications
  :certification/expires date false
  :certification/name text true
  :certification/status one of expired, pending, valid true
```

The description came from the database alone: each attribute's name, its value type, its listed values and whether it is required. So a second service that never saw the input, and has no TypeScript for `Certification`, can load the same version and know what a certification holds. That is what lets the rest of this page work without a deploy. Two details in the output come back later. `certifications` is the collection name, made from the type name, and the REST routes in the next section use it as their path. And the listed values come back sorted, `expired, pending, valid`, whatever order the input gave them in.

## Serve the new type

The SDK's HTTP package, `@triplex-build/triplex-http`, has a layer called `EntityHttp` that turns a version into REST routes: a collection for each type, with list, create, read, replace and delete, plus an OpenAPI document. We build its handler once, over the same store, and call it inside the process with `Request` objects. Nothing in the rest of this page rebuilds or restarts it:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#server

`call` sends one request and returns the status and the JSON body, and `show` prints them on one line. Every path starts with a version. `latest` means "the version `live` names right now", and the handler looks `live` up again on every request. A configuration version ID means that version and no other:

<svg role="img" viewBox="0 0 760 214" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>How the REST routes pick a version: latest follows live on every request and accepts saves, while a configuration version ID always means that version and, with default options, only reads</title>
<rect x="20" y="20" width="250" height="56" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="145" y="44" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">latest/certifications</text>
<text x="145" y="64" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">looked up on every request</text>
<line x1="272" y1="48" x2="314" y2="48" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M313 43 L320 48 L313 53 Z" style="fill:var(--vp-c-brand-1)"/>
<rect x="322" y="28" width="110" height="40" rx="5" style="fill:var(--vp-c-brand-1);fill-opacity:0.12;stroke:var(--vp-c-brand-1)"/>
<text x="377" y="53" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">live</text>
<line x1="434" y1="48" x2="474" y2="48" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M473 43 L480 48 L473 53 Z" style="fill:var(--vp-c-brand-1)"/>
<rect x="482" y="20" width="258" height="56" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="611" y="44" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">the version live names now</text>
<text x="611" y="64" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">reads and saves</text>
<rect x="20" y="110" width="250" height="56" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="145" y="134" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">&lt;version ID&gt;/certifications</text>
<text x="145" y="154" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">the same version every time</text>
<line x1="272" y1="138" x2="474" y2="138" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<path d="M473 133 L480 138 L473 143 Z" style="fill:var(--vp-c-text-2)"/>
<rect x="482" y="110" width="258" height="56" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="611" y="134" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">the version with that ID</text>
<text x="611" y="154" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">reads only; a save gets 405</text>
<text x="20" y="200" style="font-size:13px;fill:var(--vp-c-text-2)">Publishing changes the top route with no restart. The bottom route keeps its version.</text>
</svg>

The top row is what clients use day to day. The bottom row is for looking at one version, whether or not it is published. A version ID fixes the rules, not the data: a `GET` on either route reads the current facts unless the request names an earlier basis, so the same request can return more records tomorrow. Refusing saves on a version ID is the default; a host can make one version writable with the `activeWriteSnapshot` option, and can make `latest` follow a name other than `live` with `latestRef`. Before any version exists, the top row has nothing to serve:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#before

```text
404 {"code":"version_not_found","message":"Unknown configuration version latest"}
```

### Check a version on test

Create `certifications-1` on `test` as before, then ask for `latest` again. After that, ask for the same collection by the version's ID, read the version's OpenAPI document, and try to create a certification through it:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#on-test

```text
404 {"code":"version_not_found","message":"Unknown configuration version latest"}
200 {"items":[]}
/api/rest/<version ID>/schema [ 'get' ]
/api/rest/<version ID>/openapi.json [ 'get' ]
/api/rest/<version ID>/certifications [ 'get' ]
/api/rest/<version ID>/certifications/{id} [ 'get' ]
405 {"code":"read_only_version","message":"This configuration version is read-only"}
```

`latest` is still 404, because `live` points at nothing, and putting a version on `test` changes nothing for code that follows `live`. Addressed by its ID, though, the version is already served. Its collection exists and is empty, and its OpenAPI document lists the routes with `get` only. A save through a version ID is refused with HTTP 405 `read_only_version`. So you can hand a reviewer, or a client team, the routes and the OpenAPI document of a new version before anyone can save under it.

## Publish the version

Publishing is one call, `config.setRef("live", id)`. Publish `certifications-1`, create a certification through `latest` straight after, and then read which methods the OpenAPI document of `latest` now lists for the collection:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#publish

```text
201 {"id":"certification:01M8Z5KFDPE77RV83FEZCZ06QK","type":"Certification","attributes":{":certification/expires":"2027-06-30",":certification/name":"Forklift",":certification/status":"valid"}}
[ 'get', 'post' ]
```

HTTP 201: the certification was saved, and the reply carries its ID, its type and its three attributes. The ID is the type name followed by a ULID, so yours will differ. The same handler that answered 404 a moment ago now serves the collection and documents `post` on it. Now read the journal of the whole sequence:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#journal

```text
1 triplex/config-store 67 facts
2 triplex/config-store 2 facts
3 (no actor) 3 facts
```

That is the bottom row of the first diagram, as the store recorded it. Position 1 holds the version, 67 facts of definitions. Position 2 is the publish, two facts that point `live` at the version. Position 3 is the first certification, with its three facts. A new type of record went from nothing to stored in three commits, with no table created, no code deployed and no process restarted. The certification's save has no actor because the example's `HttpAuthorization` names none; yours can.

## Records the version refuses

The REST routes check every record against the version before they save it. Here are three mistakes a client will make sooner or later: a status that is not one of the listed values, a certification without its required name, and an attribute the version does not have:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#refused

```text
400 {"code":"invalid_request","message":"Expected \"expired\" | \"pending\" | \"valid\"\n  at [\"attributes\"][\":certification/status\"]","path":"$"}
400 {"code":"invalid_request","message":"Missing key\n  at [\"attributes\"][\":certification/name\"]","path":"$"}
400 {"code":"invalid_request","message":"Expected \":certification/expires\" | \":certification/name\" | \":certification/status\"\n  at [\"attributes\"][\":certification/issuer\"]","path":"$"}
```

All three are HTTP 400 `invalid_request`, and none of them wrote anything; we check that with the journal further down. Each message says what was expected and which attribute it was about, so a client can show the error next to the right field. The fixes follow from the messages: send one of the listed statuses, send a name, and leave out the issuer.

Compare the first refusal with a save through the SDK. [Manage entity types in code](/entity-types-in-code#what-a-checked-save-checks) showed that a save with `enforce` checks which attributes a record has and how many values each holds. It compares values only for uniqueness and for the record a reference points at, and never checks a value against its value type or an enum's list, so an unlisted status gets through. The REST routes decode every value against the version's value types and listed values first, and then save with the version's rules in `enforce` as well. For data that arrives from outside your program, which is all the data on this page, that first check is the one you need.

The third refusal leads to the next section. `certifications-1` has no issuer, and the list in the message is every attribute the version has. To accept an issuer, the type has to change.

## Change a type while it is in use

Add an optional issuer to the input and create `certifications-2` on `test`. Before you publish it, compare it with the version it replaces. This runs in the first file, the one from [Create a version on test](#create-a-version-on-test):

<<< @/snippets/guide/entity-types-at-runtime-define.ts#next

```text
[ 'attribute :certification/issuer', 'entity-schema Certification' ]
ObjectAdded attribute :certification/issuer
ObjectChanged entity-schema Certification
test: certifications-2
```

The new version created two definition revisions, one for the new attribute and one for the changed type, and reused the three attributes that did not change. The comparison lists the same two changes in the terms you would review: one attribute added, one type changed. If customers define types in your product, this list is what you show them before they publish, and it comes from the two stored versions, so it cannot drift from what will actually change.

Back in the REST file, create `certifications-2`, publish it, and save a certification with an issuer:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#next

```text
201 {"id":"certification:01M8Z5KFF6DSV9V9CFXSTF54A7","type":"Certification","attributes":{":certification/issuer":"Red Cross",":certification/name":"First aid",":certification/status":"pending"}}
```

The request that was refused in the last section is accepted now, by the same handler, one commit after publishing. You might wonder what happened to the Forklift certification, which was saved before issuers existed. Read it:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#old-record

```text
200 {"id":"certification:01M8Z5KFDPE77RV83FEZCZ06QK","type":"Certification","attributes":{":certification/expires":"2027-06-30",":certification/name":"Forklift",":certification/status":"valid"}}
```

It is exactly as it was. There was no migration to run against it and no default to backfill, because a record that never had an optional attribute is complete without it. Adding an optional attribute costs the records you already have nothing. A new required attribute is different, and [Manage entity types in code](/entity-types-in-code#publishing-the-next-version) shows how saves to older records behave then.

## Publish the earlier version again

Say the issuer turns out to be a mistake, and you want the rules of `certifications-1` back. Publish it again, read the First aid certification, which was saved with an issuer, and then list the facts the store holds for it:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#back

```text
200 {"id":"certification:01M8Z5KFF6DSV9V9CFXSTF54A7","type":"Certification","attributes":{":certification/name":"First aid",":certification/status":"pending"}}
:certification/issuer :certification/name :certification/status
```

The REST reply has no issuer, because the version in use has no such attribute. The second line shows the store still holds the issuer fact. Publishing an earlier version changes which rules are in use, and deletes nothing. This is the part that usually surprises readers who come from tables, where dropping a column drops its data.

### Saves under the earlier version

While `certifications-1` is published, clients keep saving. A replace, `PUT`, sends the whole record. The route retracts the record's facts for the attributes the version in use exposes, asserts the new values from now, and leaves any other facts on the record as they are. (`PUT` and `DELETE` also refuse, with `scheduled_facts`, a record that holds a fact whose valid time starts in the future.) Replace both certifications with a new status:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#replace-old

```text
200 {"id":"certification:01M8Z5KFDPE77RV83FEZCZ06QK","type":"Certification","attributes":{":certification/expires":"2027-06-30",":certification/name":"Forklift",":certification/status":"expired"}}
409 {"code":"constraint_violation","message":"Transaction would introduce or worsen 4 graph constraint violations","path":"$[\":certification/name\"]"}
```

Forklift, whose facts all belong to attributes `certifications-1` has, is now `expired`. First aid was refused with HTTP 409 `constraint_violation`, and nothing was written. The issuer is what made the difference. The replace retracted First aid's name and status and asserted new ones from now, but it left the issuer in place, and the issuer fact still marks the record as a `Certification` from the time it was first saved. Between that time and now, the record would have been a certification with an issuer and no name or status, which breaks both required rules, so the check refused the save. Forklift had no fact left behind, so nothing was left without a name. Plan for this limit in Triplex 0.1: while an older version is published, replacing a record that holds an attribute the older version does not have can be refused this way. Publish the newer version again before you change such records.

Publish `certifications-2` again, and First aid comes back with its issuer, and with the `pending` status the refused replace did not change:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#back-again

```text
200 {"id":"certification:01M8Z5KFF6DSV9V9CFXSTF54A7","type":"Certification","attributes":{":certification/issuer":"Red Cross",":certification/name":"First aid",":certification/status":"pending"}}
```

### Which version each save was checked under

Every save through the REST routes recorded the version it was checked under, whatever `live` names today. Read each certification's journal:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#pinned

```text
Forklift position 3 under certifications-1, position 8 under certifications-1
First aid position 6 under certifications-2
```

Forklift was saved twice, both times under `certifications-1`, and First aid once, under `certifications-2`. `live` has moved three times since Forklift was first saved, and the journal still gives the rules each save was accepted under, so when a customer asks why a record was accepted, you read the answer from the store instead of reconstructing which version was published that day. The positions also confirm what we said about refusals. First aid's save at 6 follows the version at 4 and its publish at 5, so the three refused requests before them wrote nothing.

## Changing an attribute's value type

One change behaves differently from the others. [Entity types and versions](/entity-types-and-versions#stored-facts-after-a-rule-change) showed that the SDK lets a later version give an attribute a different value type, and that stored values keep the type they were saved with. Here is what that does to a running service. Create `certifications-3`, in which `:certification/expires` holds a number instead of a date, publish it, and read both certifications and the collection:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#retype

```text
10 [ 'attribute :certification/expires', 'entity-schema Certification' ]
409 {"code":"data_shape_conflict","message":"Stored string value is incompatible with configured number storage","path":"$.attributes[\":certification/expires\"]"}
200 {"id":"certification:01M8Z5KFF6DSV9V9CFXSTF54A7","type":"Certification","attributes":{":certification/issuer":"Red Cross",":certification/name":"First aid",":certification/status":"pending"}}
409 data_shape_conflict
```

The SDK committed the version at position 10 without complaint. Once it was published, Forklift could no longer be read: its expiry is stored as a date string, and the version now says the attribute holds numbers, so the route answers HTTP 409 `data_shape_conflict`. First aid has no expiry and reads as before. The last line matters most: listing the collection fails as a whole, because one record in it cannot be read. Publish `certifications-2` again and Forklift reads normally:

<<< @/snippets/guide/entity-types-at-runtime-http.ts#retype-back

```text
200 {"id":"certification:01M8Z5KFDPE77RV83FEZCZ06QK","type":"Certification","attributes":{":certification/expires":"2027-06-30",":certification/name":"Forklift",":certification/status":"expired"}}
```

That is why the Console refuses this change with `AttributeTypeFixed`, and why you should refuse it too when you define types from the SDK. Keep an attribute's value type for its whole life. When a value needs a new type, give it a new key, such as `:certification/expires-at`, and save the values under that key.

## In the Console

The Console does the same steps from its pages and its tools, on the playground's Datomic database. Ask it which types are in use:

```console
$ tool list_entity_types '{}' | jq -c '{refs, types, note}'
{"refs":{"test":null,"live":null},"types":[],"note":"No configuration version on live yet. Define the first entity type."}
```

`test` and `live` point at nothing, so on a fresh playground the Console has no version and no type. The playground's own versions, which we read in [Applying a policy to an account](#applying-a-policy-to-an-account), are reached through a name per account that the Console does not follow.

Try to define a type from your terminal:

```console
$ tool define_entity_type '{"name":"Certification","attributes":[{"key":":certification/name","valueType":"text","required":true}],"moveLive":false}' | jq -c '.error'
{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}
```

Refused with HTTP 403 before the Console read the body, so nothing was written. The tools that change data run only from the Console's page in your browser or from an agent connected over MCP, as [Console and MCP tools](/console#tools-that-change-data) explains. The steps below are therefore written for the page, each with the tool call the page sends, which is also what an agent sends.

Until a version is published, asking for the records of a type is refused:

```console
$ tool list_entities '{"type":"Certification","account":"deep-1"}' | jq -c '.error'
{"code":"NoRelease","message":"No published configuration version yet. Define an entity type first."}
```

### Create a version

Open **Entity types** in the sidebar and press **+ New entity type**. The form asks for a name and one row per attribute, with its key, its value type, and whether it is required, holds many values, or is unique. An enum row asks for its values and a reference row for the type it points at. Below the rows are **Version label** and **Also publish this version**. The switch starts on. Turn it off to leave the new version on `test`. Before you press **Create version**, **What the version will contain** lists new attributes, attributes already in the version on `test`, and types that carry over unchanged. A section under that list shows the exact tool call the form will send.

Creating a version from the Console is one tool call, `define_entity_type`, which defines one type and creates a version that contains it. The page sends this:

```json
{
  "name": "Certification",
  "attributes": [
    { "key": ":certification/name", "valueType": "text", "required": true },
    {
      "key": ":certification/status",
      "valueType": "enumOf",
      "enumValues": ["pending", "valid", "expired"],
      "required": true
    },
    { "key": ":certification/expires", "valueType": "date" }
  ],
  "moveLive": false
}
```

`valueType` takes `text`, `number`, `integer`, `int64`, `boolean`, `date`, `instant`, `enumOf` or `ref`. Watch `moveLive` if you call the tool from an agent: when it is left out, the tool publishes the new version as well, in a second commit, the same as the form with its switch on. The reply describes the new version under the field `release`, lists the definitions it added and changed, and says where `test` and `live` point. Here are those fields and the receipt position.

```text
{"type":"Certification","release":{"id":"sha256-8da939b44fd5decd61867957038627f8c0cc584a9b8d1f563c6370af21856000","label":"certification-1","sequence":9,"parent":null},"objects":{"added":["attribute :placement/status","attribute :subject/account","attribute :subject/member","entity-schema Subject","attribute :certification/expires","attribute :certification/name","attribute :certification/status","entity-schema Certification"],"changed":[],"removed":[],"unchanged":0},"refs":{"test":{"id":"sha256-8da939b44fd5decd61867957038627f8c0cc584a9b8d1f563c6370af21856000","label":"certification-1","sequence":9,"parent":null},"live":null,"liveBefore":null},"receipt":90,"note":"One transaction created the version and updated test. The published version stayed the same."}
```

Three things differ from the SDK session above. The first version the Console creates also contains a starter type called `Subject`, so a new type can point at the playground's existing subjects with a `ref` attribute. Each new version starts from the one `test` points at, or from the latest version the Console can find when `test` points at nothing, and replaces the type you name together with its attribute definitions, so the other types carry over without being sent again. And when you leave the label empty, the Console makes one from the type name and a number, such as `certification-1`. If someone else creates a version while yours is being prepared, the tool builds yours again once on top of theirs, and a second clash is refused with `ConfigurationMoved`.

### Inspect and compare

The **Versions** tab on the **Configuration** page shows versions newest first, the versions selected by `test` and `live`, and the types each version contains. Its tool is `list_releases`, which keeps an older name for versions. The version list below shortens each ID to its first 15 characters.

```text
{"refs":{"test":{"id":"sha256-8da939b44fd5decd61867957038627f8c0cc584a9b8d1f563c6370af21856000","label":"certification-1","sequence":9,"parent":null},"live":null},"releases":[{"id":"sha256-8da939b4","label":"certification-1","types":["Certification","Subject"],"refs":["test"]}]}
```

`describe_entity_type` with `"ref": "test"` shows a type as the version on `test` defines it: its attributes, the rules generated from them, and for each rule whether the Console checks it on this database. **Compare** on an inactive version's row compares it with the published version. Give `list_releases` two configuration version IDs in `compare` to choose both versions. The result lists the same changes as `changesBetween`.

### Publish a version

**Publish version** on a version's row asks you to confirm. The dialog names the version new typed saves will use and the types it contains. Publishing is one tool call, `move_live`. Give it the configuration version ID as `versionId`. It also accepts `snapshotId`.

```text
{"before":null,"after":{"id":"sha256-8da939b44fd5decd61867957038627f8c0cc584a9b8d1f563c6370af21856000","label":"certification-1","sequence":9,"parent":null},"typesAfter":["Certification","Subject"],"receipt":91,"note":"New typed saves use the published version. Publishing calculates nothing."}
```

`move_live` refuses an ID that is not in the list with `UnknownRelease`, and a version that `live` already names with `AlreadyLive`. To publish a previously published version again, press **Publish this version again** on its row. The call is the same with that version's ID. The currently published version has no publish button.

### Create records

The type's own page has a **New Certification** button. Under **Valid from**, choose **a past date** and enter February 11, 2020 so the record is visible at the playground's default valid time. An agent calls `create_entity` with the values below. If you omit `validFrom`, the facts are valid from the current time. To see them in the playground, set **Valid** to that time or later.

```json
{
  "type": "Certification",
  "account": "deep-1",
  "validFrom": "2020-02-11",
  "attributes": {
    ":certification/name": "Forklift",
    ":certification/status": "valid",
    ":certification/expires": "2027-06-30"
  }
}
```

The reply includes the record ID, the version used and the receipt position.

```text
{"entity":"acct/deep-1/certification:00000000","number":0,"release":{"id":"sha256-8da939b44fd5decd61867957038627f8c0cc584a9b8d1f563c6370af21856000","label":"certification-1"},"receipt":92,"readbackMatches":true,"uniqueness":"not checked on this engine (gap G4)"}
```

The record now appears in the type's list, and opening it shows the three facts from February 11, 2020. These calls use the default valid time.

```console
$ tool list_entities '{"type":"Certification","account":"deep-1"}' | jq -c '.entities[] | {entity, present}'
{"entity":"acct/deep-1/certification:00000000","present":true}
$ tool read_entity '{"entity":"acct/deep-1/certification:00000000"}' \
    | jq -c '.facts[] | select(.attribute | startswith(":certification/")) | {attribute, value, validFrom}'
{"attribute":":certification/expires","value":"2027-06-30","validFrom":"2020-02-11T00:00:00.000Z"}
{"attribute":":certification/name","value":"Forklift","validFrom":"2020-02-11T00:00:00.000Z"}
{"attribute":":certification/status","value":"valid","validFrom":"2020-02-11T00:00:00.000Z"}
```

The Console numbers records within their type and account, so the first certification in `deep-1` is `acct/deep-1/certification:00000000`, with the account in the ID, unlike the REST routes above. Before it saves, it decodes each value against the version on `live`, with the same decoder the REST routes use, so an unlisted status is refused here too. It checks that a reference points at a record with current facts, and for a reference to any type other than `Subject` it also checks that the record is of that type; a reference to `Subject` only has to exist. It does not check `unique`. A type can have up to 40 attributes, but `create_entity` takes at most 20 in one call, so in 0.1 a type with more than 20 required attributes cannot be created through the Console. Each save records the version `live` named when it was made.

### Names the Console refuses

The Console checks names more strictly than the SDK, because its records share IDs and namespaces with the data the playground imported. These refusals come from `define_entity_type` before anything is written. The messages are quoted from the Console's source, because sending them needs the Console page:

| Code                 | When                                                                                                                                    | Message                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `InvalidInput`       | The type name is not PascalCase, or is longer than 64 characters.                                                                       | An entity type name is PascalCase, such as Review or VehicleCheck                                                                         |
| `Reserved`           | The type name is `Subject`.                                                                                                             | Subject is the starter type; its definition follows the loader's data                                                                     |
| `Reserved`           | The name's lowercase form is an ID prefix of the imported data: `Pl`, `Wk`, `I9`, `Sec`, `Doc`, `Page`, `Directory`.                    | Page would number its entities like the loader's page entities                                                                            |
| `InvalidInput`       | An attribute key is not a lowercase keyword made of letters, digits and hyphens.                                                        | :certification/issued_on: an attribute key is a lowercase keyword such as :review/outcome                                                 |
| `Reserved`           | An attribute key is `:subject/account` or `:subject/member`, or starts with `:_`, `:tenant/`, `:triplex`, `:f/`, `:db/` or `:console/`. | :subject/account: :subject/account, :subject/member and attributes beginning :\_, :tenant/, :triplex, :f/, :db/ or :console/ are reserved |
| `AttributeTypeFixed` | An attribute that exists asks for a different value type.                                                                               | :certification/expires already exists with another value type; in Triplex the attribute owns its type. Add a new attribute key.           |
| `UnknownType`        | A `ref` attribute points at a type that is not in the version.                                                                          | :certification/holder: refTarget Worker is not a type in the version, followed by the known types in parentheses                          |
| `InvalidInput`       | A type has no attributes, or more than 40. The tool's input check refuses this before the tool runs, with its own message.              | The input check's message about the `attributes` array                                                                                    |
| `InvalidInput`       | The same attribute key appears twice.                                                                                                   | :certification/name appears twice                                                                                                         |
| `InvalidInput`       | An `enumOf` attribute has no values, more than 64, or a value longer than 100 characters.                                               | :certification/status: an enum needs 1 to 64 values of 1 to 100 characters                                                                |

The row that catches newcomers is the third. `Page` and `Doc` are reasonable names for a type, and the Console refuses them because records of a type are numbered with its name as their ID prefix, and `page:` and `doc:` already belong to the imported records.

## SDK or Console

Every runtime action has an SDK route, but the Console adds checks and conveniences of its own. This table shows where each action lives in 0.1; read the right-hand column for what you would have to build yourself on the SDK route:

| Action                                       | SDK                                                                                                                                                      | Console                                                                                                                                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build a type from input                      | `EntityType.make` and the `Attribute` constructors. Checks the shape of names, an attribute used twice in one type, and property names the SDK reserves. | `define_entity_type`. Also checks reserved names and value types that change.                                                                                                                       |
| Create a version                             | `config.commit`. You pass every definition the version holds.                                                                                            | `define_entity_type`. Starts from the version on `test` (or the latest it can find when `test` is unset), replaces one type and its attribute definitions, and adds `Subject` if the base lacks it. |
| Inspect a version                            | `config.resolveRef` or `config.load`, then `ConfigApi.compile`                                                                                           | `list_entity_types` and `describe_entity_type`                                                                                                                                                      |
| Compare two versions                         | `InMemoryConfigStore.changesBetween`                                                                                                                     | `list_releases` with `compare`                                                                                                                                                                      |
| Publish, or publish an earlier version again | `config.setRef("live", id)`                                                                                                                              | `move_live`                                                                                                                                                                                         |
| Point a name of your own at a version        | `config.setRef` with any name                                                                                                                            | Not available: the Console uses `test` and `live` only                                                                                                                                              |
| Create records of the type                   | `EntityHttp` routes, or a save with `entityType` set                                                                                                     | `create_entity`, numbered within the account                                                                                                                                                        |
| List records of the type                     | `EntityHttp` routes                                                                                                                                      | `list_entities`, by number                                                                                                                                                                          |
| Remove a type                                | Commit a version without it                                                                                                                              | Not available                                                                                                                                                                                       |

Three limits apply to the SDK route on the 0.1 Datomic store. First, `config.load` and `config.resolveRef` read the whole configuration by entity type, and the store has no index for that, so the Console does not let them scan: it follows `test` and `live` back through their parents to find the IDs of the configuration records, then runs the same load with its reads limited to those IDs. Second, `EntityHttp` calls `resolveRef` on every request to `latest`, and saves with `enforce`, which has the cost described in [Manage entity types in code](/entity-types-in-code#when-to-manage-entity-types-in-code). We ran the REST routes on the in-memory store above; the playground does not run them, and they were not measured on Datomic in 0.1. Third, the REST routes' record IDs carry no account, so a host with several accounts has to add its own account check.

## The attribute catalogue on a field's first use

A new type usually brings attribute names the database has never seen. On a Datomic database created with the **attribute catalogue**, the store keeps a record of every attribute that has ever held a value. The first save that uses a new attribute writes its catalogue entry in the same commit, and that save is committed alone, even on a gateway configured to group saves, as [Path of a save](/architecture#path-of-a-save) describes. You do not have to do anything about it. Later saves of the same attribute can be grouped again, when the gateway's settings and the rest of each save allow it.

The catalogue matters for one decision you make when you define a type at runtime. An attribute can be added to the protected list only while it has never held a value, and the catalogue is the record the store checks. If a new type will hold a value that must be removable on request, such as a licence number, protect that attribute before the first certification with one is saved. That is possible only on a database with the per-account removal rule. [Protected fields and removal on request](/removal) explains the declaration and the `ProtectedAttributeHoldsValues` refusal you get when you are too late.

## Applying a policy to an account

The playground has one more action that works with configuration while it runs, and it is different from everything above. **Apply policy to account** selects a small policy for one account and stores an answer for every subject in it. The policy has a label and a `reviewStatus`, and the answer for a subject is `Review required` when the subject's status equals `reviewStatus`, and `Clear` otherwise. Its route keeps an older name, `/api/publish`. Keep the two words apart: publishing a version puts rules into use and calculates nothing, while applying a policy is the one action here that calculates and stores answers.

One run of the action does three things:

1. One commit creates a configuration version holding the playground's subject type and the account's policy, and moves the account's own name, `playground-deep-1` for `deep-1`, to it. The position of that commit is the **policy activation position**.
2. The reply returns at once with the answer for the one subject named in the request.
3. A background job then stores an answer for every subject in the account, the named one included, in batches of up to sixteen answers per commit. The position of the latest stored batch is the **last answer write position**, and you poll for it.

Every answer of a run is calculated from the facts at its policy activation position, however long the background job takes. The playground applied two policies to `deep-1` while it loaded. Here is the reply it kept from the second:

```console
$ api accounts '{}' | jq -c '.firstRelease | {label: .schema.label, policyRunId, activationPosition, lastAnswerWritePosition, receipt: .receipt.position, records, progress: .progress.state}'
{"label":"Circuit 2","policyRunId":"sha256-5d0d2ec0d94d5e98b57bff8c923fc097c9107de46ee61d6eb206bdb5a161e189-77","activationPosition":77,"lastAnswerWritePosition":78,"receipt":77,"records":[{"subjectId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"progress":"complete"}
```

`policyRunId` joins the configuration version ID and the policy activation position with a hyphen. `activationPosition` and the position in the receipt are both 77. `lastAnswerWritePosition` is 78. `Circuit 2` flags subjects that are `Active`, and subject 1 is `Review`, so its answer is `Clear`. The same reply records how long the first answer took and how far the background job got:

```console
$ api accounts '{}' | jq -c '.firstRelease | {firstAnswerMs: (.firstAnswerMs | floor), progress: (.progress | {state, written, total})}'
{"firstAnswerMs":41,"progress":{"state":"complete","written":16,"total":16}}
```

In this run the first answer came back after 41 milliseconds. That time varies by run. All 16 answers are stored. [Entity types and versions](/entity-types-and-versions#test-and-live) read the two activation commits, at positions 61 and 77, and the name `playground-deep-1` each of them moved. The feed also holds the commit of answers that follows each one:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":2}" | jq -c '.transactions[] | {position, actor, totalChanges}'; done
{"position":61,"actor":"triplex/config-store","totalChanges":87}
{"position":62,"actor":"playground-publish","totalChanges":16}
{"position":77,"actor":"triplex/config-store","totalChanges":14}
{"position":78,"actor":"playground-publish","totalChanges":16}
```

Positions 62 and 78 hold 16 answers each, one per subject of `deep-1`, written by the background job under the actor `playground-publish`. Each run's answers took one commit, because the account has exactly sixteen subjects.

The policy is a definition like any other, so it belongs to the database's one configuration. What ties it to `deep-1` is its key:

```console
$ for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, policy: first(.changes[] | select(.attribute == ":triplex/config-data" and .value.kind == "playground-policy") | {key: .value.key, attrs: .value.attrs})}'; done
{"position":61,"policy":{"key":"deep-1","attrs":{"label":"Circuit 1","reviewStatus":"Review"}}}
{"position":77,"policy":{"key":"deep-1","attrs":{"label":"Circuit 2","reviewStatus":"Active"}}}
```

This is the per-account pattern from [Which account a definition belongs to](#which-account-a-definition-belongs-to) in practice: one configuration for the database, a definition keyed by account, and a name per account that points at the version in use for it.

### Answers from both runs

The `release` action reads one subject's answer from a run; like `/api/publish`, its name is older than the names on this page. It takes the account, the subject and `policyRunId`. It also accepts `releaseId`. Ask for subject 1 under both runs; the first command takes the second run's ID from `accounts`, and the run before it is built from the feed:

```console
$ R2=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
$ api release "$(jq -c --arg r "$R2" '. + {policyRunId: $r}' <<<"$S")" | jq -c '{records, activationPosition, lastAnswerWritePosition, progress: (.progress | {state, written, total})}'
{"records":[{"subjectId":"acct/deep-1/pl:00000001","status":"Review","decision":"Clear"}],"activationPosition":77,"lastAnswerWritePosition":78,"progress":{"state":"complete","written":16,"total":16}}
$ R1=$(tool change_feed '{"after":60,"limit":1}' | jq -r '.transactions[0] | "\(.configSnapshot)-\(.position)"')
$ echo "$R1"
sha256-48a88ba91ad4ca3789bc76e646036bd8326f86d36e2516a0714b86b5583d089f-61
$ api release "$(jq -c --arg r "$R1" '. + {policyRunId: $r}' <<<"$S")" | jq -c '{label: .schema.label, records, activationPosition, lastAnswerWritePosition}'
{"label":"Circuit 1","records":[{"subjectId":"acct/deep-1/pl:00000001","status":"Review","decision":"Review required"}],"activationPosition":61,"lastAnswerWritePosition":62}
```

Same subject, same status, two answers. `Circuit 1` flags `Review`, so under it subject 1 is `Review required`. The second run did not overwrite the first run's answers; both stay readable, each with its own two positions.

Subject 2 shows what the policy activation position is for. Its answers under both runs come first, then the save that changed its status, then its status at position 77 and now:

```console
$ for r in "$R1" "$R2"; do api release "$(jq -c --arg r "$r" '. + {policyRunId: $r, subjectId: "acct/deep-1/pl:00000002"}' <<<"$S")" | jq -c '.records[0]'; done
{"subjectId":"acct/deep-1/pl:00000002","status":"Active","decision":"Clear"}
{"subjectId":"acct/deep-1/pl:00000002","status":"Active","decision":"Review required"}
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c '.records[] | select(.position == 85) | {position, status: [.changes[] | select(.attribute == ":subject/status") | {op, value: .value.value}]}'
{"position":85,"status":[{"op":"retract","value":"Active"},{"op":"assert","value":"Active"},{"op":"assert","value":"Review"}]}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002","position":77,"validAt":1581379200000}' | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":77,"status":["Active"]}
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":92,"status":["Review"]}
```

Subject 2 is `Review` today, but both answers say `Active`. The save at position 85 ended the `Active` interval and started a `Review` one, after both runs had read the account. The `earlier` read confirms that at position 77 the status was `Active`. A run reads every subject with a [pinned read](/pinned-reads) at its policy activation position, so all 16 answers describe one state of the account, even when the background job stores them later and saves keep arriving:

<svg role="img" viewBox="0 0 760 260" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Two policy runs for deep-1: activation at 61 and 77, answers stored at 62 and 78, and subject 2 changing to Review at 85, after both runs read it</title>
<text x="20" y="30" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="200" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">61</text>
<text x="240" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">62</text>
<text x="420" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">77</text>
<text x="460" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">78</text>
<text x="590" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">85</text>
<text x="680" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">92</text>
<line x1="200" y1="40" x2="200" y2="190" style="stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<line x1="420" y1="40" x2="420" y2="190" style="stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="20" y="73" style="font-size:13px;fill:var(--vp-c-text-1)">deep-1 policy</text>
<rect x="200" y="56" width="220" height="26" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.18;stroke:var(--vp-c-brand-1)"/>
<text x="310" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Circuit 1, flags Review</text>
<rect x="420" y="56" width="320" height="26" rx="4" style="fill:var(--vp-c-text-2);fill-opacity:0.14;stroke:var(--vp-c-text-2)"/>
<text x="580" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Circuit 2, flags Active</text>
<text x="20" y="123" style="font-size:13px;fill:var(--vp-c-text-1)">answers stored</text>
<circle cx="240" cy="118" r="7" style="fill:var(--vp-c-brand-1);fill-opacity:0.5;stroke:var(--vp-c-brand-1)"/>
<text x="252" y="123" style="font-size:13px;fill:var(--vp-c-text-1)">16 answers, read at 61</text>
<circle cx="460" cy="118" r="7" style="fill:var(--vp-c-text-2);fill-opacity:0.35;stroke:var(--vp-c-text-2)"/>
<text x="472" y="123" style="font-size:13px;fill:var(--vp-c-text-1)">16 answers, read at 77</text>
<text x="20" y="173" style="font-size:13px;fill:var(--vp-c-text-1)">subject 2 status</text>
<rect x="170" y="156" width="420" height="26" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="380" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<rect x="590" y="156" width="150" height="26" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2)"/>
<text x="665" y="174" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review</text>
<text x="20" y="215" style="font-size:13px;fill:var(--vp-c-text-2)">Each run read subject 2 at its activation position; the change at 85 came after both.</text>
<line x1="20" y1="240" x2="44" y2="240" style="stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="52" y="245" style="font-size:13px;fill:var(--vp-c-text-1)">policy activation position</text>
</svg>

Follow each dashed line down to the subject 2 row. Both cross it inside the `Active` bar, which is why both answers say `Active`. The answers are stored a commit later, at 62 and 78, but they were read at the dashed lines. The positions along the top are labels and not to scale.

### Refused requests

Two mistakes are common. Asking one account about another account's run is refused with HTTP 404, and so is a run ID that does not exist:

```console
$ api release "{\"accountId\":\"wide-2\",\"subjectId\":\"acct/wide-2/pl:00000001\",\"policyRunId\":\"$R2\"}" | jq -c '.error'
{"code":"ReleaseNotFound","message":"Choose a policy run from this account"}
```

The fix is to ask the account the run belongs to; its ID is in the account's own `accounts` reply or in the feed. The other mistake is a `reviewStatus` the playground does not use. It accepts only `Active` and `Review`, and checks this before anything runs, so the head does not move:

```console
$ api publish '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Pending"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.reviewStatus"}
$ api accounts '{}' | jq -c '{position}'
{"position":92}
```

Refused with HTTP 400, and the head is still 92. Two more refusals come from a valid request. HTTP 409 `PublishBusy` means another policy run, for any account, is still starting (from its first step until its reply is ready), or this account is still storing answers for its previous run; wait and send it again. And the playground keeps its list of runs in its own process: the two runs from startup come back after a restart, but a run of your own does not, and `release` then answers `ReleaseNotFound` for it, although its version and its stored answers stay in the database as facts.

### Polling a run of your own

On your own playground, name a subject, a label and a `reviewStatus`. This session starts the policy run after creating the certification at position 92.

```sh
OUT=$(api publish '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Review"}')
jq -c '{policyRunId, activationPosition, lastAnswerWritePosition, receipt: .receipt.position, records, progress}' <<<"$OUT"
```

```text
{"policyRunId":"sha256-7ea49eb86bf219dcd3ae5be6d0453a568a6ad63eef125dd3a2db805f3619e270-93","activationPosition":93,"lastAnswerWritePosition":null,"receipt":93,"records":[{"subjectId":"acct/deep-1/pl:00000001","status":"Active","decision":"Clear"}],"progress":{"state":"writing","written":0,"total":16}}
```

The reply has the same shape as the one `accounts` kept, with `progress.state` at `writing` and `written` at 0. The last answer write position is `null` until a batch is stored. Poll `release` with `policyRunId` until the state changes. This poll ran after all 16 answers were stored at position 94.

```console
$ R3=$(jq -r '.policyRunId' <<<"$OUT")
$ api release "$(jq -c --arg r "$R3" '. + {policyRunId: $r}' <<<"$S")" \
    | jq -c '{activationPosition, lastAnswerWritePosition, progress: (.progress | {state, written, total})}'
{"activationPosition":93,"lastAnswerWritePosition":94,"progress":{"state":"complete","written":16,"total":16}}
```

The table lists the three states and what each one tells you:

| `progress.state` | What it means                                                          |
| ---------------- | ---------------------------------------------------------------------- |
| `writing`        | The background job is running. `written` counts answers stored so far. |
| `complete`       | Every subject of the account has a stored answer.                      |
| `failed`         | The job stopped. `progress.error` names the error.                     |

## When to manage entity types at runtime

Choose this way when the definitions belong to someone other than your developers. A customer who defines its own certification types, an operator who adds a field to an inspection, or an agent that sets up a type for a task all need a new type in use the same minute, without a pull request and a deploy. The examples on this page showed what makes that safe: a version can be checked on `test` before it is in use, publishing it is one commit, publishing the earlier one again deletes nothing, and every record keeps the version it was saved under. They also showed the two changes to refuse or plan around: a new value type for an existing attribute, and replacing records under an older version that lacks one of their attributes.

Choose [Manage entity types in code](/entity-types-in-code) when your own team owns the definitions and wants them reviewed in pull requests and checked by the compiler. The two ways share one store and one configuration, so a host can do both: define its own core types in code, and let customers add theirs at runtime. If you do, have your deploy build each version from the version on `test` and replace only the types your code owns, as [Manage entity types in code](/entity-types-in-code#when-to-manage-entity-types-in-code) explains; a deploy that builds a version from its own list alone drops every type that was defined at runtime.

The certifications the Console creates get IDs such as `acct/deep-1/certification:00000000`, so inside the account they share the prefix `certification:`. [Accounts and IDs](/accounts) called a group of IDs with one prefix a kind, and the next page asks questions across every record of a kind at once, in [Questions across subjects](/questions).
