(ns review2-routes
  (:require [clojure.data.json :as json]
            [datomic.api :as d]
            [triplex.gateway.attribute-catalogue :as catalogue]
            [triplex.gateway.cross-find :as index]
            [triplex.gateway.main :as gateway]
            [triplex.gateway.privacy :as privacy])
  (:import [java.io ByteArrayInputStream]
           [java.nio.charset StandardCharsets]
           [java.util UUID]))

(defn request [method path payload]
  (let [body (.getBytes ^String (json/write-str payload) StandardCharsets/UTF_8)
        reply (gateway/handler {:request-method method :uri path :body (ByteArrayInputStream. body)})
        wire (:body reply)]
    [(:status reply) (json/read-str (if (string? wire) wire (String. ^bytes wire StandardCharsets/UTF_8)))]))

(defn require-equal [expected actual]
  (when-not (= expected actual)
    (throw (ex-info "Fixture control differed" {:expected expected :actual actual}))))

;; [DX-CAT3RB] Why: compare the handler's reply, live mark and native cut on one scope.
;; Rejected: testing the indexed route with a stub writer (a status alone does not show whether it wrote).
(defn run-case [action seed payload]
  (let [scope (json/write-str ["triplex-scope-v1" "review" action (str (UUID/randomUUID)) 0])
        name (:db (gateway/create-scope! nil scope "lean" true true))
        uri (gateway/db-uri name)
        path #(str "/v2/db/" name "/" %)
        conn (gateway/connection uri)]
    (try
      (when seed (require-equal 200 (first (request :post (path "index-declaration") seed))))
      (let [before (gateway/sync-db uri)
            admission (catalogue/ready name before)
            [status body] (with-redefs [privacy/catalogue-enabled? false gateway/connections (atom {})]
                            (require-equal 200 (first (request :get (path "index-declaration") nil)))
                            (let [[status reply] (request :post (str "/v1/db/" name "/fence")
                                                          {"operationId" "review-control"})]
                              (require-equal [409 "CatalogueWriterRequired"] [status (get reply "code")]))
                            (request :post (path action) payload))
            after (gateway/sync-db uri)
            later-admission (catalogue/ready name after)]
        (require-equal true (some? admission))
        (require-equal (:generation admission) (:generation later-admission))
        (let [same-basis (= (d/basis-t before) (d/basis-t after))
              expected [409 "CatalogueWriterRequired" true]
              observed [status (get body "code") same-basis]]
          (println "DX-CAT3RB route" action (pr-str {:expected expected :observed observed
                                                      :basis-before (d/basis-t before) :basis-after (d/basis-t after)
                                                      :index (select-keys (index/declaration-view name conn) [:seq :epochs])}))
          (= expected observed)))
      (finally (gateway/delete-scope! nil scope)))))

(let [declare (run-case "index-declaration" nil {"version" 1})
      backfill (run-case "index-backfill" {"version" 1 "attributes" [{"attribute" ":review/value" "code" "v" "family" "string"}]} {})]
  (shutdown-agents)
  (System/exit (if (and declare backfill) 0 1)))
