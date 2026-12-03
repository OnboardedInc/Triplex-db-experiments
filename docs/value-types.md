---
description: The eight value types, with a small save and read of each, the reason each exists, and the values the store refuses.
---

# Value types

By the end of this page you will know the eight types a value can have, which one to pick for a given field, and what the store does when you hand it something it cannot keep exactly. The short version of the last part is that it refuses the save and stores nothing. That is deliberate. A fact store is only useful if what you read back is what you wrote.

Every value is a small object with a `type` and a `value`. The SDK exports one function per type from `@triplex-build/triplex` to build them. Here is the whole list, so you know where we are going. Look at the last column: what you store is always the type plus the value, never a bare value.

| Type       | Holds                                                 | Build it with                  | What gets stored                                 |
| ---------- | ----------------------------------------------------- | ------------------------------ | ------------------------------------------------ |
| `string`   | Text                                                  | `string("Review")`             | `{"type":"string","value":"Review"}`             |
| `number`   | A floating-point number                               | `number(0.5)`                  | `{"type":"number","value":0.5}`                  |
| `integer`  | An exact whole number in the signed 64-bit range      | `integer(42n)`                 | `{"type":"integer","value":"42"}`                |
| `boolean`  | `true` or `false`                                     | `boolean(true)`                | `{"type":"boolean","value":true}`                |
| `datetime` | An instant, in milliseconds since January 1, 1970 UTC | `datetime(new Date())`         | `{"type":"datetime","value":1578268800000}`      |
| `ref`      | The ID of another record                              | `ref(id)`                      | `{"type":"ref","value":"acct/deep-1/directory"}` |
| `json`     | A JSON document                                       | `json({ a: 1 })`               | `{"type":"json","value":{"a":1}}`                |
| `blob`     | A description of a file                               | `blob(hash, type, size, name)` | `{"type":"blob","value":"sha256-2f6a",...}`      |

We keep working on subject 1 from the last page. To keep the examples short, each one uses this small helper, which builds an assert operation for our subject:

<<< @/snippets/guide/value-types.ts#helpers

## Text and numbers

Start with the type you have already seen. `string("Review")` builds the value, and after a save the same thing comes back:

<<< @/snippets/guide/value-types.ts#string

```text
{ type: 'string', value: 'Review' }
{"type":"string","value":"Review"}
```

The first line is what the constructor returns and the second is what we read from the store. They match, type and all. The store never converts a value from one type to another, so a field you saved as text does not come back as a number because it happened to look like one.

A `number` is a JavaScript floating-point number, which is what you want for a measurement or a ratio:

<<< @/snippets/guide/value-types.ts#number

```text
{"type":"number","value":0.5}
```

## Exact integers

Floating-point numbers have a well-known problem with large whole numbers. Before we save anything, print one in plain JavaScript, first as a number and then as a `bigint`:

<<< @/snippets/guide/value-types.ts#precision

```text
9007199254740992
9007199254740993n
```

The first line is off by one. JavaScript numbers stop being exact above 9,007,199,254,740,991, and they do it silently. For a badge number, an account number or an amount in cents, that is a wrong value in your database with no error anywhere. This is why `integer` is a separate type. It takes a `bigint` or decimal text, and it stores decimal text, so every digit is kept:

<<< @/snippets/guide/value-types.ts#integer

```text
{"type":"integer","value":"9007199254740993"}
```

Because `integer` exists to be exact, it will not take a JavaScript number at all, not even a small one, and it will not take a value that does not fit in 64 bits:

<<< @/snippets/guide/value-types.ts#integer-refused

```text
TypeError: Exact integers require bigint or decimal text
RangeError: Signed 64-bit integer overflow
```

The first error is the one you will meet, usually the first time you write `integer(5)`. Write `integer(5n)` or `integer("5")` instead.

There is one limit to know about. The in-memory store's query language refuses `integer` values, and the Console's `query` tool evaluates them as numbers inside 53 bits. Saving and reading them is exact everywhere.

## Booleans and instants

`boolean` holds `true` or `false`. `datetime` holds an instant, and you can give it a `Date` or a number of milliseconds. We save one of each in the same save:

<<< @/snippets/guide/value-types.ts#boolean

```text
{"type":"boolean","value":true}
{"type":"datetime","value":1578268800000}
```

