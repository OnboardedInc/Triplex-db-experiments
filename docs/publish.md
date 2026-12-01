# Publish a release and observe its progress

Publish activates a saved configuration for an account. A release is a fixed set of definitions, such as a policy that flags the status `Review`. In the playground, `publish` records the release and moves the account's configuration reference in one commit. A reference is a name that points to a saved release.

## Read the first answer at the release position

Use the `publish` response for the selected subject's first answer. The playground reads the subject's status at `receipt.position`, using the fixture's current valid time. For `person:deep-1:0000001` with status `Active`, a policy with `reviewStatus` set to `Review` returns the decision `Clear`. The same policy returns `Review required` for a subject with status `Review`.

```text
Playground -> save release and move reference -> receipt.position
                  |
                  +-> read selected subject at receipt.position
                  +-> evaluate the account at receipt.position and write answers in batches
```

Later saves can change a subject's current status. The background scan uses the release's original position for its inputs. It writes copies of the evaluated answers for the release progress view. [Pinned reads](/pinned-reads)

## Poll until the account's answers are written

1. Call `publish` with `accountId`, `personId`, `label` and `reviewStatus`. Keep the response's `releaseId` and `receipt`. The response's `firstAnswerMs` measures the first answer.
2. Call `release` with the same account and `releaseId` and the subject you want to inspect. Read `progress.written` against `progress.total`. The reply's `position` tracks the most recent background write, and `receipt.position` still names activation.
3. Treat `writing` as incomplete. An empty `records` array can mean the chosen subject's answer has yet to be written. `complete` means the playground finished writing the account's answers. `failed` means the writer stopped with an error, which appears as `progress.error`.

A second Publish can receive `PublishBusy` while activation is committing or the same account is still writing. Continue polling the existing release before submitting another. The playground keeps progress in its running process. Durable progress across restart and the release candidate's shared change-feed and notice behavior remain unverified. [Measured results](/current-state)

The console's demo MCP release tools have their own flow. `list_releases` shows saved configuration and the `test` and `live` references. `move_live` selects an existing release for future writes and returns the reference move's receipt. Use the playground `release` action for the progress fields above. [Console tour](/console)
