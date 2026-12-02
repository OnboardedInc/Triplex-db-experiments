# Publish a release and check its progress

Publish activates a release for an account. A release is a saved set of definitions, such as a policy that flags status `Review`. The playground's `publish` action saves the definitions and moves the account's reference in one commit. A reference is a name that points to a saved release.

## Read the first answer at the activation position

The `publish` response includes the selected subject's answer at the save receipt's `position` and the fixture's current [valid time](/concepts). In the invented fixture, a policy with `reviewStatus` set to `Review` gives `Clear` for `acct/deep-1/pl:00000001` when its status is `Active`. It gives `Review required` for a subject with status `Review`.

```text
Playground -> Write gateway -> Store release and move reference
                                          |
                                     Receipt position
                             /                           \
               Read gateway at that position     Read gateway at that position
                   First subject answer            Account answers in batches
                                                             |
                                                  Write gateway stores answers
```

Later saves can change a subject's current status. The background job reads all inputs at the activation position and stores the answers for the release progress view. [Pinned reads](/pinned-reads)

## Poll until the playground finishes writing answers

1. **Publish.** Send `accountId`, `personId`, `label` and `reviewStatus` to `publish`. The fixture's historical field name `personId` holds a subject ID. Keep `releaseId` and `receipt`. The response's `firstAnswerMs` measures elapsed milliseconds from the start of Publish to the first answer.
2. **Poll.** Call `release` with the same account, the `releaseId` and the subject you want to inspect. Compare `progress.written` with `progress.total`. The reply's `position` starts at activation and follows the latest background write, while `receipt.position` stays at activation.
3. **Check the state.** `writing` means the job is still running. An empty `records` array can mean the chosen subject's answer has yet to be written. `complete` means the playground finished writing the account's answers. `failed` means it stopped with an error name in `progress.error`.

**Wait on `PublishBusy`.** The playground can refuse another Publish while any activation is committing or the same account is writing answers. Poll the running release once you have its ID. Active progress lives in the playground process. Restarting clears that in-memory progress.

Publish with live traffic, including answer and notice completion and shared feed lag. Measured after the release candidate. [Measured results](/current-state)

## Move the console's live reference

Use the console's demo tools through MCP, the protocol that exposes tool calls to clients. `list_releases` shows stored releases and the `test` and `live` references. `move_live` points `live` to an existing release for future writes and returns a receipt. Use the playground's `release` action for the progress fields above. [Local tools](/tools)
