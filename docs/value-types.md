---
description: Every value type the store accepts, with a save and a read of each and the values it refuses.
---

# Value types

This page lists the eight value types, shows a save and a read of one value of each type, and lists the values that the store refuses. It follows [Subjects and facts](/concepts), which described a fact's value as typed.

## The eight types

Every value is an object with a `type` and a `value`. The SDK exports one constructor function per type from `@triplex-build/triplex`.

| Type       | Holds                                                    | Constructor                    | Stored as                                        |
| ---------- | -------------------------------------------------------- | ------------------------------ | ------------------------------------------------ |
| `string`   | Text                                                     | `string("Review")`             | `{"type":"string","value":"Review"}`             |
| `number`   | A floating-point number                                  | `number(0.5)`                  | `{"type":"number","value":0.5}`                  |
| `integer`  | An exact whole number in the signed 64-bit range         | `integer(42n)`                 | `{"type":"integer","value":"42"}`                |
| `boolean`  | `true` or `false`                                        | `boolean(true)`                | `{"type":"boolean","value":true}`                |
| `datetime` | An instant, in milliseconds since January 1, 1970 UTC    | `datetime(new Date())`         | `{"type":"datetime","value":1578268800000}`      |
| `ref`      | The ID of another record                                 | `ref(id)`                      | `{"type":"ref","value":"acct/deep-1/directory"}` |
| `json`     | A JSON document                                          | `json({ a: 1 })`               | `{"type":"json","value":{"a":1}}`                |
| `blob`     | A pointer to a file: its hash, media type, size and name | `blob(hash, type, size, name)` | `{"type":"blob","value":"sha256-2f6a",...}`      |

A `blob` value describes a file. The store saves the description, and the application stores the file's bytes elsewhere.

## A save and a read of each type

The example saves eight facts on one subject in one save and reads them back.

<<< @/snippets/guide/value-types.ts#save

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/value-types.ts
```

```text
:person/account {"type":"ref","value":"acct/deep-1/directory"}
:person/badge-number {"type":"integer","value":"9007199254740993"}
:person/form {"type":"blob","value":"sha256-2f6a","mimeType":"application/pdf","size":48211,"filename":"form.pdf"}
:person/name {"type":"string","value":"Vexari 03EWC01"}
:person/preferences {"type":"json","value":{"shifts":["day","night"],"remote":false}}
:person/score {"type":"number","value":0.5}
:person/started-at {"type":"datetime","value":1578268800000}
:person/verified {"type":"boolean","value":true}
```

Each value is returned with the type that it was saved with. The store does not convert a value from one type to another.

## Text and references

A `ref` value points to another record by its ID. A `string` value that contains an ID is text. In the playground, `:person/account` is a `ref` from the subject to `acct/deep-1/directory`.

The difference affects reads. A read of a whole subject includes the records that its `ref` values point to, and it does not include a record whose ID appears only in text.

## Exact integers and floating-point numbers

Use `integer` for a whole number that must be stored exactly, such as an identifier or a count of cents. JavaScript numbers lose whole-number precision above 9,007,199,254,740,991, so `integer` takes a `bigint` or decimal text and stores decimal text.

The `integer` constructor refuses a JavaScript number, and it refuses a value outside the signed 64-bit range.

<<< @/snippets/guide/value-types.ts#integer

```text
TypeError: Exact integers require bigint or decimal text
RangeError: Signed 64-bit integer overflow
```

Queries handle `integer` values with two limits. The in-memory store's query language refuses `integer` values, and the Console's `query` tool evaluates them as numbers inside 53 bits.

## Refused values

The store checks every value in a save before it writes anything. If the store refuses one value, the whole save fails with `InvalidTripleError`.

<<< @/snippets/guide/value-types.ts#refused

```text
not a number -> InvalidTripleError Value is outside memory/kv's exact storage domain
negative zero -> InvalidTripleError Value is outside memory/kv's exact storage domain
integer as a JS number -> InvalidTripleError Value is outside memory/kv's exact storage domain
text with a NUL character -> InvalidTripleError Value is outside memory/kv's exact storage domain
JSON with undefined -> InvalidTripleError Value is outside memory/kv's exact storage domain
blob with a negative size -> InvalidTripleError Value is outside memory/kv's exact storage domain
unknown type -> InvalidTripleError Value is outside memory/kv's exact storage domain
```

The message contains the name of the store that refused the value. The name of the in-memory store is `memory/kv`. The Datomic store that 0.1 runs on applies the same rules.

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

There is no decimal type in 0.1. Store an amount as an `integer` of the smallest unit or as text.

## Value types that the playground API accepts

The playground's `save` action accepts fewer values than the store. It accepts text for three fields of a subject, and `:person/status` accepts only `Active` or `Review`. The `save` action is used in [Saves and receipts](/saves-and-receipts).

The Console's typed tools accept more value types. An entity type whose attributes use these value types is defined in [Entity types and releases](/publish).

## Next page

The next page is [Saves and receipts](/saves-and-receipts). It explains a save and the receipt that a save returns. The [value types cheatsheet](/value-types-cheatsheet) contains the tables from this page without the examples.
