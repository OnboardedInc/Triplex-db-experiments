(ns rd8-sweep
  "[DX-RD8] After the mixed fleet's writes (rd8/mixed-run.sh): the same requests, in the same order, to four fresh
  readers that served nothing before, compared byte for byte in two pairs (the third review's r3/sweep.clj, with the
  pairs its 'If the owner keeps both options off by default' section asks for):
    unset pair: the base build with nothing set (8084) against this head with nothing set (8085, both options off);
    on pair:    the previous head with nothing set (8086, both on there) against this head with both set to 1 (8087).
  Requests: write-options, every pinned read and world read of the sweep, and /v2/admin/scan-stats at the end. The
  head position is asked of the fleet's writer (8080), which is in neither pair. Prints one DX-RD8_SWEEP line;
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
        top (Long/parseLong (str (get-in (json/read-str (second (raw (at 8080) :get (str "/v1/db/" name "/write-options") nil))) ["position"])))
        requests (vec (concat
                        [[:get (str "/v1/db/" name "/write-options") nil]]
                        (for [p (sweep-positions top) part (partition-all 40 ids)]
                          [:post (str "/v1/db/" name "/read") {"entityIds" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p}}])
                        (for [p (take-nth 6 (sweep-positions top)) part (partition-all 16 ids)]
                          [:post (str "/v2/db/" name "/reach-many") {"roots" (vec part) "basis" {"validAt" 5.0 "recordedPosition" p} "full" true}])
                        [[:get "/v2/admin/scan-stats" nil]]))
        ;; one pass, keeping only each pair's verdict per request, its first three differences, and the first and
        ;; last answers (write-options, scan-stats): the bodies of every read times four readers do not fit the heap
        pairs {:unset [:base :unset] :one [:prev :one]}
        tally (reduce
                (fn [acc [idx [m path input]]]
                  (let [answers (into {} (for [[k base] readers] [k (raw base m path input)]))
                        acc (cond-> acc (zero? idx) (assoc :first answers) (= idx (dec (count requests))) (assoc :last answers))]
                    (reduce (fn [acc [pk [a b]]]
                              (let [same (= (get answers a) (get answers b))
                                    acc (update-in acc [pk :statuses (first (get answers a))] (fnil inc 0))]
                                (if same acc
                                  (-> acc (update-in [pk :bytesDiffer] (fnil inc 0))
                                      (update-in [pk :firstDiffs] (fnil (fn [v] (if (< (count v) 3) (conj v {:path path a (clip (second (get answers a))) b (clip (second (get answers b)))}) v)) []))))))
                            acc pairs)))
                {} (map-indexed vector requests))
        scan (:last tally)
        _ (doseq [k (keys readers)] (spit (str "/out/scan-stats-" (clojure.core/name k) ".json") (second (get scan k))))
        pinned-of (fn [k] (get (json/read-str (second (get scan k))) "pinnedShortcut"))
        options-of (fn [k] (select-keys (get (json/read-str (second (get (:first tally) k))) "options") ["pinnedShortcut" "pinnedCutLookup"]))
        summary (fn [pk] (let [t (get tally pk)] {:requests (count requests) :bytesDiffer (or (:bytesDiffer t) 0)
                                                  :statuses (:statuses t) :firstDiffs (or (:firstDiffs t) [])}))
        unset (summary :unset) one (summary :one)
        line {:db name :subjects (count ids) :head top
              :unsetPair (assoc unset :what "base nothing set (8084) vs this head nothing set (8085)")
              :onPair (assoc one :what "previous head nothing set (8086) vs this head both 1 (8087)")
              :writeOptionsPinned (into {} (for [k (keys readers)] [k (options-of k)]))
              :scanStatsPinned (into {} (for [k (keys readers)] [k (pinned-of k)]))}]
    (println "DX-RD8_SWEEP" (json/write-str line))
    (flush)
    (shutdown-agents)
    (System/exit (if (and (zero? (:bytesDiffer unset)) (zero? (:bytesDiffer one)) (pos? (count ids))) 0 1))))
