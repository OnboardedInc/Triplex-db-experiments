;; [DX-ERA7, the ninth review's V6] The protected-transport rule (TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY set: a sealed
;; database's saves must come over the protected transport, else 400 ProtectedWriteRequired) on every path a save can
;; take. Loaded after wfix1/regression.clj and b2-keys/paired.clj; runs on any gateway source (the regression and
;; paired helpers only), in one JVM whose settings era7/transport.sh chooses (the writer, the per-account option, the
;; key store). For each layout (lean, legacy), each clock rule (strict record clocks or not) and each protection
;; (unsealed, sealed; one database with none as a control):
;;   PAIRED  the key gate's paired workload (seeds, saves on the per-subject and the general writer, removals, derived
;;           writes, a replay, reads) with every save sent over the protected transport, as the SDK sends it when its
;;           public key is set: every reply, the native log's digest, the key store after one shred pass, the reads.
;;           These saves meet the rule, so they must be answered and stored alike on every source.
;;   PROBE   then, on the same database, saves over the plain transport: a new subject's protected value, an existing
;;           subject's unprotected field, and a derived write (erasureSeq, always the locked path). On a sealed
;;           database each must be refused 400 ProtectedWriteRequired and store nothing (ERA7_VIOLATION otherwise).
;; Prints ERA7_PAIRED, ERA7_REPLIES, ERA7_PROBE, ERA7_VIOLATION and ERA7_SUMMARY.
(ns era7-transport
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.main :as main] [triplex.gateway.storage :as storage]
            [triplex.gateway.envelope :as envelope] [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.subject-save :as subject] [triplex.gateway.removal-scope :as removal-scope]
            [wfix1-regression :as offers] [b2-paired :as paired])
  (:import [java.security KeyFactory SecureRandom] [java.security.spec MGF1ParameterSpec X509EncodedKeySpec]
           [java.nio.charset StandardCharsets] [java.util Base64 UUID]
           [javax.crypto Cipher] [javax.crypto.spec OAEPParameterSpec PSource$PSpecified]))

(def setting (or (System/getenv "ERA7_SETTING") "unnamed"))
(def violations (atom 0))
(def probes (atom 0))
(defn violation! [m] (swap! violations inc) (println "ERA7_VIOLATION" (json/write-str m)))

;; ---- the protected transport, encoded as the SDK's protectWrite encodes it ------------------------------------
(def public-key
  (delay (when-let [v (System/getenv "ERA7_WRITE_PUBLIC_KEY")]
           (.generatePublic (KeyFactory/getInstance "RSA") (X509EncodedKeySpec. (.decode (Base64/getDecoder) ^String v))))))
(defn- b64 [^bytes b] (.encodeToString (Base64/getEncoder) b))
(defn protect
  "The request body the SDK sends with TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY set: the outer operation and attempt IDs, and
  the whole input sealed with a fresh AES-256-GCM key (associated data: the database, operation and attempt), that key
  wrapped with RSA-OAEP (SHA-256)."
  [name input]
  (let [op (get input "operationId") attempt (str op "/attempt-1")
        clear (.getBytes ^String (json/write-str (assoc input "attemptId" attempt)) StandardCharsets/UTF_8)
        rnd (SecureRandom.) secret (byte-array 32) iv (byte-array 12)]
    (.nextBytes rnd secret) (.nextBytes rnd iv)
    (let [body (envelope/crypto Cipher/ENCRYPT_MODE secret iv
                 (envelope/utf8 (json/write-str ["triplex-write-v1" name op attempt] :escape-slash false :escape-unicode false))
                 clear)
          rsa (doto (Cipher/getInstance "RSA/ECB/OAEPWithSHA-256AndMGF1Padding")
                (.init Cipher/ENCRYPT_MODE ^java.security.PublicKey @public-key
                       (OAEPParameterSpec. "SHA-256" "MGF1" MGF1ParameterSpec/SHA256 PSource$PSpecified/DEFAULT)))]
      {"operationId" op "attemptId" attempt
       "protectedWrite" {"key" (b64 (.doFinal rsa secret)) "nonce" (b64 iv) "body" (b64 body)}})))

;; ---- scopes ----------------------------------------------------------------------------------------------------
(defn in-scope [layout strict? f]
  (let [scope (json/write-str ["triplex-scope-v1" "test" "era7-transport" (str (UUID/randomUUID)) 0])]
    (with-redefs [main/uri-template (or (System/getenv "WFIX1_URI") "datomic:mem://{db}")]
      (let [name (:db (main/create-scope! nil scope layout true strict?))
            conn (main/connection (main/db-uri name))]
        (try (f name conn) (finally (main/delete-scope! nil scope)))))))

