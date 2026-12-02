(ns catalogue-writers
  (:require [clojure.data.json :as json]
            [clojure.string :as str]
            [datomic.api :as d]
            [catalogue-admission :as http]
            [catalogue-oracle :as oracle]
            [triplex.gateway.catalogue-write :as writer]
            [triplex.gateway.erase :as erase]
            [triplex.gateway.group :as group]
            [triplex.gateway.main :as main]
            [triplex.gateway.privacy :as privacy]
            [triplex.gateway.selftest :as rows]
            [triplex.gateway.storage :as store]
            [wfix1-regression :as fixture]))

(defn frame [cmd owner facts]
  (let [base (fixture/save cmd owner nil nil)
        tx (str "_tx/" cmd)
        fresh (mapv (fn [[id name value]]
                      (store/wire-row {:id id :entity_id owner :attribute name :value_type "string"
                                       :value_string value :valid_from 0.0 :recorded_at 1000.0
                                       :recorded_position 1 :schema_version 1 :tx_id tx})) facts)]
    (rows/row-input (-> base
                       (update "rows" into fresh)
                       (update "newIds" into (map first facts))))))

(defn write-one [cmd owner name]
  (frame cmd owner [[cmd name "value"]]))

(defn compact [input mode]
  (let [texts (mapv (get input "rowTexts") (get input "newIds"))
        body (-> input (dissoc "rows" "rowTexts" "newIds") (assoc "rowMode" "texts"))]
    (case mode
      :fresh (assoc body "freshTexts" texts)
      :ordered (assoc body "rowOrder" "assertions-first-v1" "rowTexts" texts "rows" []))))

(defn send! [port name input]
  (http/post port (http/route name "transact") input))

(defn accepted! [port name input]
  (http/ok (get input "operationId") (send! port name input)))

(defn fresh-db [label]
  (let [scope (http/scope label)
        name (get (http/ok label (http/post 8080 "/v1/db/create" {"scope" scope "layout" "lean"})) "db")]
    [name (http/connect name)]))

