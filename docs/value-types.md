---
description: The eight value types, which one to pick for a field, how to read each one back in TypeScript, and the values the store refuses before it stores anything.
---

# Value types

Every value we read on the last page came back looking like text, even the progress count that is really an integer. A value can have one of eight types, and by the end of this page you will know which one to pick for a field, how to read each one back in TypeScript, and which values the store refuses. The last part matters from your first form submission onwards, because one refused value fails the whole save.

Here is the main difference from what you may be used to. In a SQL table the column decides the type, and the database converts what you send to fit it. In Triplex each value carries its own type, and the store does not convert a value to fit a column. What you read back has the type and the content you saved, and a value the store cannot keep exactly is refused instead of being rounded or trimmed. Two details on this page come close to a conversion, and we point each one out when we get to it: the `integer()` constructor writes decimal text in one standard form, and the Datomic store keeps a JSON document's keys in sorted order.

## Value types in the playground data

Start with a playground record that holds more than text. Subject 1's first task keeps a link to the form it uses, a status, a start date and a progress count. The Console's `read_entity` tool returns each fact with its type, and we can call it with the `tool` function from the [Introduction](/getting-started):

```console
$ tool read_entity '{"entity":"acct/deep-1/pl:00000001/placement:1/task:1"}' \
    | jq -c '.facts[] | {attribute, type, value}'
{"attribute":":task/form","type":"ref","value":"acct/deep-1/form:00000001"}
{"attribute":":task/progress-denominator","type":"integer","value":"6"}
{"attribute":":task/progress-numerator","type":"integer","value":"6"}
{"attribute":":task/started-on","type":"string","value":"2020-01-06"}
{"attribute":":task/status","type":"string","value":"completed"}
```

That is five facts with three types between them. `:task/form` is a `ref`, which links this task to another record. The two progress counts are `integer` values, and they arrive as the text `"6"` rather than the number 6; the section on exact integers explains why. The start date is a `string`, and the section on instants explains why a date without a time is best kept as text.

