---
description: Every value type the store accepts, with a save and a read of each and the values it refuses.
---

# Value types

This page lists the eight value types, saves and reads one value of each, and shows what the store refuses. It builds on [Subjects and facts](/concepts), where a fact's value was described as typed.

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

A `blob` value describes a file. The store keeps the description, and the file's bytes live wherever the application puts them.

## Save and read one value of each type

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

Each value comes back with the type it was saved with. The store does not convert between types.

## Text and references are different types

A `ref` value points to another record by its ID. A `string` value that happens to contain an ID is text. In the playground, `:person/account` is a `ref` from the subject to `acct/deep-1/directory`.

The difference matters when you read. A read of a whole subject follows `ref` values to related records and does not follow text.

## An integer is exact, a number is not

Use `integer` when every digit matters, such as an identifier or a count of cents. JavaScript numbers lose whole-number precision above 9,007,199,254,740,991, so `integer` takes a `bigint` or decimal text and stores decimal text.

`integer` refuses a JavaScript number, and refuses a value outside the signed 64-bit range.

<<< @/snippets/guide/value-types.ts#integer

```text
TypeError: Exact integers require bigint or decimal text
RangeError: Signed 64-bit integer overflow
```

One limit applies to questions. The in-memory store's query language refuses `integer` values, and the Console's `query` tool evaluates them as numbers inside 53 bits.

## What the store refuses

A save checks every value before it writes anything. One refused value fails the whole save with `InvalidTripleError`.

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

The message names the store that refused the value. The in-memory store is `memory/kv`. The Datomic store that 0.1 runs on applies the same rules.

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

## What the playground API accepts

The playground's `save` action is narrower than the store. It accepts text for three fields of a subject, and `:person/status` accepts only `Active` or `Review`. [Saving facts](/saving-facts) uses it.

The Console's typed tools accept more. [Entity types and releases](/publish) defines a type whose attributes use these value types.

## Next

[Saving facts](/saving-facts) explains the save itself and the receipt it returns. The [value types cheatsheet](/value-types-cheatsheet) repeats this page as one table.
