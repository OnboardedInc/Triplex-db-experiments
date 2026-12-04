---
description: How one database holds every account, how to read the account from any ID, what the playground, the Console and the SDK check about accounts, and the check your own application has to make.
---

# Accounts and IDs

By the end of this page you will be able to look at any ID and say which account it belongs to, compare two accounts at exactly the same moment, and write the check your host makes on every read and save so that one customer cannot reach another's records. Read that last part closely. The store does not make that check for you, and without it any caller that can reach the store can read and change every account's records.

If you have built a multi-tenant application on SQL, you probably expect an `account_id` column on every table, a `WHERE account_id = ?` on every query, and perhaps row-level security in the database. Triplex has no account column. In the playground, and in the ID scheme we recommend, the account is the first part of every ID, and everything that works per account (listing records, asking questions, filtering the change feed) reads it from there. The SDK itself accepts any string as an ID, so the prefix is a convention your application keeps, not a rule the store enforces, as you will see further down.

## Accounts

An **account** is one customer's set of records. The playground has five invented accounts, and the `accounts` action lists them:

```console
$ api accounts '{}' | jq -c '.records[] | {id, name, shape, subjects}'
{"id":"deep-1","name":"Quorvex 1","shape":"deep","subjects":16}
{"id":"wide-2","name":"Quorvex 2","shape":"wide","subjects":160}
{"id":"small-3","name":"Quorvex 3","shape":"small","subjects":4}
{"id":"small-4","name":"Quorvex 4","shape":"small","subjects":5}
{"id":"small-5","name":"Quorvex 5","shape":"small","subjects":7}
```

Each account has a short `id` that goes into IDs, a display `name`, and a `subjects` count. The `shape` says how the invented data was generated. `deep-1` has 16 subjects with many records each, `wide-2` has 160 subjects that are each one record, and the three small accounts have a handful of subjects each. Real customers differ in the same way, some with a few subjects that each have a lot of data and some with many small ones, so the playground has one of each.

