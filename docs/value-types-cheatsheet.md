---
description: The eight value types on one page, with the constructor, SDK value shape and refused values of each.
---

# Value types cheatsheet

These are the tables from [Value types](/value-types) with the examples taken out, for when you need to check a type quickly. The constructors come from `@triplex-build/triplex`.

## The eight types

| Type       | Constructor                              | SDK value shape                                                                                         | Use for                     |
| ---------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------- |
| `string`   | `string("Review")`                       | `{"type":"string","value":"Review"}`                                                                    | Text                        |
| `number`   | `number(0.5)`                            | `{"type":"number","value":0.5}`                                                                         | Measurements and ratios     |
| `integer`  | `integer(42n)` or `integer("42")`        | `{"type":"integer","value":"42"}`                                                                       | Exact whole numbers         |
| `boolean`  | `boolean(true)`                          | `{"type":"boolean","value":true}`                                                                       | Yes or no                   |
| `datetime` | `datetime(new Date())` or `datetime(ms)` | `{"type":"datetime","value":1578268800000}`                                                             | An instant                  |
| `ref`      | `ref(EntityId.make("..."))`              | `{"type":"ref","value":"acct/deep-1/directory"}`                                                        | A link to another record    |
| `json`     | `json({ a: 1 })`                         | `{"type":"json","value":{"a":1}}`                                                                       | A small structured document |
| `blob`     | `blob(hash, mimeType, size, filename?)`  | `{"type":"blob","value":"sha256-2f6a","mimeType":"application/pdf","size":48211,"filename":"form.pdf"}` | A description of a file     |

## Refused values by type

| Type       | Refused                                                                                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`   | Over 1,048,576 UTF-8 bytes, a NUL character, text that is not well-formed Unicode such as half of an emoji                                                                                                                                          |
| `number`   | `NaN`, infinity, negative zero                                                                                                                                                                                                                      |
| `integer`  | A JavaScript number, text not in the one standard form (leading zeros or a plus sign, such as `007`; `integer()` rewrites these for you), a value outside signed 64 bits                                                                            |
| `boolean`  | Anything other than `true` or `false`, including the text `"true"` and `null`                                                                                                                                                                       |
| `datetime` | An Invalid Date or any other value that is not finite, negative zero, outside the range of a JavaScript `Date`                                                                                                                                      |
| `ref`      | An empty ID, and the same limits as `string`                                                                                                                                                                                                        |
| `json`     | `undefined`, functions, symbols, `Date` and other class instances, `bigint`, cycles, `NaN`, infinity, negative zero, arrays with gaps, getters, properties that are not enumerable, keys or text the `string` rules refuse, nesting deeper than 128 |
| `blob`     | A size that is negative, negative zero, not a whole number or above 9,007,199,254,740,991, a `filename` property set to `undefined`, text fields outside the `string` limits                                                                        |
| Any        | `null` in place of the value object (`json(null)` is a JSON value and is fine), a type name outside the eight, or extra properties on the value object                                                                                              |

One refused value fails the whole save with `InvalidTripleError`, and nothing is stored. There is no decimal type in 0.1, so keep an amount as an `integer` of the smallest unit or as text.

## Attribute constructors and their stored types

These come from `@triplex-build/triplex/config`, and [Manage entity types in code](/entity-types-in-code#attributes) uses them to define a type.

| Attribute constructor | Stored type | Note                                                                                                      |
| --------------------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| `Attribute.text`      | `string`    |                                                                                                           |
| `Attribute.number`    | `number`    |                                                                                                           |
| `Attribute.integer`   | `number`    | A JavaScript whole number, exact up to 53 bits                                                            |
| `Attribute.int64`     | `integer`   | Exact across the signed 64-bit range                                                                      |
| `Attribute.boolean`   | `boolean`   |                                                                                                           |
| `Attribute.date`      | `string`    | Text in `YYYY-MM-DD` form. Only the pattern is checked, so check that the date exists in your application |
| `Attribute.instant`   | `datetime`  |                                                                                                           |
| `Attribute.enumOf`    | `string`    | One of a fixed list                                                                                       |
| `Attribute.ref`       | `ref`       | Names the target entity type                                                                              |

## Value types accepted by each surface

| Surface                   | Accepts                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SDK                       | All eight types                                                                                                                                                                                        |
| Playground `save` action  | Text for `:subject/note`, `:subject/role` and `:subject/status`                                                                                                                                        |
| Console `save_facts`      | On records without a type, text of 1 to 500 characters, and only on fields that hold text. Values decoded with the live version's type on records of a type you defined. Up to 20 attributes per call. |
| Protected write path      | `string` only                                                                                                                                                                                          |
| Questions across subjects | Conditions on text, reference, integer, number, date and boolean values                                                                                                                                |
