# DX-LK2 runs: every result line

Run 2026-12-01 02:07:44 to 02:08:28 EST, one ordinary heavy token, five containers one at a time (each 3 GiB, 2 CPUs,
`--network none`), the gateway sources of the one branch `53f131393` mounted read-only on the shared runtime image
`sha256:21a67288007d…` by ID, the FILE removal authority, in-memory Datomic, `lk1/probe.clj` and `lk2/probe2.clj` of this
branch (`c014846c9`). Times are diagnostic. "Lock removed" is the study's emulation (`lk1-probe/*bypass*`: the guarded
branch without its lock), not D3's routing. "Exact after": every protected value of the removed subject reads as the
removal's marker (lk1 `exact?`). Probe verdict FAIL marks a violation found (F1); M1 passes when its check finds the
violation it plants.

| Run | Writer | Rule | Seal | Lock | Outcome | Exact after | Probe verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | grouped | database-wide | unsealed | removed | batches [[leader], [A-stale, B-fresh]]; stale [409, CasConflict]; fresh 200 (groupSize 1); leader (account c) [409, CasConflict]; removal 200 | yes | pass |
| G1 | grouped | database-wide | sealed | removed | batches [[leader], [A-stale, B-fresh]]; stale [409, CasConflict]; fresh 200 (groupSize 1); leader (account c) [409, CasConflict]; removal 200 | yes | pass |
| R8 | grouped | database-wide | unsealed | as today | save [409, ErasureReplayDeclined] in 1512.66 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | grouped | database-wide | unsealed | removed | save [503, ErasureFrontierUnavailable] in 6.7 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | grouped | database-wide | sealed | as today | save [409, ErasureReplayDeclined] in 1521.82 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | grouped | database-wide | sealed | removed | save [503, ErasureFrontierUnavailable] in 3.96 ms (answered before publication: True); removal 200 | yes | pass |
| G1 | grouped | per account | unsealed | removed | batches [[leader], [A-stale, B-fresh]]; stale [409, ErasureReplayDeclined]; fresh 200 (groupSize 1); leader (account c) 200; removal 200 | yes | pass |
| G1 | grouped | per account | sealed | removed | batches [[leader], [A-stale, B-fresh]]; stale [409, ErasureReplayDeclined]; fresh 200 (groupSize 1); leader (account c) 200; removal 200 | yes | pass |
| R8 | grouped | per account | unsealed | as today | save [409, ErasureReplayDeclined] in 26.52 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | grouped | per account | unsealed | removed | save [409, ErasureReplayDeclined] in 9.16 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | grouped | per account | sealed | as today | save [409, ErasureReplayDeclined] in 1510.38 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | grouped | per account | sealed | removed | save [409, ErasureReplayDeclined] in 5.22 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | general | database-wide | unsealed | as today | save [409, ErasureReplayDeclined] in 1525.13 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | general | database-wide | unsealed | removed | save [503, ErasureFrontierUnavailable] in 4.71 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | general | database-wide | sealed | as today | save [409, ErasureReplayDeclined] in 1509.04 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | general | database-wide | sealed | removed | save [503, ErasureFrontierUnavailable] in 4.78 ms (answered before publication: True); removal 200 | yes | pass |
| F1 | general | database-wide | sealed | as today | first 200, second [409, OperationDuplicate]; key checks overlapped False; read of the committed value 200, readable True | - | pass |
| F1 | general | database-wide | sealed | removed | first 200, second [409, OperationDuplicate]; key checks overlapped True; read of the committed value 503, readable False | - | FAIL |
| M1 | general | database-wide | unsealed | removed | save 200 after removal 200; readable removed rows 1 | NO | pass |
| R8 | server | database-wide | unsealed | as today | save [503, ErasureFrontierUnavailable] in 16.62 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | database-wide | unsealed | removed | save [503, ErasureFrontierUnavailable] in 9.05 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | database-wide | sealed | as today | save [503, ErasureFrontierUnavailable] in 4.52 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | database-wide | sealed | removed | save [503, ErasureFrontierUnavailable] in 5.08 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | per account | unsealed | as today | save [409, ErasureReplayDeclined] in 33.73 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | per account | unsealed | removed | save [409, ErasureReplayDeclined] in 14.38 ms (answered before publication: True); removal 200 | yes | pass |
| R8 | server | per account | sealed | as today | save [409, ErasureReplayDeclined] in 1511.44 ms (answered before publication: False); removal 200 | yes | pass |
| R8 | server | per account | sealed | removed | save [409, ErasureReplayDeclined] in 7.37 ms (answered before publication: True); removal 200 | yes | pass |

Archive: the private evidence folder, `DX-LK2/DX-LK2-runs-2026-12-01.tar.gz` (SHA-256

`642dea25c76cd721458785a88c6b65548a1b221645827bf4bbd68e3ae512393e`, 69 entries: the five run folders with their logs, the

batch log, the launcher and its log).
