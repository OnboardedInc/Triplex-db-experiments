(ns rd7-restore-probe
  "[DX-RD7, second pass] What a caller holding a pin from the range a restore lost sees, route by route (the review's
  observation, rd6/REVIEW-2.md). One PostgreSQL database (rd7/restore-probe.sh): phase a seeds and saves, then the
  database is backed up; phase b saves more (the range the backup lacks) and records, for every position it wrote,
  that position's record clock and the answers a caller then got by position (/v1 read), by record clock (/v1 read,
  recordedAt) and as a world (/v2 reach-many); then every JVM and the transactor stop and restore-db puts the backup
  back; phase c reads every lost pin before any new save, then saves again over the lost positions, and reads them
  again. Each answer is classed against the answer the pin gave before the restore and the backup head's answer."
  (:require [clojure.data.json :as json] [datomic.api :as d] [triplex.gateway.main :as main]
            [triplex.gateway.storage :as storage] [rd6-attacks :as a] [rd7-audit :as audit] [wfix1-regression :as reference]))

(defn emit [m] (println "DX-RD7_RESTORE" (json/write-str m)) (flush))
(def scope (json/write-str ["triplex-scope-v1" "test" "rd7-restore" "one" 0]))
(def os (vec (for [i (range 6)] (str "acct/rd7/subject/r" i))))
(defn- open []
  (let [name (:db (main/create-scope! nil scope "lean" true true))] [name (main/connection (main/db-uri name))]))
(defn- clock-of [db p]
  (when-let [tx (:e (first (d/index-range db :triplex.tx/position p (inc p))))]
    (:v (first (d/datoms db :eavt tx :triplex.tx/max-recorded-at)))))
(defn- reads [name p r]
  {:position (vec (for [o os] (a/lean-read name {"entityIds" [o] "basis" {"validAt" 5.0 "recordedPosition" p} "basisWaitMs" 200})))
   :clock (vec (for [o os] (a/lean-read name {"entityIds" [o] "basis" {"validAt" 5.0 "recordedAt" r} "basisWaitMs" 200})))
   :world (let [x (a/reach-read name os {"validAt" 5.0 "recordedPosition" p})] (if (map? x) (dissoc x "t" "basisT") x))})
(defn- saves! [name conn tag n]
  (dotimes [k n] (a/save! name conn {:set [[(nth os (mod k 6)) (str ":fz/f" (mod k 4)) (str tag "-" k)]]})))
(defn- classify [now before backup]
  (into {} (for [route [:position :clock :world]]
             [route (let [x (get now route)]
                      (cond (and (vector? x) (= :refused (first x))) "refused"
                            (and (vector? x) (some #(and (vector? %) (= :refused (first %))) x)) "refused"
                            (= x (get before route)) "the answer before the restore"
                            (= x (get backup route)) "the backup head's answer"
                            :else "other data (saves written after the restore)"))])))

(defn- page-after
  "The journal page (/v2/.../transactions) after position p: the positions it returns."
  [name p]
  (let [r (reference/route name "v2" "transactions" {"after" p "limit" 1000 "waitMs" 0})]
    (if (= 200 (:status r))
      (vec (sort (distinct (keep #(let [x (get % "position")] (if (map? x) (Long/parseLong (str (get x "v"))) x))
                                 (get-in r [:body "transactions"])))))
      [:refused (:status r) (get-in r [:body "code"])])))

(defn phase [p]
  (with-redefs [main/uri-template (System/getenv "WFIX1_URI")]
    (reset! a/counter (case p "a" 8000000 "b" 8500000 9000000))
    (let [[name conn] (open)]
      (case p
        "a" (do (doseq [o os] (a/save! name conn {:set (vec (for [j (range 3)] [o (str ":fz/f" j) (str o "-" j)]))}))
                (saves! name conn "a" 10)
                (spit "/out/restore-name" name)
                (emit {:phase "a" :head (a/head conn)}))
        "b" (let [h0 (a/head conn) _ (saves! name conn "b" 20) top (a/head conn) db (d/db conn)
                  lost (vec (for [p (range (inc h0) (inc top))] (let [r (clock-of db p)] {:p p :r r :reads (reads name p r)})))]
              (spit "/out/lost.edn" (pr-str {:backupHead h0 :lost lost}))
              (emit {:phase "b" :backupHead h0 :head top :lostPositions (count lost)}))
        "c" (let [{:keys [backupHead lost]} (read-string (slurp "/out/lost.edn"))
                  h (a/head conn)
                  backup (reads name backupHead (clock-of (d/db conn) backupHead))
                  before-reuse (frequencies (for [{p :p r :r was :reads} lost [k v] (classify (reads name p r) was backup)] [k v]))
                  _ (saves! name conn "c" 30)
                  top (a/head conn)
                  ;; a feed consumer whose cursor stood in the middle of the lost range when the restore came
                  cursor (:p (nth lost (quot (count lost) 2)))
                  page (page-after name cursor)
                  after-reuse (frequencies (for [{p :p r :r was :reads} lost [k v] (classify (reads name p r) was backup)] [k v]))
                  clocks-after (vec (for [p (range (inc h) (inc (min top (+ h 3))))] (clock-of (d/db conn) p)))
                  aud (audit/audit conn)]
              (emit {:phase "c" :backupHead backupHead :headAfterRestore h :headAfterNewSaves top :lostPositions (count lost)
                     :lostClockRange [(:r (first lost)) (:r (last lost))] :firstNewClocks clocks-after
                     :beforeReuse (into (sorted-map) (map (fn [[[k v] n]] [(str (clojure.core/name k) ": " v) n]) before-reuse))
                     :afterReuse (into (sorted-map) (map (fn [[[k v] n]] [(str (clojure.core/name k) ": " v) n]) after-reuse))
                     :feed {:cursorInTheLostRange cursor :pageAfterIt (if (vector? page) (take 5 page) page)
                            :newSavesAtOrBelowTheCursor (count (filter #(<= % cursor) (range (inc h) (inc top))))
                            :ofThemReturned (if (and (vector? page) (number? (first page))) (count (filter #(<= % cursor) page)) 0)}
                     :auditRules (audit/failures aud)})))
      (shutdown-agents)
      (System/exit 0))))
