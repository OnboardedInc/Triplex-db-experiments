---
description: Find an invented subject in the Console, compare its facts and inspect the receipt for an edit.
---

# Find a subject and inspect a change

Open the address labeled **Triplex Console**. The Console sends local tools to the same playground
database used by the local API. It shows the result and the database position the result came from.

```text
Browser → Console server → read or write gateway → Datomic → PostgreSQL
```

## Open account deep-1 and subject 1

1. On **Home**, find **Browse the data**, select account `deep-1` and choose **Open**.
2. Enter `1` under **Go to subject** and choose **Open**. The fixture's root record for this
   subject is `person:deep-1:0000001`.
3. If the numbered page shows an empty result or a different root ID, open
   `/entities/person%3Adeep-1%3A0000001` on the Console address. The numbered route on this build
   constructs an ID in the older `acct/.../pl:...` format. The direct entity route accepts the
   fixture ID.

The root record is the subject's starting point for browsing related records. On the direct
entity page, turn on **Read as subject** to include related records, such as tasks.

## Compare current facts and history

1. In **Facts**, select the root in the entity tree and find `:person/note`. The shipped fixture
   has `Log-11a2vw8` at its current valid time before you change the note.
2. Select the row to open **History** for that fact. Compare its values and valid intervals. A valid
   interval says when a fact applied, such as the dates an old note was in effect.
3. Use **Journal** to see the saves for the selected entity, newest first. A journal entry shows the
   position, record time, actor, command and changes. Record time says when the store learned a
   fact.

## Save a note and inspect the receipt

1. Find the root's `:person/note` row in **Facts** and select **Edit**.
2. Enter `Docs note` as the new value and keep **now**. The **Transaction** tab shows the tool call
   and a preview of the operations.
3. Select **Commit**. The receipt notification shows the saved position and, when available, the
   time, command ID and whether the read at that position matched.
4. Use **Journal** in the notification or on the entity page. Open the row at the receipt's
   position to inspect the saved changes.

A transaction is one save the store commits as a unit. If a conflicting change arrived first,
reload the facts and review the edit before committing again.

## Query the note and see the timings

Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`. Paste this
Triplex Datalog query, a JSON description of which facts to match and which values to return.

```json
{
  "find": ["?note"],
  "where": [["person:deep-1:0000001", ":person/note", "?note"]]
}
```

Choose **Run**. **Table** shows the result. **JSON** shows the full reply, including its position.
**Plan** shows how the query ran when the reply includes a plan. Use **Pin this position** to run
another read from the same point in the commit sequence.

| Timing     | What the Console measures                                           |
| ---------- | ------------------------------------------------------------------- |
| Store      | Gateway handling time summed across the requests in the answer.     |
| Console    | Local evaluation time, when the Console computed the answer itself. |
| Round trip | Elapsed time on the machine running the Console server.             |

The built pages rendered in Chromium without a database connection. The query returned the fixture
note in an in-memory test. The numbered route, direct-route read, live save and receipt inspection
are to confirm at the release candidate. [Local actions and Console tools](/tools)
