;; [DX-ERA7, the ninth review's V2, V3 and V8] In process, on any gateway source (the regression and paired helpers
;; only), one JVM whose settings era7/options.sh chooses (the replay rule's permission, the stamp requirement's
;; permission). Each case prints ERA7_OPT lines; era7/options.sh compares the one branch's with the head's.
;;   V3     a save the decline check refuses (framed before a removal of its subject), with the save line's guard!
;;          refusing every save (a marker refusal, 409 GuardMarker): which answers first, and whether the declined
;;          command was recorded. With the rule on the one branch answers the decline and records it; the fix answers
;;          guard!'s refusal and records nothing. With the rule off both answer guard!'s refusal (the save line's
;;          decline check runs after guard! in the writers).
;;   V2     with the rule on and the stamp requirement on, three saves of a never-removed subject's protected value:
;;          stating frameSourceK only (this SDK's optimistic first attempt), stating neither frameSourceK nor
;;          removalSeen (an SDK older than the save line), stating removalSeen: each answer and removalStampMissing.
;;   V8     the frontier of an unprotected database: its answer and how many times it looked the replay rule's
;;          attribute up (d/entid of :triplex.scope/replay-rule).
(ns era7-options
  (:require [clojure.data.json :as json] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage] [triplex.gateway.stats :as stats]
            [triplex.gateway.account-claims :as account-claims]
            [wfix1-regression :as offers] [b2-paired :as paired]))

(def rule-permitted (= "1" (System/getenv "TX2_REMOVAL_REPLAY_RULE")))
(defn line [tag m] (println "ERA7_OPT" tag (json/write-str m)))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])
(defn head [conn] (storage/head-position (d/db conn)))
(defn declined-count [conn]
  (let [db (d/db conn)]
    (if-let [a (d/entid db :triplex.removal/declined-command)] (count (seq (d/datoms db :aevt a))) 0)))
(defn protect! [name] (outcome (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" false})))

(defn v3 []
  (offers/in-scope
    (fn [name conn]
      (let [declared (protect! name)
            seed (outcome (offers/send name (paired/save-frame "v3-seed" "acct/a/one" ":v" "v-a" nil nil)))
            framed (head conn)
            removal (outcome (offers/route name "v2" "erase" {"commandId" "v3-rm" "selectors" [{"entityId" "acct/a/one" "attribute" ":v"}]}))
            late (assoc (paired/save-frame "v3-late" "acct/a/one" ":v" "v-late" nil framed) "frameSourceK" framed)
            answer (with-redefs [account-claims/guard! (fn ([_] (throw (ex-info "guard marker" {:status 409 :code "GuardMarker"})))
                                                         ([_ save?] (when save? (throw (ex-info "guard marker" {:status 409 :code "GuardMarker"})))))]
                     (outcome (offers/send name late)))]
        (line "V3" {:rulePermitted rule-permitted :declared declared :seed seed :removal removal
                    :answer answer :declinedRecorded (declined-count conn)
                    :stored (some? (d/entid (d/db conn) [:triplex.tx/operation-id "v3-late"]))})))))

(defn v2 []
  (offers/in-scope
    (fn [name conn]
      (let [declared (protect! name)
            seed (outcome (offers/send name (paired/save-frame "v2-seed" "acct/b/one" ":v" "v-b" nil nil)))
            required (outcome (offers/route name "v2" "removal-stamp-required" {}))
            missing #(get @stats/counts :removalStampMissing 0)
            send (fn [op extra]
                   (let [before (missing)
                         input (merge (paired/save-frame op (str "acct/b/" op) ":v" (str "v-" op) nil nil) extra)
                         r (offers/send name input)]
                     {:answer (outcome r) :counted (- (missing) before)}))
            frame-only (send "frame-only" {"frameSourceK" (head conn)})
            neither (send "neither" {})
            seen (send "seen" {"removalSeen" 0})]
        (line "V2" {:rulePermitted rule-permitted :declared declared :seed seed :requirement required
                    :frameSourceKOnly frame-only :neither neither :removalSeen seen})))))

(defn v8 []
  (offers/in-scope
    (fn [name conn]
      (let [looks (atom 0) entid d/entid
            r (with-redefs [d/entid (fn [db x] (when (= x :triplex.scope/replay-rule) (swap! looks inc)) (entid db x))]
                (offers/route name "v2" "erasure-frontier" nil))]
        (line "V8" {:answer (outcome r) :body (dissoc (:body r) "database") :ruleLookups @looks})))))

(v3)
(v2)
(v8)
(println "ERA7_OPT_DONE")
(shutdown-agents)
(System/exit 0)
