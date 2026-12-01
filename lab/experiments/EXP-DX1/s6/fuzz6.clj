(ns s6-fuzz6
  "[DX-S6d sixth pass] The reviewer's differential fuzzer (s5/fuzz.clj, unchanged) with two additions of this pass, made
  from outside its file:
  - the generator writes every compact row text's JSON body in one of the forms JSON allows, chosen per save from its
    operation ID, so both scopes get the same bytes (the forms are listed below). The decoded rows are the same, so
    any difference is the gateway judging raw text (R5-2);
  - every deep compare also checks, on both scopes, that no command was committed twice: no scoped claim
    `acct-id/v1/<n>/<a>/<c>` beside a plain claim `<c>` whose entities are all account a's (R5-3).
  [DX-S7, for the row-text rule (exp/DX-RT1-row-text-equals-row)] The bodies come from the lab's fixture encoder
  (selftest/row-text, clojure.data.json's default), which already writes every `/` as `\\/`. This file's old second form
  replaced every `/` of that text by `\\/`, so an escaped `\\/` became `\\\\/`: a backslash, then `/` - another value, not
  another spelling (measured on the gateway: s7 page, `rt1` section). The rule rightly refuses such a text. Now:
  - the three stored forms are spellings of the same row: as written (`\\/`), every `\\/` written as a plain `/`, and the
    field names' colon as `\\u003a` (all three read by the gateway as the row);
  - for each save whose operation ID picks the second form, the old double-escaped copy (the plain-slash text escaped
    as written, then every `/` replaced by `\\/` again) is sent first to the same
    scope (its own operation ID, no client ordering fields): it must be answered 400 and store nothing (no transaction
    with its operation ID, so no journal record and no claim; no new row with its row IDs on their entities; no new
    file in the key directory; a change there is counted as keyDirChanged, since in the concurrent phase another save
    or removal of the same scope can write it). The save is then sent in the plain-slash form and must be stored as before. Counts in
    the DX-S6_FUZZ6 line; any copy stored or answered anything but 400 counts in slashViolations, which
    s6/expected.sh fails on. No copy is sent inside the fuzzer's fault steps or from inside another request (a race's competing save).
  Run by s6/clj-run.sh (mode fuzz6) after s5/fuzz.clj; S5_* settings as for the fuzzer."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.account-claims :as ac] [triplex.gateway.main :as main]
            [s5-fuzz :as fz] [wfix1-regression :as reference]))

(defn- json-start ^long [^String text]
  (let [id-len (Integer/parseInt text 1 5 16) p (+ 5 id-len 32) ref-len (Integer/parseInt text (int p) (int (+ p 4)) 16)]
    (+ p 4 ref-len 1)))

(defn- double-escape
  "The old second form: every `/` of the written text replaced by `\\/` (an escaped `\\/` becomes `\\\\/`)."
  [^String body] (str/replace body "/" "\\/"))