Now ask the playground API for the same record:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001/placement:1/task:1") | {attribute, value}'
{"attribute":":task/form","value":"acct/deep-1/form:00000001"}
{"attribute":":task/progress-denominator","value":"6"}
{"attribute":":task/progress-numerator","value":"6"}
{"attribute":":task/started-on","value":"2020-01-06"}
{"attribute":":task/status","value":"completed"}
```

The values are the same and the types are gone. The API's `current` action returns bare values, which is convenient for showing a record on screen, but from this reply you cannot tell that `"6"` is a number and `"2020-01-06"` is text. When the type matters, read through the Console tools or the SDK. Most of the rest of this page uses the SDK.

## Typed values in the SDK

In the SDK every value is a small object with a `type` and a `value`. `@triplex-build/triplex` exports one function per type to build them. Here are all eight, so you know where the page is going. The second column is the one to read when you are choosing a type for a field:

| Type       | Pick it for                                                 | Build it with                                | SDK value shape                                  |
| ---------- | ----------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------ |
| `string`   | Names, codes, notes, and calendar dates such as 2020-01-06  | `string("Review")`                           | `{"type":"string","value":"Review"}`             |
| `number`   | Measurements and ratios, where a tiny rounding error is OK  | `number(0.5)`                                | `{"type":"number","value":0.5}`                  |
| `integer`  | Counts, account numbers and money in cents, kept exactly    | `integer(42n)`                               | `{"type":"integer","value":"42"}`                |
| `boolean`  | Yes or no                                                   | `boolean(true)`                              | `{"type":"boolean","value":true}`                |
| `datetime` | A moment, such as when a form was signed                    | `datetime(new Date("2020-01-06T00:00:00Z"))` | `{"type":"datetime","value":1578268800000}`      |
| `ref`      | A link to another record                                    | `ref(id)`                                    | `{"type":"ref","value":"acct/deep-1/directory"}` |
| `json`     | A small bundle of settings that you always read together    | `json({ a: 1 })`                             | `{"type":"json","value":{"a":1}}`                |
| `blob`     | A description of a file whose bytes you keep somewhere else | `blob(hash, type, size, name)`               | `{"type":"blob","value":"sha256-2f6a",...}`      |

All the SDK examples on this page run in one in-memory session, as on the last page, and most of them are about subject 1. Two small helpers keep them short. `fact` builds an assert operation for subject 1 (or for another subject if you pass one), and `show` prints every value an attribute has on a subject:

<<< @/snippets/guide/value-types.ts#helpers

Because the type travels with the value, two values that print the same are different values when their types differ. To see that, save the text `"5"` as subject 1's badge and the integer 5 as subject 2's badge. Then search for the integer with `match`, which returns every fact that fits a pattern:

<<< @/snippets/guide/value-types.ts#same-five

```text
[ 'acct/deep-1/pl:00000002' ]
```

Only subject 2 comes back. In a SQL table with an integer column, the text `'5'` would have been converted to the number 5 on the way in, and both rows would match. Here a search finds only values of the type you asked for. For codes and IDs that is the behaviour you want, because `"007"` and `7` are not the same badge.

You might wonder whether anything stops one attribute from holding a number on one subject and text on another. Nothing does at this level. Save both and list every `:subject/score` in the store:

<<< @/snippets/guide/value-types.ts#no-column-type

```text
acct/deep-1/pl:00000001 {"type":"number","value":0.5}
acct/deep-1/pl:00000002 {"type":"string","value":"half"}
```

Both saves were accepted. An attribute has no type of its own until you give it one. That leaves room while a data model is still changing, but most of the time you want one type per field. An entity type declares the value type of each attribute, and you use it to check values before they reach a save: its typed helpers make TypeScript refuse a value of the wrong type, and its decoder checks input that arrives while the program runs. A plain `transact` call like the ones on this page is not checked against any type, so that check belongs in the code that builds the save. We define an entity type in [Entity types and versions](/entity-types-and-versions), and [Manage entity types in code](/entity-types-in-code#what-a-checked-save-checks) lists which checks happen where.

## Text

`string` is the type you have already met. Build one, save it and read it back:

<<< @/snippets/guide/value-types.ts#string

```text
{ type: 'string', value: 'Review' }
{"type":"string","value":"Review"}
```

The first line is what `string("Review")` returns, and the second is what the store gave back after the save. They are identical, type included.

The store compares text exactly, character for character. Depending on its collation, a SQL database may treat `review` and `Review` as equal, or ignore a trailing space. Triplex does neither. Search for our subject's status three ways:

<<< @/snippets/guide/value-types.ts#text-exact

```text
"Review" 1
"review" 0
"Review " 0
```

Only the exact text finds the subject. That makes a search easy to predict, and it also means the store will not clean up input for you. If statuses or names are typed by hand, trim them and settle on one spelling before you save.

Exact comparison goes one step further than you might expect. An accented letter such as `é` can be written in Unicode as one character, or as a plain `e` followed by a combining accent. Both look the same on screen, and they are different text. Save the one-character form, then search with the two-character form, before and after normalising it:

<<< @/snippets/guide/value-types.ts#text-normalize

```text
José José false
5 characters -> 0 found
4 characters -> 1 found
```

The two names print the same, but JavaScript says they are not equal, and the search with five characters finds nothing. After `normalize("NFC")` turns the accent into one character, the search finds the subject. Text copied from different programs can arrive in either form, so if you search on names, call `.normalize("NFC")` on text before you save it and before you search with it.

Text has a size limit, and it is counted in bytes, not characters. A value can be up to 1,048,576 bytes once it is encoded as UTF-8. The `attempt` helper below saves one value about subject 3 and prints whether the store accepted it. We use it for the rest of the page to try values without stopping the session:

<<< @/snippets/guide/value-types.ts#attempt

Now try the limit from both sides:

<<< @/snippets/guide/value-types.ts#text-limit

```text
1,048,576 letters a -> saved
1,048,577 letters a -> InvalidTripleError
524,289 letters é -> InvalidTripleError
an emoji -> saved
a NUL character -> InvalidTripleError
half of an emoji -> InvalidTripleError
```

The third line is the one to remember. `é` takes two bytes in UTF-8, so 524,289 of them is 1,048,578 bytes, over the limit, even though it is only half as many characters as the text that was accepted. If you check the length of user input with `.length`, you are counting the wrong thing; `new TextEncoder().encode(text).length` gives you the bytes. Emoji and any other well-formed Unicode text are fine. The NUL character (code point 0) is refused on every store, because some stores, PostgreSQL among them, cannot keep it in text.

The last line is a mistake you can make without noticing. JavaScript keeps an emoji as two code units, and `"😀".slice(0, 1)` keeps only the first, which is not a character at all. This is what happens when you shorten text with `.slice` to fit a length limit and the cut lands inside an emoji. The store refuses the broken text instead of keeping it. To shorten text safely, cut whole characters: `Array.from(text).slice(0, 160).join("")`.

## Floating-point numbers

A `number` is an ordinary JavaScript number, which is a 64-bit floating-point value. Use it for measurements and ratios, such as the score we saved for subject 1:

<<< @/snippets/guide/value-types.ts#number

```text
{"type":"number","value":0.5}
0.30000000000000004
```

The second line is plain JavaScript and has nothing to do with the store: `0.1 + 0.2` is not exactly `0.3` in floating point. The store keeps a `number` exactly as JavaScript holds it, so that small error is saved and read back unchanged. For a score it does not matter. For money it does, and the section on exact integers shows what to use instead.

The mistake you are most likely to make with numbers is saving one that is not a number at all. An average of an empty list is `0 / 0`, which JavaScript calls `NaN`:

<<< @/snippets/guide/value-types.ts#number-average

```text
NaN
average of no scores -> InvalidTripleError
```

A PostgreSQL `double precision` column accepts `NaN`, and every sum or average that includes it becomes `NaN` too. The store refuses the save instead, so the problem shows up in the code that produced it. The fix is in your code: decide what an average of nothing means for your application, and save that or save nothing.

Two other values are refused for the same reason, that they cannot be stored and read back exactly. Division by zero gives infinity, and rounding a small negative number gives negative zero, which JavaScript keeps apart from zero:

<<< @/snippets/guide/value-types.ts#number-edges

```text
1 / 0 -> InvalidTripleError
Math.round(-0.4) -> InvalidTripleError
Number.MAX_VALUE -> saved
```

Every other finite number is accepted, including the largest one JavaScript has. If you round values before saving them, add `|| 0` after the rounding: `Math.round(-0.4) || 0` is an ordinary `0`.

## Exact integers

Floating-point numbers have a well-known problem with large whole numbers. Before we save anything, print one in plain JavaScript, first as a number and then as a `bigint`:

<<< @/snippets/guide/value-types.ts#precision

```text
9007199254740992
9007199254740993n
```

The first line is off by one. Above 9,007,199,254,740,991, JavaScript numbers can no longer hold every whole number, so a number such as 9,007,199,254,740,993 is rounded to a neighbour without any error, before Triplex ever sees it. For a badge number, an account number or an amount in cents, that is a wrong value in your database with no error anywhere. This is why `integer` is a separate type. It takes a `bigint` or decimal text and stores decimal text, so every digit is kept:

<<< @/snippets/guide/value-types.ts#integer

```text
{"type":"integer","value":"9007199254740993"}
```

That is why the playground's progress counts came back as `"6"`: an integer always travels as text. When you read one and want to do arithmetic, turn the text into a `bigint` first:

<<< @/snippets/guide/value-types.ts#integer-arithmetic

```text
9007199254740994n
```

The `if` checks the type before using the value. TypeScript requires that check before you can treat the value as text, because until then it only knows the value is one of the eight types, or a removed value with no content at all. We come back to this in the section on reading values in TypeScript.

Because `integer` exists to be exact, its constructor will not take a JavaScript number at all, not even a small one, and it will not take a value that does not fit in a signed 64-bit integer:

<<< @/snippets/guide/value-types.ts#integer-refused

```text
TypeError: Exact integers require bigint or decimal text
RangeError: Signed 64-bit integer overflow
```

You will meet the first error the first time you write `integer(5)`. By the time a JavaScript number reaches the constructor, it may already have lost digits, so the constructor does not try to guess. Write `integer(5n)` or `integer("5")` instead. Both errors are thrown by the constructor in your own code, before any save starts.

The constructor also rewrites decimal text in its one standard form, so `"007"` becomes `"7"` and `"+42"` becomes `"42"`. A value built without the constructor is not rewritten. Here a value arrives as JSON in a request body, as it would from a form in your application:

<<< @/snippets/guide/value-types.ts#integer-text

```text
{ type: 'integer', value: '7' } { type: 'integer', value: '42' }
007 from a request body -> InvalidTripleError
```

The store accepts exactly one way of writing each integer, without leading zeros or a plus sign, so that two equal integers are always the same text. When values come from outside your code, pass them through `integer()` before you save them.

There is no decimal type in 0.1. To keep money exact, store the amount as an `integer` of the smallest unit, so $19.99 is 1999 cents:

<<< @/snippets/guide/value-types.ts#money

```text
{"type":"integer","value":"1999"}
```

Two limits apply outside saving and reading. The Console's `query` tool converts integers to JavaScript numbers to run a query, and it refuses a subject that holds an integer too large for that. And if you define attributes with entity types, `Attribute.integer` stores a `number`; the attribute constructor for the exact `integer` type is `Attribute.int64`. [Manage entity types in code](/entity-types-in-code#attributes) has the full list of constructors.

## Booleans

`boolean` holds `true` or `false`. The trouble with booleans is usually the input they come from. Save one, and then try the value as it often arrives from an HTML form or a query string, as the text `"true"`:

<<< @/snippets/guide/value-types.ts#boolean

```text
{"type":"boolean","value":true}
"true" from a request body -> InvalidTripleError
```

The store does not read `"true"` as `true`, for the same reason it does not read `"5"` as 5. Convert the input in your code, with something like `value === "true"`, and pass the result to `boolean()`.

You might reach for a third value, the way a nullable column in SQL uses `NULL` for "nobody has answered yet". There is no third value, and no type has a `null` of its own. (A `json` value can be `null` or contain `null`, but then it is a stored JSON value, not an empty field.) A subject that has no answer has no fact. Save `false` for subject 2, leave subject 3 alone, and read all three:

<<< @/snippets/guide/value-types.ts#boolean-absent

```text
acct/deep-1/pl:00000001 [ true ]
acct/deep-1/pl:00000002 [ false ]
acct/deep-1/pl:00000003 []
null from a request body -> InvalidTripleError
```

Subject 1 says yes, subject 2 says no, and subject 3 has no `:subject/verified` fact at all. That empty list is how "not known" looks in Triplex, for every type, and a `null` sent in place of a value is refused. So a screen that shows a yes-or-no field has three cases to draw: yes, no and not answered. Taking a field back to "not answered" means withdrawing its fact, which the next page covers.

## Instants

`datetime` holds a moment in time. You can give it a `Date` or a number of milliseconds since January 1, 1970 UTC, and it stores the number:

<<< @/snippets/guide/value-types.ts#datetime

```text
{"type":"datetime","value":1578303000000}
```

The `Date` went in and a number came out. An instant has no time zone attached, so readers anywhere in the world read the same moment, and each of them can show it in their own time zone. To get a `Date` back, pass the number to `new Date`:

<<< @/snippets/guide/value-types.ts#datetime-read

```text
2020-01-06T09:30:00.000Z
```

You might wonder about moments before 1970, since the number counts from then. They are negative numbers, and they are accepted like any other:

<<< @/snippets/guide/value-types.ts#datetime-1969

```text
{ type: 'datetime', value: -14182980000 }
July 20, 1969 -> saved
```

The mistake to look for is a date that failed to parse. JavaScript does not throw when it cannot read a date string. It returns an Invalid Date, whose time is `NaN`:

<<< @/snippets/guide/value-types.ts#datetime-invalid

```text
NaN
next Tuesday -> InvalidTripleError
```

The store refuses it, as it refused the `NaN` number. Without that check, a form with a mistyped date would save a moment that does not exist.

Now for why the playground keeps its start dates as text. A start date is a day on a calendar, not a moment. If you store it as a `datetime`, you have to pick a moment for it, and midnight UTC is the usual choice, which is what `new Date("2020-01-06")` gives you. Print the stored number, then show the day it falls on in two time zones:

<<< @/snippets/guide/value-types.ts#calendar-date

```text
1578268800000
January 6, 2020 | January 5, 2020
```

A reader in Los Angeles sees the day before. The stored value is one point in time, and this diagram puts it on both calendars:

<svg role="img" viewBox="0 0 780 220" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The stored value 1578268800000 is midnight UTC on January 6, 2020. On the UTC calendar it falls on January 6. On the Los Angeles calendar, eight hours behind, it falls at 4:00 pm on January 5.</title>
<text x="460" y="24" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-brand-1)">stored value 1578268800000</text>
<text x="150" y="75" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-1)">UTC</text>
<rect x="160" y="50" width="300" height="40" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="310" y="75" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">January 5</text>
<rect x="460" y="50" width="300" height="40" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="610" y="75" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">January 6</text>
<text x="150" y="135" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-1)">Los Angeles</text>
<rect x="160" y="110" width="500" height="40" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="410" y="135" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">January 5</text>
<rect x="660" y="110" width="100" height="40" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="710" y="135" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">January 6</text>
<line x1="460" y1="34" x2="460" y2="162" style="stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="460" y="186" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">midnight UTC is 4:00 pm on January 5 in Los Angeles</text>
<text x="460" y="208" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">each calendar starts January 6 at its own midnight</text>
</svg>

Look at where the vertical line crosses each row. On the UTC calendar it is the first moment of January 6. Los Angeles is eight hours behind, so on its calendar the same moment is 4:00 pm on January 5. That is the classic off-by-one-day bug, and it comes from storing a day as a moment. So use `datetime` for moments, such as when a form was signed or when a check ran, and use a `string` in `YYYY-MM-DD` form for calendar days, as the playground does with `:task/started-on`. `YYYY-MM-DD` text also sorts in date order.

A `datetime` value is part of what a fact says, like any other value. It is separate from the times every fact carries about when it applies and when it was recorded. Those have their own page, [Valid time and record time](/valid-time-and-record-time).

## References

A `ref` holds the ID of another record. You could store the same ID as text, and it is fair to ask what the difference is. Save both and look:

<<< @/snippets/guide/value-types.ts#ref

```text
{"type":"ref","value":"acct/deep-1/directory"}
{"type":"string","value":"acct/deep-1/directory"}
```

They look almost the same. The difference shows up when you read the whole subject. `reach` reads a record and follows its `ref` values to the records they point to, all at one position. Our subject points at the account's directory record, which has an `:account/name` fact of its own, so we ask `reach` whether it found that fact:

<<< @/snippets/guide/value-types.ts#reach

```text
[ ':account/name' ]
```

It did, and it got there through the `ref`. The text copy of the same ID was not followed. So use `ref` when a fact means "this record is connected to that one", and `string` when the ID is only something to display.

`reach` keeps following references from the records it finds, so one read can cover a chain of records. On Datomic the gateway answers a graph in one request as long as it stays within the gateway's budget of 5,000 records and a limit on rows. For a larger graph the gateway declines, and the SDK reads the graph level by level at the same position instead, so you get the same answer in more requests. The playground's tasks show this. The Console's `read_subject` tool reads the same way, so ask it for the task we read at the start of the page:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001/placement:1/task:1"}' \
    | jq -c '.facts[] | {entity, attribute, type, value}'
{"entity":"directory","attribute":":account/name","type":"string","value":"Quorvex 1"}
{"entity":"directory","attribute":":account/test","type":"boolean","value":true}
{"entity":"form:00000001","attribute":":form/account","type":"ref","value":"acct/deep-1/directory"}
{"entity":"form:00000001","attribute":":form/name","type":"string","value":"Circuit 1"}
{"entity":"form:00000001","attribute":":form/version","type":"integer","value":"1"}
{"entity":"pl:00000001/placement:1/task:1","attribute":":task/form","type":"ref","value":"acct/deep-1/form:00000001"}
{"entity":"pl:00000001/placement:1/task:1","attribute":":task/progress-denominator","type":"integer","value":"6"}
{"entity":"pl:00000001/placement:1/task:1","attribute":":task/progress-numerator","type":"integer","value":"6"}
{"entity":"pl:00000001/placement:1/task:1","attribute":":task/started-on","type":"string","value":"2020-01-06"}
{"entity":"pl:00000001/placement:1/task:1","attribute":":task/status","type":"string","value":"completed"}
```

