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

An established scope gets one `d/q` classification on its new connection. Winning option-off creation skips that query. A bare scope remains `:opening`; later checks can query again until bootstrap resolves and a final profile is cached (`main.clj:60–70,623–638`, `removal_commit.clj:1388–1412`). On an established ordinary save the new work is the in-memory profile and action check, the disabled catalogue context, and nil/flag branches in storage. There is no new native catalogue lookup or catalogue operation per save (`storage.clj:298–300,511–513,738–750`). The paired comparison is running.
