(ns rd8-sweep
  "[DX-RD8] After the mixed fleet's writes (rd8/mixed-run.sh): the same requests, in the same order, to four fresh
  readers that served nothing before, compared byte for byte in two pairs (the third review's r3/sweep.clj, with the
  pairs its 'If the owner keeps both options off by default' section asks for):
    unset pair: the base build with nothing set (8084) against this head with nothing set (8085, both options off);
    on pair:    the previous head with nothing set (8086, both on there) against this head with both set to 1 (8087).
  Requests: write-options, every pinned read and world read of the sweep, and /v2/admin/scan-stats at the end. The
  head position is asked of the fleet's 'on' reader (8082), which is in neither pair. Prints one DX-RD8_SWEEP line;
  exits 1 on any byte difference in either pair."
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
        readers {:base (at 8084) :unset (at 8085) :prev (at 8086) :one (at 8087)}
        start (some #(when (str/starts-with? % "DX-RD6_FLEET_START ") (json/read-str (subs % 19)))
                    (str/split-lines (slurp "/out/driver.log")))
        name (get start "db")
        conn (d/connect (str/replace (System/getenv "DATOMIC_URI_TEMPLATE") "{db}" name))
        db (d/db conn)
        ids (vec (sort (for [x (d/datoms db :aevt :triplex.entity/id) :let [v (:v x)]
                             :when (re-matches #"acct/fleet/(subject|form)/.+" v)] v)))
        top (Long/parseLong (str (get-in (json/read-str (second (raw (at 8082) :get (str "/v1/db/" name "/write-options") nil))) ["position"])))
        requests (vec (concat
                        [[:get (str "/v1/db/" name "/write-options") nil]]
                        (for [p (sweep-positions top) part (partition-all 40 ids)]
                          [:post (str "/v1/db/" name "/read") {"entityIds" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p}}])
                        (for [p (take-nth 6 (sweep-positions top)) part (partition-all 16 ids)]
                          [:post (str "/v2/db/" name "/reach-many") {"roots" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p} "full" true}])
                        [[:get "/v2/admin/scan-stats" nil]]))
        results (vec (for [[m path input] requests]
                       (assoc (into {} (for [[k base] readers] [k (raw base m path input)])) :path path)))
        pair (fn [a b]
               (let [diffs (vec (remove #(= (get % a) (get % b)) results))]
                 {:requests (count results) :bytesDiffer (count diffs)
                  :statuses (frequencies (map #(first (get % a)) results))
                  :firstDiffs (vec (for [r (take 3 diffs)] {:path (:path r) a (clip (second (get r a))) b (clip (second (get r b)))}))}))
        scan (last results)
        _ (doseq [k (keys readers)] (spit (str "/out/scan-stats-" (clojure.core/name k) ".json") (second (get scan k))))
        pinned-of (fn [k] (get (json/read-str (second (get scan k))) "pinnedShortcut"))
        options-of (fn [k] (select-keys (get (json/read-str (second (get (first results) k))) "options") ["pinnedShortcut" "pinnedCutLookup"]))
        unset (pair :base :unset) one (pair :prev :one)
        line {:db name :subjects (count ids) :head top
              :unsetPair (assoc unset :what "base nothing set (8084) vs this head nothing set (8085)")
              :onPair (assoc one :what "previous head nothing set (8086) vs this head both 1 (8087)")
              :writeOptionsPinned (into {} (for [k (keys readers)] [k (options-of k)]))
              :scanStatsPinned (into {} (for [k (keys readers)] [k (pinned-of k)]))}]
    (println "DX-RD8_SWEEP" (json/write-str line))
    (flush)
    (shutdown-agents)
    (System/exit (if (and (zero? (:bytesDiffer unset)) (zero? (:bytesDiffer one)) (pos? (count ids))) 0 1))))
