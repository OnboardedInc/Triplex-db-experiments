;; [DX-ERA7R, review 2: the removal option fixes] V2, V3 and V8 in process, on any gateway source, in one JVM whose
;; writer and permissions era7/review/review.sh chooses (ERA7R_CLJ=options2.clj, ERA7R_EXTRA_ENV for the replay rule's
;; and the stamp requirement's permissions). Prints ERA7R_OPT lines; era7/review/options2_cmp.py compares two sources.
;;   V3-ORDER  a protected save of a never-removed subject on an unsealed database (the per-subject writer takes the
;;             unlocked path, the general writer the locked one): the order in which guard! ("guard": the save's own,
;;             which can refuse; "guard-window": close-window!'s, which cannot) and the decline check run.
;;   V3-MARKER the same database: a save framed before a removal of its subject (the decline check refuses it), with
;;             guard! refusing every save (409 GuardMarker): the answer and the declined commands recorded.
;;   V2        the rule and the stamp requirement on: a never-removed subject's save stating frameSourceK only, stating
;;             neither, stating removalSeen; and a save stating frameSourceK from before a removal of its subject (the
;;             frame point must still decline it: stating frameSourceK is no way past the rule). Each answer, whether
;;             stored, and how much removalStampMissing moved.
;;   V8        the frontier of an unprotected database and of an unsealed protected one: the answer and how many times
;;             the stored rule was read (removal-commit/replay-rule-stored?).
(ns era7r-options
  (:require [clojure.data.json :as json] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage] [triplex.gateway.stats :as stats]
            [triplex.gateway.account-claims :as account-claims] [triplex.gateway.subject-save :as subject]
            [wfix1-regression :as offers] [b2-paired :as paired]))

(require 'triplex.gateway.removal-commit)
(def setting (or (System/getenv "ERA7R_SETTING") "unnamed"))
(def rule-permitted (= "1" (System/getenv "TX2_REMOVAL_REPLAY_RULE")))
(defn emit [tag m] (println "ERA7R_OPT" (json/write-str (merge {:setting setting :rulePermitted rule-permitted :case tag} m))))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])
(defn head [conn] (storage/head-position (d/db conn)))
(defn stored? [conn op] (some? (try (d/entid (d/db conn) [:triplex.tx/operation-id op]) (catch Exception _ nil))))
(defn declined-count [conn]
  (let [db (d/db conn)]
    (if-let [a (d/entid db :triplex.removal/declined-command)] (count (seq (d/datoms db :aevt a))) 0)))
(defn protect! [name] (outcome (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" false})))
(def guard-var #'triplex.gateway.account-claims/guard!)
(def decline-var (resolve 'triplex.gateway.removal-commit/decline-check!))
(def stored-var (resolve 'triplex.gateway.removal-commit/replay-rule-stored?))

(defn v3 []
  (offers/in-scope
    (fn [name conn]
      (let [declared (protect! name)
            calls (atom [])
            guard @guard-var decline @decline-var
            order (with-redefs-fn {guard-var (fn [& args] (swap! calls conj (if (or (= 1 (count args)) (second args)) "guard" "guard-window")) (apply guard args))
                                   decline-var (fn [& args] (swap! calls conj "decline") (apply decline args))}
                    #(outcome (offers/send name (paired/save-frame "v3-order" "acct/o/one" ":v" "v-o" nil nil))))]
        (emit "V3-ORDER" {:declared declared :answer order :calls @calls})
        (let [_ (offers/send name (paired/save-frame "v3-seed" "acct/a/one" ":v" "v-a" nil nil))
              framed (head conn)
              removal (outcome (offers/route name "v2" "erase" {"commandId" "v3-rm" "selectors" [{"entityId" "acct/a/one" "attribute" ":v"}]}))
              late (assoc (paired/save-frame "v3-late" "acct/a/one" ":v" "v-late" nil framed) "frameSourceK" framed)
              marker (fn [& _] (throw (ex-info "guard marker" {:status 409 :code "GuardMarker"})))
              answer (with-redefs-fn {guard-var (fn ([_] (marker)) ([_ save?] (when save? (marker))))}
                       #(outcome (offers/send name late)))]
          (emit "V3-MARKER" {:removal removal :answer answer :declinedRecorded (declined-count conn) :stored (stored? conn "v3-late")}))))))

(defn v2 []
  (offers/in-scope
    (fn [name conn]
      (let [declared (protect! name)
            seed (outcome (offers/send name (paired/save-frame "v2-seed" "acct/b/one" ":v" "v-b" nil nil)))
            required (outcome (offers/route name "v2" "removal-stamp-required" {}))
            missing #(get @stats/counts :removalStampMissing 0)
            send (fn [op owner extra]
                   (let [before (missing)
                         r (offers/send name (merge (paired/save-frame op owner ":v" (str "v-" op) nil nil) extra))]
                     {:answer (outcome r) :stored (stored? conn op) :counted (- (missing) before)}))
            frame-only (send "frame-only" "acct/b/two" {"frameSourceK" (head conn)})
            neither (send "neither" "acct/b/three" {})
            seen (send "seen" "acct/b/four" {"removalSeen" 0})
            _ (offers/send name (paired/save-frame "v2-c" "acct/c/one" ":v" "v-c" nil nil))
            framed (head conn)
            removal (outcome (offers/route name "v2" "erase" {"commandId" "v2-rm" "selectors" [{"entityId" "acct/c/one" "attribute" ":v"}]}))
            late (send "late-frame" "acct/c/one" {"frameSourceK" framed})]
        (emit "V2" {:declared declared :seed seed :requirement required :frameSourceKOnly frame-only :neither neither
                    :removalSeen seen :removal removal :lateFrameSourceK late})))))

(defn v8 []
  (doseq [protection ["none" "unsealed"]]
    (offers/in-scope
      (fn [name conn]
        (let [declared (when (= protection "unsealed") (protect! name))
              reads (atom 0) stored @stored-var
              r (with-redefs-fn {stored-var (fn [& args] (swap! reads inc) (apply stored args))}
                  #(offers/route name "v2" "erasure-frontier" nil))]
          (emit "V8" {:protection protection :declared declared :answer (outcome r)
                      :body (dissoc (:body r) "database") :ruleReads @reads}))))))

(emit "SETTINGS" {:subjectSave subject/enabled})
(doseq [[n f] [["V3" v3] ["V2" v2] ["V8" v8]]]
  (try (f) (catch Throwable t (emit "ERROR" {:in n :thrown (str (.getName (class t)) ": " (.getMessage t))}))))
(println "ERA7R_SUMMARY" (json/write-str {:setting setting}))
(shutdown-agents)
(System/exit 0)