An account is also a record in the store. Every subject has a fact that points at its account. Pick it out of our subject's facts:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":subject/account") | {entityId, attribute, value}'
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/account","value":"acct/deep-1/directory"}
```

The value is a reference to `acct/deep-1/directory`, the account's own record, which the playground calls its directory record. Read that record with the Console's `read_subject` tool:

```console
$ tool read_subject '{"root":"acct/deep-1/directory"}' | jq -c '.facts[] | {attribute, value}'
{"attribute":":account/name","value":"Quorvex 1"}
{"attribute":":account/test","value":true}
```

The display name lives here, once, for any read that follows the reference. `:account/test` is `true` on all five playground accounts, which hold only invented data. Because subjects refer to this record rather than copying the name, renaming an account in the store is one save to one record. The playground's `accounts` action is the exception: it takes its names from the playground's fixed list of the accounts it generated, so it would keep showing the old name.

You can see the reference at work when you read a subject with `read_subject`. The tool follows references, so the account's record comes back with the subject. Read subject 1 of `wide-2`:

```console
$ tool read_subject '{"account":"wide-2","subject":1}' | jq -c '.facts[] | {entity, attribute, value}'
{"entity":"directory","attribute":":account/name","value":"Quorvex 2"}
{"entity":"directory","attribute":":account/test","value":true}
{"entity":"pl:00000001","attribute":":subject/account","value":"acct/wide-2/directory"}
{"entity":"pl:00000001","attribute":":subject/name","value":"Vexari 1FKU4QG"}
{"entity":"pl:00000001","attribute":":subject/note","value":"Log-1xufcmv"}
{"entity":"pl:00000001","attribute":":subject/status","value":"Active"}
```

Two records came back: the subject's root record, `pl:00000001`, and the account's `directory`. The tool shortens each record's ID by leaving out `acct/wide-2/`, because every record in the answer has it. A wide subject is only four facts, and you got the account's name with them in the same read.

## One database for every account

Triplex 0.1 keeps every account in one Datomic database. You can see that from the position in any reply. Ask three accounts for their first subject and compare the positions:

```console
$ for a in deep-1 wide-2 small-5; do
    api subjects '{"accountId":"'$a'","limit":1}' | jq -c '{account: "'$a'", position}'
  done
{"account":"deep-1","position":89}
{"account":"wide-2","position":89}
{"account":"small-5","position":89}
```

All three say 89. There is one sequence of [positions](/pinned-reads) for the whole database, so position 89 is the head of every account at once. It follows that one commit can change records in several accounts. Look at commit 82 in the change feed and list the accounts its changes touched:

```console
$ tool change_feed '{"after":81,"limit":1}' \
    | jq -c '.transactions[] | {position, totalChanges, accounts: ([.changes[].entity | split("/")[1]] | unique)}'
{"position":82,"totalChanges":24,"accounts":["deep-1","small-3","small-4","small-5","wide-2"]}
```

One commit, 24 changes, five accounts. The playground's loader wrote the invented data that way. Now ask the feed for one account's changes only:

```console
$ tool change_feed '{"after":81,"limit":1,"account":"small-3"}' \
    | jq -c '.transactions[] | {position, totalChanges, changes: (.changes | length), entities: ([.changes[].entity] | unique)}'
{"position":82,"totalChanges":24,"changes":3,"entities":["acct/small-3/pl:00000004"]}
```

The same commit at the same position, with 3 of its 24 changes kept. The account filter does not give each account its own feed. It reads the one shared feed and keeps the changes whose IDs start with `acct/small-3/`.

This matters as soon as you write a reader that follows one account. Ask the filtered feed for everything after 82 and keep only the positions:

```console
$ tool change_feed '{"after":82,"limit":7,"account":"small-3"}' | jq -c '{positions: [.transactions[].position], next}'
{"positions":[83,84,87],"next":89}
```

The positions of one account's commits are not consecutive. Commits 85 and 86 changed other accounts, so they are missing here, and so are 88 and 89. Never work out an account's previous commit by subtracting 1 from a position; read the feed and keep the `next` it gives you. The [Change feed](/change-feed) page goes into the feed itself.

Here are the playground's last eleven commits, with a dot wherever a commit changed a record in an account:

<svg role="img" viewBox="0 0 720 320" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Commits 79 to 89 of the playground and the accounts each one changed</title>
<rect x="337" y="34" width="40" height="222" rx="6" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="20" y="52" style="font-size:13px;fill:var(--vp-c-text-2)">position</text>
<text x="219" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">79</text>
<text x="265" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">80</text>
<text x="311" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">81</text>
<text x="357" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">82</text>
<text x="403" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">83</text>
<text x="449" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">84</text>
<text x="495" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">85</text>
<text x="541" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">86</text>
<text x="587" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">87</text>
<text x="633" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">88</text>
<text x="679" y="52" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">89</text>
<line x1="20" y1="94" x2="702" y2="94" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="83" style="font-size:13px;fill:var(--vp-c-text-1)">deep-1</text>
<circle cx="219" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="265" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="311" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="357" cy="78" r="7" style="fill:var(--vp-c-brand-1)"/>
<circle cx="403" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="449" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="495" cy="78" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="541" cy="78" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="587" cy="78" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="633" cy="78" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="679" cy="78" r="3" style="fill:var(--vp-c-divider)"/>
<line x1="20" y1="126" x2="702" y2="126" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="115" style="font-size:13px;fill:var(--vp-c-text-1)">wide-2</text>
<circle cx="219" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="265" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="311" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="357" cy="110" r="7" style="fill:var(--vp-c-brand-1)"/>
<circle cx="403" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="449" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="495" cy="110" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="541" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="587" cy="110" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="633" cy="110" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="679" cy="110" r="3" style="fill:var(--vp-c-divider)"/>
<line x1="20" y1="158" x2="702" y2="158" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="147" style="font-size:13px;fill:var(--vp-c-text-1)">small-3</text>
<circle cx="219" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="265" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="311" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="357" cy="142" r="7" style="fill:var(--vp-c-brand-1)"/>
<circle cx="403" cy="142" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="449" cy="142" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="495" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="541" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="587" cy="142" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="633" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="679" cy="142" r="3" style="fill:var(--vp-c-divider)"/>
<line x1="20" y1="190" x2="702" y2="190" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="179" style="font-size:13px;fill:var(--vp-c-text-1)">small-4</text>
<circle cx="219" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="265" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="311" cy="174" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="357" cy="174" r="7" style="fill:var(--vp-c-brand-1)"/>
<circle cx="403" cy="174" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="449" cy="174" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="495" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="541" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="587" cy="174" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="633" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="679" cy="174" r="3" style="fill:var(--vp-c-divider)"/>
<line x1="20" y1="222" x2="702" y2="222" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="211" style="font-size:13px;fill:var(--vp-c-text-1)">small-5</text>
<circle cx="219" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="265" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="311" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="357" cy="206" r="7" style="fill:var(--vp-c-brand-1)"/>
<circle cx="403" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="449" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="495" cy="206" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="541" cy="206" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="587" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="633" cy="206" r="7" style="fill:var(--vp-c-text-1)"/>
<circle cx="679" cy="206" r="3" style="fill:var(--vp-c-divider)"/>
<line x1="20" y1="254" x2="702" y2="254" style="stroke:var(--vp-c-divider)"/>
<text x="20" y="243" style="font-size:13px;fill:var(--vp-c-text-2)">playground-internal</text>
<circle cx="219" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="265" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="311" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="357" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="403" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="449" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="495" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="541" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="587" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="633" cy="238" r="3" style="fill:var(--vp-c-divider)"/>
<circle cx="679" cy="238" r="7" style="fill:var(--vp-c-text-1)"/>
<text x="20" y="278" style="font-size:13px;fill:var(--vp-c-text-2)">Large dot: that commit changed a record in the account on that row.</text>
<text x="20" y="300" style="font-size:13px;fill:var(--vp-c-text-2)">Highlighted: position 82, the commit we read above.</text>
</svg>

Read the grid one column at a time. Most of the loader's commits touch several accounts. Commit 85 touched only `deep-1` and commit 86 only `wide-2`, which we use next. The bottom row is the playground's own bookkeeping record at position 89; we come back to it below.

Because the positions are shared, a pinned read at one position shows every account as it stood at the same moment. That is the practical benefit of one database. Read subject 1 of `deep-1` and subject 1 of `wide-2` at positions 84, 85 and 86:

```console
$ for p in 84 85 86; do
    for a in deep-1 wide-2; do
      tool read_subject '{"account":"'$a'","subject":1,"attribute":":subject/status","basis":{"position":'$p'}}' \
        | jq -r '"\(.position)  \(.subjectId)  \(.facts[0].value)"'
    done
  done