(defn durable-cuts []
  (let [[name conn] (fresh-db "writers")
        declared #{":sealed"}
        names (volatile! #{})
        check (fn [label new-names]
                (vswap! names into new-names)
                (oracle/compare-cut! label (erase/sync! conn) declared @names))
        emit (fn [id owner attr]
               (accepted! 8080 name (write-one id owner attr))
               (check id [attr]))]
    (http/ok "seal" (http/post 8080 (http/route name "protection") {"attributes" (vec declared) "sealed" true}))
    (accepted! 8080 name (write-one "sealed-save" "acct/one/owner" ":sealed"))
    (check "sealed field excluded" [])
    (emit "plain" "acct/one/owner" ":plain")
    (doseq [mode [:fresh :ordered]]
      (let [id (clojure.core/name mode) attr (str ":" id)]
        (accepted! 8080 name (compact (write-one id "acct/one/owner" attr) mode))
        (check id [attr])))
    (let [input (write-one "born-retired" "acct/one/owner" ":born-retired")
          tx "_tx/born-retired"
          born (assoc (store/decode-row (peek (get input "rows"))) :retracted_at 1000.0 :retracted_position 1 :retract_tx_id tx)]
      (accepted! 8080 name (rows/row-input (update input "rows" (fn [rs] (conj (pop rs) (store/wire-row born))))))
      (check "born-retired" [":born-retired"]))
    (let [[stage-name stage-conn] (fresh-db "stage-without-policy")
          db (erase/sync! stage-conn) handle (:handle (store/begin! stage-name db))
          draft (write-one "aborted-stage" "acct/one/owner" ":staged")]
      (try
        (let [staged (store/read-db stage-name db {"handle" handle "staged" draft})
              prefix (store/row-prefix "aborted-stage")
              value (:v (first (d/index-range staged :triplex.entity/row prefix nil)))]
          (oracle/same! "staged row visible" true
                        (and (string? value) (str/starts-with? value prefix) (= ":staged" (oracle/field value))))
          (oracle/same! "no speculative catalogue fact" nil
                        (first (d/datoms staged :eavt :triplex.catalog/ready :triplex.catalog/seen ":staged"))))
        (finally (store/release! stage-name handle)))
      (oracle/compare-cut! "aborted staged read" (erase/sync! stage-conn) #{} #{})
      (accepted! 8080 stage-name (write-one "staged-retry" "acct/one/owner" ":staged"))
      (oracle/compare-cut! "real save after staged read" (erase/sync! stage-conn) #{} #{":staged"}))
    (let [gate (promise)
          run (fn [port id owner] @gate (accepted! port name (write-one id owner ":both-peers")))
          a (future (run 8080 "peer-a" "acct/one/a"))
          b (future (run 8082 "peer-b" "acct/two/b"))]
      (deliver gate true)
      @a @b
      (check "two writers, two accounts, one name" [":both-peers"]))
    (let [gate (promise)
          run (fn [port id owner]
                @gate
                (http/outcome (send! port name (assoc (write-one id owner ":never-stored") "scopeWide" true "sourceK" 0))))
          a (future (run 8080 "abort-a" "acct/one/a"))
          b (future (run 8082 "abort-b" "acct/two/b"))]
      (deliver gate true)
      (oracle/same! "both writes refused" [[409 "CasConflict"] [409 "CasConflict"]] [@a @b])
      (check "both writers refused" []))
    (let [input (write-one "lost-reply" "acct/one/owner" ":lost-reply")]
      (accepted! 8080 name input)
      (check "first physical save" [":lost-reply"])
      (oracle/same! "duplicate uses original receipt" [409 "OperationDuplicate"] (http/outcome (send! 8082 name input)))
      (oracle/same! "original operation" "committed" (:status (store/operation (erase/sync! conn) "lost-reply")))
      (check "repeated save" []))
    (doseq [[route params] [["read" {"pattern" {} "basis" {"validAt" 0}}]
                            ["transactions" {"after" 0 "limit" 50}]
                            ["journal" {"txId" "_tx/plain"}]]]
      (let [body (http/ok route (http/post 8080 (http/route name route) params))]
        (oracle/same! (str route " returned fixture data") true (boolean (seq (get body (if (= route "transactions") "transactions" "rows")))))
        (oracle/same! (str route " no internal catalogue fields") false (str/includes? (json/write-str body) "triplex.catalog/"))))
    (let [feed (http/ok "feed" (http/get-route 8080 (str (http/route name "log") "?fromT=1000&limit=100")))]
      (oracle/same! "feed contains committed entries" true (boolean (some (fn [row] (= "commit" (get row "kind"))) (get feed "rows"))))
      (oracle/same! "feed has no catalogue facts" false (str/includes? (json/write-str feed) "triplex.catalog/")))
    (println "DX-CAT2 writer cuts matched")))

(defn local-db [label]
  (let [scope (http/scope label)
        name (:db (main/create-scope! nil scope "lean"))]
    [scope name (http/connect name)]))

(defn direct-save! [name input]
  (let [reply (fixture/send name input)]
    (oracle/same! "local save" [200 nil] (fixture/outcome reply))
    (:body reply)))

(defn group-split! []
  (with-redefs [group/enabled true]
    (let [scope (http/scope "group-split")
          name (:db (main/create-scope! nil scope "lean" true true))
          conn (http/connect name)
          send group/send!
          split (atom 0)]
      (try
        (direct-save! name (write-one "group-seed" "acct/group/seed" ":group"))
        (with-redefs [group/send! (fn [conn data]
                                   (when (= :triplex.group/apply-v1 (ffirst data))
                                     (swap! split inc)
                                     ;; Move only the physical basis, leaving every application row untouched.
                                     @(d/transact conn [{:db/id "datomic.tx" :db/doc "catalogue split fixture"}]))
                                   (send conn data))]
          (let [replies (fixture/ready-batch name conn
                          (write-one "group-leader" "acct/group/leader" ":group")
                          [(write-one "group-a" "acct/group/a" ":group")
                           (write-one "group-b" "acct/group/b" ":group")])]
            (oracle/same! "group physical refusal exercised" 1 @split)
            (oracle/same! "split saves committed" (repeat 3 [200 nil]) (map fixture/outcome replies))
            (oracle/same! "split yielded solo replies" [1 1 1] (mapv (fn [r] (get-in r [:body "groupSize"])) replies))))
        (oracle/compare-cut! "group split" (erase/sync! conn) #{} #{":group"})
        (finally (main/delete-scope! nil scope))))))

(defn cap-case! [label entry-cap byte-cap]
  (let [[scope name conn] (local-db label)
        before (writer/stats)]
    (with-redefs [writer/max-entries entry-cap writer/max-name-bytes byte-cap]
      (doseq [[i attr] [[0 ":first"] [1 ":second"]]]
        (direct-save! name (write-one (str label i) "acct/cap/owner" attr)))
      (let [at-cap (writer/stats)]
        (oracle/same! "capacity eviction" 1 (- (:evictions at-cap) (:evictions before)))
        (oracle/same! "one retained name" 1 (- (:entries at-cap) (:entries before)))
        (direct-save! name (write-one (str label "-again") "acct/cap/owner" ":first"))
        (let [after (writer/stats)]
          (oracle/same! "cold lookup" 1 (- (:lookups after) (:lookups at-cap)))
          (oracle/same! "cold hit adds no op" (:ops at-cap) (:ops after))
          (oracle/same! "cold hit retains routing" (:general at-cap) (:general after)))))
    (oracle/compare-cut! label (erase/sync! conn) #{} #{":first" ":second"})
    (main/delete-scope! nil scope)
    (oracle/same! "close evicts entries" (:entries before) (:entries (writer/stats)))))

(defn cost-frame [i]
  (let [id (str "cost-" i) owner (str "acct/cost/" (mod i 32))]
    (frame id owner (mapv (fn [field] [(str id "-" field) (str ":field/" field) "same value"]) (range 10)))))

(defn cost-delta [before after]
  (into (sorted-map) (map (fn [k] [k (- (get after k) (get before k))])) [:lookups :ops :facts :general :hits]))

(defn restart-cut! []
  (let [name (main/scope-name (http/scope "race"))
        conn (http/connect name)
        stats (fn [] (get (http/ok "restarted peer counters" (http/get-route 8082 "/v2/admin/scan-stats")) "attributeCatalogue"))]
    (oracle/compare-cut! "catalogue after peer restart" (erase/sync! conn) #{} #{":v"})
    (let [before (stats)]
      (accepted! 8082 name (write-one "after-restart" "acct/b/person" ":v"))
      (let [after (stats)]
        (oracle/same! "first post-restart write does an exact lookup" 1 (- (get after "lookups") (get before "lookups")))
        (doseq [key ["ops" "facts" "general"]]
          (oracle/same! (str "first post-restart write kept " key) (get before key) (get after key)))))
    (oracle/compare-cut! "post-restart save" (erase/sync! conn) #{} #{":v"})))

(defn cost-arm! [enabled?]
  (with-redefs [privacy/catalogue-enabled? enabled?]
    (let [[scope name conn] (local-db (if enabled? "cost-on" "cost-off"))
          before (writer/stats)]
      (try
        (direct-save! name (cost-frame 0))
        (let [warm (writer/stats)]
          (doseq [i (range 1 1001)] (direct-save! name (cost-frame i)))
          (let [after (writer/stats)
                first-save (cost-delta before warm)
                repeats (cost-delta warm after)
                db (erase/sync! conn)]
            (oracle/same! "exact cost tape length" 1001 (store/head-position db))
            (oracle/same! "first cost save" (if enabled? {:lookups 10 :ops 10 :facts 10 :general 1 :hits 0}
                                                {:lookups 0 :ops 0 :facts 0 :general 0 :hits 0}) first-save)
            (oracle/same! "1,000 repeat cost saves" {:lookups 0 :ops 0 :facts 0 :general 0 :hits (if enabled? 10000 0)} repeats)
            (if enabled?
              (oracle/compare-cut! "cost" db #{} (set (map (fn [i] (str ":field/" i)) (range 10))))
              (oracle/same! "off schema" nil (d/entid db :triplex.catalog/seen)))
            (println "DX-CAT2 diagnostic cost" enabled? "first" first-save "repeats" repeats)))
        (finally (main/delete-scope! nil scope))))))

(defn- account-turns [account]
  (get-in (http/ok "peer counters" (http/get-route 8082 "/v2/admin/scan-stats"))
          ["attributeCatalogue" "firstUseTurnsByAccount" account] 0))

(defn- diagnostic-frame [id owner fields]
  (frame id owner (mapv (fn [field] [(str id "-" field) (str ":diagnostic/" field) "value"]) fields)))

(defn- name-limit! []
  (let [[name conn] (fresh-db "name-limit")
        input (fn [id fields] (diagnostic-frame id "acct/bound/owner" fields))
        before (http/state conn)
        initial-turns (account-turns "bound")
        [status body :as reply] (send! 8082 name (input "too-many" (range 257)))]
    (http/expect "one over the limit" [400 "CatalogueTooManyNewNames"] (http/outcome reply))
    (http/expect "the declared limit" 256 (get body "maximum"))
    (http/expect "a refused frame did not reach native storage" before (http/state conn))
    (http/expect "a refused frame took no writer turn" initial-turns (account-turns "bound"))
    (accepted! 8082 name (input "exact-limit" (range 256)))
    (oracle/compare-cut! "exact first-use limit" (erase/sync! conn) #{} (set (map #(str ":diagnostic/" %) (range 256))))
    (accepted! 8082 name (input "mostly-known" (range 257)))
    (oracle/compare-cut! "known names do not count toward limit" (erase/sync! conn) #{} (set (map #(str ":diagnostic/" %) (range 257))))
    (http/expect "two native first-use turns" 2 (- (account-turns "bound") initial-turns))
    (println "DX-CAT2 name bound: exactly 256 accepted, 257 new refused, known names exempt")))

(defn- sample-diagnostic! [name id owner fields]
  (let [input (diagnostic-frame id owner fields)
        start (System/nanoTime)
        reply (accepted! 8082 name input)]
    (http/expect "receipt binds the probe" id (get reply "operationId"))
    {:ms (/ (- (System/nanoTime) start) 1e6)
     :position (parse-long (get-in reply ["position" "v"]))}))

(defn- percentile [samples q]
  (nth (vec (sort (map :ms samples))) (dec (long (Math/ceil (* q (count samples)))))))

(defn- contention-arm! [looping?]
  ;; [DX-CAT2] Why: compare the same warmed ten-field workload on two fresh scopes, then prove native overlap.
  ;; Rejected: labelling two client futures concurrent without checking their physical save positions.
  (let [[name conn] (fresh-db (if looping? "contention-loop" "contention-idle"))
        size 100
        fields (range 10)
        _ (sample-diagnostic! name "warm" "acct/quiet/person" fields)
        first-a (account-turns "first")
        first-b (account-turns "quiet")
        go (promise)
        introducing (future
                      @go
                      (when looping?
                        (mapv (fn [i] (sample-diagnostic! name (str "new-" i) "acct/first/person" [(str "new-" i)]))
                              (range size))))
        _ (deliver go true)
        repeated (mapv (fn [i] (sample-diagnostic! name (str "repeat-" i) "acct/quiet/person" fields)) (range size))
        introduced @introducing
        turns (- (account-turns "first") first-a)
        overlap (count (filter #(< (:position (first repeated)) (:position %) (:position (peek repeated))) introduced))
        wanted (if looping? size 0)
        names (concat fields (when looping? (map #(str "new-" %) (range size))))]
    (http/expect "first-use account took its own turns" wanted turns)
    (http/expect "repeating account took no first-use turns" first-b (account-turns "quiet"))
    (http/expect "physical save count" (+ 1 size wanted) (store/head-position (erase/sync! conn)))
    (assert (if looping? (pos? overlap) (zero? overlap)))
    (oracle/compare-cut! "toy contention" (erase/sync! conn) #{} (set (map #(str ":diagnostic/" %) names)))
    (println (json/write-str {:kind "toy diagnostic" :otherAccount (if looping? "introducing" "idle")
                              :repeatSaves (count repeated) :p50Ms (percentile repeated 0.5)
                              :p99Ms (percentile repeated 0.99) :firstUseTurns turns
                              :introducedBetweenRepeats overlap}))))

(when-let [phase (System/getenv "DX_CAT2_WRITER_PHASE")]
  (case phase
    ("cuts" "restart-cuts") (do (when (= "restart-cuts" phase) (restart-cut!))
                             (durable-cuts) (group-split!) (cap-case! "entry-cap" 1 100) (cap-case! "byte-cap" 10 10))
    "local" (do (group-split!) (cap-case! "entry-cap" 1 100) (cap-case! "byte-cap" 10 10))
    "cost" (do (cost-arm! false) (cost-arm! true))
    "contention" (do (name-limit!) (contention-arm! false) (contention-arm! true))
    (throw (ex-info "Unknown writer phase" {})))
  (shutdown-agents)
  (System/exit 0))