The Console shortens each record ID by leaving off the `acct/deep-1/` part. We asked for one record and got three back, ten facts in all. This diagram shows how the read got from one to the next:

<svg role="img" viewBox="0 0 780 230" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>One read from task 1 follows two references: from the task to its form, and from the form to the account's directory record.</title>
<defs><marker id="vt-ref-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-brand-1)"/></marker></defs>
<rect x="10" y="20" width="220" height="130" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="120" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">task:1</text>
<text x="22" y="76" style="font-size:13px;fill:var(--vp-c-brand-1)">:task/form (ref)</text>
<text x="22" y="96" style="font-size:13px;fill:var(--vp-c-text-1)">= form:00000001</text>
<text x="22" y="124" style="font-size:13px;fill:var(--vp-c-text-2)">and 4 more facts</text>
<rect x="280" y="20" width="220" height="130" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="390" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">form:00000001</text>
<text x="292" y="76" style="font-size:13px;fill:var(--vp-c-brand-1)">:form/account (ref)</text>
<text x="292" y="96" style="font-size:13px;fill:var(--vp-c-text-1)">= directory</text>
<text x="292" y="124" style="font-size:13px;fill:var(--vp-c-text-2)">and 2 more facts</text>
<rect x="550" y="20" width="220" height="130" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="660" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">directory</text>
<text x="562" y="76" style="font-size:13px;fill:var(--vp-c-text-1)">:account/name</text>
<text x="562" y="96" style="font-size:13px;fill:var(--vp-c-text-1)">= Quorvex 1</text>
<text x="562" y="124" style="font-size:13px;fill:var(--vp-c-text-2)">and 1 more fact</text>
<line x1="232" y1="86" x2="276" y2="86" marker-end="url(#vt-ref-arrow)" style="stroke:var(--vp-c-brand-1);stroke-width:2"/>
<line x1="502" y1="86" x2="546" y2="86" marker-end="url(#vt-ref-arrow)" style="stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="254" y="76" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">ref</text>
<text x="524" y="76" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">ref</text>
<text x="390" y="190" text-anchor="middle" style="font-size:14px;fill:var(--vp-c-text-1)">One read_subject call from task:1: 3 records, 10 facts</text>
<text x="390" y="214" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Text values such as :task/started-on = 2020-01-06 are not followed</text>
</svg>

