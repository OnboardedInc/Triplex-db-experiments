;; [DX-ERA7R, the review of the transport check] The protected-transport rule (TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY set: a
;; sealed database's saves must come over the protected transport, else 400 ProtectedWriteRequired), checked on every
;; kind of save the /transact route takes, in one JVM whose settings era7/review/review.sh chooses (the writer, the
;; per-account option, the key store). Runs on any gateway source (the regression and paired helpers only). Loaded
;; after wfix1/regression.clj and b2-keys/paired.clj. Prints facts only; era7/review/compare.py judges them.
;;   CASE     on each database (lean: none, unsealed, sealed with strict record clocks, sealed without; legacy asked
;;            for sealed), each kind of save, over the plain transport (P) and the protected one (S): the answer,
;;            whether its operation is stored, and (P on a protected database) whether its value is stored in clear.
;;            Kinds: a new subject's protected value, an existing subject's unprotected field, a replay
;;            (erasureReplay true), a replay flag sent as the string "true", a derived write (erasureSeq), a
;;            delivery from another sealed database (erasureSourceDatabase), a save on a held handle, and the plain
;;            retry of an operation already stored over the protected transport.
;;   HYGIENE  around every plain save of a protected database: the native log (basis t, datom count), the key store
;;            (every PostgreSQL key row of the database, or the file authority's key files), the save's claim and
;;            operation; and the reply checked for its protected value and for exception text. Then the refused
;;            operation sent again over the protected transport, same operation, attempt and command IDs.
;;   RACE     a fresh unprotected database; a plain save of a value that the declaration then protects, held inside
;;            storage/commit! (with-redefs, after its path was chosen) while a sealed declaration lands; then the
;;            reverse order; then 10 rounds started together. Whether the declaration and the save both succeed and
;;            whether the value is stored in clear on the now sealed database.
;; Every protected value is ERA7R-SECRET-<n>; review.sh counts that text in the JVM's whole output.
(ns era7r-review
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage]
            [triplex.gateway.envelope :as envelope] [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.removal-scope :as removal-scope]
            [wfix1-regression :as offers] [b2-paired :as paired])
  (:import [java.security KeyFactory SecureRandom MessageDigest] [java.security.spec MGF1ParameterSpec X509EncodedKeySpec]
           [java.nio.charset StandardCharsets] [java.util Base64 UUID] [java.util.concurrent CountDownLatch TimeUnit]
           [javax.crypto Cipher] [javax.crypto.spec OAEPParameterSpec PSource$PSpecified]))

(def setting (or (System/getenv "ERA7R_SETTING") "unnamed"))
(def counter (atom 0))
(defn secret [] (str "ERA7R-SECRET-" (swap! counter inc)))
(defn emit [tag m] (println tag (json/write-str m)))
(defn sha [^String s] (format "%064x" (java.math.BigInteger. 1 (.digest (MessageDigest/getInstance "SHA-256") (.getBytes s "UTF-8")))))

;; ---- the protected transport, as the SDK's protectWrite encodes it ------------------------------------------------
(def public-key
  (delay (.generatePublic (KeyFactory/getInstance "RSA")
                          (X509EncodedKeySpec. (.decode (Base64/getDecoder) ^String (System/getenv "ERA7R_WRITE_PUBLIC_KEY"))))))
(defn- b64 [^bytes b] (.encodeToString (Base64/getEncoder) b))
(defn protect [name input]
  (let [op (get input "operationId") attempt (or (get input "attemptId") (str op "/attempt-1"))
        clear (.getBytes ^String (json/write-str (assoc input "attemptId" attempt)) StandardCharsets/UTF_8)
        rnd (SecureRandom.) secret-key (byte-array 32) iv (byte-array 12)]
    (.nextBytes rnd secret-key) (.nextBytes rnd iv)
    (let [body (envelope/crypto Cipher/ENCRYPT_MODE secret-key iv
                 (envelope/utf8 (json/write-str ["triplex-write-v1" name op attempt] :escape-slash false :escape-unicode false))
                 clear)
          rsa (doto (Cipher/getInstance "RSA/ECB/OAEPWithSHA-256AndMGF1Padding")
                (.init Cipher/ENCRYPT_MODE ^java.security.PublicKey @public-key
                       (OAEPParameterSpec. "SHA-256" "MGF1" MGF1ParameterSpec/SHA256 PSource$PSpecified/DEFAULT)))]
      {"operationId" op "attemptId" attempt
       "protectedWrite" {"key" (b64 (.doFinal rsa secret-key)) "nonce" (b64 iv) "body" (b64 body)}})))
