(ns s5-rawtext6
  "[DX-S5 sixth review] A row text is stored as the client sent it. Two questions, on any build (run on the one branch
  65a851d1b with every option off, the trial merge and the head): (1) in rows mode (the SDK's default wire: decoded
  `rows` plus `rowTexts`), is the stored text checked against the row the gateway validated? (2) in the text modes,
  is the text's reference region (the prefix the reach route reads raw) checked against the body's value? Each case
  prints one DX-S5R6_RAW line. Reviewer's tests; they change no gateway code. Uses only routes and namespaces the one
  branch has. Run by s5/clj-run3.sh (mode rawtext6) after s5/fuzz.clj."
  (:require [clojure.data.json :as json] [clojure.string :as str] [clojure.test :refer [deftest is]]
            [datomic.api :as d] [triplex.gateway.storage :as storage] [triplex.gateway.main :as main]
            [triplex.gateway.lean :as lean]
            [s5-fuzz :as fz] [wide-gate :as wide] [wfix1-regression :as reference])
  (:import [java.io ByteArrayInputStream] [java.nio.charset StandardCharsets]))

(def only (some-> (System/getenv "S5_ONLY") (str/split #",") set))
(defn- run? [k] (or (nil? only) (contains? only k)))
(def counter (atom 61000000))
(defn- block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn- head [conn] (storage/head-position (d/db conn)))
(defn- line [m] (println "DX-S5R6_RAW" (json/write-str m)))
(defn- save [conn spec] (second (fz/input-of {:seed 0 :counter counter} (merge {:block (block) :source (head conn) :retires []} spec))))
(defn- op [] (str "op6r-" (swap! counter inc)))
(defn- with-account [input account] (cond-> input account (assoc "account" account)))

(defn- json-start ^long [^String text]
  (let [id-len (Integer/parseInt text 1 5 16) p (+ 5 id-len 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (+ p 4 ref-len 1)))
(defn- columns [^String text] (json/read-str (subs text (json-start text))))
(defn- retext
  "The row text with its JSON body's columns changed by `f` and written again (slash escaped or not)."
  [^String text f escape-slash]
  (let [s (json-start text)] (str (subs text 0 s) (json/write-str (f (json/read-str (subs text s))) :escape-slash escape-slash))))
(defn- set-ref-region
  "The row text with its prefix's reference region (size and characters) replaced by `ref`; the body is unchanged."
  [^String text ^String ref]
  (let [id-len (Integer/parseInt text 1 5 16) p (+ 5 id-len 32) size (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (str (subs text 0 p) (format "%04x" (count ref)) ref (subs text (+ p 4 size)))))
(defn- ref-region [^String text]
  (let [id-len (Integer/parseInt text 1 5 16) p (+ 5 id-len 32) size (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (subs text (+ p 4) (+ p 4 size))))

(defn- business-id
  "The new row ID of the save's fact on `owner`/`field` (the facts come first in newIds)."
  [input owner field]
  (some (fn [id] (let [c (columns (get-in input ["rowTexts" id]))] (when (and (= owner (nth c 2)) (= field (nth c 3))) id)))
        (get input "newIds")))

(defn- read-rows [name entity]
  (let [r (reference/route name "v1" "read" {"entityIds" [entity] "basis" {"validAt" 5.0}})]
    {:status (:status r)
     :rows (vec (for [row (get-in r [:body "rows"]) :when (nil? (get-in row ["retracted_at" "v"]))]
                  [(get-in row ["attribute" "v"]) (get-in row ["value_string" "v"])]))
     :code (get-in r [:body "code"])}))

(defn- stored-texts-containing
  "How many stored row datoms (every row attribute, current database) contain `needle` as plain characters."
  [conn ^String needle]
  (let [db (d/db conn)]
    (count (for [a [:triplex.entity/row :triplex.entity/retired] :when (d/entid db a)
                 x (d/datoms db :aevt a) :when (and (string? (:v x)) (str/includes? (:v x) needle))] x))))

(defn- pa [db e]
  (when-let [f (resolve 'triplex.gateway.group/persisted-account)] (try (f db e) (catch Exception x (str "threw " (.getMessage x))))))

;; ---------------------------------------------------------------- 1. rows mode: the stored text against the validated row

(deftest rows-mode-the-text-says-something-else
  (when (run? "rows")
    ;; (a) a value: the row says one value, its text another.
    (reference/in-scope
      (fn [name conn]
        (let [S (str "acct/r6/subject/v" (swap! counter inc))
              input (save conn {:operation (op) :facts [{:owner S :field ":a/f0" :type :string :value "the validated value" :pred nil}]})
              id (business-id input S ":a/f0")
              input (update-in input ["rowTexts" id] retext #(assoc % 5 "the stored value") false)
              reply (reference/send name input)
              r {:case "rows mode: the row says one value, its text another" :save (reference/outcome reply) :readBack (read-rows name S)}]
          (line r)
          (is (not= [[":a/f0" "the stored value"]] (:rows (:readBack r))) "the stored value must be the validated one"))))
    ;; (b) an account: a request naming A; the row is an ordinary field, its text gives the new entity B's account.
    (reference/in-scope
      (fn [name conn]
        (let [planted (str "x/planted6r-" (swap! counter inc))
              input (with-account (save conn {:operation (op) :facts [{:owner planted :field ":a/f0" :type :string :value "harmless" :pred nil}]}) "a6r")
              id (business-id input planted ":a/f0")
              input (update-in input ["rowTexts" id] retext #(assoc % 3 ":subject/account" 5 "b6r") true)
              reply (reference/send name input)
              b-writes (reference/send name (with-account (save conn {:operation (op) :facts [{:owner planted :field ":a/f1" :type :string :value "by b" :pred nil}]}) "b6r"))
              r {:case "rows mode, a request naming A: the row is :a/f0, its text gives the entity B's account (slash escaped)"
                 :save (reference/outcome reply) :storedAccount (pa (d/db conn) planted) :readBack (read-rows name planted)
                 :thenBWritesIt (reference/outcome b-writes)}]
          (line r)
          (is (not= "b6r" (:storedAccount r)) "a request naming A must not make an entity B's"))))
    ;; (c) a protected value: the row is an ordinary field, its text a protected field's plain value. Then a removal on
    ;; request of that field. The control sends the same value consistently.
    (doseq [sealed [true false] variant ["text only" "control: row and text agree"]]
      (with-redefs-fn {(requiring-resolve 'triplex.gateway.envelope/wrapping-key) (delay (byte-array 32 (byte 7)))}
       (fn [] (reference/in-scope
        (fn [name conn]
          (let [declared (reference/route name "v1" "protection" {"attributes" [":p/secret"] "sealed" sealed})
                S (str "acct/r6/subject/p" (swap! counter inc))
                secret (str "plain-secret-" (swap! counter inc))
                input (if (= variant "text only")
                        (let [i (save conn {:operation (op) :facts [{:owner S :field ":a/f0" :type :string :value "harmless" :pred nil}]})
                              id (business-id i S ":a/f0")]
                          (update-in i ["rowTexts" id] retext #(assoc % 3 ":p/secret" 5 secret) false))
                        (save conn {:operation (op) :facts [{:owner S :field ":p/secret" :type :string :value secret :pred nil}]}))
                reply (reference/send name input)
                feed-has (fn [] (let [r (reference/route name "v2" "transactions" {"after" 0 "limit" 1000})]
                                  [(:status r) (str/includes? (json/write-str (:body r)) secret)]))
                before {:readBack (read-rows name S) :plainInStore (stored-texts-containing conn secret) :feedStatusAndPlain (feed-has)}
                removal (reference/route name "v1" "erase" {"commandId" (str "rm6r-" (swap! counter inc)) "selectors" [{"entityId" S "attribute" ":p/secret"}]})
                after {:readBack (read-rows name S) :plainInStore (stored-texts-containing conn secret) :feedStatusAndPlain (feed-has)}
                r {:case "rows mode: a protected field's value" :sealed sealed :variant variant :declared [(:status declared) (get-in declared [:body "code"])]
                   :save (reference/outcome reply) :before before
                   :removal [(:status removal) (get-in removal [:body "code"]) (some-> (get-in removal [:body "message"]) (subs 0 (min 120 (count (get-in removal [:body "message"])))))]
                   :after after}]
            (line r)
            ;; Unsealed protection keeps the value as plain text by design; a sealed one never may.
            (when sealed (is (zero? (:plainInStore after)) [variant "after a removal on request no plain copy of a sealed value may stay"]))))))))))

;; ---------------------------------------------------------------- 2. the reference region (texts modes and rows mode)

(defn- reach [name root]
  (let [{:keys [status body]} (main/route-handler {:request-method :post :uri (str "/v2/db/" name "/reach")
                                                   :body (ByteArrayInputStream. (.getBytes (json/write-str {"root" root "basis" {"validAt" 5.0}}) StandardCharsets/UTF_8))})
        text (if (string? body) body (String. ^bytes body StandardCharsets/UTF_8))]
    {:status status :entities (vec (sort (set (re-seq #"acct/[a-z0-9]+/[a-z]+/[a-z0-9]+" text))))
     :code (second (re-find #"\"code\":\"([A-Za-z]+)\"" text))}))

(defn- fresh-texts [input]
  (let [ids (get input "newIds")]
    (-> input (dissoc "rows" "newIds" "rowTexts" "rowOrder") (assoc "rowMode" "texts" "freshTexts" (mapv #(get-in input ["rowTexts" %]) ids)))))

(deftest the-reference-region
  (when (run? "ref")
    (doseq [mode ["rows" "freshTexts"]
            [label region] [["the same length, another account's subject" "acct/b6/subject/x"]
                            ["a longer region" "acct/b6/subject/xyz"]]]
      (reference/in-scope
        (fn [name conn]
          (let [Y "acct/a6/subject/y" X "acct/b6/subject/x" Z "acct/b6/subject/xyz"
                _ (doseq [s [Y X Z]] (reference/send name (save conn {:operation (op) :facts [{:owner s :field ":a/f0" :type :string :value (str "seed of " s) :pred nil}]})))
                E (str "acct/a6/enrolment/e" (swap! counter inc))
                input (save conn {:operation (op) :facts [{:owner E :field ":e/subject" :type :ref :value Y :pred nil}]})
                id (business-id input E ":e/subject")
                original (ref-region (get-in input ["rowTexts" id]))
                input (update-in input ["rowTexts" id] set-ref-region region)
                input (if (= mode "freshTexts") (fresh-texts input) input)
                reply (reference/send name input)
                r {:case "a reference row whose text's reference region names another entity than its value" :mode mode :region label
                   :regionSent region :regionTheClientWrote original :save (reference/outcome reply)
                   :readOfTheRow (read-rows name E) :reachFromIt (reach name E)}]
            (line r)
            (is (or (not= 200 (first (:save r))) (not (some #{X Z} (:entities (:reachFromIt r)))))
                [mode label "reach must not follow a reference the row does not hold"])
            (is (or (not= 200 (first (:save r))) (= 200 (:status (:readOfTheRow r))))
                [mode label "a stored row must stay readable"])))))))

(deftest bodies-that-are-json-but-not-a-map
  ;; [R6-4] The same bodies on every tree: JSON values that are not a map, on the write routes.
  (when (run? "bodies")
    (reference/in-scope
      (fn [name _conn]
        (doseq [action ["transact" "fence" "settings"] [label body] [["a number" "42"] ["a string" "\"text\""] ["not JSON" "this is not json"]]]
          (let [{:keys [status body]} (main/route-handler {:request-method :post :uri (str "/v1/db/" name "/" action)
                                                           :body (ByteArrayInputStream. (.getBytes ^String body StandardCharsets/UTF_8))})
                text (if (string? body) body (String. ^bytes body StandardCharsets/UTF_8))]
            (line {:case "a body that is JSON but not a map, or not JSON" :route action :body label :status status
                   :code (second (re-find #"\"code\":\"([A-Za-z]+)\"" text))})
            (is (= 400 status) [action label "nothing was submitted: a decided 400"])))))))

(defn main []
  (let [res (clojure.test/run-tests 's5-rawtext6)]
    (println "DX-S5R6_RESULT" (json/write-str {:test (:test res) :pass (:pass res) :fail (:fail res) :error (:error res)
                                              :settings (into (sorted-map) (filter (fn [[k]] (str/starts-with? k "TX2_")) (System/getenv)))}))
    (shutdown-agents)
    (System/exit (if (zero? (+ (:fail res) (:error res))) 0 1))))
