# Docs A review

Findings quote the draft at `0e7758599`. Each finding is counted under its primary rule. Accuracy rule **A1** covers source and evidence; **A2** covers the three named corrections; **A3** covers the owner's decisions. **W1–W10** refer to the owner's writing rules.

## concepts.md

| ID | Rule | Draft line and quote | Fix |
| --- | --- | --- | --- |
| C2 | W4 | 16, “The local API calls these fields `accountId` and `personId` for this fixture.” | Explain the historical fixture name at first use. |
| C3 | W6 | 27, “Business time     Jan 6: Review ------ Feb 10: Active” | Keep both dates and show a correction at the same valid time on either side of a save. |
| C4 | W7 | 31, “A receipt gives you that position.” | Define receipt and show the assertion interval next to the save. |

**Fixed:** C2–C4. The fixture generator and service's `initial` and subject selection establish the example and its account scope. **Open:** None. The fixture holds a string that the playground saves as a reference.

## pinned-reads.md

| ID | Rule | Draft line and quote | Fix |
| --- | --- | --- | --- |
| PR1 | A1 | 3, “or uses the fixture's `earlyPosition` when you omit it.” | State both defaults and name the action that reports them. |
| PR2 | W2 | 17, “when comparing only the recording axis.” | Say “compare what the store knew about one date” and give a procedure. |
| PR3 | W7 | 21, “Keep the first page's snapshot for the entire history scan.” | Define the snapshot as a commit position and connect the playground and SDK fields at first use. |

**Fixed:** PR1–PR3. See `examples/playground/service.ts` for the read and history actions, and `Triples.transactionsForEntity` for SDK pagination. **Open:** None.

## change-feed.md

| ID | Rule | Draft line and quote | Fix |
| --- | --- | --- | --- |
| CF1 | W7 | 7, “A `commit` entry groups changes under the physical Datomic tick `t`.” | Define the log and tick, and describe each transaction field. |
| CF2 | W6 | 24, “A save made after the first poll becomes available to a later poll from its `nextT`.” | Put restart, repeat processing and page size in the steps where they matter. |

**Fixed:** CF1–CF2. Checked `feed.clj`, `DatomicClient.log`, the playground action schema, and the page and ID mapping in `service.ts`. **Open:** None.
