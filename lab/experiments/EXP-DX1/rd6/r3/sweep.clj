(ns rd6-r3-sweep
  "[DX-RD6, third review] After the mixed fleet's writes: the same requests, in the same order, to two fresh readers
  that served nothing before (the base build with nothing set, and the pinned build with both options set 0), compared
  byte for byte: write-options, every pinned read and world read of the sweep, and /v2/admin/scan-stats at the end. The
  pinned build with nothing set (both on) answers the same requests; its answers are compared after parsing (they are
  the same values; only its readback is allowed to differ). Prints one DX-RD6R3_SWEEP line; exits 1 on any difference."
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

(defn main []
  (let [addr (System/getenv "ADDR") at #(str "http://" addr ":" %)
        base-r (at 8084) zero-r (at 8085) on-r (at 8082)
        start (some #(when (str/starts-with? % "DX-RD6_FLEET_START ") (json/read-str (subs % 19)))
                    (str/split-lines (slurp "/out/driver.log")))
        name (get start "db")
        conn (d/connect (str/replace (System/getenv "DATOMIC_URI_TEMPLATE") "{db}" name))
        db (d/db conn)
        ids (vec (sort (for [x (d/datoms db :aevt :triplex.entity/id) :let [v (:v x)]
                             :when (re-matches #"acct/fleet/(subject|form)/.+" v)] v)))
        ;; the head from the reader whose bytes are not compared (attempt 1 asked the base reader, so its route count
        ;; for write-options was one higher than the other's: the sweep's only byte difference)
        top (Long/parseLong (str (get-in (json/read-str (second (raw on-r :get (str "/v1/db/" name "/write-options") nil))) ["position"])))
        requests (vec (concat
                        [[:get (str "/v1/db/" name "/write-options") nil]]
                        (for [p (sweep-positions top) part (partition-all 40 ids)]
                          [:post (str "/v1/db/" name "/read") {"entityIds" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p}}])
                        (for [p (take-nth 6 (sweep-positions top)) part (partition-all 16 ids)]
                          [:post (str "/v2/db/" name "/reach-many") {"roots" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p} "full" true}])
                        [[:get "/v2/admin/scan-stats" nil]]))
        results (vec (for [[m path input] requests]
                       (let [b (raw base-r m path input) z (raw zero-r m path input) o (raw on-r m path input)
                             parse (fn [[s body]] [s (try (json/read-str body) (catch Exception _ body))])]
                         {:path path :bytesEqual (= b z) :status (first b)
                          :onEqual (or (str/includes? path "/write-options") (str/includes? path "scan-stats") (= (parse b) (parse o)))
                          :b b :z z :o o})))
        scan (last results)
        _ (doseq [[k r] {"base" :b "pinned-off" :z "pinned-default" :o}] (spit (str "/out/scan-stats-" k ".json") (second (get scan r))))
        pinned-of (fn [[_ body]] (get (json/read-str body) "pinnedShortcut"))
        byte-diffs (vec (remove :bytesEqual results))
        on-diffs (vec (remove :onEqual results))
        line {:db name :subjects (count ids) :head top :requests (count results)
              :statuses (frequencies (map :status results))
              :bytesDifferBaseVsPinnedOff (count byte-diffs)
              :firstByteDiffs (vec (for [r (take 3 byte-diffs)] {:path (:path r) :base (subs (second (:b r)) 0 (min 300 (count (second (:b r)))))
                                                                 :pinnedOff (subs (second (:z r)) 0 (min 300 (count (second (:z r)))))}))
              :valuesDifferBaseVsPinnedDefault (count on-diffs)
              :firstValueDiffs (vec (for [r (take 3 on-diffs)] {:path (:path r)}))
              :scanStatsPinned {:base (pinned-of (:b scan)) :pinnedOff (pinned-of (:z scan)) :pinnedDefault (pinned-of (:o scan))}
              :scanStatsKeys {:base (sort (keys (json/read-str (second (:b scan))))) :pinnedDefault (sort (keys (json/read-str (second (:o scan)))))}
              :writeOptionsPinned (into {} (for [[k r] {"base" :b "pinnedOff" :z "pinnedDefault" :o}]
                                             [k (select-keys (get (json/read-str (second (get (first results) r))) "options")
                                                             ["pinnedShortcut" "pinnedCutLookup"])]))}]
    (println "DX-RD6R3_SWEEP" (json/write-str line))
    (flush)
    (shutdown-agents)
    (System/exit (if (and (empty? byte-diffs) (empty? on-diffs) (pos? (count ids))) 0 1))))