Follow the arrows marked `ref`. Each one is a `ref` fact, and the read went along it to the next record. The task's text facts, such as its start date, stay where they are. That is why the playground keeps the link from a task to its form as a `ref`: a read that follows references, such as this `read_subject` call or the SDK's `reach`, gets the form's name and version in the same reply, read at the same position, with no second request. (The playground API's `current` action works differently: it reads a fixed list of the subject's own records and does not follow references.)

You might also wonder whether a `ref` has to point at a record that exists. It does not:

<<< @/snippets/guide/value-types.ts#ref-missing

```text
a ref to pl:99999999 -> saved
a ref with an empty ID -> InvalidTripleError
EntityId.make("") -> Error: Schema validation failed
```

The store checks that a `ref` holds a non-empty ID within the same limits as text, and nothing more. It does not check that anything has been saved under that ID, the way a foreign key in SQL would. A `ref` to a missing record is followed and finds no facts, which matches what the last page showed: a record with no facts reads as empty. If your application needs the target to exist, check it before you save.

The last line shows where an empty ID is usually caught. `ref` takes an `EntityId`, which you make with `EntityId.make`, as the snippets on this page do, and `EntityId.make("")` throws in your own code before any save starts. The refusal at save is for the empty ID that arrives some other way, such as in a request body.