84  acct/deep-1/pl:00000001  Review
84  acct/wide-2/pl:00000001  Review
85  acct/deep-1/pl:00000001  Active
85  acct/wide-2/pl:00000001  Review
86  acct/deep-1/pl:00000001  Active
86  acct/wide-2/pl:00000001  Active
```

At 84 both subjects are in review. At 85 the `deep-1` subject is active and the `wide-2` subject is still in review, which matches the grid: commit 85 changed only `deep-1`. If you ever need a report that compares accounts, "both accounts at position 85" is a precise statement that anyone can check again later, and no account can be a few seconds ahead of another in it.

## The account in an ID

The ID is what keeps the accounts apart. In the playground, every ID in an account starts with `acct/`, the account's `id`, and a slash, and the routes that work per account look only at IDs with that prefix. List the first two subjects of `wide-2` and compare them with the `deep-1` subjects on the [Introduction](/getting-started) page:

```console
$ api subjects '{"accountId":"wide-2","limit":2}' | jq -c '.records[]'
{"id":"acct/wide-2/pl:00000001","name":"Vexari 1FKU4QG"}
{"id":"acct/wide-2/pl:00000002","name":"Vexari 0I1LR1M"}
```

`acct/wide-2/pl:00000001` and `acct/deep-1/pl:00000001` are both subject 1, in different accounts, and the first part of the ID is the only thing that tells them apart. After the account comes the kind of record and its number. Records that belong to a subject continue the subject's ID, as we saw in [Subjects and facts](/concepts):

<svg role="img" viewBox="0 0 720 230" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The three parts of the record ID acct/deep-1/pl:00000001/placement:1/task:1</title>
<path d="M 30 44 L 30 36 L 430 36 L 430 44" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="230" y="26" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">the subject ID, acct/deep-1/pl:00000001</text>
<rect x="30" y="54" width="190" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="125" y="84" text-anchor="middle" style="font-size:16px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/deep-1/</text>
<rect x="240" y="54" width="190" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="335" y="84" text-anchor="middle" style="font-size:16px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">pl:00000001</text>
<rect x="450" y="54" width="240" height="48" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="570" y="84" text-anchor="middle" style="font-size:16px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">/placement:1/task:1</text>
<text x="125" y="128" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">The account</text>
<text x="125" y="148" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">acct/, its name, a slash</text>
<text x="335" y="128" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">The root record</text>
<text x="335" y="148" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">a kind, pl:, and a number</text>
<text x="570" y="128" text-anchor="middle" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">A record under it</text>
<text x="570" y="148" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">more kinds and numbers,</text>
<text x="570" y="166" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">only on records the subject owns</text>
<text x="30" y="210" style="font-size:13px;fill:var(--vp-c-text-2)">Every ID in one account starts with the same first part.</text>
</svg>

The first two parts together are the subject ID, the value in our `S` variable. Look at `S` again with that in mind: `{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}` names the account twice, once on its own and once inside the ID. The playground compares the two, as we will see shortly.

Not every record belongs to a subject. Some belong to the account as a whole. The Console tool `list_kinds` lists the kinds of record in an account and how many IDs each has. A **kind** here is an ID prefix, the text after `acct/<account>/` such as `pl:` or `form:`, and nothing more; it is not a declared type:

```console
$ tool list_kinds '{"account":"deep-1"}' | jq -c '.kinds[] | {prefix, shape, label, ids}'
{"prefix":"client:","shape":null,"label":"Client","ids":2}
{"prefix":"directory","shape":null,"label":"Account directory","ids":1}
{"prefix":"employer:","shape":null,"label":"Employer","ids":1}
{"prefix":"form:","shape":"form:{8 digits}","label":"Form (form:{8 digits})","ids":8}
{"prefix":"form:","shape":null,"label":"Form","ids":200}
{"prefix":"job-type:","shape":null,"label":"Job Type","ids":2}
{"prefix":"pl:","shape":"pl:{8 digits}","label":"Subjects (root records)","ids":16}
{"prefix":"pl:","shape":null,"label":"Subject root records and placements","ids":2076}
```

Clients, employers, forms and job types are the account's own records, which the subjects' records refer to. The `directory` is the account record we read above. Now look at the two `pl:` lines. The prefix `pl:` covers 2,076 IDs, because it matches the root records and every record under them. The shape `pl:{8 digits}` matches only IDs that end straight after the eight digits, which are the 16 root records, one per subject. That shape is how you say "the subjects themselves", and we use it in every question in [Questions across subjects](/questions).

The Console tools also accept an account by its number, 1 to 5 in the playground. Ask for account 2, and keep only the `pl:` lines:

```console
$ tool list_kinds '{"account":2}' | jq -c '{account, pl: [.kinds[] | select(.prefix == "pl:") | {shape, label, ids}]}'
{"account":"wide-2","pl":[{"shape":null,"label":"Subject root records and placements","ids":160}]}
```

Account 2 is `wide-2`, and it has only one `pl:` line, with 160 IDs. A wide subject is a single root record with nothing under it, so the prefix and the shape match the same 160 IDs and the tool lists them once.

## ID order

You might wonder why the account goes at the front of the ID rather than at the end or in a fact. The reason is order. The store keeps an index of every ID sorted as text, so all the IDs that start with `acct/small-3/` sit next to each other in it. The Console tool `list_ids` lists an account's IDs in that order:

```console
$ tool list_ids '{"account":"small-3","prefix":"","limit":5}' | jq -r '.ids[]'
acct/small-3/client:00000001
acct/small-3/client:00000002
acct/small-3/directory
acct/small-3/employer:00000001
acct/small-3/form:00000001
```

The IDs come back in alphabetical order of the text after the account: `client:` before `directory` before `employer:`. Now ask the same tool how it found them:

```console
$ tool list_ids '{"account":"small-3","prefix":"","limit":5}' | jq -c '.route | {how, entriesExamined}'
{"how":"One ordered range read of the store's ID index inside acct/<account>/<prefix>, nothing read per subject.","entriesExamined":5}
```

Five entries examined for five IDs returned. Listing one account's records is one read of one range of the index, and it does not read the other four accounts' entries, however many they have. Now change one thing and add a prefix, `pl:`:

```console
$ tool list_ids '{"account":"small-3","prefix":"pl:","limit":4}' | jq -c '{ids: [.ids[] | sub("acct/small-3/"; "")], entriesExamined: .route.entriesExamined}'
{"ids":["pl:00000001","pl:00000001/custom:1","pl:00000001/custom:2","pl:00000001/placement:1"],"entriesExamined":4}
```

Still four entries for four IDs. The read started at `acct/small-3/pl:` and did not read the client, directory, employer, form and job-type IDs that sort before it. A kind is a narrower range inside the account's range:

<svg role="img" viewBox="0 0 720 350" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The store's ID index sorted as text, with the range for account small-3 and the narrower range for its pl: records inside it</title>
<text x="30" y="24" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">The store's ID index, sorted as text</text>
<rect x="24" y="86" width="316" height="176" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<rect x="30" y="206" width="304" height="50" rx="4" style="fill:none;stroke:var(--vp-c-brand-1);stroke-dasharray:5 4"/>
<text x="40" y="56" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-2)">acct/deep-1/client:00000001</text>
<text x="40" y="78" style="font-size:13px;fill:var(--vp-c-text-2)">... the rest of deep-1</text>
<text x="40" y="106" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/small-3/client:00000001</text>
<text x="40" y="128" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/small-3/client:00000002</text>
<text x="40" y="150" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/small-3/directory</text>
<text x="40" y="172" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/small-3/employer:00000001</text>
<text x="40" y="194" style="font-size:13px;fill:var(--vp-c-text-2)">... forms and job types</text>
<text x="40" y="226" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-1)">acct/small-3/pl:00000001</text>
<text x="40" y="248" style="font-size:13px;fill:var(--vp-c-text-2)">... the rest of small-3's pl: records</text>
<text x="40" y="290" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-2)">acct/small-4/client:00000001</text>
<text x="40" y="312" style="font-size:13px;fill:var(--vp-c-text-2)">... small-4, small-5, wide-2</text>
<path d="M 352 88 L 362 88 L 362 260 L 352 260" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="376" y="140" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">account small-3</text>
<text x="376" y="160" style="font-size:13px;fill:var(--vp-c-text-2)">one range: every ID from</text>
<text x="376" y="178" style="font-size:13px;font-family:var(--vp-font-family-mono);fill:var(--vp-c-text-2)">acct/small-3/</text>
<path d="M 382 208 L 392 208 L 392 254 L 382 254" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:5 4"/>
<text x="404" y="226" style="font-size:13px;font-weight:600;fill:var(--vp-c-text-1)">kind pl: in small-3</text>
<text x="404" y="246" style="font-size:13px;fill:var(--vp-c-text-2)">a narrower range inside it</text>
<text x="30" y="340" style="font-size:13px;fill:var(--vp-c-text-2)">Solid box: the range for account small-3. Dashed box: the range for its pl: records.</text>
</svg>

Each account is one block of the index, and each kind is a smaller block inside it. A listing starts at the top of its block and stops at the bottom, so it does not read through the other accounts' entries. Questions across subjects stay inside one account too, although some of them read a separate index of attribute values instead of this one. What the account prefix keeps apart is the data a read looks at, not the machines: every account shares one database and the same servers, so a very busy account can still slow the others down. This is why the account comes first in an ID and the kind comes second.

A prefix is matched as text, one character at a time, and that is occasionally surprising. Ask `wide-2` for the prefix `pl:0000001`, one digit short of a full subject number:

```console
$ tool list_ids '{"account":"wide-2","prefix":"pl:0000001","limit":20}' | jq -c '[.ids[] | sub("acct/wide-2/"; "")]'
["pl:00000010","pl:00000011","pl:00000012","pl:00000013","pl:00000014","pl:00000015","pl:00000016","pl:00000017","pl:00000018","pl:00000019"]
```

Ten subjects, 10 to 19, because every one of their IDs starts with that text. The eight-digit numbers keep this predictable. A complete subject number never matches the start of another one, and text order is number order, so `pl:00000009` sorts straight before `pl:00000010`. With unpadded numbers, the prefix `pl:1` would match `pl:1`, `pl:10` to `pl:19` and `pl:100` onwards, and `pl:10` would sort before `pl:2`.

## What the playground checks

We have been sending the account twice in every request: as `accountId` and inside the ID. The playground compares the two. Ask account `wide-2` for a subject of `deep-1`:

```console
$ api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

