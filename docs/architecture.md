---
description: How Datomic stores and reads data, and how Triplex 0.1 builds facts, positions, pinned reads, the change feed, configuration versions, removal and accounts on top of it.
---

# Architecture

By the end of this page you will be able to say what happens, process by process, when your application saves a fact or reads one. That is what you need in order to predict what a request costs, to understand why a read at a position gives you the same facts again later (and the few cases where it does not), and to know what still works when one of the processes stops.

The page has two parts. The first explains how Datomic works, because almost every property of Triplex comes from it. The second explains what Triplex adds, and follows a save, the four kinds of read and the change feed through the system. We use the playground from the [Introduction](/getting-started) for the examples, with the same `api` and `tool` shell functions and the same subject `S`. Every command on this page only reads. The outputs come from one seeded run of the playground: on a freshly started one, the values, valid intervals and positions are the same, and the generated assertion and transaction IDs differ.

If you know PostgreSQL well, expect some surprises. In this design PostgreSQL holds all the data and understands none of it, there is exactly one process that writes, and the query engine runs outside the database server. We take those one at a time.

Here are the five processes we will keep coming back to:

<svg role="img" viewBox="0 0 800 384" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The five processes of Triplex 0.1 and the requests between them</title>
<rect x="40" y="24" width="480" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="280.0" y="49.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">Your application</text>
<text x="280.0" y="67.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">with the Triplex SDK (TypeScript)</text>
<rect x="40" y="150" width="220" height="64" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="150.0" y="177.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">Read gateway</text>
<text x="150.0" y="195.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">a Datomic peer in Clojure</text>
<rect x="300" y="150" width="220" height="64" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="410.0" y="177.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">Write gateway</text>
<text x="410.0" y="195.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">a Datomic peer in Clojure</text>
<rect x="590" y="150" width="180" height="64" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="680.0" y="177.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">Transactor</text>
<text x="680.0" y="195.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">the only writer</text>
<rect x="40" y="300" width="730" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="405.0" y="325.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">PostgreSQL</text>
<text x="405.0" y="343.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">one table, datomic_kvs, that holds the log and the index segments</text>
<path d="M150 84 L150 150" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="150,150 154.5,141.0 145.5,141.0" style="fill:var(--vp-c-text-2)"/>
<text x="160" y="122" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">reads, questions, feed</text>
<path d="M410 84 L410 150" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="410,150 414.5,141.0 405.5,141.0" style="fill:var(--vp-c-text-2)"/>
<text x="420" y="122" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">saves, latest position</text>
<path d="M520 182 L590 182" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<polygon points="590,182 581.0,177.5 581.0,186.5" style="fill:var(--vp-c-brand-1)"/>
<text x="555" y="172" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">transact</text>
<path d="M150 214 L150 300" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="150,300 154.5,291.0 145.5,291.0" style="fill:var(--vp-c-text-2)"/>
<text x="160" y="262" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">reads segments</text>
<path d="M410 214 L410 300" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="410,300 414.5,291.0 405.5,291.0" style="fill:var(--vp-c-text-2)"/>
<text x="420" y="262" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">reads segments</text>
<path d="M680 214 L680 300" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<polygon points="680,300 684.5,291.0 675.5,291.0" style="fill:var(--vp-c-brand-1)"/>
<text x="670" y="253" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">writes the log</text>
<text x="670" y="271" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">and segments</text>
</svg>

Read the picture from the top. In the playground, saves go to the write gateway and reads go to the read gateway. A read that wants the latest data first asks the write gateway for its newest position, and then sends the read for that position to the read gateway. Only the transactor writes. All three Datomic processes use the same PostgreSQL table, and the two gateways read from it without going through the transactor.

The split into two gateways is how the playground wires the SDK, not something the SDK requires. `makeDatomicRuntime` takes one gateway address, plus an optional second address for questions across subjects, and a host decides which gateway serves what.

## How Datomic works

### Datoms

Datomic represents every fact in a database as a **datom**. A datom is one small statement with five parts: an entity, an attribute, a value, the transaction that wrote it, and a flag that says whether the transaction added the statement or retracted it.

Take the subject we follow through the guide. Its status today is `Active`:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status")'
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":1581292800000,"validTo":null,"assertionId":"01M8Z58HNNPM9RATE7YG87K0Z8","recordedPosition":85}
```

The status used to be `Review`. In an SQL table that change is an `UPDATE`: the row now says `Active`, and `Review` is gone unless you built an audit table yourself. Suppose instead that an application kept the status directly in Datomic, as an attribute with one value per entity. After the same change, the history of that attribute would hold three datoms. The two transactions also write datoms of their own, such as the time each one ran, which we leave out here. This table is an illustration of the model and not a read from the playground. Look at the last two columns:

| Entity    | Attribute | Value    | Transaction | Added |
| --------- | --------- | -------- | ----------- | ----- |
| subject 1 | `:status` | `Review` | 1239        | true  |
| subject 1 | `:status` | `Review` | 4930        | false |
| subject 1 | `:status` | `Active` | 4930        | true  |

Transaction 1239 added `Review`. Transaction 4930 did two things: it retracted `Review` and it added `Active`. Nothing was overwritten. Datomic's documentation says it this way: transactions add datoms and never update or remove them.

That one rule is where history comes from. The current status is whatever has been added and not retracted since. The status before transaction 4930 is found the same way after ignoring every datom from 4930 on. You do not write an audit table, and you cannot forget to write to one, because the history is the data.

The numbers in the Transaction column are Datomic's own counter, called `t`. Every transaction gets a larger `t` than the one before it, so the datoms carry a total order. Inside the datom itself, the transaction part holds the transaction's entity ID rather than its `t`; Datomic converts between the two, and the table and the diagrams on this page show `t` because it is the shorter number. We will meet 4930 again: it is the real log number of the save that made this change in the playground.

### The database as a value

Because datoms only accumulate, "the database as of transaction 4927" is a fixed set of datoms. Datomic lets a program hold that set as a **database value**, and every query runs against one such value. A value a program holds never changes, however many transactions commit after it.

The newest transaction included in a value is its **basis t**. From any value you can ask for three filtered views. This table says which datoms each one shows:

| View      | What it shows                                               |
| --------- | ----------------------------------------------------------- |
| `as-of`   | The database as it was at a `t`, ignoring everything later  |
| `since`   | Only the datoms added after a `t`                           |
| `history` | Every datom the database still holds, including retractions |

A PostgreSQL query sees a snapshot too, but the snapshot ends with the transaction that took it. A Datomic view is rebuilt from the datoms the database keeps, so you can write down a `t`, come back much later, and ask for the same view again. Two Datomic features make that view differ from the first one, and both are deliberate: excision deletes datoms from every later view and from the log, and an attribute declared with `:db/noHistory` does not keep its older values. Triplex uses neither for your facts; it has its own way to remove a value, which we come to at the end of this page.

We can check the consequence in the playground. A Triplex pinned read is built on an `as-of` view, as we will see in the second part. Read the status at position 76 twice:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":76,"status":["Review"]}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":76,"status":["Review"]}
```

Both say `Review`, although the current status is `Active`. Saves made between the two reads did not change the answer, because both reads used the same view. That is why you can store a position next to a decision and later show what the store held when the decision was made.

Two conditions come with that promise, and we meet both later on the page. A position fixes the record time only, so to get the same facts again you also have to ask about the same valid time; the example above uses the playground's default valid time both times. And a value that was removed on request reads as a removal marker at every position, including positions from before the removal.

### The transactor

Every write to a Datomic database goes through one process, the **transactor**. It takes one transaction at a time, and each one runs to completion before the next begins. Datomic's documentation states the result plainly: writes are ACID transactions, serialized in a total order.

Compare that with PostgreSQL, where many sessions write at once and the server uses row locks and an isolation level to keep them apart. In Datomic two transactions never overlap, so there is no isolation level to choose and no lock wait between two saves to reason about. Datomic puts all commits in one total order. It keeps the order in which one peer submitted its transactions, and when several peers submit at once, the transactor decides which goes first. So do not rely on the order in which requests from different writers arrived; rely on the order of the commits.