## JSON documents

`json` holds a JSON document. Use it for a small bundle of settings that you always read and write together:

<<< @/snippets/guide/value-types.ts#json

```text
{"type":"json","value":{"shifts":["day","night"],"remote":false}}
```

The store checks a JSON value more strictly than `JSON.stringify` does. `JSON.stringify` drops a property whose value is `undefined` without telling you. The store refuses the save instead:

<<< @/snippets/guide/value-types.ts#json-undefined

```text
{"shifts":["day"]}
remote: undefined -> InvalidTripleError
```

The first line is the document `JSON.stringify` would have written, with `remote` gone. If the store accepted that, you would read back a different document from the one you saved, and nothing would tell you. Refusing it keeps the rule from the start of the page: what you read back is what you saved. To keep the property, give it a value such as `null` or `false`. To leave it out, delete it before you save.

The same rule catches a `Date` inside a document, which is the JSON mistake you are most likely to make:

<<< @/snippets/guide/value-types.ts#json-date

```text
a Date inside JSON -> InvalidTripleError
the same instant as text -> saved
```

A `Date` is an object with its own class, not plain JSON, so `JSON.stringify` would turn it into text and reading the document back would give you text, not a `Date`. The store refuses it so that the change of type cannot happen without you seeing it. Write the instant as text yourself, or better, save it as its own `datetime` fact. The same applies to a `Map`, a class instance, a `bigint`, `NaN`, an array with gaps, and nesting deeper than 128 levels.

