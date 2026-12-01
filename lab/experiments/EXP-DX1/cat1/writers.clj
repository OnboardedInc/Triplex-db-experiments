(ns catalogue-writers
  (:require [clojure.data.json :as json]
            [clojure.string :as str]
            [datomic.api :as d]
            [catalogue-admission :as http]
            [catalogue-oracle :as oracle]
            [triplex.gateway.catalogue-write :as writer]
            [triplex.gateway.erase :as erase]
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
    (let [db (erase/sync! conn) handle (:handle (store/begin! name db))
          draft (write-one "aborted-stage" "acct/one/owner" ":staged")]
      (try
        (let [staged (binding [privacy/*cut* (privacy/cut name db) privacy/*database* name]
                       (store/read-db name db {"handle" handle "staged" draft}))]
          (oracle/same! "staged row visible" true
                        (some? (first (d/index-range staged :triplex.entity/row (store/row-prefix "aborted-stage") nil))))
          (oracle/same! "no speculative catalogue fact" nil
                        (first (d/datoms staged :eavt :triplex.catalog/ready :triplex.catalog/seen ":staged"))))
        (finally (store/release! name handle)))
      (check "aborted staged read" [])
      (emit "staged-retry" "acct/one/owner" ":staged"))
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
                            ["journal" {"entityId" "acct/one/owner"}]]]
      (let [body (http/ok route (http/post 8080 (http/route name route) params))]
        (oracle/same! (str route " no internal catalogue fields") false (str/includes? (json/write-str body) "triplex.catalog/"))))
    (println "DX-CAT2 writer cuts matched")))

(case (System/getenv "DX_CAT2_WRITER_PHASE")
  "cuts" (durable-cuts)
  (throw (ex-info "Unknown writer phase" {})))
(shutdown-agents)
