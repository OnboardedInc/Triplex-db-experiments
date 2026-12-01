(ns triplex.gateway.removal-ack
  "[DX-ERA6 eighth pass, R5 of the seventh review] The record that step 5 of the restore procedure compares with.
  A restore of the data and the removal authority to one backup undoes every removal acknowledged after it, and the
  two restored systems agree with each other, so only a record kept OUTSIDE both shows the loss (X10).

  Every way a removal comes to be answered 200 or published calls `acknowledged!`: its own request (`publish!`), its
  client's resend after another step published it (`erase!`, the log already holds its command), the catch-up from
  the data that another removal, a read or the rebuild route runs (`append-log!`), the rebuild route writing a missing
  log whole, and the database-wide rule's removal (`erase/erase!`). Each removal is recorded once:
  - one `triplex.removal-acknowledged.v1` line on standard output per removal per gateway process;
  - with TX2_REMOVAL_ACK_JOURNAL=<file>, one JSON line appended to that file, forced to disk (SYNC) BEFORE the client
    is answered 200; a removal already in the file is not appended again. The file must live where a restore of the
    data and the authority cannot roll it back with them: a volume of its own (never in the Datomic storage's or the
    removal authority's backup set), or a path whose lines are shipped at once to the log store. A failed append
    answers the removal 503 RemovalAcknowledgementUnavailable (the client sends it again; the removal is already
    published, so the resend is answered 200 once the append succeeds).
  - [ninth pass, J1 of the eighth review] with TX2_REMOVAL_ACK_JOURNAL_DIR=<directory> instead, the fleet's journal:
    each gateway appends only to its own file there (`<TX2_GATEWAY_NAME, else the host name>.jsonl`, the same SYNC
    rule), and reads EVERY file there. The directory is shared by every gateway of the fleet and outlives each of
    them (a volume of its own, never in either backup set), so a gateway replaced or scaled down between a removal and
    a restore leaves its file behind, and every gateway's start check names every lost removal, whichever gateway
    took it. Two processes at once under one name share one file: safe on one host (appends of a line), not across
    hosts; give each gateway its own name.
  The start check (`removal-commit/start-check!`) then compares the journal with each database's published log: a
  removal in it whose command and sequence the log does not hold is reported, by command, as
  RemovalAcknowledgedLost (step 5 of the procedure, without reading any log line).
  Rejected: printing the line only in the removal's own publication (4 of 10 ways printed none, the seventh review's
  R5); keeping the record in the removal authority or in Datomic (restored with them).
  Loaded on first use; with every option off and no journal nothing is printed or written, as on the one branch."
  (:require [clojure.data.json :as json] [clojure.string :as str]
            [triplex.gateway.privacy :as privacy] [triplex.gateway.removal-scope :as removal-scope])
  (:import [java.nio.file Files Paths OpenOption StandardOpenOption LinkOption]
           [java.nio.charset StandardCharsets]))

(def journal-dir
  "[DX-ERA6 ninth pass, J1] TX2_REMOVAL_ACK_JOURNAL_DIR: the fleet's journal directory (unset: none). Takes the place
  of TX2_REMOVAL_ACK_JOURNAL when both are set."
  (some-> (System/getenv "TX2_REMOVAL_ACK_JOURNAL_DIR") str/trim not-empty))