Refused with HTTP status 404. Account IDs are compared exactly, so a capital letter is a different account:

```console
$ api subjects '{"accountId":"Deep-1","limit":2}' | jq -c '.error'
{"code":"AccountNotFound","message":"Choose a fixture account"}
```

That is also 404. `AccountNotFound` means the account does not exist. `SubjectNotFound` means the requested subject ID does not belong to that account. The Console tools make the same kind of check, with their own codes and HTTP status 400. Try an account that does not exist, and then subject 0, which is an easy mistake if you count from zero:

```console
$ tool list_kinds '{"account":"nope"}' | jq -c '.error'
{"code":"UnknownAccount","message":"Choose one of deep-1, wide-2, small-3, small-4, small-5 (or 1 to 5)"}
$ tool read_subject '{"account":"deep-1","subject":0}' | jq -c '.error'
{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}
```

Subjects are numbered from 1, the same as the digits in their IDs, and the message tells you the valid range.

So far it looks as if the store keeps a list of accounts and checks every request against it. It does not. Ask `list_accounts` where its list comes from:

```console
$ tool list_accounts '{}' | jq -r '.source'
the sealed roster checked at bring-up (pass checkDirectories to read each account's directory entity live)
```

The roster is the playground's own list of the five accounts it generated. The API and the Console check requests that name an account and a subject number against it before they reach the store. The Console also takes a raw record ID, and that request does not go through the roster at all. Give `read_subject` a raw ID with `root`, in an account nobody created:

```console
$ tool read_subject '{"root":"acct/nope/pl:00000001"}' | jq -c '{subjectId, factCount}'
{"subjectId":"acct/nope/pl:00000001","factCount":0}
```

No error. The store read the ID, found no facts, and returned an empty answer, the same as for any ID nobody has saved. The playground itself relies on this. Remember the bottom row of the grid, position 89:

```console
$ tool change_feed '{"after":88,"limit":1}' | jq -c '.transactions[] | {position, actor, entities: ([.changes[].entity] | unique)}'
{"position":89,"actor":"playground-seed","entities":["acct/playground-internal/load:00000001"]}
$ tool list_kinds '{"account":"playground-internal"}' | jq -c '.error'
{"code":"UnknownAccount","message":"Choose one of deep-1, wide-2, small-3, small-4, small-5 (or 1 to 5)"}
```

The playground keeps its bookkeeping record in an account called `playground-internal`, the store committed it at position 89, and the Console refuses that account because it is not in the roster. The store accepted a save to an account that exists nowhere except in the ID.

That also answers how you create an account: no call does it. An account exists in the store from the first save whose IDs start with its prefix, which is all `playground-internal` has. The directory record is the playground's own convention for naming an account, and `list_accounts` can check its roster against the store by reading each account's directory record at the current position:

