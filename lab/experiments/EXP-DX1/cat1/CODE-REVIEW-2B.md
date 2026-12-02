# FIX-FIRST — DX-CAT3RB, gateway review part B

Reviewed `d9738d517..2eddda71b`. Correctness floor for P2 is atomic saves with complete first-field membership on admitted databases.

## 1. Refusal

`main.clj:54–71` classifies an option-off connection and caches the result. `removal_commit.clj:1388–1416` queries the live `:triplex.catalog/ready` ident and scope bootstrap together. `main.clj:612–639` refuses listed POST mutations with `409 CatalogueWriterRequired` before body decoding or account-window maintenance. POST reads skip that maintenance.

| Write path | Option off on an admitted scope |
| --- | --- |
| Plain, compact/protected wire, grouped, prepared, import, and derived saves | Refused at the shared `/v1/db/{db}/transact` dispatch before decoding and before the storage writer. |
| Removal and its own native writes | `/erase` refused before `erase!`. Restore, protection, removal-mode, commit-boundary, log reconcile/rebuild, replay rule, stamp requirement, policy-copy drop and retirement POSTs are also refused. |
| Scope create/reopen and delete | Existing marked scope checks in `main.clj:119,133,167` precede schema/metadata writes and deletion. Fresh option-off databases can still be created. |
| Operation fence, account settings, request-index | Refused for POST. Global stats resets only change process counters. |
| Background native removal completion and failure-triggered repairs | Gate on `catalogue-writable?` at `removal_commit.clj:1445` and `main.clj:890–907`. Read-triggered publication has a separate path at `main.clj:871–873` that writes the authority for an already committed removal. |
| Cross-subject index declaration and backfill | **High.** `main.clj:629–637` omits both mutations, which reach `main.clj:455,457` and native transactions in `cross_find.clj:123,137,211,236`. |

On a fresh admitted lean scope with the cross-subject index enabled, the normal first `POST /v2/db/{db}/index-declaration` with `{"version":1}` should refuse; its handler can create a declaration. Backfill on a declared index can write entries and epochs. Add both actions to the early mutation check and test for the typed refusal and an unchanged native basis. Independent execution follows.

## 2. Unmarked scope, option off

An established scope gets one `d/q` classification on its new connection. Winning option-off creation skips that query. A bare scope remains `:opening` and can be queried again until bootstrap resolves (`main.clj:60–70,623–638`, `removal_commit.clj:1388–1412`). Ordinary saves add in-memory branches but no native catalogue lookup or operation (`storage.clj:298–300,511–513,738–750`).

Builder's paired comparison rerun against the range base exited `0` in `evidence/DX-CAT3RB/option-off.{log,exit}`. It printed `DX-CAT2 paired option-off: both native log summaries and reply streams byte-equal` and `DX-CAT2 authority: controlled records byte-equal, seal chains and retained key inventory match`. `option-off/refs` and `tape.sha256` bind the revision pair and the inputs.

## 3. Retirement

Any caller reaching the catalogue-on gateway's `POST catalogue-retire` with `{}` can call it (`main.clj:644–646`). `privacy/guard` is the per-database SQL or file writer lock, with no caller-identity check. Retirement first persists an external tombstone, renames `ready` to `retired`, and atomically clears `pending` and `pendingBatch`, retaining existing protections (`attribute_catalogue.clj:108–136`).

New declarations under the catalogue-on profile return `409 ProtectionCatalogueNotReady`. An exact existing policy repeat can succeed (`attribute_catalogue.clj:146–155`). Catalogue-on saves continue subject to ordinary policy. An off peer already cached as `:marked` stays read-only until reconnect. An off peer reconnecting to the retired scope uses the legacy policy path. Restart or another on peer cannot create a birth on an existing scope (`attribute_catalogue.clj:47–64,82–90`).

`erase.clj:295–308` retires before restore replay. With the catalogue on, `removal_commit.clj:2327` (`rebuild!`) refuses live admission and enlargement beyond the stored policy. `add-attributes!` at 1697 requires readiness. `adopt-policy!` at 1482 requires readiness before initializing a missing native policy from the verified authority. These helpers do not retire admission themselves.