The cost is equally plain. There is one queue for the whole database, and a transaction that takes long holds up everything behind it. So the design goal for any system on Datomic is to do as little as possible inside the transactor. We will see how Triplex does that in the path of a save.

A transaction is a list of datoms to add and retract. It can also call a **transaction function**: a function that runs inside the transactor. Datomic has built-in transaction functions, and it can also run functions stored in the database or found on the transactor's classpath. Triplex uses functions stored in the database. It receives the database value from immediately before the transaction and returns the datoms to write, or stops the transaction. Because it runs at the head of the queue, what it reads cannot be changed by anyone else before the transaction commits. That makes it the place for a check such as "write this only if nobody else changed the subject since I read it". Datomic ships one such function, `:db/cas`, which replaces a value only if the current value is the one you expected.

The transactor reports a transaction as complete only after storage has acknowledged the write. A committed transaction is written to storage in a single write, so there is no half-written transaction to recover from.

### The log

The transactor records every transaction in the **log**, in `t` order. An entry in the log is a `t` and the datoms that transaction added and retracted. The log is the one place where the data is kept in the order it was written, and it can be read as a range: all entries from one `t` up to another.

That is different from PostgreSQL's write-ahead log, which exists for recovery and replication and is recycled once it is no longer needed. Datomic's log is part of the database. It is kept, and programs read it. The Triplex [change feed](/change-feed) is a reader of this log.

### Indexes

The log is in write order, which is the wrong order for almost every question. To find the datoms for one entity you do not want to scan every transaction ever made. So Datomic also keeps the datoms sorted, in four different orders. Each order is an **index**, and each index holds the datoms themselves, sorted by the parts in its name.

<svg role="img" viewBox="0 0 760 372" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>One datom and the order of its parts in each of the four indexes</title>
<text x="154" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">entity</text>
<rect x="100" y="36" width="108" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="154.0" y="60.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subject 1</text>
<text x="270" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">attribute</text>
<rect x="216" y="36" width="108" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="270.0" y="60.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">:status</text>
<text x="386" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">value</text>
<rect x="332" y="36" width="108" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="386.0" y="60.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<text x="502" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">transaction, as t</text>
<rect x="448" y="36" width="108" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="502.0" y="60.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">t 4930</text>
<text x="618" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">added</text>
<rect x="564" y="36" width="108" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="618.0" y="60.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">true</text>
<text x="20" y="61" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">a datom</text>
<text x="20" y="122" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">index</text>
<text x="100" y="122" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">order of the parts in the index</text>
<text x="560" y="122" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">what it finds quickly</text>
<text x="20" y="162" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">EAVT</text>
<rect x="100" y="136" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="152.0" y="160.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subject 1</text>
<rect x="212" y="136" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="264.0" y="160.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">:status</text>
<rect x="324" y="136" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="376.0" y="160.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<rect x="436" y="136" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="488.0" y="160.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">t 4930</text>
<text x="560" y="162" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">all of one entity</text>
<text x="20" y="220" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">AEVT</text>
<rect x="100" y="194" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="152.0" y="218.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">:status</text>
<rect x="212" y="194" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="264.0" y="218.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subject 1</text>
<rect x="324" y="194" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="376.0" y="218.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<rect x="436" y="194" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="488.0" y="218.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">t 4930</text>
<text x="560" y="220" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">all values of an attribute</text>
<text x="20" y="278" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">AVET</text>
<rect x="100" y="252" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="152.0" y="276.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">:status</text>
<rect x="212" y="252" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="264.0" y="276.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<rect x="324" y="252" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="376.0" y="276.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subject 1</text>
<rect x="436" y="252" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="488.0" y="276.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">t 4930</text>
<text x="560" y="278" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">one attribute and value</text>
<text x="20" y="336" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">VAET</text>
<rect x="100" y="310" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:5 4"/>
<text x="152.0" y="334.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">a reference</text>
<rect x="212" y="310" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="264.0" y="334.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">attribute</text>
<rect x="324" y="310" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="376.0" y="334.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">entity</text>
<rect x="436" y="310" width="104" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="488.0" y="334.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">t</text>
<text x="560" y="336" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">references to an entity</text>
</svg>

Look at the first box of each row, because that is what the index is sorted by first. EAVT starts with the entity, so all datoms of one entity sit next to each other. AVET starts with the attribute and then the value, so all entities with one particular value sit next to each other.

Here is when you would use each one, with the limits that matter later:

| Index | Use it to find                            | Which datoms it holds                                        |
| ----- | ----------------------------------------- | ------------------------------------------------------------ |
| EAVT  | Everything about one entity               | All of them                                                  |
| AEVT  | Every entity that has a given attribute   | All of them                                                  |
| AVET  | The entities with a given attribute value | Only attributes declared unique or indexed                   |
| VAET  | The entities that refer to a given entity | Only attributes whose value is a reference to another entity |

If you come from SQL, two things here are unusual. First, you do not create these indexes and you cannot add a fifth sort order. To find entities by two attributes at once, Datomic offers composite tuple attributes: an attribute whose value is built from up to eight other attributes of the same entity, which AVET can index. Otherwise a question is answered by walking one index and checking each candidate. Triplex does not use tuples for its facts. It packs each fact into one text value, so there is no separate attribute per field for a tuple to combine. It writes its own index entries instead, with values built to sort the way its questions need; we come to them under questions across subjects. Second, AVET costs more to maintain than the others, so in this edition of Datomic it only covers the attributes that ask for it.

#### Index segments and the memory index

An index over a billion datoms cannot be one object. Each index is a tree, and each node of the tree is a **segment**: a block that typically holds a few thousand datoms. The trees are wide and shallow, so finding one datom takes very few segment reads.

Segments are never changed after they are written. That raises an obvious problem: every transaction adds datoms, and rewriting sorted trees for every transaction would be far too slow. Datomic solves it by keeping two things:

- The **index trees** in storage, which are complete up to some earlier `t`.
- The **memory index**: the datoms of every transaction since then, held in memory in the transactor and in every reading process.

A read combines the two: the index trees, plus the recent datoms the reading process holds in memory. So a reader sees every transaction up to the newest one it has been told about. A reader can be a little behind the transactor, and two readers can be behind by different amounts, which is why Triplex reads name a position, as we will see. From time to time a background **indexing job** in the transactor writes new trees that include the recent datoms. When a reader learns the job has finished, it drops the part of its memory index that the new trees now cover.

This is the mechanism to remember when you look at write latency. The job starts when the memory index reaches a threshold. If writes arrive faster than the job can fold them in, the memory index grows to a second limit, and at that limit the transactor slows transactions sharply until indexing catches up. The two limits are transactor settings, `memory-index-threshold` and `memory-index-max`. The playground's transactor uses 8 MiB and 32 MiB, and the server profile uses 256 MiB and 1 GiB. In the 0.1 measurements, index work coincided with slow saves during an import, which is recorded under P8 in [Measured results and known limits](/current-state).

### Storage in PostgreSQL

Datomic does not keep the database in files of its own. It hands segments to a **storage service** and asks for them back by key. (The transactor still writes local files for its own operation, such as logs.) Several services can play that role. Here it is PostgreSQL, and what Datomic asks of it is small: one table, named `datomic_kvs`, used as a key-value store.

