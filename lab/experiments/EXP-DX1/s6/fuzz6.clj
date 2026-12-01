(ns s6-fuzz6
  "[DX-S6d sixth pass] The reviewer's differential fuzzer (s5/fuzz.clj, unchanged) with two additions of this pass, made
  from outside its file:
  - the generator writes every compact row text's JSON body in one of the forms JSON allows (as sent, every `/`
    escaped as `\\/`, or the field names' colon as `\\u003a`), chosen per save from its operation ID, so both scopes
    get the same bytes; the decoded rows are the same, so any difference is the gateway judging raw text (R5-2);
  - every deep compare also checks, on both scopes, that no command was committed twice: no scoped claim
    `acct-id/v1/<n>/<a>/<c>` beside a plain claim `<c>` whose entities are all account a's (R5-3).
  Run by s6/clj-run.sh (mode fuzz6) after s5/fuzz.clj; S5_* settings as for the fuzzer."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.account-claims :as ac] [s5-fuzz :as fz]))

(defn- json-start ^long [^String text]
  (let [id-len (Integer/parseInt text 1 5 16) p (+ 5 id-len 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (+ p 4 ref-len 1)))

(def forms
  [identity
   (fn [^String body] (str/replace body "/" "\\/"))
   (fn [^String body] (str/replace body "\":" "\"\\u003a"))])

(def rewritten (atom {:texts 0 :escaped 0}))

(defn- retext [form ^String text]
  (if (and (string? text) (> (.length text) 5) (= \2 (.charAt text 0)))
    (let [s (json-start text) body (subs text s)]
      (if (str/starts-with? body "Z1") text
        (let [out (str (subs text 0 s) (form body))]
          (swap! rewritten update :texts inc)
          (when (not= out text) (swap! rewritten update :escaped inc))
          out)))
    text))

(defn- escape-input [input]
  (let [form (nth forms (mod (hash (str (get input "operationId"))) (count forms)))]
    (cond-> input
      (map? (get input "rowTexts")) (update "rowTexts" (fn [m] (into {} (map (fn [[k v]] [k (retext form v)])) m)))
      (vector? (get input "rowTexts")) (update "rowTexts" (fn [v] (mapv #(retext form %) v)))
      (vector? (get input "freshTexts")) (update "freshTexts" (fn [v] (mapv #(retext form %) v))))))

(def twice (atom []))
(defn committed-twice
  "Scoped claims of account a whose caller ID also has a plain claim of a's entities (a command committed twice)."
  [conn]
  (let [db (d/db conn)]
    (vec (for [x (d/datoms db :aevt :triplex.claim/command-id)
               :let [[a c] (ac/decode (:v x))]
               :when a
               :let [plain (d/entid db [:triplex.claim/command-id c])]
               :when (and plain (= a (ac/owner conn db plain)))]
           (let [t-of (fn [e] (d/tx->t (:tx (first (d/datoms db :eavt e :triplex.claim/command-id)))))]
             {:scoped (:v x) :scopedT (t-of (:e x)) :plainT (t-of plain) :settingT (ac/setting-t db)
              :plainOp (:v (first (d/datoms db :eavt (:v (first (d/datoms db :eavt plain :triplex.claim/tx))) :triplex.tx/operation-id)))
              :scopedOp (:v (first (d/datoms db :eavt (:v (first (d/datoms db :eavt (:e x) :triplex.claim/tx))) :triplex.tx/operation-id)))})))))

(defonce ^:private hooks
  (do
    (alter-var-root #'fz/frame (fn [orig] (fn [& args] (escape-input (apply orig args)))))
    (alter-var-root #'fz/deep-compare
      (fn [orig] (fn [c-name c-conn k-name k-conn & more]
                   (or (when-let [diff (apply orig c-name c-conn k-name k-conn more)]
                         (println "DX-S6_FUZZ6_DIFF" (subs (pr-str diff) 0 (min 3000 (count (pr-str diff)))))
                         diff)
                       (let [found (into (committed-twice c-conn) (committed-twice k-conn))]
                         (when (seq found)
                           (println "DX-S6_FUZZ6_TWICE" (pr-str (vec (take 3 found))))
                           (swap! twice into found)
                           {:committedTwice (vec (take 5 found))}))))))
    true))

(defn main []
  (println "DX-S6_FUZZ6_HOOKS" (json/write-str {:frame true :deepCompare true}))
  (.addShutdownHook (Runtime/getRuntime)
    (Thread. ^Runnable (fn [] (println "DX-S6_FUZZ6" (json/write-str (assoc @rewritten :committedTwice (count @twice)))))))
  (fz/main))
