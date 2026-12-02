# DX-CAT2RB — FIX-FIRST (routing finding, provisional)

Reviewed `6b7c423bd` against `a974a12b6`. North star P2, shared-writer delay and atomic commit.
Source references below are under `packages/datomic/gateway/src/triplex/gateway/`.

## 1. Routing

- **Medium — shared-writer delay.** A fresh eligible name adds one exact membership lookup and one native datom; it disables the three subject plans and makes the general scheduler entry ineligible for grouping (`catalogue_write.clj:91–113`, `storage.clj:744–794,555–561`). With scheduling on, an active singleton runs to completion before another ready account is granted a turn (`group.clj:373–404,445–475`). Each first-use save therefore takes its own physical turn where eligible saves could share one. Source schedule: a first-use save takes the lane, an ordinary save for another account arrives, and the ordinary save waits for that native future. No wall-clock measurement.
- The lane rotates ready account classes, caps pending work at 128 per class and 256 total, and optionally caps queued bulk at 64. These bound queued work and turns, with no catalogue-specific service-time or first-use budget. Without group scheduling, general submissions go directly to the peer (and still use sender ordering when requested). The peer cache caps 4,096 entries and 1 MiB of retained name bytes across sessions; these caps bound cache memory. The HTTP commit’s five-second outcome deadline leaves the scheduler’s already-submitted native work in flight.
- Smallest change I would accept: bound first-use work before admission under the enabled profiles and establish ordinary-account progress in a deterministic two-account scheduler case. Keep catalogue assertions in the same transaction.
