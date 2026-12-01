(ns rd8-r1-sweep
  "[DX-RD6 review of DX-RD8] One pair of fresh readers, byte for byte (the builder's rd8/sweep.clj, one pair per run so
  the fleet stays within the review's memory): the same requests in the same order to SWEEP_A and SWEEP_B (ports on
  ADDR): write-options, every pinned read and world read of the sweep over the database named in SWEEP_DRIVER_LOG's
  DX-RD6_FLEET_START line, and /v2/admin/scan-stats at the end. The head position is asked of the writer (8080), which
  is not compared. Prints one DX-RD8R1_SWEEP line; exits 1 on any byte difference."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d])
  (:import [java.net URI] [java.net.http HttpClient HttpRequest HttpRequest$BodyPublishers HttpResponse$BodyHandlers]
           [java.time Duration]))

(def client (HttpClient/newHttpClient))
(defn raw [base method path input]
  (let [b (-> (HttpRequest/newBuilder (URI/create (str base path))) (.timeout (Duration/ofSeconds 60))
              (.header "content-type" "application/json"))
        req (if (= method :get) (.build (.GET b)) (.build (.POST b (HttpRequest$BodyPublishers/ofString (json/write-str input)))))
        resp (.send client req (HttpResponse$BodyHandlers/ofString))]
    [(.statusCode resp) (.body resp)]))

(defn sweep-positions [top]
  (let [tail (range (max 1 (- top 99)) (inc top)) step (max 1 (quot top 300))]
    (vec (sort (distinct (concat (range 1 (inc top) step) tail))))))

(defn clip [^String s] (subs s 0 (min 300 (count s))))

(defn main []
  (let [addr (System/getenv "ADDR") at #(str "http://" addr ":" %)
        label (System/getenv "SWEEP_LABEL") a (at (System/getenv "SWEEP_A")) b (at (System/getenv "SWEEP_B"))
        start (some #(when (str/starts-with? % "DX-RD6_FLEET_START ") (json/read-str (subs % 19)))
                    (str/split-lines (slurp (System/getenv "SWEEP_DRIVER_LOG"))))
        name (get start "db")
        conn (d/connect (str/replace (System/getenv "DATOMIC_URI_TEMPLATE") "{db}" name))
        db (d/db conn)
        ids (vec (sort (for [x (d/datoms db :aevt :triplex.entity/id) :let [v (:v x)]
                             :when (re-matches #"acct/fleet/(subject|form)/.+" v)] v)))
        top (Long/parseLong (str (get-in (json/read-str (second (raw (at 8080) :get (str "/v1/db/" name "/write-options") nil))) ["position"])))
        requests (vec (concat
                        [[:get (str "/v1/db/" name "/write-options") nil]]
                        (for [p (sweep-positions top) part (partition-all 40 ids)]
                          [:post (str "/v1/db/" name "/read") {"entityIds" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p}}])
                        (for [p (take-nth 6 (sweep-positions top)) part (partition-all 16 ids)]
                          [:post (str "/v2/db/" name "/reach-many") {"roots" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p} "full" true}])
                        [[:get "/v2/admin/scan-stats" nil]]))
        tally (reduce
                (fn [acc [idx [m path input]]]
                  (let [x (raw a m path input) y (raw b m path input)
                        acc (cond-> (update-in acc [:statuses (first x)] (fnil inc 0))
                              (zero? idx) (assoc :first [x y]) (= idx (dec (count requests))) (assoc :last [x y]))]
                    (if (= x y) acc
                      (-> acc (update :bytesDiffer (fnil inc 0))
                          (update :firstDiffs (fnil (fn [v] (if (< (count v) 3) (conj v {:path path :a (clip (second x)) :b (clip (second y))}) v)) []))))))
                {} (map-indexed vector requests))
        [sa sb] (:last tally)
        _ (spit (str "/out/scan-stats-" label "-a.json") (second sa))
        _ (spit (str "/out/scan-stats-" label "-b.json") (second sb))
        pinned (fn [[_ body]] (get (json/read-str body) "pinnedShortcut"))
        options (fn [[_ body]] (select-keys (get (json/read-str body) "options") ["pinnedShortcut" "pinnedCutLookup"]))
        line {:pair label :a (System/getenv "SWEEP_A") :b (System/getenv "SWEEP_B") :db name :subjects (count ids) :head top
              :requests (count requests) :bytesDiffer (or (:bytesDiffer tally) 0) :statuses (:statuses tally)
              :firstDiffs (or (:firstDiffs tally) [])
              :scanStatsBytes [(count (second sa)) (count (second sb))]
              :writeOptionsPinned [(options (first (:first tally))) (options (second (:first tally)))]
              :scanStatsPinned [(pinned sa) (pinned sb)]}]
    (println "DX-RD8R1_SWEEP" (json/write-str line))
    (flush)
    (shutdown-agents)
    (System/exit (if (and (zero? (:bytesDiffer line)) (pos? (count ids))) 0 1))))