;; the plain form carries the same attempt ID as the protected one, so a retry is the same attempt
(defn plain [input] (assoc input "attemptId" (or (get input "attemptId") (str (get input "operationId") "/attempt-1"))))

;; ---- scopes and observations ------------------------------------------------------------------------------------
(defn in-scope [layout strict? f]
  (let [scope (json/write-str ["triplex-scope-v1" "test" "era7r-review" (str (UUID/randomUUID)) 0])]
    (with-redefs [main/uri-template (or (System/getenv "WFIX1_URI") "datomic:mem://{db}")]
      (let [name (:db (main/create-scope! nil scope layout true strict?))
            conn (main/connection (main/db-uri name))]
        (try (f name conn) (finally (main/delete-scope! nil scope)))))))

(defn key-rows
  "Every key the store holds for this database, as one digest and a count (no shred pass is run here)."
  [name]
  (if sql/url
    (with-open [c (java.sql.DriverManager/getConnection sql/url)
                s (.prepareStatement c "SELECT * FROM triplex_removal.keys WHERE scope=?")]
      (.setString s 1 name)
      (with-open [rs (.executeQuery s)]
        (let [md (.getMetaData rs) n (.getColumnCount md)
              rows (loop [acc []] (if (.next rs)
                                    (recur (conj acc (str/join "|" (for [i (range 1 (inc n))]
                                                                     (let [v (.getObject rs (int i))]
                                                                       (if (bytes? v) (b64 v) (str v)))))))
                                    acc))]
          {:keys (count rows) :keysDigest (sha (str/join "\n" (sort rows)))})))
    (let [names (paired/key-store name)] {:keys (count (or names [])) :keysDigest (sha (pr-str (sort names)))})))

(defn entid-or-nil [db ref] (try (d/entid db ref) (catch Exception _ nil)))
(defn stored? [conn op] (some? (entid-or-nil (d/db conn) [:triplex.tx/operation-id op])))
(defn claimed? [conn cmd] (some? (entid-or-nil (d/db conn) [:triplex.claim/command-id cmd])))
(defn in-clear?
  "Whether this exact text is a value anywhere in the database's history (a sealed value is ciphertext, so a value
  found here was stored in clear)."
  [conn ^String text]
  (boolean (some #(let [v (:v %)] (and (string? v) (.contains ^String v text))) (d/datoms (d/history (d/db conn)) :eavt))))
(defn snapshot [name conn]
  (let [db (d/db conn)]
    (merge {:basisT (d/basis-t db) :datoms (count (seq (d/datoms (d/history db) :eavt)))} (key-rows name))))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])