```console
$ tool list_accounts '{"checkDirectories":true}' | jq -c '.accounts[] | {account, namespace, directoryFound}'
{"account":"deep-1","namespace":"acct/deep-1/","directoryFound":true}
{"account":"wide-2","namespace":"acct/wide-2/","directoryFound":true}
{"account":"small-3","namespace":"acct/small-3/","directoryFound":true}
{"account":"small-4","namespace":"acct/small-4/","directoryFound":true}
{"account":"small-5","namespace":"acct/small-5/","directoryFound":true}
```

All five roster accounts have their directory record, and `playground-internal` does not appear, because the roster is where the list starts. If your application needs a list of accounts, keep it as records of your own, such as one directory record per account, and have your application check requests against it the way the playground checks its roster.

## What the SDK checks

Go down a level to the SDK and the account is only part of a string. Start a new in-memory session and save a status for subject 1 in two accounts:

<<< @/snippets/guide/accounts.ts#two

```text
1 2
```

The two saves got positions 1 and 2. The in-memory store also has one sequence of positions, shared by both accounts. Each ID reads back its own value, so the two subjects never mix:

<<< @/snippets/guide/accounts.ts#read

```text
[ { type: 'string', value: 'Review' } ]
[ { type: 'string', value: 'Active' } ]
```

Now change one thing and put both accounts in the same save:

<<< @/snippets/guide/accounts.ts#together

```text
3 [ 'acct/deep-1/pl:00000001', 'acct/wide-2/pl:00000001' ]
```

The store accepted it as one commit at position 3, the same kind of commit the playground's loader made at position 82.

You might wonder whether one shared sequence lets a busy account get in the way of a quiet one. On [Saves and receipts](/saves-and-receipts) we made a save conditional on what we had read, with an `EntityState` precondition. If a save in `wide-2` counted as a change for that check, a conditional save in `deep-1` would be refused every time `wide-2` saved something in between. It does not count. Read the `deep-1` subject, let `wide-2` save, then save to `deep-1` on condition that the subject is still as we read it:

<<< @/snippets/guide/accounts.ts#busy

```text
2 4 5
```

We read two facts, `wide-2` committed at position 4, and our conditional save still committed at 5. The precondition compares the subject's own facts, not the position. Send the same save again on the strength of the same old read:

<<< @/snippets/guide/accounts.ts#busy-again

```text
TransactionConflictError
```