(defn- plain-slash
  "Every escaped slash `\\/` (one not itself preceded by an escaping backslash) written as a plain `/`."
  [^String body] (str/replace body #"(?<!\\)((?:\\\\)*)\\/" "$1/"))
(def forms
  "Three spellings of the same row, all stored: as written, plain slashes, the colon as \\u003a."
  [identity
   plain-slash
   (fn [^String body] (str/replace body "\":" "\"\\u003a"))])

(def rewritten (atom {:texts 0 :escaped 0}))
(def slash-stats (atom {:probes 0 :refused400 0 :stored 0 :otherAnswer 0 :noSlashInText 0 :answers {}}))

(defn- body-text? [text] (and (string? text) (> (.length ^String text) 5) (= \2 (.charAt ^String text 0))
                              (not (str/starts-with? (subs text (json-start text)) "Z1"))))

(defn- retext [form count? ^String text]
  (if (body-text? text)
    (let [s (json-start text) out (str (subs text 0 s) (form (subs text s)))]
      (when count?
        (swap! rewritten update :texts inc)
        (when (not= out text) (swap! rewritten update :escaped inc)))
      out)
    text))

(defn- each-text [input f]
  (cond-> input
    (map? (get input "rowTexts")) (update "rowTexts" (fn [m] (into {} (map (fn [[k v]] [k (f v)])) m)))
    (vector? (get input "rowTexts")) (update "rowTexts" (fn [v] (mapv f v)))
    (vector? (get input "freshTexts")) (update "freshTexts" (fn [v] (mapv f v)))))

(defn- texts [input]
  (concat (let [t (get input "rowTexts")] (if (map? t) (vals t) t)) (get input "freshTexts")))

(def probe-ops "Operation IDs whose form is the plain slash: the double-escaped copy is sent first." (atom #{}))
(def ^:private ^ThreadLocal in-send
  "How many requests this thread is inside. The fuzzer's races send a competing save from inside another save's
  request (its submit hook), where that request holds the scope's removal-directory lock; a copy sent there is
  answered 503 by the lock (OverlappingFileLockException) before its text is judged, so none is sent there (counted as
  skippedInsideAnotherRequest)."
  (ThreadLocal/withInitial (reify java.util.function.Supplier (get [_] 0))))
(def ^:private transact-async-root
  "d/transact-async as loaded. The fuzzer's fault steps redefine it to fail the first transaction sent inside them; a
  copy sent there could take that fault in the save's place (a repair or bar transaction it runs first), so no copy is
  sent while it is redefined (counted as skippedInFaultStep)."
  @#'d/transact-async)
(def probed (atom #{}))

(defn- escape-input [input]
  (let [op (str (get input "operationId")) i (mod (hash op) (count forms))]
    (when (= 1 i) (swap! probe-ops conj op))
    (each-text input #(retext (nth forms i) true %))))

(defn- row-ids-on-entities
  "The [entity row-prefix] pairs of the input's texts that are stored on `db` (a row with that row ID on that entity)."
  [db input]
  (set (for [text (texts input) :when (body-text? text)
             :let [prefix (subs text 0 (+ 5 (Integer/parseInt text 1 5 16)))
                   cols (try (json/read-str (subs text (json-start text))) (catch Exception _ nil))
                   entity (when (vector? cols) (nth cols 2 nil))
                   e (when (string? entity) (d/entid db [:triplex.entity/id entity]))]
             :when (and e (some #(str/starts-with? (:v %) prefix) (d/datoms db :eavt e :triplex.entity/row)))]
         [entity prefix])))

(defn- key-files
  "The scope's own files in the removal directory (TRIPLEX_ERASURE_DIRECTORY/<sha256 of its name>: its removal log,
  head and keys), as {relative name [size modified]}; empty without the directory."
  [name]
  (if-let [root (System/getenv "TRIPLEX_ERASURE_DIRECTORY")]
    (let [dir (java.io.File. ^String root ^String ((requiring-resolve 'triplex.gateway.privacy/sha256) name))]
      (into {} (for [^java.io.File f (file-seq dir) :when (.isFile f)] [(.getPath f) [(.length f) (.lastModified f)]])))
    {}))

(defn- probe! [send name input]
  (let [op (str (get input "operationId"))
        slashed (each-text input #(retext (comp double-escape double-escape) false %))]
    (if (= slashed input)
      (swap! slash-stats update :noSlashInText inc)
      (let [conn (main/connection (main/db-uri name))
            probe-op (str op "-slash")
            p (-> slashed (assoc "operationId" probe-op) (dissoc "clientId" "sendSequence"))
            rows-before (row-ids-on-entities (d/db conn) slashed)
            keys-before (key-files name)
            reply (send name p)
            db (d/db conn)
            answer [(:status reply) (get-in reply [:body "code"])]
            stored (or (some? (d/entid db [:triplex.tx/operation-id probe-op]))
                       (seq (remove rows-before (row-ids-on-entities db slashed))))
            ;; Reported, not a violation by itself: in the concurrent phase another save or removal of the same scope
            ;; can write these files while the copy is answered.
            key-changed (not= keys-before (key-files name))]
        (swap! slash-stats (fn [s] (cond-> (-> s (update :probes inc) (update-in [:answers (pr-str answer)] (fnil inc 0)))
                                     (= 400 (first answer)) (update :refused400 inc)
                                     (not= 400 (first answer)) (update :otherAnswer inc)
                                     stored (update :stored inc)
                                     key-changed (update :keyDirChanged (fnil inc 0)))))
        (when (or stored (not= 400 (first answer)))
          (println "DX-S6_FUZZ6_SLASH_VIOLATION" (pr-str {:scope name :operation probe-op :answer answer :stored (boolean stored)})))))))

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
    (alter-var-root #'reference/send
      (fn [orig] (fn [name input]
                   (let [op (str (get input "operationId"))]
                     (when (and (contains? @probe-ops op) (not (contains? @probed [name op])))
                       (swap! probed conj [name op])
                       (cond (not (identical? transact-async-root @#'d/transact-async))
                             (swap! slash-stats update :skippedInFaultStep (fnil inc 0))
                             (pos? (long (.get in-send)))
                             (swap! slash-stats update :skippedInsideAnotherRequest (fnil inc 0))
                             :else (probe! orig name input))))
                   (.set in-send (inc (long (.get in-send))))
                   (try (orig name input) (finally (.set in-send (dec (long (.get in-send)))))))))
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
  (println "DX-S6_FUZZ6_HOOKS" (json/write-str {:frame true :send true :deepCompare true}))
  (.addShutdownHook (Runtime/getRuntime)
    (Thread. ^Runnable (fn [] (let [s @slash-stats]
                                (println "DX-S6_FUZZ6" (json/write-str (assoc @rewritten :committedTwice (count @twice)
                                                                              :slash (dissoc s :answers) :slashAnswers (:answers s)
                                                                              :slashViolations (+ (:stored s) (:otherAnswer s)))))))))
  (fz/main))
