# DX-ACT11 independent review

**Per-account rule: FIX-FIRST. Database-wide rule: FIX-FIRST.** Source finding below applies to both rules. Live verification is in progress. Reviewed `eaa339878`, based on `756bea034` plus the SDK removal transaction decoder. North star P3 and P5 correctness, under the lab scope and targets.

## 1. Settlement can yield stale values after removal

**High.** `actv-lazy/join/account.ts:955` skips the removal check for owed records. `actv-lazy/join/archive.ts:578–589` now supplies the first and last settled subject to a caller before checking the progress stamp. The old owed-record check ran before any archive page was read. The final exception cannot retract a value returned by a previous `next()` call. A caller that reads one row and closes the iterator never runs the trailing check.

Reproduction schedule from the code: publish an owed release in a database with declared protection. Settle at least one byte-framed change containing a protected value and let its removal publish. For the per-account rule, remove in the release's account or in unscoped data. Only then start `archive.storedStream(release)` and request its first row. The first row can contain the removed value. The next iterator operation can refuse, after the first row is visible. The release marker exemption makes this possible even when the iterator is created after the removal.

Check the progress stamp before loading its pages and before each externally visible yield. Keep the same progress-stamp basis for fresh post-removal settlement. Add the schedule above to the merge gate, asserting the first `next()` rejects. The materialized reader checks before returning, but still loads stale pages before the check. `RecordedNotices.orderedPackets` likewise reads old packet rows from an explicitly supplied old position before its per-packet checks. Put the frontier check ahead of those reads if the claim is that the old contents are never read.