Notice that the `Date` came back as a number: `1578268800000` is January 6, 2020 at midnight UTC. An instant is stored as milliseconds, with no time zone attached, so two readers in different places read the same moment.

## References

A `ref` holds the ID of another record. You could store the same ID as text, and it is fair to ask what the difference is. Save both and look:

<<< @/snippets/guide/value-types.ts#ref

```text
{"type":"ref","value":"acct/deep-1/directory"}
{"type":"string","value":"acct/deep-1/directory"}
```

They look almost the same. The difference shows up when you read the whole subject. `reach` reads a record and everything it points to through `ref` values. Our subject points at the account's directory record, which has an `:account/name` fact of its own, so ask `reach` whether it found that fact:

<<< @/snippets/guide/value-types.ts#reach

```text
[ ':account/name' ]
```

It did, and it got there through the `ref`. The text copy of the same ID was not followed. So use `ref` when a fact means "this record is connected to that one", and `string` when the ID is only something to display. In the playground, `:person/account` is a `ref` from each subject to its account's directory record, and that is how one read can bring back a subject together with the records it belongs to.

## Documents and files

The last two types hold structured things. `json` holds a JSON document, for a small bundle of settings you always read together. `blob` describes a file:

<<< @/snippets/guide/value-types.ts#json

```text
{"type":"json","value":{"shifts":["day","night"],"remote":false}}
{"type":"blob","value":"sha256-2f6a","mimeType":"application/pdf","size":48211,"filename":"form.pdf"}
```

Look at the `blob`. It holds a hash, a media type, a size and a file name, and no bytes. The store keeps the description, and your application keeps the file's bytes wherever it keeps files. That keeps large uploads out of the fact store while still recording, with history, which file a subject had and when.

## Refused values

Now for what goes wrong. `NaN` is a legal JavaScript number, and it is easy to produce one by accident with a division. Try to save it:

<<< @/snippets/guide/value-types.ts#refused

```text
InvalidTripleError - Value is outside memory/kv's exact storage domain
```

The save fails with `InvalidTripleError`. The message names the store that refused the value: `memory/kv` is the in-memory store, and the Datomic store that 0.1 runs on applies the same rules under its own name.

This is the part that usually surprises people: one bad value refuses the whole save, including the good facts next to it. Here a valid nickname shares a save with a code that contains a NUL character:

<<< @/snippets/guide/value-types.ts#whole-save

```text
InvalidTripleError
undefined
```

The save failed and the nickname is `undefined`: it was never stored. A save is all or nothing, so you never end up with half a form saved. We look at saves properly on the next page.

A few more values the store refuses, each for the same reason, that it could not give you back exactly what you sent:

<<< @/snippets/guide/value-types.ts#more-refused

```text
negative zero -> InvalidTripleError
integer as a JS number -> InvalidTripleError
JSON with undefined -> InvalidTripleError
blob with a negative size -> InvalidTripleError
a type that does not exist -> InvalidTripleError
```

Here is the full list by type. Read down the right-hand column for anything your own data might contain:

| Type       | Refused                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `string`   | Text over 1,048,576 bytes in UTF-8, text with a NUL character, text that is not well-formed Unicode |
| `number`   | `NaN`, infinity and negative zero                                                                   |
| `integer`  | A JavaScript number, text that is not a plain decimal such as `007`, a value outside signed 64 bits |
| `datetime` | A value that is not finite, negative zero, or outside the range of a JavaScript `Date`              |
| `ref`      | The same limits as `string`                                                                         |
| `json`     | `undefined`, functions, cycles, `NaN`, negative zero, arrays with gaps, nesting deeper than 128     |
| `blob`     | A size that is negative or not a whole number, or text fields outside the `string` limits           |
| Any        | A type name outside the eight, or extra properties on the value object                              |

You may have noticed there is no decimal type. In 0.1, store an amount as an `integer` of the smallest unit, such as cents, or as text.

## What the playground and the Console accept

The SDK takes all eight types. The other two ways in are narrower, and it helps to know that before the next page. The playground's `save` action only takes text for three fields of a subject, and `:person/status` must be `Active` or `Review`. The Console's typed tools take more, once you have defined a type for them to check against, which we do in [Entity types and releases](/publish).

The [value types cheatsheet](/value-types-cheatsheet) has the tables from this page on their own. Now that we know what a value can be, we can look closely at the save that stores it, in [Saves and receipts](/saves-and-receipts).
