(ns triplex.gateway.privacy
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.authority-sql :as sql] [triplex.gateway.scope :as scope] [triplex.gateway.trace :as trace])
  (:import [java.nio.charset StandardCharsets]
           [java.nio.channels FileChannel]
           [java.nio.file Files Path Paths StandardCopyOption StandardOpenOption LinkOption]
           [java.security MessageDigest]
           [java.util HexFormat UUID]))

(def root (System/getenv "TRIPLEX_ERASURE_DIRECTORY"))
(def ^:dynamic *cut* nil)
(def ^:dynamic *database* nil)
(def ^:dynamic *data* nil)
(def ^:dynamic *unseal* nil)
;; [DX-RPT1] Why: a reporting copy must never receive a protected value, sealed, unsealed or removed, so that no
;; removal can leave one in its tables, write-ahead log or backups. A request that sends "omitProtected": true gets
;; every protected row with its value columns empty and type "protected", and every change record of a protected
;; attribute with the value {"type":"protected"}. Rejected: filtering in the copy (the value would already have left the
;; gateway); a gateway-wide switch (every other reader must keep byte-identical answers).
(def ^:dynamic *omit-protected* false)
(def cache (atom {}))
(def local-guards (atom {}))
(def zeros (apply str (repeat 64 "0")))
;; [DX-ERA4] Set by main.clj only with TX2_DERIVED_SEAL=1 (derived_seal.clj `preview-ok?`); nil otherwise.
(def derived-preview nil)
;; [DX-ERA4] Set by main.clj only with TX2_DERIVED_SEAL=1: a removal's transaction takes a well-formed transaction ID
;; (`_tx/` and 26 base-32 characters) instead of `_tx/erase-<uuid>`, which the SDK's TransactionId refuses (so every feed
;; read crossing a removal, and every save of a lazy account after one, fails); nil otherwise.
(def derived-tx-id nil)
;; [DX-ERA4, after DX-ERA5's B1 and M3] TX2_DERIVED_SEAL=1: the check of a write's rows against the database's one-way
;; setting that its derived documents are sealed (derived_seal.clj `check-rows!`); nil unless the option is on.
(def derived-check nil)

(defn failure! [status code message]
  (throw (ex-info message {:status status :code code})))
(defn unavailable! []
  (failure! 503 "ErasureFrontierUnavailable" "The current erasure sequence cannot be verified"))
(defn stale! []
  (failure! 409 "ErasureFrontierChanged" "This request must use the current erasure sequence"))

(defn sha256 [text]
  (.formatHex (HexFormat/of) (.digest (MessageDigest/getInstance "SHA-256")
                                     (.getBytes ^String text StandardCharsets/UTF_8))))

(defn path [name leaf]
  (when-not root (unavailable!))
  (.resolve (Paths/get root (into-array String [(sha256 name)])) ^String leaf))

(defn exists? [^Path p]
  (Files/exists p (make-array LinkOption 0)))

(defn sync-directory! [^Path p]
  (with-open [c (FileChannel/open p (into-array StandardOpenOption [StandardOpenOption/READ]))]
    (.force c true)))

;; [DX-ERASE1] Why: every peer may acquire the current prefix without consulting the requested data cut.
;; Rejected: in-place replacement (a concurrent request could see a torn or empty head).
(defn replace! [^Path p text]
  (let [dir (.getParent p)
        tmp (.resolve dir (str ".write-" (UUID/randomUUID)))]
    (try
      (Files/writeString tmp text StandardCharsets/UTF_8
                         (into-array StandardOpenOption [StandardOpenOption/CREATE_NEW StandardOpenOption/SYNC]))
      (Files/move tmp p (into-array StandardCopyOption [StandardCopyOption/ATOMIC_MOVE StandardCopyOption/REPLACE_EXISTING]))
      (sync-directory! dir)
      (finally (Files/deleteIfExists tmp)))))

(defn- file-guard [name work]
  ;; [DX-ERASE1] Why: one protected write or publication per scope across gateway processes.
  ;; Rejected: an in-memory mutex alone (an independent gateway would not join it).
  (let [m (get (swap! local-guards #(if (contains? % name) % (assoc % name (Object.)))) name)
        p (path name "writer.lock")]
    ;; [DX-ERA2] An account's lock (name#removal/<account>) has no directory until its first use; a no-op otherwise.
    ;; [DX-ERA2 seventh pass, identities] removal-scope is resolved when called, never required by this file: it loads
    ;; after every installed function's code is read, so this file's generated names stay the base's
    (when @(requiring-resolve 'triplex.gateway.removal-scope/enabled)
      (Files/createDirectories (.getParent p) (make-array java.nio.file.attribute.FileAttribute 0)))
    (let [started (when trace/*request* (trace/clock))]
      (locking m
        (with-open [c (FileChannel/open p (into-array StandardOpenOption [StandardOpenOption/CREATE StandardOpenOption/WRITE]))
                    lock (.lock c)]
          (when started (trace/interval! "privacy/write-lock-wait" "gateway" started (trace/clock) nil))
          (work))))))

(defn guard [name work]
  (if sql/url (sql/guard name work) (file-guard name work)))

(defn record-text [name record]
  (if sql/url (sql/read-record name record)
    ;; [DX-ERA2 fifth pass] read once: a record can be deleted between the check and the read (a removal's publication
    ;; deletes its intent), so a missing file at the read is absence, never an error (a 400 to another account's request)
    (let [p (path name record)] (when (exists? p) (try (Files/readString p) (catch java.nio.file.NoSuchFileException _ nil))))))

(defn- save-record! [name record wire]
  (if sql/url (sql/put! name record wire) (replace! (path name record) wire)))

(defn- remove-record! [name record]
  (if sql/url (sql/delete! name record)
    (let [p (path name record)]
      (Files/delete p)
      (sync-directory! (.getParent p)))))

(defn enabled? [db]
  (and db (d/entid db :triplex.scope/erasure-ledger)
       (true? (scope/value db (scope/entity db) :triplex.scope/erasure-ledger))))

(defn managed? [name db]
  (or (enabled? db) (if sql/url (some? (record-text name "head.json")) (and root (exists? (path name "head.json"))))))

(defn register! [name attributes sealed? install!]
  (when-not (and (vector? attributes) (seq attributes) (= (count attributes) (count (set attributes)))
                 (every? #(and (string? %) (seq %) (not (.startsWith ^String % ":_tx/"))) attributes))
    (failure! 400 "InvalidProtectedAttributes" "Expected distinct declared protected attributes"))
  (when-not sql/url
    (let [parent (.getParent (path name "head.json"))]
      (Files/createDirectories parent (make-array java.nio.file.attribute.FileAttribute 0))
      (sync-directory! (.getParent parent))))
  (guard name
    (fn []
      (let [prior (some-> (record-text name "head.json") json/read-str)]
        (when (and prior (not (and (= attributes (get prior "attributes"))
                                   (= (boolean sealed?) (get prior "sealed")))))
          (failure! 409 "ProtectionPolicyMismatch" "The protected attribute policy is immutable"))
        ;; [DX-W1] Why: only publish authority after the serialized native check.
        ;; Rejected: publishing a new policy before an occupied scope is refused.
        (install!)
        (when-not prior
          (save-record! name "head.json" (json/write-str {"database" name "seq" 0 "seal" zeros
                                                         "attributes" attributes "sealed" (boolean sealed?)})))))))

(defn- entry-record [seq] (str "erase-" seq ".json"))

(defn- apply-entry [cut entry]
  (-> cut
      (assoc :seq (get entry "seq") :seal (sha256 (json/write-str entry)))
      (assoc-in [:commands (get entry "commandId")] entry)
      (update :erased (fn [before]
                        (reduce (fn [m identity]
                                  (let [id (get identity "assertionId")]
                                    (if (contains? m id) m
                                      (assoc m id {"type" "erased" "valueType" (get identity "valueType")
                                                   "erasedAt" (get entry "erasedAt") "erasureTxId" (get entry "txId")}))))
                                before (get entry "identities"))))
      ;; [DX-IMP2] An entry may also name the families a removal asked for before any row existed (import bound on).
      (update :families into (concat (map (juxt #(get % "entity") #(get % "attribute")) (get entry "identities"))
                                     (get entry "families")))
      ;; [DX-ERA2] Each account's removal sequence, derived from the one ordered log (only with the option on).
      ((requiring-resolve 'triplex.gateway.removal-scope/add-entry-on) entry)))

;; [DX-API1, in DX-INT5's late form] Filled by removal_drops.clj (loaded after commit.clj): called as
;; (drop-hook name db nil nil) at every cut, and (drop-hook name db base next) when a newer frontier is accepted, so that
;; parsed entities named by new removals are dropped from the entity cache. Here, before commit.clj, it is only a var and
;; two calls: API1's inline code moved every stored function's identity with every option off (READINESS.md, step 0).
(def drop-hook nil)
(defn cut
  ([name db] (cut name db false))
  ([name db allow-pending?]
   (try
     (when drop-hook (drop-hook name db nil nil))
     ;; [DX-ERA2 seventh pass, E4 of DX-ERA4] the head this gateway verified is read BEFORE the log: read after it, a
     ;; head another request verified meanwhile (a removal published between the two reads) looked like a log behind
     ;; this gateway's, and refused a request of any account (503) that no removal touched
     (let [seen (get @cache name)
           frontier (when sql/url (sql/read-frontier name))
           pending (if sql/url (get frontier "pending.json")
                     (when (and root (exists? (path name "pending.json"))) true))
           wire (if sql/url (get frontier "head.json")
                  (when root (record-text name "head.json")))
           ;; [DX-ERA2] The prepared removal's sequence, so a request guarded per account can tell a native commit of
           ;; that removal (not yet published) from a native database the log does not describe.
           ;; [DX-ERA3 F1b] and the prepared removal itself (its accounts), so a ticketed write can wait for it.
           ;; [DX-ERA2 fifth pass] the intent read once; gone since the check (its publication finished) is no intent
           ;; nested `when`, not `and` (an `and` adds generated names; see the note in `guard`)
           pending-entry (when @(requiring-resolve 'triplex.gateway.removal-scope/enabled)
                           (when allow-pending?
                             (when pending
                               (let [text (if (string? pending) pending (record-text name "pending.json"))]
                                 (when text (json/read-str text))))))
           pending-seq (get pending-entry "seq")]
       (let [result
       (when (or wire (enabled? db))
         (when (or (nil? wire) (and (not allow-pending?) pending)) (unavailable!))
         (let [prior seen]
         (if (= wire (:wire prior))
           prior
           (let [h (json/read-str wire)
                 n (get h "seq") attrs (get h "attributes") sealed? (get h "sealed")]
             (when-not (and (= name (get h "database")) (integer? n) (<= 0 n)
                            (vector? attrs) (seq attrs) (every? string? attrs) (instance? Boolean sealed?))
               (unavailable!))
             ;; A shadow whose latest authority is behind a previously verified head cannot serve.
             (when (and prior (< n (:seq prior))) (unavailable!))
             (let [base (or prior {:seq 0 :seal zeros :commands {} :erased {} :families #{}
                                  :attrs (set attrs) :sealed sealed?})
                   next (reduce
                          (fn [state seq]
                            (let [raw (or (record-text name (entry-record seq)) (unavailable!))
                                  item (json/read-str raw)]
                              (when-not (and (= name (get item "database")) (= seq (get item "seq"))
                                             (= (:seal state) (get item "previous")) (= raw (json/write-str item)))
                                (unavailable!))
                              (apply-entry state item)))
                          base (range (inc (:seq base)) (inc n)))]
               (when-not (and (= (:seal next) (get h "seal"))
                              (= (:attrs next) (set attrs)) (= (:sealed next) sealed?))
                 (unavailable!))
               (let [new (assoc next :wire wire)]
                 (when drop-hook (drop-hook name db base next))
                 (swap! cache update name #(if (and % (> (:seq %) n)) % new))
                 new))))))]
         (if (if result (integer? pending-seq) false) (assoc result :pending-seq pending-seq :pending pending-entry) result)))
     (catch clojure.lang.ExceptionInfo e (throw e))
     ;; [DX-ERA2 fifth pass] still 503, now counted and logged (an unreadable record, a storage error)
     (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "cut" name e) (unavailable!)))))

(defn pending [name]
  (some-> (record-text name "pending.json") json/read-str))

(defn prepare! [name item]
  (save-record! name "pending.json" (json/write-str item)))

(defn publish! [name current item]
  (let [prior (json/read-str (:wire current))
        seq (get item "seq")
        payload (json/write-str item)
        record (entry-record seq)
        previous (record-text name record)
        head (json/write-str (assoc prior "seq" seq "seal" (sha256 payload)))]
    (when-not (and (= seq (inc (:seq current))) (or (nil? previous) (= previous payload))) (unavailable!))
    (if sql/url
      (sql/publish! name record payload (:wire current) head)
      (do
        ;; [DX-ERA2 sixth pass, F3 of the B2 review] the head on disk must still be the one this publication read (the
        ;; PostgreSQL branch compares in its statement): a writer whose lock did not hold cannot move it back
        (when-not (= (:wire current) (record-text name "head.json")) (unavailable!))
        (when-not previous (save-record! name record payload))
        (save-record! name "head.json" head)
        (remove-record! name "pending.json")))))

(defn clear-completed! [name current]
  (when-let [p (pending name)]
    (when (= p (get-in current [:commands (get p "commandId")]))
      (remove-record! name "pending.json"))))

(defn ensure-seq! [state offered]
  (when-not (and state (integer? offered) (= (:seq state) offered)) (stale!)))

(def columns [:recorded_position :id :entity_id :attribute :value_type :value_string :value_number
              :value_boolean :value_datetime :value_json :recorded_at :valid_from :valid_to
              :created_by :entity_type :schema_version :tx_id])
(def payload-cols [:value_string :value_number :value_boolean :value_datetime :value_json])

;; [DX-RPT1, moved by DX-INT5] The omitting function lives in omit_protected.clj, which main.clj loads last and which
;; fills this hook: a function defined here compiles before commit.clj and moved the stored functions' identities.
(def omit-hook nil)

(defn masked [row]
  (if-not *cut* row
    (let [sealed? (:sealed *cut*) attrs (:attrs *cut*)]
      (cond
        *omit-protected* (omit-hook row attrs)
        (= ":_tx/change" (:attribute row))
        (let [change (json/read-str (:value_json row)) id (get change "tripleId")
              attr (get change "attribute") marker (get-in *cut* [:erased id])
              value (when (contains? change "value")
                      (or marker (when (and sealed? (attrs attr))
                                   {"type" "string" "value" (*unseal* id (get change "entityId") attr
                                                                  (get-in change ["value" "value"]))})))]
          (if value (assoc row :value_json (json/write-str (assoc change "value" value))) row))
        :else
        (if-let [marker (get-in *cut* [:erased (:id row)])]
          (assoc (reduce #(assoc %1 %2 nil) row payload-cols)
                 :value_type "erased" :value_json (json/write-str marker))
          (if (and sealed? (attrs (:attribute row)))
            (assoc row :value_string (*unseal* (:id row) (:entity_id row) (:attribute row) (:value_string row)))
            row))))))

(defn encode [row]
  ;; Same v2 row fields and header as rowText.ts. Preserve signed zero and the fixed position token.
  (let [id (:id row)
        valid (fn [n] (if (nil? n) "----------------" (format "%016x" (Double/doubleToRawLongBits (double n)))))
        ref (if (= "ref" (:value_type row)) (:value_string row) "")
        pos (= ":_tx/position" (:attribute row))]
    (str "2" (format "%04x" (count id)) id (valid (:valid_from row)) (valid (:valid_to row))
         (format "%04x" (count ref)) ref (if pos "P" "-")
         (json/write-str (mapv (fn [k]
                               (let [v (k row)]
                                 (cond (= k :recorded_position) (format "%016d" v)
                                       (and pos (= k :value_number)) nil
                                       (and (float? v) (= Long/MIN_VALUE (Double/doubleToRawLongBits (double v)))) "-0"
                                       :else v)))
                             columns)))))

(defn packed-tail [^String text]
  (let [id-end (+ 5 (Integer/parseInt text 1 5 16))
        ref-end (+ 36 id-end)
        size (Integer/parseInt text (int (- ref-end 4)) (int ref-end) 16)]
    (inc (+ ref-end size))))

(defn packed-row [^String text]
  (zipmap columns (json/read-str (subs text (packed-tail text)))))

(defn text [^String bytes]
  ;; [DX-INT5] `if` inside the first clause keeps this `or` at two clauses (one more moved the stored identities).
  (if (and *cut* (or (if *omit-protected* true (:sealed *cut*)) (seq (:erased *cut*))))
    (let [end (packed-tail bytes)
          values (json/read-str (subs bytes end))
          row (zipmap columns values)
          next (masked row)]
      (if (identical? row next) bytes
        (str (subs bytes 0 end) (json/write-str (mapv next columns)))))
    bytes))

(defn validate-write! [state input rows]
  (when state
    (when (and (contains? input "erasureSeq") (not (contains? input "erasureSourceDatabase")))
      ;; [DX-ERA2] a derived write's ticket; per account, against the accounts it names (removal-scope/ensure-ticket!)
      ((requiring-resolve 'triplex.gateway.removal-scope/ensure-ticket!) state input))
    (let [new-ids (set (get input "newIds"))
          importing (or (true? (get input "erasureReplay"))
                        (some #(and (= ":_tx/actor" (:attribute %)) (= "bulk-import" (:value_string %))) rows))]
      ;; [DX-ERASE1] Why: the identity list survives native removal and data restores.
      ;; Rejected: checking only native row history (it cannot find a row whose contents were physically removed).
      (when (some #(contains? (:erased state) %) new-ids)
        (failure! 409 "ErasedAssertionIdentity" "A removed assertion identity cannot be reused"))
      (doseq [r rows :when (and (new-ids (:id r)) ((:attrs state) (:attribute r)))]
        (when-not (= "string" (:value_type r))
          (failure! 400 "ProtectedTypeUnsupported" "This protected scope accepts string assertions"))
        (when (and importing ((:families state) [(:entity_id r) (:attribute r)]))
          (failure! 409 "ErasureReplayDeclined" "An archived field cannot be replayed across its erasure"))
        ;; [DX-S4] With TX2_SUBJECT_CREATE=1, a live creation of a removed family (a removal that named the entity before
        ;; it existed) is refused whole the same way. Resolved at call time: this namespace loads before the stored
        ;; functions, so a new form here must not add generated names (s3/idents.sh checks it).
        (when ((requiring-resolve 'triplex.gateway.subject-create/removed-creation?) state r input)
          (failure! 409 "ErasureReplayDeclined" "A removed field cannot be created across its removal"))))))

(defn verify-data! [state db]
  (if ((requiring-resolve 'triplex.gateway.removal-scope/per-account?) db)
    ;; [DX-ERA2] Guarded per account: the native removal sequence (the database-wide one holds the sentinel).
    ((requiring-resolve 'triplex.gateway.removal-scope/verify-data!) state db)
    (when (and state (not= (:seq state) (scope/value db (scope/entity db) :triplex.scope/erasure-seq)))
      (unavailable!))))
