---
description: Find an invented subject in the Console, compare its facts and inspect the receipt for an edit.
---

# Find a subject and inspect a change

Open the address labeled **Triplex Console**. The Console and [local API](/local-api) use the
same playground database. A gateway is the process that sends a request to Datomic. The Console
shows which commit position each answer came from. [What a position means](/pinned-reads)

```text
Browser → Console server → read or write gateway → Datomic → PostgreSQL
```

## Open the root record for subject 1 of account deep-1

1. On **Home**, find **Browse the data**, select account `deep-1` and choose **Open**.
2. In **Go to subject**, enter `1` and choose **Open**. The Console looks up the subject number in
   the connected account and opens `acct/deep-1/pl:00000001`.
3. Turn on **Read as subject** to include related records, such as tasks. The root record is the
   subject's main record and points to its related records.

## Compare the current note, its history and its journal

1. In **Facts**, select the root record in the entity tree and find `:person/note`. The small
   fixture starts with `Log-11a2vw8` at the playground's current valid time.
2. Select the row to open **History**. Compare the values and valid intervals. A valid interval
   says when a fact applied, such as the dates an older note was in effect.
3. Open **Journal** to see the selected record's saves, newest first. A journal entry shows the
   position, record time, actor, command and changes. Record time says when the store learned a fact.

## Save a note and find its receipt in the journal

1. In **Facts**, find the root record's `:person/note` and select **Edit**.
2. Enter `Release-line Console note` and keep **now**. The **Transaction** tab previews the tool call and
   the changes. A transaction is one save the store commits as a unit.
3. Select **Commit**. The receipt confirms the save and shows its position. The notification
   can also show the time, command ID and whether the value read at that position matched.
4. Open **Journal** from the notification or on the record page. Open the row at the receipt's
   position to inspect the saved changes.

If another save changed the record first, reload the facts and review your edit before committing
again. In the live tool check, `save_facts` returned position `95`, the value
`Release-line Console note`, and `readbackMatches: true`. The journal included the same save.

## Query the note and read the timings

1. Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`.
2. Paste the Triplex Datalog query below. The JSON describes the facts to match and the values
   to return. This query asks for the current note.
3. Choose **Run**. **Table** shows the value. **JSON** shows the full reply and its position.
   **Plan** shows how the query ran when the reply includes a plan.
4. Use **Pin this position** to run another read at that point in the commit sequence.

```json
{
  "find": ["?note"],
  "where": [["acct/deep-1/pl:00000001", ":person/note", "?note"]]
}
```

| Timing     | What the Console measures                                                      |
| ---------- | ------------------------------------------------------------------------------ |
| Store      | Total time spent in the gateway for the requests that produced the answer.     |
| Console    | Time spent computing the answer in the Console server, when it does that work. |
| Round trip | Elapsed time on the machine running the Console server.                        |

## Try the protected example

In **Ask your assistant**, open `remove_on_request` and choose **Try it here**. Enter account
`deep-1` and subject `1`. The Console shows **Removal complete** after the playground verifies
the erased marker. The receipt covers the separate protected example. [Removal on request](/removal)

## Compare a question across two accounts

Open **Ask across subjects** and choose `deep-1` and **Subjects (root records)**. Choose
**A count** and **Ask**. With no conditions the small fixture has 16 subjects. Once the count
is complete, choose `wide-2` under **Compare account** to see its 160 subjects at the
same recorded position and valid time.

## What the live tool check covers

The Console served its built page and JavaScript. Its tool server returned the facts, note
history, query result, save receipt and journal from the running playground. The account selection,
table and tab clicks, edit sheet, receipt notification and position button are separate walkthrough
steps. [Local actions and Console tools](/tools)
