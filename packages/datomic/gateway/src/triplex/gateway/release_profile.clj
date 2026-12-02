(ns triplex.gateway.release-profile
  (:require [clojure.data.json :as json]
            [clojure.string :as str]
            [triplex.gateway.admission :as admission]
            [triplex.gateway.cross-find :as cross-find]
            [triplex.gateway.general-prefetch :as general-prefetch]
            [triplex.gateway.group :as group]
            [triplex.gateway.group-cut :as group-cut]
            [triplex.gateway.ids :as ids]
            [triplex.gateway.lean :as lean]
            [triplex.gateway.lean-feed :as lean-feed]
            [triplex.gateway.lean-query :as lean-query]
            [triplex.gateway.pinned :as pinned]
            [triplex.gateway.predecessor :as pred]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.question-reader :as qr]
            [triplex.gateway.removal-scope :as removal-scope]
            [triplex.gateway.subject-hints :as subject-hints]
            [triplex.gateway.subject-save :as subject]
            [triplex.gateway.sweep :as sweep]))

(defn print-settings! []
  ;; [DX-PRF1] Why: report the loaded settings from this gateway process once before serving requests.
  ;; Rejected: echoing launch arguments, which cannot show what the gateway and JVM applied.
  (when-let [profile (System/getenv "TX2_RELEASE_PROFILE")]
    (let [role (System/getenv "TX2_RELEASE_GATEWAY_ROLE")
          bit #(if % "1" "0")
          settings (merge
                     {"TX2_LEAN_NATIVE_QUERY" (bit lean-query/enabled)
                      "TX2_LEAN_NATIVE_LOG" (bit lean-feed/enabled)
                      "TX2_PINNED_SHORTCUT" (bit pinned/enabled)
                      "TX2_PINNED_CUT_LOOKUP" (bit group-cut/current-lookup)
                      "TX2_CROSS_INDEX" (bit cross-find/enabled)
                      "TX2_QUESTION_ROUTES" (str/join "," (sort qr/routes))
                      "TX2_REMOVAL_PER_ACCOUNT" (bit removal-scope/enabled)
                      "TX2_ATTRIBUTE_CATALOGUE" (bit privacy/catalogue-enabled?)
                      "TX2_REMOVAL_REPLAY_RULE" (bit @(requiring-resolve 'triplex.gateway.removal-commit/replay-rule))
                      "TX2_REMOVAL_WORKER_DATABASE_WIDE" (bit @(requiring-resolve 'triplex.gateway.removal-commit/worker-database-wide))
                      "TX2_REMOVAL_WORKER_COMPLETE_MS" (str (or @(requiring-resolve 'triplex.gateway.removal-commit/worker-complete-ms) 0))}
                     (case role
                       "write" {"TX2_SUBJECT_SAVE" (bit subject/enabled)
                                "TX2_SUBJECT_NUMERIC_OWNER" (bit subject/numeric-owner?)
                                "TX2_SUBJECT_ORDERED_IDS" (bit subject/ordered-ids?)
                                "TX2_SUBJECT_WIDE" (bit subject/wide?)
                                "TX2_SUBJECT_HINTS" (bit subject-hints/enabled)
                                "TX2_GENERAL_PREFETCH" (bit general-prefetch/enabled)
                                "TX2_PREDECESSOR_LOOKUP" (bit pred/enabled)
                                "TX2_GROUP_COMMIT" (bit group/enabled)}
                       "read" {"TX2_READ_FILTER_EARLY" (bit lean/early-attribute-filter)
                               "TX2_READ_PERMITS" (str admission/read-permits)
                               "TX2_ID_LISTS" (bit ids/enabled)
                               "TX2_SWEEP" (bit sweep/enabled)
                               "reader.cores" (str (.availableProcessors (Runtime/getRuntime)))
                               "reader.cache" (System/getProperty "datomic.objectCacheMax")}
                       (throw (IllegalArgumentException. "Profile gateway role must be write or read"))))]
      (println (str "TRIPLEX_RELEASE_PROFILE "
                    (json/write-str {:profile profile :role role :source (System/getenv "GATEWAY_SOURCE_SHA256")
                                     :settings settings}))))))