The bigger question is when to use `json` at all. Suppose you want to find every subject who can work nights. Inside a JSON document, `"night"` is part of the document and not a value of its own, so there is nothing for a search to find. Save the shifts as separate facts instead, one per shift, and search both ways:

<<< @/snippets/guide/value-types.ts#json-or-facts

```text
[ 'acct/deep-1/pl:00000001' ]
[]
```

The search on `:subject/shift` found the subject. The same search on `:subject/preferences` found nothing, because the only value that attribute holds is the whole document. Notice also that `:subject/shift` now holds two facts at once, `day` and `night`. A field can have several values, and the next page shows what that means when you change one.

So use `json` for settings you only ever read and write as a whole, and give anything you want to search on a fact of its own. [Questions across subjects](/questions) follow the same rule: they compare text, references, integers, numbers, instants and booleans, and they do not look inside a JSON document or a file description.

One more detail if you compare documents yourself. The Datomic store that 0.1 runs on saves a document with its keys in sorted order, so a document you read back from it can list its keys in a different order from the one you saved. Compare documents by their content, not by their text.

## File descriptions

`blob` describes a file. It holds the file's hash, its media type, its size in bytes and, if you want, its name:

<<< @/snippets/guide/value-types.ts#blob

```text
{"type":"blob","value":"sha256-2f6a","mimeType":"application/pdf","size":48211,"filename":"form.pdf"}
```