This time it is refused, because the `deep-1` subject itself changed at position 5. The playground's `save` action works the same way. Its `expectedPosition` says which read the save was built from, and the check is on that subject's root record, so a save that changes only other records, in this account or another, does not make it stale. The playground also reports some write conflicts inside Datomic as `StaleSave`, so when you get one, read again before you retry.

Now save to an account nobody ever created:

<<< @/snippets/guide/accounts.ts#unchecked

```text
6
```

It committed. The SDK has no list of accounts and is not told who is calling, so it cannot tell a real account from a typing mistake, or a caller from `deep-1` from a caller from `wide-2`.

Reads work the same way. A query whose subject is a variable, instead of one subject ID, matches records in every account at once. Ask for every status in the session:

<<< @/snippets/guide/accounts.ts#query

```text
[
  { '?subject': 'acct/deep-1/pl:00000001', '?status': 'Review' },
  {
    '?subject': 'acct/no-such-account/pl:00000001',
    '?status': 'Review'
  },
  { '?subject': 'acct/wide-2/pl:00000001', '?status': 'Active' }
]
```

Three accounts in one answer, including the one we invented. In SQL terms, this is a `SELECT` that forgot its `WHERE account_id = ?`, and nothing in the store adds that condition for you.

The store does reserve one prefix. IDs that start with `_triplex/` belong to the store's own records, such as the configuration versions on the next page, and your saves cannot write to them:

<<< @/snippets/guide/accounts.ts#reserved

```text
WriteError - Write targets reserved Triplex system namespace: entity _triplex/accounts
```

If you see this error, the ID came from somewhere other than your own naming scheme. Every ID you build with an `acct/` prefix is clear of it.

## Checking the account in your host

The application that runs the SDK for its users is called the **host**, and checking accounts is the host's job. First the host establishes who the caller is and which account they may use; that is your own sign-in and permissions, and the SDK has no part in it. Then, before any read or save, it confirms that every record the request names is in that account. For a save or a direct read, that second check is one regular expression and one comparison per record, because the account is the first part of the ID, and you can put it in one function that every save goes through.

Here is a minimal version. `accountOf` reads the account from an ID, `recordOf` finds the record each operation writes to, and `saveFor` refuses the whole save if any operation is outside the caller's account. A caller from `deep-1` saves to its own subject, then tries a subject of `wide-2` and an ID with no account in it:

<<< @/snippets/guide/accounts.ts#guard

```text
saved at 7
acct/wide-2/pl:00000002 is not in account deep-1
pl:00000002 is not in account deep-1
```

The first save committed at position 7. The second was refused because the ID belongs to `wide-2`. The third was refused because an ID with no `acct/` prefix belongs to no account, and a host should treat that as a mistake rather than let it through.

A retract is the case that is easy to miss. A retract names only an assertion ID, with no subject ID in it, so a check that looks only at subject IDs would let a `deep-1` caller retract a `wide-2` fact. That is why `recordOf` looks the assertion up first. Try retracting the `wide-2` status we saved at position 2, and then a retract by pattern:

<<< @/snippets/guide/accounts.ts#retract

```text
acct/wide-2/pl:00000001 is not in account deep-1
a retract by pattern is not in account deep-1
```

The first line is the retract, refused with the record its assertion belongs to. The second is a retract by pattern, the third kind of operation a save can contain. It withdraws every fact still on record that matches the pattern, whatever its dates, and this one, `{ attribute: ":subject/status" }`, matches the status of every subject in every account. A pattern names no record, so `recordOf` cannot place it in an account and the guard refuses it outright. A stricter guard could accept a pattern whose `entityId` is in the caller's account; this one stays short and refuses them all.

Reads need the same check, and it is shorter, because a read names its record directly. `readFor` does for `entity` what `saveFor` does for `transact`:

<<< @/snippets/guide/accounts.ts#read-guard

```text
[ ':subject/note', ':subject/role', ':subject/status' ]
acct/wide-2/pl:00000001 is not in account deep-1
```

The caller reads its own subject's three attributes and is refused the `wide-2` subject.

These two functions check the records a request names. They do not check what a read returns beyond those records, and three kinds of read can return more. A `reach` follows `ref` values, and a `ref` can point at a record in another account. A query with a variable for the subject answers from every account, as we saw above, so never pass a query from a caller to the store as it is. And a journal entry lists every change in its commit, which can include other accounts, as commit 82 did. For each read your host offers, either check every record in the answer or use a call that is limited to one account. To ask about a whole account, use a question across subjects: it names one account and reads only inside that account, as [Questions across subjects](/questions) shows.