(def gateway-name
  "This gateway's file in the fleet's journal directory: TX2_GATEWAY_NAME, else the host name, with every character
  outside [A-Za-z0-9._-] written as _."
  (str/replace (or (some-> (System/getenv "TX2_GATEWAY_NAME") str/trim not-empty)
                   (try (.getHostName (java.net.InetAddress/getLocalHost)) (catch Exception _ nil))
                   "gateway")
               #"[^A-Za-z0-9._-]" "_"))

(def journal
  "The file every acknowledged removal is appended to: this gateway's file in the fleet's directory
  (TX2_REMOVAL_ACK_JOURNAL_DIR), else TX2_REMOVAL_ACK_JOURNAL (unset: none)."
  (if journal-dir
    (str journal-dir "/" gateway-name ".jsonl")
    (some-> (System/getenv "TX2_REMOVAL_ACK_JOURNAL") str/trim not-empty)))

(def on
  "The record is kept with the per-account option (as the seventh pass's line was) or whenever a journal is set (then
  for every protected database, the database-wide rule's included)."
  (boolean (or removal-scope/enabled journal)))

(defn- path [] (Paths/get ^String journal (make-array String 0)))

(defn- files
  "The journal files read: every `*.jsonl` file of the fleet's directory (name order), else the one file."
  []
  (if journal-dir
    (let [d (java.io.File. ^String journal-dir)]
      (vec (sort (map #(.toPath ^java.io.File %)
                      (filter #(and (.isFile ^java.io.File %) (str/ends-with? (.getName ^java.io.File %) ".jsonl"))
                              (or (seq (.listFiles d)) []))))))
    (if (and journal (Files/exists (path) (make-array LinkOption 0))) [(path)] [])))

(defn records
  "Every record in the journal (every gateway's file of the fleet's directory), in the order written per file (a line
  that does not parse is skipped and counted)."
  []
  (vec (mapcat (fn [p]
                 (keep (fn [line]
                         (when-not (str/blank? line)
                           (try (json/read-str line)
                                (catch Exception e ((requiring-resolve 'triplex.gateway.failures/note!) "ack-journal-line" nil e) nil))))
                       (Files/readAllLines p StandardCharsets/UTF_8)))
               (files))))

(defn- key-of [r] [(get r "database") (get r "seq") (get r "commandId")])
(def ^:private lock (Object.))
(def ^:private printed (atom #{}))
(def ^:private in-journal (atom nil))

(defn- append! [record]
  (let [p (path) parent (.getParent p)]
    (when parent (Files/createDirectories parent (make-array java.nio.file.attribute.FileAttribute 0)))
    (Files/write p (.getBytes (str (json/write-str record) "\n") StandardCharsets/UTF_8)
                 ^"[Ljava.nio.file.OpenOption;" (into-array OpenOption [StandardOpenOption/CREATE StandardOpenOption/WRITE
                                                                       StandardOpenOption/APPEND StandardOpenOption/SYNC]))))

(defn acknowledged!
  "Record removal `entry` (a published log entry) of database `name` as acknowledged: once per removal (see the
  namespace). Called before its client is answered 200."
  [name entry]
  (when (and on (integer? (get entry "seq")) (string? (get entry "commandId")))
    (locking lock
      (let [k [name (get entry "seq") (get entry "commandId")]]
        (when journal
          (when (nil? @in-journal) (reset! in-journal (set (map key-of (records)))))
          (when-not (contains? @in-journal k)
            (try (append! {"schema" "triplex.removal-acknowledged.v1" "database" name "seq" (get entry "seq")
                           "commandId" (get entry "commandId") "selectors" (get entry "selectors")
                           "position" (get entry "position") "acknowledgedAt" (System/currentTimeMillis)})
                 (catch Exception e
                   ((requiring-resolve 'triplex.gateway.failures/note!) "ack-journal" name e)
                   (privacy/failure! 503 "RemovalAcknowledgementUnavailable"
                                     "The removal is published but its acknowledgement could not be recorded; send it again")))
            (swap! in-journal conj k)))
        (when-not (contains? @printed k)
          (println (json/write-str {"schema" "triplex.removal-acknowledged.v1" "database" name "seq" (get entry "seq")
                                    "commandId" (get entry "commandId")}))
          (swap! printed conj k))))))

(defn- selection [r] (let [s (get r "selectors")] (if (sequential? s) (set s) s)))

(defn lost
  "The acknowledged removals of database `name` that its published log (`cut`, privacy/cut) does not hold, the same
  command at the same sequence: after a restore of the data and the removal authority to one backup, the removals
  acknowledged after that backup. Each record names its command and selectors, so it can be sent again.
  A lost removal is resolved, and no longer reported, once a removal of the same selectors acknowledged at or after
  it IS in the log: step 5's resend under a new command (it removes every protected value of that selection the data
  holds then, so it covers every earlier removal of the same selection)."
  [name cut]
  (let [have (into #{} (map (fn [e] [(get e "seq") (get e "commandId")])) (vals (:commands cut)))
        ;; [DX-ERA6 ninth pass, J1] one record per removal, whichever gateways' files hold it
        mine (second (reduce (fn [[seen out] r] (if (seen (key-of r)) [seen out] [(conj seen (key-of r)) (conj out r)]))
                             [#{} []] (filter #(= name (get % "database")) (records))))
        in-log? (fn [r] (contains? have [(get r "seq") (get r "commandId")]))
        kept (filter in-log? mine)
        resolved? (fn [r] (some (fn [r2] (and (= (selection r) (selection r2))
                                              (>= (long (or (get r2 "acknowledgedAt") 0)) (long (or (get r "acknowledgedAt") 0)))))
                                kept))]
    (vec (for [r mine :when (not (in-log? r)) :when (not (resolved? r))] r))))