(defn key-store
  "The key store after one shred pass: the file authority's key files (b2-keys/paired.clj), or the PostgreSQL key
  table's rows for this database (their handles are random, so the count)."
  [name]
  (if sql/url
    (do (#'envelope/maintain-keys!)
        (with-open [c (java.sql.DriverManager/getConnection sql/url)
                    s (.prepareStatement c "SELECT count(*) FROM triplex_removal.keys WHERE scope=?")]
          (.setString s 1 name)
          (with-open [rs (.executeQuery s)] (.next rs) {:keys (.getLong rs 1)})))
    (paired/key-store name)))

(defn stored? [conn op] (some? (d/entid (d/db conn) [:triplex.tx/operation-id op])))
(defn outcome [r] [(:status r) (get-in r [:body "code"])])

;; ---- one database ------------------------------------------------------------------------------------------------
(defn one-database [layout strict? protection]
  (in-scope layout strict?
    (fn [name conn]
      (let [label {:setting setting :layout layout :strictClocks strict? :protection protection}
            replies (volatile! [])
            note (fn [step reply] (vswap! replies conj [step (:status reply) (get-in reply [:body "code"])]) reply)
            psend (fn [step input] (note step (offers/send name (protect name input))))
            head #(storage/head-position (d/db conn))
            erase (fn [c o] (note c (offers/route name "v2" "erase" {"commandId" c "selectors" [{"entityId" o "attribute" ":v"}]})))
            owners ["acct/a/one" "acct/a/two" "acct/b/one" "acct/c/one"]
            frame paired/save-frame
            ;; a legacy scope refuses the declaration (409 ProtectedScopeNeedsMigration) and stays unprotected: the
            ;; rule does not apply to it, so its plain saves are checked as an unprotected database's
            declared (when (not= protection "none")
                       (let [r (note "protection" (offers/route name "v2" "protection" {"attributes" [":v"] "sealed" (= protection "sealed")}))]
                         (when (and (= 200 (:status r)) removal-scope/enabled)
                           (note "per-account" (offers/route name "v2" "removal-per-account" {})))
                         (= 200 (:status r))))
            label (assoc label :declared (boolean declared))]
        ;; PAIRED: the key gate's workload, every save over the protected transport
        (doseq [[i o] (map-indexed vector owners)] (psend (str "seed-" i) (frame (str "seed-" i) o ":v" (str "v-" o) nil nil)))
        (doseq [[i o] (map-indexed vector owners)]
          (psend (str "edit-" i) (frame (str "edit-" i) o ":v" (str "v2-" o) (str "seed-" i) (head)))
          (psend (str "first-" i) (frame (str "first-" i) o ":w" (str "w-" o) nil (head))))
        (erase "rm-1" "acct/a/one")
        (psend "after-rm" (frame "after-rm" "acct/b/one" ":v" "v3-b" "edit-2" (head)))
        (let [ticket (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"])]
          (psend "derived-ok" (assoc (frame "derived-ok" "notice:v1:x" ":notice/body" "n1" nil nil) "erasureSeq" ticket))
          (erase "rm-2" "acct/c/one")
          (psend "derived-stale" (assoc (frame "derived-stale" "notice:v1:y" ":notice/body" "n2" nil nil) "erasureSeq" ticket)))
        (psend "replay" (assoc (frame "replay" "acct/a/one" ":v" "v2-acct/a/one" nil nil)
                               "erasureSeq" (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"]) "erasureReplay" true))
        (erase "rm-1" "acct/a/one")
        (let [reads (mapv (fn [o] (get-in (note (str "read-" o) (offers/route name "v1" "read" {"entityIds" [o] "history" true}))
                                          [:body "rows"])) owners)
              digest (merge (paired/log-digest name conn) (key-store name)
                            {:reads (format "%064x" (java.math.BigInteger. 1 (.digest (java.security.MessageDigest/getInstance "SHA-256")
                                                                                     (.getBytes ^String (paired/normalize name (json/write-str reads)) "UTF-8"))))})]
          (println "ERA7_PAIRED" (json/write-str (merge label (dissoc digest :r22-datoms :sha256-without-r22))))
          (println "ERA7_REPLIES" (json/write-str label) (json/write-str @replies)))
        ;; PROBE: saves over the plain transport, after the digest
        (let [sealed? (and declared (= protection "sealed"))
              ticket (get-in (offers/route name "v2" "erasure-frontier" nil) [:body "seq"])
              cases [["plain-new-subject" (frame "plain-new-subject" "acct/d/one" ":v" "v-plain" nil nil)]
                     ["plain-unprotected-field" (frame "plain-unprotected-field" "acct/b/one" ":x" "x-plain" nil (head))]
                     ["plain-derived" (assoc (frame "plain-derived" "notice:v1:z" ":notice/body" "n3" nil nil) "erasureSeq" ticket)]]]
          (doseq [[op input] cases]
            (swap! probes inc)
            (let [r (offers/send name input)
                  obs (merge label {:probe op :answer (outcome r) :stored (stored? conn op)})]
              (println "ERA7_PROBE" (json/write-str obs))
              (when (and sealed? (not= [400 "ProtectedWriteRequired"] (:answer obs)))
                (violation! (assoc obs :rule "a plain save of a sealed database is refused 400 ProtectedWriteRequired")))
              (when (and sealed? (:stored obs))
                (violation! (assoc obs :rule "a refused plain save stores nothing"))))))))))

(defn main []
  (println "ERA7_SETTINGS" (json/write-str {:setting setting :subjectSave subject/enabled :perAccount removal-scope/enabled
                                            :sharedKeyStore (envelope/shared?)
                                            :transportRequired ((requiring-resolve 'triplex.gateway.write-wire/required?))}))
  (one-database "lean" true "none")
  (doseq [layout ["lean" "legacy"] strict? [true false] protection ["unsealed" "sealed"]]
    (try (one-database layout strict? protection)
         (catch Throwable t
           (violation! {:setting setting :layout layout :strictClocks strict? :protection protection
                        :rule "the case ran" :thrown (str (.getName (class t)) ": " (.getMessage t))}))))
  (println "ERA7_SUMMARY" (json/write-str {:setting setting :probes @probes :violations @violations}))
  (shutdown-agents)
  (System/exit 0))

(main)
