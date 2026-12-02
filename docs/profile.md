# Triplex 0.1 release profile

Triplex 0.1 uses one Datomic database for all accounts, backed by PostgreSQL with synchronous commit on. Synchronous commit makes PostgreSQL wait for the commit record to reach durable storage before acknowledging it. A profile is the set of settings that run together, such as the writer's commit mode and the read gateway's cache size. [Architecture](/architecture)

Declare protected fields before saving values to them. The declaration lists the fields covered by the removal policy. For example, declare `:person/protected-code` before the first protected write to it. `TX2_PROTECTION_UNSEALED_FOR_TESTS` is a test override. [Removal on request](/removal)

The playground starts the release switches with an invented fixture and a smaller CPU and cache budget for its read gateway. The server session uses the measured reader placement and cache. [Local settings](/settings)

<!-- release-profile -->

## To confirm at the release candidate

Check these 0.1 targets on the same release candidate.

- **One commit per subject's save.** Read the write gateway's selected commit function and confirm that it is installed in the database. Save several fields for one subject, then check that one receipt covers the save and all fields are visible at its position.
- **Pinned read shortcut on.** Read back `pinnedShortcut` on the read gateway. Compare a [pinned read](/pinned-reads) with the shortcut on and off for an unchanged subject, where the reader may reuse current rows, and for a subject changed after the requested position.
- **Pinned cut lookup on.** Read back `pinnedCutLookup` on the read gateway. Confirm that finding a commit in the current index yields the same answer as finding it in the requested database view, which controls which commits are visible.
- **Tuned reader on.** Read back the dedicated read gateway's cache size, CPU allocation and how many reads it admits at once. Match those settings to the candidate profile and the recorded scorecard settings.
- **Per-account removal rule on.** Check the active rule on the shared database and record the removal worker and authority settings. Check a protected save and an old read after removal. Confirm how the candidate handles dependent writes, replay and Publish answer and notice writes.
- **Attribute catalogue on.** The catalogue remembers field names already used, such as `:person/status`, so a protection declaration can check whether a field has held values. Confirm the catalogue is ready on a newly created database. Record its startup requirements, which declarations it allows, and how it handles databases created without it.
- **PostgreSQL and scorecard identity.** Read back `synchronous_commit`. Record candidate source, gateway image and source hash, database identity and actual startup settings for each scorecard run. Match each reported measurement to the source and settings that produced it. [Measured results](/current-state)

## Derived copies move to 0.2

A derived copy is a separate store built from the fact database for a read workload such as reporting. The work to verify these copies moves to 0.2. [Roadmap](/roadmap)
