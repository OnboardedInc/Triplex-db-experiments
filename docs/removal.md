# What removal on request changes

Declare a field as protected before saving values that may need removal, such as `:person/protected-code`. A protected value is never looked up by value. Start with a subject ID or an assertion ID, which identifies one saved assertion.

Field names are kept permanently. Use a reusable name such as `:person/protected-code` and keep personal data out of the field name and subject ID. The SDK's protected write path accepts strings for declared fields on this branch. The host supplies the declaration and the protected connection. [Release profile](/profile)

## Move clear values to a new protected field

Use a new field when the original field already holds clear values. A declaration alone leaves old history in place.

1. Declare a new field, for example `:person/protected-code-v2`, in the protected database before saving to it.
2. Move the values to the new field through the host's protected write path. Read and select subjects by ID.
3. Retire the old values and stop writing the old field. Use an approved migration plan for old history that still contains those clear values. Migration of existing data is scheduled for 0.2. [Roadmap](/roadmap)

## Request removal by identity and check an earlier read

Submit removal through the host's `DatomicClient.erase` with a `commandId` and selectors. A selector can identify one assertion, one subject's protected fields, or one protected field on a subject. Keep the receipt's `txId` and `position`. The SDK retries unknown outcomes using the same command identity.

A later read of an old position can return an `erased` marker where the protected value used to appear. The marker carries the previous value type, the removal time and the removal transaction ID. A supported read can still report that the assertion existed. A read route that cannot serve protected data can refuse the request. [Pinned reads](/pinned-reads)

The per-account rule guards saves and derived writes according to the subject or account they depend on. The database still orders removals in one log. In the playground on this source, the `erase` action returns `ErasureUnavailable`; the local fixture does not demonstrate removal across its full read surface.

## Checks and known limits

| Scope                                              | What was checked                                                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK unit test on this branch                       | A synthetic protected save request is sealed and tied to its scope and attempt.                                                                                      |
| Earlier per-account gateway fixture at `d5650bdeb` | Small synthetic cases covered save retries, read-cut races, and receipt and journal recovery. A declaration scan also checked 2,000 subjects and 20 later additions. |
| Earlier storage diagnostic at `b808f2ea2`          | A 700-subject fixture with 94,848 facts recorded observations from latest, fresh historical, held and log reads. This used an earlier removal path.                  |
| Release candidate at scale                         | Not verified. The branch's playground action refuses removal, and no release-candidate removal result at one billion records was available for this guide.           |