There are no bytes in it. Your application keeps the file's contents wherever it keeps files, and the store keeps only the description, so a large upload never passes through a save.

The store checks the parts of a `blob` that it can check without the file:

<<< @/snippets/guide/value-types.ts#blob-edges

```text
an empty file -> saved
any text as the hash -> saved
a size of 1.5 bytes -> InvalidTripleError
```

An empty file is a real file, so a size of 0 is fine. The size must be a whole number of bytes. The hash is not checked at all: the store does not compute it or compare it with anything, so `not-a-hash` is accepted.

So the hash is only as good as the code that computes it. Compute it in your application from the real bytes. Here we hash a small upload with Node's `crypto`, save its description, and later check two files against it:

<<< @/snippets/guide/value-types.ts#blob-hash

```text
19 true
19 false
```

Both files are 19 bytes, so the size alone cannot tell them apart. The hash can: the first file is the one the subject had, and the second is not. A `blob` is an ordinary fact, so when you replace it, the earlier description stays in the subject's history like any other value, and [Journal and field history](/history) shows how to read it.

## Reading values in TypeScript

Every fact the SDK returns has a `value` of type `ReadValue`. Until you check `value.type`, TypeScript treats `value.value` as any of the eight kinds of content, or as `undefined` for a removed value, so you check the type before you use the value as text, a number or anything else. That is the check we wrote for the integer and the instant. When you handle several types at once, a `switch` on `type` does the same job. This one turns any value into a line of text, and it runs over everything subject 1 holds by now:

<<< @/snippets/guide/value-types.ts#describe

```text
:subject/account           link to acct/deep-1/directory
:subject/account-text      text: acct/deep-1/directory
:subject/badge             text: 5
:subject/badge-number      integer: 9007199254740993
:subject/first-name        text: José
:subject/form              file form.pdf, 48211 bytes
:subject/hourly-rate-cents integer: 1999
:subject/preferences       JSON: {"shifts":["day","night"],"remote":false}
:subject/score             number: 0.5
:subject/shift             text: day
:subject/shift             text: night
:subject/signed-form       file signed.txt, 19 bytes
:subject/started-at        instant: 2020-01-06T09:30:00.000Z
:subject/status            text: Review
:subject/verified          yes
```

Inside each case TypeScript knows the exact shape of the value: inside `case "blob"` it knows about `size` and `filename`, and inside `case "integer"` it knows `value` is text. `:subject/shift` is listed twice because it holds two facts, and `:subject/form` and `:subject/signed-form` are the two file descriptions we saved.

Look at the last case. `ReadValue` has a ninth shape, `erased`, that you never save yourself. When a value is removed on request, a read returns a marker in its place that says what type the value had and when it was removed. Code that reads values must handle that case. Leave `case "erased"` out of the `switch` above and the file no longer compiles: TypeScript reports error TS2366, "Function lacks ending return statement and return type does not include 'undefined'", because one shape of `ReadValue` has no return. We cover removal in [Protected fields and removal on request](/removal).

## Refused values

We have seen a refused value in almost every section. It helps to know where the checks happen, because there are two places and they fail differently:

