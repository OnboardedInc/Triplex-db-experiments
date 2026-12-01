(ns triplex.gateway.group-cut-guard
  (:require [datomic.api :as d] [triplex.gateway.group-cut :as group-cut] [triplex.gateway.pinned :as pinned])
  (:import [java.util.concurrent.atomic LongAdder]))

;; [DX-RD8] Why: both pinned-read options are off unless set to "1" (the owner has not decided the default; the
;; hardened lookup and the audit gate merge either way, rd6/REVIEW-3.md, "If the owner keeps both options off by
;; default"). Unset or "0" means off, "1" means on; any other value refuses to start, as under the on-by-default rule
;; (DX-RD7, second pass), so "true", "on" or "false" never silently picks a side. Set here, in the last namespace main.clj
;; loads: pinned.clj and group_cut.clj load before commit.clj, and editing their definitions would renumber generated
;; names inside the stored functions (identities, G2). Every reader of the two vars reads them at call time. A JVM that
;; loads the read code without main.clj keeps pinned.clj's and group_cut.clj's own rule (on only with "1"), which now
;; agrees with this one except that it does not refuse.
;; Rejected: on by default (DX-RD7's second pass; the owner's decision, not made); off for any value but "1" (a typo
;; meant as on would run off without a word).
(defn setting [variable]
  (let [v (System/getenv variable)]
    (case v
      "1" true
      (nil "0") false
      (throw (IllegalArgumentException. (str variable " must be unset (off), 0 (off) or 1 (on), not " (pr-str v)))))))
(alter-var-root #'pinned/enabled (constantly (setting "TX2_PINNED_SHORTCUT")))
(alter-var-root #'group-cut/current-lookup (constantly (setting "TX2_PINNED_CUT_LOOKUP")))

;; [DX-RD7] Why: the cut lookup (TX2_PINNED_CUT_LOOKUP) answers a grouped-save position from the current database, which
;; is exact only while no writer retracts a position or asserts one again (rd6/REVIEW-1.md R6-3: a raw retraction of an
;; interior member's position, or the same number asserted again on another entity, made 2 of 6 reads differ). Here the
;; current answer is taken only when the position's history holds exactly its one assertion; any other history (a
;; retraction, a second assertion) sends the read to the lookup on the past view, which is the reference. One seek into
;; the history index replaces the builder's seek into the current one. A position whose history holds no datom at all
;; is held by no view (the view is the current database as of an earlier t, rd6/REVIEW-2.md section 1), so nil is the
;; exact answer for it, and the solo saves keep the option's gain.
;; Installed from here, loaded last by main.clj, only with the option on: editing group_cut.clj (loaded before
;; commit.clj) would renumber generated names inside the stored functions, whose identities hash their text (the way
;; cross_index.clj installs the short-cut's rule). With the option off nothing is replaced.
;; Rejected: the builder's lookup unchanged (rests on a writer rule nothing checks); the review's form (a history seek,
;; then the builder's current seek: two seeks); refusing the current answer for a position never written (every pinned
;; read of a solo save would pay the walk the option removes).
(def unguarded @#'group-cut/member-at)
(def ^LongAdder fallbacks (LongAdder.))
;; [DX-RD7, second pass] What the guard did, so a run can show it was active: lookups it answered from the position's
;; one assertion, from an empty history, and those it sent to the past view.
(def ^LongAdder accepted (LongAdder.))
(def ^LongAdder never-written (LongAdder.))

(defn member-at [db cut]
  (let [t (d/as-of-t db) current pinned/*current*]
    (if (and group-cut/current-lookup t current)
      (when-let [a (d/entid current :triplex.group/position)]
        (let [[^datomic.Datom x y] (take 2 (d/datoms (d/history current) :avet a cut))]
          (cond
            (nil? x) (do (.increment never-written) nil)
            (and (nil? y) (.added x) (= cut (.v x))) (do (.increment accepted) (when (<= (.tx x) (d/t->tx t)) (.e x)))
            :else (do (.increment fallbacks) (d/entid db [:triplex.group/position cut])))))
      (d/entid db [:triplex.group/position cut]))))

(when group-cut/current-lookup
  (alter-var-root #'group-cut/member-at (constantly member-at))
  ;; [DX-RD7, second pass] Why: the guard reports itself in the reader's readback (/v2/admin/scan-stats, its
  ;; pinnedShortcut map, which is pinned/stats), only with the cut lookup on, so the option-off readback stays the one
  ;; branch's byte for byte. Rejected: a field in main.clj's write-options map (main.clj's body; the option itself is
  ;; already there as pinnedCutLookup).
  (alter-var-root #'pinned/stats
    (fn [stats]
      (fn [] (assoc (stats) :cutLookupGuard {:installed (= member-at @#'group-cut/member-at)
                                             :accepted (.sum accepted) :neverWritten (.sum never-written)
                                             :fallbacks (.sum fallbacks)})))))