## Choosing IDs for your own records

In your own application you choose the IDs. The playground's scheme is a good one to copy, and each part of it has a reason:

- **Start every ID with `acct/<account>/`.** The gateway reads the account from that prefix, and ID lists and questions across subjects only look inside it. A record whose ID lacks the prefix never shows up in any account's questions.
- **Keep account names to letters, digits, `-` and `_`, at most 64 characters.** ID lists and questions across subjects accept only those names, and refuse any other with the message `account must match [A-Za-z0-9_-]{1,64}`. The `accountOf` function above uses the same pattern, so a name with a space or a `.` in it belongs to no account as far as your host is concerned.
- **Give the root record a kind and a fixed-width number,** such as `pl:00000001`, so that text order matches number order and a shape such as `pl:{8 digits}` can pick out the subjects.
- **Put the records a subject owns under its ID,** such as `pl:00000001/placement:1`, so that one prefix finds the subject and everything that belongs to it.
- **Keep one subject's save inside one account.** The store accepts a save across accounts, as we saw, but your host check refuses it, and a commit that belongs to one account is easier to follow in the feed.

The fourth rule is the one you will use most. Our subject's ID, used as a prefix, finds the subject's root record and everything under it:

```console
$ tool list_ids '{"account":"deep-1","prefix":"pl:00000001","limit":1000}' | jq -c '{returned, complete}'
{"returned":131,"complete":true}
```

That is 131 IDs: the root record and the 130 records the subject owns, which the [Subjects and facts](/concepts) page read with `current`. Add a `/` to the prefix and you get only the owned records. Count them by the kinds in their IDs, ignoring the numbers:

```console
$ tool list_ids '{"account":"deep-1","prefix":"pl:00000001/","limit":1000}' \
    | jq -c '[.ids[] | sub("^acct/deep-1/pl:00000001/"; "") | split("/") | map(sub(":.*"; "")) | join("/")] | group_by(.) | map({(.[0]): length}) | add'
{"custom":7,"placement":2,"placement/task":6,"placement/task/file":2,"placement/task/subtask":31,"placement/task/subtask/field":76,"placement/task/verification":6}
```

Two placements, six tasks under them, and fields under subtasks under tasks, all found by one range read because each record's ID starts with its owner's ID. In a SQL schema you would follow foreign keys from table to table to collect the same records.

Choose the account part with care, because an ID never changes. A save has three kinds of operation, assert, retract and retract by pattern, and none of them renames a record. To move a subject to another account, you save its facts under a new ID in that account; the old ID keeps its history, and the store does not connect the two.

One more warning about the IDs you choose. Subject IDs and attribute names are kept permanently, even after a [removal on request](/removal), because an ID is never treated as a protected value. Never put personal data, such as an email address or a national ID number, in either of them.

## IDs and who assigns them

You have now met six different IDs across these pages. Here they are in one place. Look at the third column: the ones your application assigns are the ones you have to design, and the ones the store assigns you only ever copy.

| ID           | Example from the playground      | Who assigns it                           | Introduced in                               |
| ------------ | -------------------------------- | ---------------------------------------- | ------------------------------------------- |
| Account ID   | `deep-1`                         | Your application                         | This page                                   |
| Subject ID   | `acct/deep-1/pl:00000001`        | Your application                         | [Subjects and facts](/concepts)             |
| Assertion ID | `01M8Z58CW45XEYDHRTQXCR6RDT`     | The store, for each stored fact          | [Subjects and facts](/concepts)             |
| Save ID      | `_tx/01M8Z58HGV0RX4ZDN5Q021Q0R4` | The store, for each commit               | [Saves and receipts](/saves-and-receipts)   |
| Command ID   | `seed:edit-1580774400000:0`      | Your application, for each intended save | [Saves and receipts](/saves-and-receipts)   |
| Position     | `89`                             | The store, in commit order               | [Positions and pinned reads](/pinned-reads) |

The assertion ID and save ID in the table came from one run of the playground, and yours will differ, because the store generates them each time the playground starts. The assertion ID is the one behind our subject's `:subject/account` fact, recorded at position 6, and the save ID and command ID belong to commit 79, the first column of the grid above.

Up to now a subject could hold any fact we cared to save, with any attribute and any value. Next we give records a declared set of attributes, which the store can check a save against when you ask it to, in [Entity types and versions](/entity-types-and-versions).