<svg role="img" viewBox="0 0 780 260" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A value is built in your code, checked when the save runs, and stored only if every value in the save passes.</title>
<defs><marker id="vt-check-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:currentColor"/></marker></defs>
<rect x="10" y="20" width="220" height="96" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="120" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">1. Build the value</text>
<text x="120" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">string(), integer(), json()</text>
<text x="120" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">or a plain object</text>
<rect x="280" y="20" width="220" height="96" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="390" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">2. Check at save</text>
<text x="390" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">transact checks every</text>
<text x="390" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">value in the save</text>
<rect x="550" y="20" width="220" height="96" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="660" y="46" text-anchor="middle" style="font-size:15px;font-weight:600;fill:var(--vp-c-text-1)">3. Stored</text>
<text x="660" y="74" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">every fact in the save,</text>
<text x="660" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">with one receipt</text>
<line x1="232" y1="68" x2="276" y2="68" marker-end="url(#vt-check-arrow)" style="stroke:currentColor;stroke-width:2"/>
<line x1="502" y1="68" x2="546" y2="68" marker-end="url(#vt-check-arrow)" style="stroke:currentColor;stroke-width:2"/>
<line x1="120" y1="118" x2="120" y2="160" marker-end="url(#vt-check-arrow)" style="stroke:currentColor;stroke-width:2;stroke-dasharray:5 4"/>
<line x1="390" y1="118" x2="390" y2="160" marker-end="url(#vt-check-arrow)" style="stroke:currentColor;stroke-width:2;stroke-dasharray:5 4"/>
<rect x="10" y="164" width="220" height="84" rx="8" style="fill:none;stroke:var(--vp-c-divider);stroke-dasharray:5 4"/>
<text x="120" y="190" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">integer() throws</text>
<text x="120" y="212" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">TypeError or RangeError,</text>
<text x="120" y="232" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">before any save starts</text>
<rect x="280" y="164" width="220" height="84" rx="8" style="fill:none;stroke:var(--vp-c-divider);stroke-dasharray:5 4"/>
<text x="390" y="190" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">InvalidTripleError</text>
<text x="390" y="212" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">the whole save is refused,</text>
<text x="390" y="232" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">nothing is stored</text>
</svg>

The dashed boxes are the two ways out. Of the eight constructors, only `integer()` checks its input. The others accept whatever you give them, so `string("a\0b")` builds without complaint. (`EntityId.make`, which you call before `ref`, also refuses an empty ID, as we saw under References.) Every other check happens when the save runs, and it covers every value in the save, whether you built it with a constructor or wrote the object yourself.

This is the part that usually surprises newcomers: one bad value refuses the whole save, including the good facts next to it. Here a valid nickname shares a save with a code that contains a NUL character:

<<< @/snippets/guide/value-types.ts#whole-save

```text
InvalidTripleError | Value is outside memory/kv's exact storage domain
{ type: 'string', value: 'a\x00b' }
false
```

Read the three lines in order. The save failed with `InvalidTripleError`. The error's `value` property holds the value that was refused, which is how you find the bad field in a save of twenty. And the nickname is not there: `false` means no `:subject/nickname` fact exists, because a save is all or nothing. You never end up with half a form stored.

The message names the store that refused the value: `memory/kv` is the in-memory store the examples use, and the Datomic store that 0.1 runs on applies the same rules and names itself `datomic`. The message does not say which rule the value broke, so here are the rules by type. Read down the right-hand column for anything your own data might contain:

| Type       | Refused                                                                                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`   | Text over 1,048,576 bytes in UTF-8, text with a NUL character, text that is not well-formed Unicode such as half of an emoji                                                                                                                        |
| `number`   | `NaN`, infinity and negative zero                                                                                                                                                                                                                   |
| `integer`  | A JavaScript number, text not in the one standard form (leading zeros or a plus sign, such as `007`; `integer()` rewrites these for you), a value outside signed 64 bits                                                                            |
| `boolean`  | Anything other than `true` or `false`, including the text `"true"` and `null`                                                                                                                                                                       |
| `datetime` | An Invalid Date or any other value that is not finite, negative zero, a value outside a `Date`'s range                                                                                                                                              |
| `ref`      | An empty ID, and the same limits as `string`                                                                                                                                                                                                        |
| `json`     | `undefined`, functions, symbols, `Date` and other class instances, `bigint`, cycles, `NaN`, infinity, negative zero, arrays with gaps, getters, properties that are not enumerable, keys or text the `string` rules refuse, nesting deeper than 128 |
| `blob`     | A size that is negative, negative zero, not a whole number or above 9,007,199,254,740,991, a `filename` property set to `undefined`, text fields outside the `string` limits                                                                        |
| Any        | `null` in place of the value object (`json(null)` is a JSON value and is fine), a type name outside the eight, or extra properties on the value object                                                                                              |

## Value types in the playground API and the Console

The SDK accepts all eight types. The other two ways to save are narrower, and it helps to know that before the next page. The playground API's `save` action takes text only, for three fields of a subject: `:subject/note` (up to 500 characters), `:subject/role` (up to 160) and `:subject/status`, which must be `Active` or `Review`. The Console's typed tools take other types once you have defined an entity type for them to check against, which we do in [Manage entity types at runtime](/entity-types-at-runtime#in-the-console).

The [value types cheatsheet](/value-types-cheatsheet) has the tables from this page without the examples. Now that we know what a value can be, the next page looks closely at the save that stores it, in [Saves and receipts](/saves-and-receipts).