<svg role="img" viewBox="0 0 760 300" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>An index tree of segments, the memory index, and the rows of the datomic_kvs table that hold the segments</title>
<text x="20" y="24" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">One index tree, for example EAVT</text>
<rect x="140" y="40" width="140" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="210.0" y="64.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">root segment</text>
<path d="M210 80 L80 130" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<rect x="20" y="130" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="80.0" y="154.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">leaf segment</text>
<path d="M210 80 L210 130" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<rect x="150" y="130" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="210.0" y="154.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">leaf segment</text>
<path d="M210 80 L340 130" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<rect x="280" y="130" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="340.0" y="154.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">leaf segment</text>
<text x="210" y="192" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">each leaf holds thousands of sorted datoms</text>
<rect x="20" y="216" width="380" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="210.0" y="241.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">memory index</text>
<text x="210.0" y="259.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">recent transactions, held in each process</text>
<text x="480" y="24" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">PostgreSQL table datomic_kvs</text>
<rect x="480" y="40" width="260" height="34" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="610.0" y="61.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">row: root segment</text>
<rect x="480" y="80" width="260" height="34" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="610.0" y="101.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">row: leaf segment</text>
<rect x="480" y="120" width="260" height="34" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="610.0" y="141.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">row: leaf segment</text>
<rect x="480" y="160" width="260" height="34" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="610.0" y="181.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">row: leaf segment</text>
<rect x="480" y="200" width="260" height="34" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="610.0" y="221.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">row: log segment</text>
<path d="M400 150 L470 150" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<polygon points="470,150 461.0,145.5 461.0,154.5" style="fill:var(--vp-c-brand-1)"/>
<text x="610" y="262" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">segments, and pointers to the roots</text>
</svg>

The left side is what Datomic works with: trees of segments, plus the memory index for recent transactions. The right side is all that PostgreSQL sees: rows of a key and a value, which hold the segments of the log and the indexes, plus a few rows that point at the current roots.

This is the part that most surprises someone who knows PostgreSQL, so here is what PostgreSQL does and does not do in this design:

| PostgreSQL does                                                 | PostgreSQL does not                            |
| --------------------------------------------------------------- | ---------------------------------------------- |
| Store each segment and return it by key                         | Know what a subject, a fact or a datom is      |
| Make each write durable before acknowledging it                 | Run any query over your facts                  |
| Give you its ordinary tools for backup, restore and replication | Keep a row per fact, or a column per attribute |
| Hold the log and all four indexes in the one table              | Index or constrain any value you saved         |

A consequence you can plan around: SQL sent to PostgreSQL cannot answer a question about your data. A `SELECT` on `datomic_kvs` returns encoded storage entries. Every Triplex question goes through a gateway, the Datomic process that reads segments and decodes them.

Durability is the one job where PostgreSQL's own settings matter. The 0.1 profile runs PostgreSQL with `synchronous_commit=on`, which makes PostgreSQL wait until the commit record is on durable storage before it acknowledges a write. The transactor in turn waits for that acknowledgement before it reports the transaction as complete. Together they mean that a save which returned a receipt is on disk. The playground's launcher passes the setting to PostgreSQL when it starts it, as described in [Playground settings](/settings).

### Peers

In PostgreSQL the query engine is inside the server, and your application sends it SQL. Datomic puts the query engine in a library, and a process that loads the library is called a **peer**. A peer does three things:

- It reads segments directly from storage. A read does not go through the transactor.
- It keeps the segments it has read in an **object cache** in its own memory, and looks there first.
- It keeps the memory index of recent transactions, so its view includes every transaction it has been told about.

Since segments never change, a cached segment never has to be invalidated. That holds for Datomic's segment cache. The gateways also keep caches of their own built from those segments, such as decoded rows, and those are tied to a position and checked against removals before they are reused.

You can see the transactor's absence from the read path in the playground. Every reply carries `timings`, and one of its fields is the time spent in the transactor:

```console
$ api current "$S" | jq -c '.timings | {gatewayMs, transactorMs, peerWaitMs}'
{"gatewayMs":4.227783203125,"transactorMs":null,"peerWaitMs":null}
```

The read took some milliseconds in the gateway, and your number will differ. `transactorMs` and `peerWaitMs` are only filled in from transaction calls, and this read made none, so both are `null`. The gateway answered from its own memory and from storage. This is why a read does not wait in the transactor's queue behind saves.