(defn leaky? [r text]
  (let [s (json/write-str (:body r))]
    (cond-> []
      (and text (.contains s ^String text)) (conj "value")
      (re-find #"Exception|java\.|clojure\.|datomic\.|at [a-z]+\.[a-z]" s) (conj "exception-text"))))

;; ---- CASE and HYGIENE ---------------------------------------------------------------------------------------------
(def frame paired/save-frame)

(defn one-database [label layout strict? protection source]
  (in-scope layout strict?
    (fn [name conn]
      (let [declared (when (not= protection "none")
                       (let [r (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" (= protection "sealed")})]
                         (when (and (= 200 (:status r)) removal-scope/enabled)
                           (offers/route name "v2" "removal-per-account" {}))
                         (if (= 200 (:status r)) protection (str "refused " (outcome r)))))
            label {:setting setting :db label :declared (or declared "none")}
            protected? (#{"unsealed" "sealed"} declared)
            head #(storage/head-position (d/db conn))
            seq-now #(get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"])
            ;; the seeds, over the protected transport
            _ (doseq [o ["acct/a/one" "acct/b/one"]]
                (offers/send name (protect name (frame (str "seed-" o) o ":v" (secret) nil nil))))
            kinds (fn [t]
                    (let [op #(str % "-" t)]
                      [["new-subject" #(frame (op "new") (str "acct/d/" t) ":v" %1 nil nil)]
                       ["unprotected-field" #(frame (op "field") "acct/b/one" ":x" %1 nil (head))]
                       ["replay" #(assoc (frame (op "replay") "acct/a/one" ":v" %1 nil nil) "erasureSeq" (seq-now) "erasureReplay" true)]
                       ["replay-flag-text" #(assoc (frame (op "replaytext") (str "acct/e/" t) ":v" %1 nil nil) "erasureReplay" "true")]
                       ["derived" #(assoc (frame (op "derived") (str "notice:v1:" t) ":notice/body" %1 nil nil) "erasureSeq" (seq-now))]
                       ["delivery" #(assoc (frame (op "delivery") (str "acct/f/" t) ":v" %1 nil nil)
                                           "erasureSourceDatabase" (:name source) "erasureSeq" ((:seq source)))]
                       ["held" #(let [h (get-in (offers/route name "v1" "snapshot" {}) [:body "handle"])]
                                  (assoc (frame (op "held") (str "acct/g/" t) ":v" %1 nil nil) "handle" h "release" true))]]))]
        (doseq [t ["S" "P"] [kind build] (kinds t)]
          (let [value (secret) input (build value) op (get input "operationId")
                before (when (= t "P") (snapshot name conn))
                r (offers/send name (if (= t "S") (protect name input) (plain input)))
                after (when (= t "P") (snapshot name conn))
                obs (merge label {:case kind :transport t :answer (outcome r) :stored (stored? conn op)}
                           (when (and protected? (= t "P")) {:clear (in-clear? conn value)}))]
            (emit "ERA7R_CASE" obs)
            (when (and (= t "P") protected? (not= 200 (:status r)))
              (let [cmd (get-in input ["claims" 0 "commandId"])
                    claimed (claimed? conn cmd)
                    retry (offers/send name (protect name input))]
                (emit "ERA7R_HYGIENE" (merge label {:case kind :answer (outcome r)
                                                    :unchanged (= before after) :before before :after after
                                                    :claimed claimed :stored (:stored obs)
                                                    :leak (leaky? r value)
                                                    :retryProtected (outcome retry) :retryStored (stored? conn op)}))))))
        ;; the plain retry of an operation already stored over the protected transport
        (let [input (frame "retry-op" "acct/h/one" ":v" (secret) nil nil)
              first (offers/send name (protect name input))
              again (offers/send name (plain input))]
          (emit "ERA7R_CASE" (merge label {:case "plain-retry-of-stored" :transport "P" :first (outcome first)
                                           :answer (outcome again) :stored (stored? conn "retry-op")})))
        ;; reads and a fence, unchanged on every source
        (emit "ERA7R_CASE" (merge label {:case "read" :transport "-" :answer (outcome (offers/route name "v1" "read" {"entityIds" ["acct/a/one"]}))}))
        (emit "ERA7R_CASE" (merge label {:case "fence" :transport "-" :answer (outcome (offers/route name "v1" "fence" {"operationId" "fence-op"}))}))))))

;; ---- RACE ---------------------------------------------------------------------------------------------------------
(defn race-forced
  "A plain save held inside storage/commit! (after the request chose its path on an unprotected database) while a
  sealed declaration lands, or (save-first) the save let through before the declaration."
  [order]
  (in-scope "lean" false
    (fn [name conn]
      (let [value (secret) op (str "race-" order) input (plain (frame op "acct/r/one" ":v" value nil nil))
            at-commit (promise) go (promise) original storage/commit!]
        (with-redefs [storage/commit! (fn [n c db in & more]
                                        (when (= op (get in "operationId"))
                                          (deliver at-commit true)
                                          (when (= order "declaration-first") (deref go 15000 nil)))
                                        (apply original n c db in more))]
          (let [save (future (offers/send name input))
                _ (deref at-commit 15000 nil)
                _ (when (= order "save-first") (deref save 15000 nil))
                declaration (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" true})
                _ (deliver go true)
                saved (deref save 15000 {:status :timeout})
                obs {:setting setting :race order :declaration (outcome declaration) :save (outcome saved)
                     :stored (stored? conn op) :clear (in-clear? conn value)
                     :sealedNow (= 200 (:status declaration))}]
            (emit "ERA7R_RACE" (assoc obs :violation (boolean (and (:sealedNow obs) (or (:stored obs) (:clear obs))))))))))))

(defn race-free [rounds]
  (dotimes [i rounds]
    (in-scope "lean" false
      (fn [name conn]
        (let [value (secret) op (str "race-free-" i) input (plain (frame op "acct/r/one" ":v" value nil nil))
              start (CountDownLatch. 1)
              save (future (.await start) (offers/send name input))
              declaration (future (.await start) (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" true}))]
          (.countDown start)
          (let [s @save dcl @declaration
                obs {:setting setting :race "together" :round i :declaration (outcome dcl) :save (outcome s)
                     :stored (stored? conn op) :clear (in-clear? conn value) :sealedNow (= 200 (:status dcl))}]
            (emit "ERA7R_RACE" (assoc obs :violation (boolean (and (:sealedNow obs) (or (:stored obs) (:clear obs))))))))))))

(defn main []
  (emit "ERA7R_SETTINGS" {:setting setting :subjectSave subject/enabled :perAccount removal-scope/enabled
                          :sharedKeyStore (envelope/shared?)
                          :transportRequired ((requiring-resolve 'triplex.gateway.write-wire/required?))})
  ;; the delivery's source: a sealed lean database with one removal, kept for the whole run
  (in-scope "lean" false
    (fn [source-name source-conn]
      (offers/route source-name "v2" "protection" {"attributes" [":v"] "sealed" true})
      (when removal-scope/enabled (offers/route source-name "v2" "removal-per-account" {}))
      (offers/send source-name (protect source-name (frame "src-seed" "acct/s/one" ":v" (secret) nil nil)))
      (offers/route source-name "v2" "erase" {"commandId" "src-rm" "selectors" [{"entityId" "acct/s/one" "attribute" ":v"}]})
      (let [source {:name source-name :seq #(get-in (offers/route source-name "v2" "erasure-frontier" nil) [:body "seq"])}]
        (doseq [[label layout strict? protection] [["lean-none" "lean" false "none"]
                                                   ["lean-unsealed" "lean" false "unsealed"]
                                                   ["lean-sealed-strict" "lean" true "sealed"]
                                                   ["lean-sealed" "lean" false "sealed"]
                                                   ["legacy-sealed-asked" "legacy" false "sealed"]]]
          (try (one-database label layout strict? protection source)
               (catch Throwable t
                 (emit "ERA7R_ERROR" {:setting setting :db label :thrown (str (.getName (class t)) ": " (.getMessage t))})))))))
  (doseq [order ["declaration-first" "save-first"]]
    (try (race-forced order)
         (catch Throwable t (emit "ERA7R_ERROR" {:setting setting :race order :thrown (str (.getName (class t)) ": " (.getMessage t))}))))
  (try (race-free 10)
       (catch Throwable t (emit "ERA7R_ERROR" {:setting setting :race "together" :thrown (str (.getName (class t)) ": " (.getMessage t))})))
  (emit "ERA7R_SUMMARY" {:setting setting :secrets @counter})
  (shutdown-agents)
  (System/exit 0))

(main)