It also tells you where read latency comes from. A read whose segments are all in the object cache is a computation in memory: this is a **warm** read. A read that needs a segment the peer has not seen must first fetch it from PostgreSQL: this is a **cold** read. The same request can be either, depending on what the peer read before. The Console reports the difference for questions across subjects. The first line below defines `ask`, the helper from [Questions across subjects](/questions#the-ask-across-subjects-tool) without its cursor argument, and the second asks how many subjects are `Active`:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1}"; }
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"result":"count"' \
    | jq -c '{count, route: .route.code, examined: .route.pages[0].examined, segmentsLoaded: .route.storage.segmentsLoaded}'
{"count":6,"route":"index","examined":1954,"segmentsLoaded":0}
```

This capture examined 1,954 index entries and loaded zero segments from storage, because everything it needed was already cached. If you run it yourself you may see a segment load or two instead: the count depends on what the gateway happened to read before. On a database larger than the cache, more reads have to load segments, and that costs storage round trips. How much of the data your reads touch fits in the object cache is one of the things that sets read latency, along with CPU time and how many other reads run at once. The 0.1 profile gives the server's read gateway a 3,072 MiB object cache and the playground's 32 MiB. The p99 of cold first reads on the large test databases is reported under P7 in [Measured results and known limits](/current-state).

A peer needs memory for three things: its copy of the memory index, its object cache, and its own work. That is the reason the gateways are sized the way they are in the [0.1 runtime settings](/profile).

### What Datomic does not provide

Datomic gives us an ordered, permanent record with views of the past. A fact store for onboarding records needs four more things, and each one explains a piece of the second part:

| Triplex needs                                             | What Datomic has                                                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Valid time**: the dates a fact is true in the world     | One time axis, the order of transactions. It records when something was written and not the period it describes.                              |
| **Accounts**: many customers in one database              | No boundary inside a database. Every peer can read every datom.                                                                               |
| **Removal on request**                                    | Excision, which deletes datoms permanently. It is a background operation whose work can grow with the size of the database.                   |
| **Safe retries**: the same save sent twice is stored once | No automatic retry of arbitrary transactions. After a lost connection the outcome can be unknown, and the application decides what to resend. |

There is also a fifth, smaller one. Datomic's `t` is not a count of your saves, as we will see. Triplex gives every commit a position, and positions count commits.

## How Triplex is built on Datomic

### The processes

Go back to the first diagram. This table says what each process is and where the playground runs it:

| Process       | What it is                                                               | Playground address        |
| ------------- | ------------------------------------------------------------------------ | ------------------------- |
| Triplex SDK   | A TypeScript library inside your application. It builds saves and reads. | In the playground service |
| Write gateway | A Clojure service that is a Datomic peer. It prepares and submits saves. | `127.0.0.1:8486`          |
| Read gateway  | A second Clojure peer. It answers reads, questions and the feed.         | `127.0.0.1:8487`          |
| Transactor    | Datomic's single writer.                                                 | Inside the Docker network |
| PostgreSQL    | The storage service.                                                     | Inside the Docker network |

In the playground the SDK itself is wired to the write gateway, so the journal reads behind the `history` action also go there. The `current`, `earlier`, `native` and `feed` actions call the read gateway directly, after asking the write gateway for the latest position where they need it.

Your application is not itself a peer. The Datomic peer library runs on the Java virtual machine and the SDK is TypeScript, so the SDK speaks JSON over HTTP to the gateways, and the gateways are the peers. You can ask each gateway which Datomic it runs:

```console
$ curl --silent http://127.0.0.1:8486/health | jq -c '{datomicVersion}'
{"datomicVersion":"1.0.7745"}
$ curl --silent http://127.0.0.1:8487/health | jq -c '{datomicVersion}'
{"datomicVersion":"1.0.7745"}
```

There are two gateways so that reads and saves do not compete inside one process. Each has its own object cache, sized for its own work, so a long question on the read gateway cannot push the write gateway's planning data out of memory. The two processes still share the machine and the storage underneath, so a burst of saves can slow reads through CPU, disk or PostgreSQL even though it cannot evict the reader's cache. The read gateway also runs at most 12 reads at a time in the 0.1 profile. In that profile the reads beyond 12 wait their turn; a host that sets `TX2_READ_WAIT_LIMIT` makes the gateway refuse a read at once with HTTP 503 `ReadBusy` when more than that many reads are already waiting, so the caller can retry.

All accounts live in one Datomic database. That is a choice with a benefit and a cost. The benefit is one sequence of positions and one change feed for everything, so a read at one position is consistent across accounts and a single feed reader sees every change. The cost follows from the transactor: every account's saves pass through the same queue. A quiet account can wait behind a busy one. That effect was measured, and it is P6 in [Measured results and known limits](/current-state).

### How a fact is stored

A Triplex fact has more parts than a datom: an assertion ID, a subject, an attribute, a typed value, a valid interval, and the save that recorded it. The obvious design is one Datomic entity per fact with one datom per part. Triplex 0.1 does not do that, because reading a subject would then mean assembling each fact from about nine datoms.

Instead, in the ordinary layout that 0.1 uses, each record is one Datomic entity, and each fact is **one datom** on that entity. The attribute of the datom is `:triplex.entity/row`, and its value is a text that encodes the whole fact. (The gateway has other row layouts too, such as one for very large values and an optional owner layout that the 0.1 profile leaves off. This page describes the ordinary one.) So the status fact from the start of the page is held like this:

| Part of the datom | What Triplex puts there                                           |
| ----------------- | ----------------------------------------------------------------- |
| Entity            | The subject, found through `:triplex.entity/id`                   |
| Attribute         | `:triplex.entity/row`                                             |
| Value             | One row text: the whole fact                                      |
| Transaction       | The Datomic transaction of the save                               |
| Added             | `true` while the fact stands, and a retraction when it is retired |

The row text begins with a one-character format tag and the assertion ID, with the ID's length written in front of it. The valid interval and the other columns follow in the rest of the text. For our status fact the columns hold these values, which you can match against the read at the top of the page and the journal entry further down:

| Column              | Value in this fact               |
| ------------------- | -------------------------------- |
| `recorded_position` | `85`                             |
| `id`                | `01M8Z58HNNPM9RATE7YG87K0Z8`     |
| `entity_id`         | `acct/deep-1/pl:00000001`        |
| `attribute`         | `:subject/status`                |
| `value_type`        | `string`                         |
| `value_string`      | `Active`                         |
| `recorded_at`       | `1581292800000`                  |
| `valid_from`        | `1581292800000`                  |
| `valid_to`          | none, the fact is open-ended     |
| `tx_id`             | `_tx/01M8Z58HNNPM9RATE7YG87K0Z4` |

Three consequences follow, and each is something you can use.

**Reading one record is one walk of one index.** All of a record's rows are datoms of one entity, so they sit together in EAVT. A current read of an ordinary record finds the entity and walks its rows. It does not join anything. A subject in the playground is usually several records (the root record and the records it owns, such as placements and tasks), so a read of the whole subject does this once per record.

**Retiring a fact is a Datomic retraction.** When a standard save replaces or retires a fact, the row's datom is retracted. The row is still in the `history` view, with the transaction that retracted it. Some other writers in the gateway record a retirement with a separate marker datom instead, and the readers understand both forms. That is how [field history](/history) and pinned reads can show a fact that is no longer current, with no extra bookkeeping.

**Valid time is inside the row, where Datomic cannot see it.** `valid_from` and `valid_to` are part of the text. Datomic sorts and filters by its own transaction order. Triplex applies valid time itself, after it has the rows. Keep this in mind for the two time axes below.

The row attribute is also declared indexed, so the row texts are in AVET, sorted as text. Since each text begins with the tag and the assertion ID, the store can find a fact by its assertion ID with one index lookup. The cost of all this is that Datomic no longer understands your values. `Active` is a few characters inside a string, so Datomic's indexes cannot answer "which subjects are Active". Triplex has to supply that itself, and we get to it under questions across subjects.

Here is the mistake this layout invites. If you know Datomic, you might try to query the row attribute directly with the playground's `native` action, which runs Datalog:

```console
$ api native '{"query":"[:find ?text :in $ $rules :where [?p :triplex.entity/id \"acct/deep-1/pl:00000001\"] [?p :triplex.entity/row ?text]]"}' \
    | jq -c '.error'
{"code":"LayoutUnsupported","message":"The Datomic gateway rejected this query or basis"}
```

The gateway refuses it. Its query route accepts a fixed set of logical attribute names, one per part of a fact, and translates them onto the rows. It does not expose the stored texts. Ask the same thing with those names, `:f/subject`, `:f/attr`, `:f.v/string` and `:f/valid-from`:

```console
$ api native '{"query":"[:find ?status ?from :in $ $rules :where [?p :triplex.entity/id \"acct/deep-1/pl:00000001\"] [?f :f/subject ?p] [?f :f/attr ?attr] [?attr :triplex.attr/key \":subject/status\"] [?f :f.v/string ?status] [?f :f/valid-from ?from]]"}' \
    | jq -c '{records, position, route}'
{"records":[[{"t":"string","v":"Active"},{"t":"double","v":1581292800000}],[{"t":"string","v":"Review"},{"t":"double","v":1578268800000}]],"position":89,"route":"history"}
```

Both statuses come back, each with the start of its valid interval. The `accounts` action lists two more example queries in this grammar under `examples`.

### Positions

Every Triplex commit gets a **position**: 1 for the first commit in the database, 2 for the next, and so on. [Positions and pinned reads](/pinned-reads) showed how to use them. Here is what they are. A position is an attribute, `:triplex.tx/position`, that the save writes on its own Datomic transaction. The value is computed inside the transactor as the previous commit's position plus one. Because the transactor runs one transaction at a time, two commits cannot get the same position and no position is skipped.

You might expect Datomic's `t` to serve as the position, since it also increases with every transaction. Look at the two side by side. The playground's `feed` action reads the Datomic log, and each entry shows its `t` and the positions it holds:

```console
$ api feed '{"fromT":"4920"}' \
    | jq -c '.records[] | {t, kind, positions: (.transaction.positions // [])}'
{"t":"4921","kind":"commit","positions":["82"]}
{"t":"4924","kind":"commit","positions":["83"]}
{"t":"4927","kind":"commit","positions":["84"]}
{"t":"4930","kind":"commit","positions":["85"]}
{"t":"4933","kind":"commit","positions":["86"]}
{"t":"4936","kind":"commit","positions":["87"]}
{"t":"4939","kind":"commit","positions":["88"]}
{"t":"4942","kind":"commit","positions":["89"]}
{"t":"4946","kind":"skipped","positions":[]}
{"t":"4947","kind":"skipped","positions":[]}
{"t":"4948","kind":"skipped","positions":[]}
```

Two things are visible. `t` moves in steps of three here while positions move in steps of one, so `t` has gaps and a position does not. And the last three log entries have no position at all. They are Datomic transactions that were not Triplex commits, such as the gateway installing an attribute or a stored function. A position counts Triplex commits: your saves, and also the commits Triplex makes for configuration and its own bookkeeping, which are journaled like saves.

The mapping from a position to a `t` is one lookup. `:triplex.tx/position` is declared unique, which puts it in AVET, so the gateway finds the transaction that carries position 85 directly and reads its `t`.

Positions are shared by all accounts. The `history` action lists the commits that changed subject 1's root record, and there are only six of them among the 89:

```console
$ api history "$S" | jq -c '[.records[].position]'
[85,76,69,60,53,6]
```

These are the six commits that changed the subject's root record. The other 83 belong to other subjects and other accounts, and to the playground's own commits: positions 77 and 78 are the policy run you will meet below, and position 89 is the save the loader makes when it has finished.

### Path of a save

Now we can follow a save from your application to disk. The diagram shows the eight steps, and the list below says what happens in each one.

<svg role="img" viewBox="0 0 800 420" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The path of a save from the SDK to PostgreSQL and back, in eight steps</title>
<rect x="20" y="16" width="150" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="95.0" y="38.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Application, SDK</text>
<path d="M95 52 L95 404" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:4 3"/>
<rect x="240" y="16" width="150" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="315.0" y="38.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Write gateway</text>
<path d="M315 52 L315 404" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:4 3"/>
<rect x="460" y="16" width="150" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="535.0" y="38.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Transactor</text>
<path d="M535 52 L535 404" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:4 3"/>
<rect x="645" y="16" width="150" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="720.0" y="38.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">PostgreSQL</text>
<path d="M720 52 L720 404" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:4 3"/>
<path d="M95 92 L315 92" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="315,92 306.0,87.5 306.0,96.5" style="fill:var(--vp-c-text-2)"/>
<text x="205.0" y="84" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">1 save request</text>
<text x="325" y="124" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">2 plans the transaction</text>
<path d="M315 164 L535 164" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<polygon points="535,164 526.0,159.5 526.0,168.5" style="fill:var(--vp-c-brand-1)"/>
<text x="425.0" y="156" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">3 transact</text>
<text x="545" y="196" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">4 checks, assigns</text>
<text x="545" y="214" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">the position</text>
<path d="M535 254 L720 254" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<polygon points="720,254 711.0,249.5 711.0,258.5" style="fill:var(--vp-c-brand-1)"/>
<text x="627.5" y="246" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">5 write log entry</text>
<path d="M720 294 L535 294" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="535,294 544.0,298.5 544.0,289.5" style="fill:var(--vp-c-text-2)"/>
<text x="627.5" y="286" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">6 durable</text>
<path d="M535 334 L315 334" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="315,334 324.0,338.5 324.0,329.5" style="fill:var(--vp-c-text-2)"/>
<text x="425.0" y="326" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">7 committed</text>
<path d="M315 374 L95 374" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="95,374 104.0,378.5 104.0,369.5" style="fill:var(--vp-c-text-2)"/>
<text x="205.0" y="366" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">8 receipt</text>
</svg>

1. **The SDK sends the save.** `Triples.transact` builds the operations, with an ID for the save, an ID for each new assertion, and a fresh operation ID that identifies this attempt. If you supplied a [command ID](/saves-and-receipts), it goes along. The SDK posts the save to the write gateway.
2. **The write gateway plans the transaction.** As a peer, the gateway reads what it needs from its own view: the subject's entity, the subject's current revision, and the rows this save retires. It encodes each new fact as a row text and builds the journal entry. This work happens outside the transactor, so it does not hold up the transactor's queue, although saves being planned at the same time do share the write gateway's CPU and memory.
3. **The gateway submits one Datomic transaction.** The transaction is a call to a transaction function that Triplex stored in the database, with the plan as its argument.
4. **The function checks the plan inside the transactor.** It refuses the save if the operation ID or the command ID was already committed. It refuses if the subject's revision is no longer the one the gateway read, which means another save to the same subject committed in between. It checks that the new assertion IDs were never used, and that no removal has changed what the plan relied on. Then it assigns the position, which is the previous position plus one, and the record time, which this writer makes later than the previous commit's. It returns the datoms to write.
5. **The transactor writes the transaction to the log** in PostgreSQL.
6. **PostgreSQL acknowledges** once the write is durable, because synchronous commit is on.
7. **The transactor reports the commit** to the write gateway.
8. **The SDK returns the receipt** with `txId`, `position` and the record time.

Steps 2 and 4 are split on purpose. Planning is the expensive part and it runs in the gateway, in parallel with other saves. The transactor only re-checks the things that could have changed since planning. If a check fails, nothing was written. When the cause is only that the gateway's view was behind, the SDK can read again, plan again and resubmit, for saves that are eligible for this and up to its retry limit; if that succeeds, your code sees one successful save. When the save stated an expectation that the new state no longer meets, or the conflict keeps happening, the SDK returns the refusal to you, as [Saves and receipts](/saves-and-receipts) showed.

The record time in step 4 is worth one more sentence. The subject writer always assigns a record time later than the previous commit's. Imports, such as the loader that filled the playground, can keep record times from their source, and several commits can then share one: positions 85 to 88 in the playground all have the same record time. When you need the order of commits, use positions.

There are four more details to know about a save.

**The journal is written in the same transaction.** Each save creates a journal entry, a record named by the save's `txId` that lists what the save changed, by whom, and under which command ID. It is part of the same Datomic transaction as the facts, so a save through `Triples.transact` never leaves a fact without its journal entry or the reverse. That guarantee belongs to the save path. Lower-level writes inside the storage layer, such as some import and internal bookkeeping paths, can commit rows by a different route. Look at the journal entry for position 85, shortened with jq to the status changes:

```console
$ api history "$S" \
    | jq -c '.records[0] | {txId, position, commandId, changes: [.changes[] | select(.attribute == ":subject/status") | {op, tripleId, value: .value.value, validFrom, validTo}]}'
{"txId":"_tx/01M8Z58HNNPM9RATE7YG87K0Z4","position":85,"commandId":"seed:edit-1581292800000:0","changes":[{"op":"retract","tripleId":"01M8Z58CW45XEYDHRTQXCR6RDW","value":"Review","validFrom":1578268800000,"validTo":null},{"op":"assert","tripleId":"01M8Z58HNNPM9RATE7YG87K0Z7","value":"Review","validFrom":1578268800000,"validTo":1581292800000},{"op":"assert","tripleId":"01M8Z58HNNPM9RATE7YG87K0Z8","value":"Active","validFrom":1581292800000,"validTo":null}]}
```

This is what "the status became Active on February 10" looks like when it is stored. The save retracted the open-ended `Review` row. It asserted a new `Review` row that ends on February 10, and an `Active` row that starts then. One row out and two rows in, in one transaction.

**A command ID is a unique value in the database.** The save writes its command ID on a small record whose attribute is declared unique. Datomic itself then guarantees that the same command ID cannot be committed twice. The function in step 4 refuses a second attempt, and the SDK reports it as `CommandAlreadyCommittedError`, which carries the ID of the save that already committed. That is what makes a retry safe: you can resend a save whose outcome you never learned, and it is stored once.

**One subject's save is one commit.** The 0.1 profile sets `TX2_GROUP_COMMIT=0`, so the gateway does not combine separate saves into one Datomic transaction. Each save gets its own log entry and its own position. A save can still carry many facts for its subject under one receipt.

**The first use of a field commits alone.** Triplex keeps an **attribute catalogue**, a record of the first use of each field name it tracks. It tracks every field with a valid name except the fields that are already declared protected. When a save uses a tracked field the catalogue has not seen, the catalogue entry is written in the same commit as the save, and that save is committed alone. One save can add at most 256 new names to the catalogue; a save with more is refused with `CatalogueTooManyNewNames`. The catalogue exists for protected fields: a field can only be declared protected if it has never held a value, and the catalogue is the record the store checks. We return to it under removal.

One limit belongs here. The stored function's name contains a hash of its own source, and the order in which gateway code loads can change that hash even when the behaviour is the same. Before you run a new gateway build against an existing database, check the function identities, as listed under known limits in [Measured results and known limits](/current-state).

### Path of a current read

A current read goes to the read gateway. For each record it reads, the gateway finds the entity through `:triplex.entity/id` in the newest database value it has and walks that entity's row datoms in EAVT. It decodes the rows and keeps the ones whose valid interval contains the valid time you asked about. A read of a whole subject in the playground does this for the root record and for every record the subject owns.

For one ordinary record, the cost follows the number of rows the record has now, because retired rows are not in the current value. Whether a record with a long history really reads as fast as a new one has not been measured in 0.1: the history-depth comparison under P4 in [Measured results and known limits](/current-state) is still open. The transactor is not involved, as the `timings` example showed.

You might wonder whether a read can arrive before the read gateway has seen your save, since the two gateways are different peers. It can. For that reason a receipt carries a position, and a read can name the position it must include. The read gateway then waits briefly for its view to reach that position before it answers.

### Path of a pinned read

A pinned read names a position and, optionally, a valid time. The gateway turns the position into a `t` with the lookup from the Positions section, takes the `as-of` view of the database at that `t`, and then does what a current read does on that view.

This is where the two kinds of time come from two different places. **Record time** is supplied by Datomic: the `as-of` view decides which rows exist at all. **Valid time** is supplied by Triplex: it is the interval inside each row, and the gateway filters on it after the view has been chosen. The subject's status gives a complete example. Here are four reads, at two positions and two valid times:

<svg role="img" viewBox="0 0 760 404" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The status of subject 1 on two time axes, with four pinned reads marked A to D</title>
<text x="20" y="26" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">record time, as positions (a Datomic view fixed at one commit)</text>
<text x="160" y="104" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-1)">positions 85 to 89</text>
<text x="160" y="204" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-1)">positions 6 to 84</text>
<rect x="180" y="70" width="300" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="330.0" y="104.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review</text>
<rect x="480" y="70" width="260" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="610.0" y="104.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active</text>
<rect x="180" y="170" width="560" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="460.0" y="204.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review</text>
<path d="M180 250 L740 250" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1"/>
<path d="M180 246 L180 254" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="180" y="272" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 6</text>
<path d="M480 246 L480 254" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="480" y="272" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 10</text>
<path d="M680 246 L680 254" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="680" y="272" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 11</text>
<text x="460" y="296" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">valid time, 2020 (the interval stored in each fact)</text>
<circle cx="210" cy="200" r="11" style="fill:var(--vp-c-bg);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="210" y="204.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">A</text>
<circle cx="680" cy="200" r="11" style="fill:var(--vp-c-bg);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="680" y="204.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">B</text>
<circle cx="210" cy="100" r="11" style="fill:var(--vp-c-bg);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="210" y="104.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">C</text>
<circle cx="680" cy="100" r="11" style="fill:var(--vp-c-bg);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="680" y="104.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1);font-weight:600">D</text>
<text x="40" y="336" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">A  position 76, valid Jan 6: Review</text>
<text x="400" y="336" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">B  position 76, valid Feb 11: Review</text>
<text x="40" y="360" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">C  position 85, valid Jan 6: Review</text>
<text x="400" y="360" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">D  position 85, valid Feb 11: Active</text>
<text x="40" y="392" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-2)">Not to scale.</text>
</svg>

Each band is a Datomic view, and the boxes inside a band are the rows that view holds. Look at B and D: the same valid time, February 11, gives `Review` at position 76 and `Active` at position 85. The lower band has one open-ended row because, until position 85, the store had not been told that the status would change.

Here are the four reads as the playground returns them, in the order A, B, C, D:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1578268800000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
{"position":76,"validAt":1578268800000,"status":[{"value":"Review","validFrom":1578268800000,"validTo":null,"recordedPosition":6}]}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
{"position":76,"validAt":1581379200000,"status":[{"value":"Review","validFrom":1578268800000,"validTo":null,"recordedPosition":6}]}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1578268800000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
{"position":85,"validAt":1578268800000,"status":[{"value":"Review","validFrom":1578268800000,"validTo":1581292800000,"recordedPosition":85}]}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1581379200000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
{"position":85,"validAt":1581379200000,"status":[{"value":"Active","validFrom":1581292800000,"validTo":null,"recordedPosition":85}]}
```

The valid times are milliseconds: 1578268800000 is January 6, 2020 and 1581379200000 is February 11. Compare A and C. Both ask about January 6 and both say `Review`, but they are different rows. At position 76 it is the original row, recorded at position 6, with no end. At position 85 it is the replacement row, recorded at position 85, that ends on February 10. A later save changed what the store says about the past, and the earlier view still shows what it said before.

A view of the past costs more than the present. An `as-of` view has to look past datoms written after its `t`, and for a subject that has changed a lot since then, that is extra work. Triplex avoids the work when it can. With `TX2_PINNED_SHORTCUT=1` the gateway first checks two things about the record: that its revision number is at or below the pinned position, and that none of its datoms in the current database was written after the pinned `t`. If both hold, the record's current rows are exactly the rows at the pinned position, and the gateway answers from the current database. Otherwise the read takes the `as-of` path. Datoms that only maintain the question index, which we come to below, are left out of the second check, so filling that index does not send unchanged records down the slow path. The answer is the same either way.

Here is a mistake that is easy to make with positions: asking for one that does not exist yet.

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'
{"code":"BackendError","message":"The playground database could not complete the action"}
```

The playground stands at position 89, so there is no view at position 500. The read gateway waits in case that commit is about to arrive, which is why this reply takes a couple of seconds, and then gives up. The `earlier` action reports the failure with HTTP status 500 and `BackendError`; the `native` action, asked for the same position, answers HTTP 400 with `BasisNotAvailable`. The store will not answer from the newest view it has and call it position 500, because then two reads "at position 500" could disagree. Use a position from a receipt or from an earlier reply.

### Path of a field history read

A field history read asks for every value one field of one subject has ever had. The gateway uses the `history` view, which includes retracted datoms, and walks the subject's rows in it. A row that was retracted comes back with the position and time of its retraction, taken from the transaction that retracted it.

The cost is different from a current read. The `history` view holds every row the subject ever had, for all of its fields, and the gateway looks at each one to find the rows of the field you named. A subject that has been saved thousands of times is slower to read this way than a new one, even for a field that changed twice.

### Path of a question across subjects

A question across subjects, such as "which subjects in this account are Active", cannot use the layout we have described so far. The values are inside row texts, and Datomic's indexes do not see inside them. The read gateway has three routes for these questions. This table says what each one reads:

| Route   | What it reads                                                                                  | Cost grows with                      |
| ------- | ---------------------------------------------------------------------------------------------- | ------------------------------------ |
| ID list | The AVET index on `:triplex.entity/id`, from the prefix `acct/<account>/<kind>`                | The number of IDs listed             |
| Index   | Extra datoms, one per indexed fact, whose text sorts by account, attribute, value and interval | The number of matching index entries |
| Sweep   | The ID list, then a pinned read of every listed subject                                        | The number of subjects in the kind   |

The **ID list** costs nothing to maintain, because Datomic already keeps subject IDs sorted. Every ID in an account starts with `acct/<account>/`, so the IDs of one kind in one account start in one range of that index. The route reads that range and keeps the IDs that match the requested shape, so it can examine more entries than it returns: on the playground, listing the 16 subject IDs of `pl:{8 digits}` examined 2,076 entries, because the `pl:` range also holds the IDs of the subjects' placements.

The **index** route plays the part of the composite index that Datomic cannot build over packed rows. For the attributes a host declares, the write gateway adds one more datom per fact to the save's transaction. Its value is a text built so that entries for the same account, attribute and value sort next to each other. A question on a declared attribute then reads a range of entries and confirms each candidate. We saw this route earlier: it examined 1,954 entries and read no subject. Because the entries are written in the same transaction as the facts, the index is never behind the data from the moment it was declared. It answers from that position on, and only for the kinds of condition it supports; for anything else it refuses and says why.

The **sweep** answers other questions within bounds of its own, and it refuses some outright, such as any condition on a protected field. Ask about an attribute nobody declared:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count"' \
    | jq -c '{count, route: .route.code, why: .route.indexRefusal.code, subjectsExamined: .progress.subjectsExamined}'
{"count":16,"route":"sweep","why":"AttributeNotIndexed","subjectsExamined":16}
```

The reply says the index could not answer and why, and that the sweep read all 16 subjects. When a route answers, it gives the same answer the other would give. What changes is the cost, and on an account with a hundred thousand subjects the difference is large. A reply can also be one page of a longer answer, or stop before the end, and it says whether it is complete; check that before you treat a page or a count as the whole answer. [Questions across subjects](/questions) shows how to declare attributes, how to page and how to force a route.

The index and the sweep take a position and a valid time, and they answer from one view, like a pinned read. The ID list is different: it has no valid-time axis. It lists every ID that had a fact recorded at or before the position, including records whose facts have all been retired since.

### The change feed

The change feed is the Datomic log, read in order and translated. The read gateway reads a range of log entries starting at a `t`. For each entry it looks for a position on the transaction. An entry with a position is a commit, and the gateway lists the assertions it added and retracted. An ordinary entry without one is reported as `skipped`. One kind of entry without a position is not skipped: a Datomic excision in the log makes the call fail with `FeedErasureUnsupported`, so a reader cannot pass over a deletion without noticing. This is the playground's `feed` action. The SDK and the Console read a different feed, Triplex's own journal, which they page by position.

<svg role="img" viewBox="0 0 760 226" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Eight entries of the Datomic log, the Triplex position each one holds, and the feed cursor before and after one call</title>
<text x="98" y="99" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">log number t</text>
<text x="98" y="117" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<rect x="110" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1"/>
<text x="146.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4930</text>
<text x="146.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">85</text>
<rect x="189" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1"/>
<text x="225.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4933</text>
<text x="225.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">86</text>
<rect x="268" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1"/>
<text x="304.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4936</text>
<text x="304.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">87</text>
<rect x="347" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1"/>
<text x="383.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4939</text>
<text x="383.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">88</text>
<rect x="426" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1"/>
<text x="462.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4942</text>
<text x="462.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">89</text>
<rect x="505" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="541.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4946</text>
<text x="541.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">skipped</text>
<rect x="584" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="620.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4947</text>
<text x="620.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">skipped</text>
<rect x="663" y="78" width="73" height="54" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1;stroke-dasharray:5 4"/>
<text x="699.5" y="100.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">4948</text>
<text x="699.5" y="118.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">skipped</text>
<path d="M110 66 L110 56 L736 56 L736 66" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="423" y="44" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">one call: feed from 4930, eight entries</text>
<path d="M104 70 L104 168" style="fill:none;stroke:var(--vp-c-text-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="104" y="188" text-anchor="start" style="font-size:13px;fill:var(--vp-c-text-1)">fromT: 4930</text>
<path d="M746 70 L746 168" style="fill:none;stroke:var(--vp-c-text-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="746" y="188" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-1)">nextT: 4949</text>
<text x="380" y="214" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">New entries are added on the right. Triplex never rewrites an entry.</text>
</svg>

The picture shows one call. It starts at `fromT`, returns the log entries it finds, and hands back `nextT`, the log number to start from next time:

```console
$ api feed '{"fromT":"4930"}' | jq -c '{fromT, nextT, entries: (.records | length)}'
{"fromT":"4930","nextT":"4949","entries":8}
```

Here is the first entry of that call, shortened with jq to the status changes of subject 1:

```console
$ api feed '{"fromT":"4930"}' \
    | jq -c '.records[0] | {t, positions: .transaction.positions, changes: [.transaction.changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, assertionId, position}]}'
{"t":"4930","positions":["85"],"changes":[{"op":"retract","assertionId":"01M8Z58CW45XEYDHRTQXCR6RDW","position":"85"},{"op":"assert","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z7","position":"85"},{"op":"assert","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z8","position":"85"}]}
```

These are the same three changes as in the journal entry for position 85: one row out and two rows in. The feed is not a second record that could drift from the first. It is the log entry that the save itself wrote.

Three properties follow from reading the log.

**Order is the commit order.** The log is in `t` order, and so is the feed. A reader that processes entries in order sees each subject's changes in the order they were committed.

**A feed entry carries no values.** It says which assertion of which subject changed, with the valid interval and the position. To get an asserted value, read the subject pinned at that position with a valid time inside the assertion's interval; you get the value that commit wrote, even if the subject has changed again since. A read at another valid time leaves that assertion out. A retracted assertion is not in the view at the commit that retracted it, so for that one use [field history](/history) or the SDK journal. And a value removed on request reads as a removal marker either way.

**Waiting does not change the source.** A feed call can wait for new commits. The gateway is told when a transaction arrives and uses that only as a signal to look at the log again. The entries always come from the log.

The feed has two cursors in 0.1, and mixing them up is the common mistake. The playground's `feed` action takes a log number. The SDK and the Console take a position. Send a position where a log number belongs:

```console
$ api feed '{"fromT":"85"}' | jq -c '{fromT, nextT, entries: (.records | length), firstT: .records[0].t}'
{"fromT":"85","nextT":"3853","entries":40,"firstT":"1000"}
```

Nothing is refused, because 85 is an accepted lower bound for the cursor. It is before the first log entry, so the call starts at the beginning of the log and returns the first 40 entries, from `t` 1000. A reader that stored position 85 and meant "continue after the status change" would reprocess the whole history. Store the `nextT` that the feed returned, and send that back.

### Entity types and configuration versions

[Entity types and versions](/entity-types-and-versions) added rules about what a record may contain. Nothing new is needed in storage to hold them. A **configuration version** is stored as facts, through an ordinary save, so it has a receipt and a position and it appears in the journal and the feed like any other commit. Its ID, the configuration version ID, is a hash of its content, so a version cannot be changed after it is saved. A name such as `live` points at a version, and publishing a version, which moves the name, is another save.

The playground uses **Apply policy to account** while loading the fixture. The `accounts` reply returns that run as `firstRelease`. Its `policyRunId` identifies the run.

```console
$ api accounts '{}' | jq -c '.firstRelease | {policyRunId, activationPosition, lastAnswerWritePosition}'
{"policyRunId":"sha256-5d0d2ec0d94d5e98b57bff8c923fc097c9107de46ee61d6eb206bdb5a161e189-77","activationPosition":77,"lastAnswerWritePosition":78}
```

The policy was selected at position 77, which is the last part of the policy run ID. The last batch of answers was stored at position 78.

Storing versions as facts is what ties a configuration to a position. A typed save records the version it was written under. Publishing is a commit with a position of its own. So for any position you can establish which rules were live, and a pinned read at that position returns the data those rules were applied to. Changing the rules never rewrites a stored fact, which is why publishing an earlier version again is one save that moves a name.

Apply policy to account uses this directly. The commit that selects the policy returns a position, the policy activation position, and every answer of the run is computed from a read pinned at that position. Saves that arrive a moment later cannot leak into it, however long the background job takes to store the answers.

### Protected fields and removal on request

Everything so far keeps data permanently, and that is wrong for a value a subject may ask you to delete. Retracting the row does not help, since the `history` view still holds it. Datomic's own answer is excision, and its documentation is direct about the cost: an excision is carried out by the indexing job, and a large one can take time in proportion to the whole database.

Triplex takes a different route for a field that a host has [declared protected](/removal). The value of a protected fact is **sealed**: it is encrypted with a key that belongs to that one assertion, and the key is kept outside Datomic and outside its backups. The row in Datomic holds a token in place of the value, and the encrypted text is stored on a separate record.

| Stored where                   | What it holds for a protected fact                           |
| ------------------------------ | ------------------------------------------------------------ |
| The row datom                  | Subject, attribute, valid interval, assertion ID and a token |
| A separate record in Datomic   | The encrypted value                                          |
| The key store, outside Datomic | One key per assertion                                        |

A removal then does two things. It commits a removal record, which is a Triplex commit with a position, a journal entry and a command ID like any save. And it schedules the keys of the assertions it names for deletion after a grace period. The gateway's default grace period is five minutes; the playground's removal example sets it to zero. Once a key is deleted, the encrypted text cannot be read, in the current database, in any old segment or in a backup of the Datomic data alone, because that backup never held the key. Nothing in the immutable store had to be rewritten. The other side of this is that a restore has to keep the key store and its removal records as they are now, not restore older copies of them alongside the Datomic data.

That design explains three behaviours you met in the guide:

- **A read of a removed value returns a marker.** The row is still there, with its subject, attribute, interval and assertion ID. The gateway sees that the assertion is in the removal record and returns `{"type":"erased", ...}` with the removal's time and save ID in place of the value. This holds at every position, including positions from before the removal, so it is the case where a read at an old position stops returning what it returned before. While a removal is committed but not yet published, a read that would touch the value can be refused for a short time instead of answered.
- **The declaration must come before the first value.** A value saved before the field was protected is ordinary text in a row, and deleting a key does nothing to it. The attribute catalogue from the path of a save is the record that shows a field has never held a value.
- **A protected value is never looked up by value.** Finding a subject by a value needs a readable, sorted copy of that value in an index. Such a copy would sit outside the sealed record, where deleting a key does not reach it. So the question routes refuse a protected attribute with `ProtectedValueLookup` before any subject is read. You reach a protected value by subject ID or by assertion ID.

Subject IDs and attribute names are in the rows and in the indexes, and removal does not touch them. Never put personal data in either.

Version 0.1 measured one removal on the one-billion-record test database while saves and reads ran, as recorded in [Measured results and known limits](/current-state). Whether notices continue after a removal, and removal through restarts and restores, are verification work for 0.2, listed in the [Roadmap](/roadmap). The profile also keeps two background completion settings for removals off, for the reason given under known limits in [Measured results and known limits](/current-state).

### Accounts in one shared database

Datomic has no boundary inside a database, so an account in Triplex is a convention that the store uses in specific places. The convention is the ID: every ID in an account starts with `acct/<account>/`. A subject also carries a fact that names its account record. For subject 1 that fact is `:subject/account`, with the value `acct/deep-1/directory`.

It helps to be exact about which parts of the store use the account and which do not:

| The store uses the account to                                      | The store does not                                  |
| ------------------------------------------------------------------ | --------------------------------------------------- |
| List the IDs of one kind in one account, as one index range        | Keep a list of accounts                             |
| Sort index entries, so a question reads one account's entries only | Check which caller may read or write which account  |
| Track removals per account, with `TX2_REMOVAL_PER_ACCOUNT=1`       | Stop a save to an account nobody created            |
| Queue questions fairly between accounts                            | Separate accounts in positions, the log or the feed |

The right-hand column is the important one. A gateway can refuse a request for reasons of its own, such as a route it is not configured to serve or a lookup by a protected value, but it never checks which caller may use which account. The check you saw in [Accounts and IDs](/accounts) is made by the playground service, in front of the SDK:

```console
$ api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

The playground compared the account in the request with the account in the ID and refused. A host that uses the SDK and the gateways directly has to make the same check itself, before every read and every save, and has to keep the gateways unreachable from anything but the host. The playground publishes both gateway ports on the host's loopback address only, so only programs on the same machine can reach them.

The feed deserves a second look for the same reason. It is the log of the whole database, so one feed reader sees the changes of every account. A host that offers the feed to its own callers has to filter entries by the account in each `entity`.

### Durability and failure

A save is acknowledged at one point: after PostgreSQL has made the log write durable and the transactor has reported the commit. A receipt therefore means the save is on disk and in the log. No acknowledgement means you do not know yet, and the rest of this section is about that case.

Here is what each process stopping means for requests in the playground's arrangement, which runs one of each:

| Process that stops | Saves                         | Reads                                                                                                                                                                   |
| ------------------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transactor         | Wait or fail until it is back | The read gateway can still answer at positions it already has, from its memory and from storage. A read that must wait for a newer position waits for the transactor.   |
| Write gateway      | Fail until it is back         | The read gateway keeps serving, but the playground's `current`, `earlier` and `feed` actions and its journal reads go through the write gateway first, so they fail too |
| Read gateway       | Continue on the write gateway | Fail until it is back, then start cold with an empty object cache                                                                                                       |
| PostgreSQL         | Fail                          | Fail for anything that is not already in a peer's memory                                                                                                                |

The first row is the one that differs most from a single PostgreSQL server, where losing the server loses reads and writes together. In Datomic, peers keep answering from what they hold and from storage while the transactor is away. The second row is a limit of how the playground is wired, not of Datomic: a host that gets positions from receipts, and sends reads only to the read gateway, can keep those reads working while the write gateway is down.

The hard case for saves is an attempt whose outcome is unknown: the request was sent, and the connection dropped before the receipt came back. The save may or may not have committed. Datomic's documentation says the same: after a lost connection a transaction may have succeeded, and Datomic does not retry arbitrary transactions for you. Triplex handles this itself, with the two IDs from the path of a save:

- **The operation ID.** The SDK asks the gateway whether the operation ID of the attempt was committed. If it was, the SDK returns the original receipt. If the answer does not settle it, the SDK asks the gateway to fence the operation ID. Fencing either finds that the attempt did commit after all, or records the ID so that the original attempt can never commit late. After a fence, the SDK can send an eligible save again under a new operation ID, up to its retry limit.
- **The command ID.** If your process itself restarted and the operation ID is gone, resend the save with the same command ID. If the first attempt committed, the resend is refused with `CommandAlreadyCommittedError`, which names that save, and `transactionByCommand` returns it. If it did not, the resend saves it once.

If the SDK cannot establish the outcome, it does not guess. It fails with a `TransactionOutcomeUnknown` error, whose `reason` is `outcome-unknown`; the error keeps the tag `WriteError`, so if your code matches errors by tag, look for `WriteError` and then check the reason. This is the reason to give every save that matters a command ID.

That table is about one process stopping. Losing a whole machine is a separate case. The failover arrangement chosen for 0.1 and the two options after it are in the [Roadmap](/roadmap), and the drill results are P9 in [Measured results and known limits](/current-state).

### 0.1 runtime settings and measured limits

Most mechanisms on this page are selected by a setting in the 0.1 profile. This table connects the ones we named to their settings. The full list, with the record behind each value, is the [0.1 runtime settings](/profile).

| Mechanism on this page                       | Setting in the 0.1 profile                           |
| -------------------------------------------- | ---------------------------------------------------- |
| One commit per subject's save                | `TX2_SUBJECT_SAVE=1`, `TX2_GROUP_COMMIT=0`           |
| Durable acknowledgement                      | PostgreSQL `synchronous_commit=on`                   |
| Pinned read from current rows when unchanged | `TX2_PINNED_SHORTCUT=1`, `TX2_PINNED_CUT_LOOKUP=1`   |
| Twelve reads at a time on the read gateway   | `TX2_READ_PERMITS=12`                                |
| Read gateway object cache                    | 3,072 MiB on the server, 32 MiB in the playground    |
| ID list, index and sweep routes              | `TX2_ID_LISTS=1`, `TX2_CROSS_INDEX=1`, `TX2_SWEEP=1` |
| Feed read from the log                       | `TX2_LEAN_NATIVE_LOG=1`                              |
| Attribute catalogue                          | `TX2_ATTRIBUTE_CATALOGUE=1`                          |
| Removal tracked per account                  | `TX2_REMOVAL_PER_ACCOUNT=1`                          |

The architecture also tells you where to expect the limits, and each one has a measurement. This table points from the mechanism to the result:

| Because of                            | Expect                                                    | Measured under                     |
| ------------------------------------- | --------------------------------------------------------- | ---------------------------------- |
| One transactor queue for all accounts | Save latency that rises with the queue, for every account | P2 Commits, P6 Quiet account       |
| The object cache in each peer         | First reads that must load segments from storage          | P7 Cost at rest (cold first reads) |
| The `as-of` path for changed subjects | Pinned reads that cost more on a heavily saved database   | P1 Pinned reads                    |
| The indexing job                      | Slower saves while a large import is being indexed        | P8 Imports during live traffic     |
| The feed sharing the read gateway     | Feed delay that depends on read load                      | P3 Ordered feed                    |
| The failover arrangement              | A wait before saves resume after a machine loss           | P9 Machine loss and planned moves  |

All of those results, with their targets and the conditions they were measured under, are in [Measured results and known limits](/current-state). The reference pages that follow this one describe each surface in detail, starting with the [SDK reference](/sdk).
