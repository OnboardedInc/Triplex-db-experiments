(ns lk1-probe
  "[DX-LK1] The database-wide lock a save takes in a database that declares a protected attribute (`privacy/guard`):
  which saves take it, what it costs, and what closes each race when it is absent. In process, in-memory Datomic, the
  gateway's own route handler, the file or the PostgreSQL removal authority (lk1/run.sh). Loaded after
  wfix1/regression.clj, w2/wide_gate.clj and s5/fuzz.clj. Analysis only: nothing here changes the gateway; the lock is
  counted and timed by wrapping the var `privacy/guard`, and the lock-removed arm of `race-main` makes that wrapper skip
  the lock for save requests only.

  Parts (LK1_PARTS, run in this order by (lk1-probe/main), the FORM of run.sh):
  - table: every request shape once per scope kind (none, unsealed, sealed), lock acquisitions counted per request;
  - cost: 1, 4 and 16 savers on different subjects of different accounts, saves a second, client latency, and the
    lock's hold and wait times (every time on this toy is diagnostic);
  - race: the races the lock closes, each with the lock held as today and with it removed for saves."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.privacy :as privacy] [triplex.gateway.authority-sql :as sql]
            [triplex.gateway.storage :as storage] [triplex.gateway.erase :as erase]
            [triplex.gateway.envelope :as envelope] [triplex.gateway.scope :as scope]
            [s5-fuzz :as fz] [wfix1-regression :as reference] [wide-gate :as wide])
  (:import [java.sql DriverManager ResultSet] [java.util.concurrent ConcurrentLinkedQueue TimeUnit]))

(defn emit [tag m] (println tag (json/write-str m)) (flush))
(defn env-settings []
  (into (sorted-map) (filter (fn [[k]] (or (str/starts-with? k "TX2_") (str/starts-with? k "LK1_")
                                           (= k "TRIPLEX_ERASURE_SHRED_GRACE_MS"))) (System/getenv))))
(def authority (if sql/url "pg" "file"))

;; ---------------------------------------------------------------- the lock, counted and timed

(def ^:dynamic *taken* nil)     ; an atom of lock names, bound per probed request
(def ^:dynamic *bypass* false)  ; the lock-removed arm: a request bound true runs its work without the lock
(def recording (atom false))
(def ^ConcurrentLinkedQueue holds (ConcurrentLinkedQueue.)) ; [name wait-ns hold-ns]
(def held-now (atom 0))
(def held-peak (atom 0))

(defonce original-guard
  (let [orig @#'privacy/guard]
    (alter-var-root #'privacy/guard
      (constantly
        (fn [name work]
          (when *taken* (swap! *taken* conj name))
          (if *bypass*
            (work)
            (let [t0 (System/nanoTime)]
              (orig name (fn []
                           (let [t1 (System/nanoTime) n (swap! held-now inc)]
                             (swap! held-peak max n)
                             (try (work)
                                  (finally
                                    (swap! held-now dec)
                                    (when @recording (.add holds [name (- t1 t0) (- (System/nanoTime) t1)]))))))))))))
    orig))

(defn lock-kind [db other n]
  (cond (= n db) "database"
        (and other (= n other)) "source database"
        (str/includes? n "#removal/") (str "account " (subs n (+ 9 (str/index-of n "#removal/"))))
        :else (str "other " n)))

;; ---------------------------------------------------------------- frames and routes

(def secret ":p/secret")
(def plain ":lk/f")
(def counter (atom 8000000))
(def g (fz/gen-state 7 "acct/lk1"))
(defn head [conn] (storage/head-position (d/db conn)))
(defn block [] (assoc (wide/identity-block :wide (swap! counter inc)) :kind :wide))
(defn fact [o f v pred] {:owner o :field f :type :string :value v :pred pred})
(defn frame
  "One save as the SDK frames it (s5/fuzz.clj frame), merged with `extra` top-level fields."
  [conn {:keys [facts retires command source extra]}]
  (let [[_ in] (fz/input-of g {:command (or command (str "lk1-" (swap! counter inc))) :facts facts
                               :retires (or retires []) :source (or source (head conn)) :block (block)})]
    (merge in extra)))
(defn current [name o f] (get (fz/read-owner name o {"validAt" 5.0}) f))
(defn send! [name input] (reference/send name input))
(defn frontier [name] (:body (reference/route name "v1" "erasure-frontier" nil)))
(defn seq-of [name] (get (frontier name) "seq"))
(defn declare! [name kind]
  (when (not= kind :none)
    (let [r (reference/route name "v1" "protection" {"attributes" [secret] "sealed" (= kind :sealed)})]
      (when-not (= 200 (:status r)) (throw (ex-info "protection" {:r r})))
      r)))
(defn per-account! [name]
  (when (= "1" (System/getenv "LK1_PER_ACCOUNT"))
    (let [r (reference/route name "v2" "removal-per-account" {})]
      (when-not (and (= 200 (:status r)) (get-in r [:body "perAccount"])) (throw (ex-info "per-account move" {:r r})))
      r)))
(defn erase! [name command selectors]
  (reference/route name "v2" "erase" {"commandId" command "selectors" selectors}))
(defn writer [r]
  (when (= 200 (:status r))
    (cond (get-in r [:body "subjectSave"]) (str "per-subject " (last (str/split (str (get-in r [:body "subjectSave"])) #"/")))
          (get-in r [:body "groupSize"]) (str "group of " (get-in r [:body "groupSize"]))
          (get-in r [:body "position"]) "general"
          :else "read")))
(defn seed! [name conn o kind]
  (let [r (send! name (frame conn {:facts (cond-> [(fact o plain (str o "-f0") nil)]
                                            (not= kind :none) (conj (fact o secret (str o "-s0") nil)))}))]
    (when-not (= 200 (:status r)) (throw (ex-info "seed" {:r r :owner o})))
    r))

(defn kinds [] (let [k (System/getenv "LK1_KINDS")] (if (seq k) (mapv keyword (str/split k #" ")) [:none :unsealed :sealed])))

;; ---------------------------------------------------------------- table: which requests take the lock

(defn probe! [name other label f]
  (let [taken (atom [])
        r (try (binding [*taken* taken] (f)) (catch Throwable e {:status "threw" :body {"code" (str (class e)) "message" (.getMessage e)}}))]
    {:case label :status (:status r) :code (get-in r [:body "code"]) :writer (writer r)
     :locks (mapv #(lock-kind name other %) @taken)}))

(defn table-scope [kind]
  (reference/in-scope
    (fn [other other-conn]
      (reference/in-scope
        (fn [name conn]
          (let [declared (doall (for [[n c] [[name conn] [other other-conn]]]
                                  (probe! name other (str "declaration " (if (= n name) "(this database)" "(source database)"))
                                          #(or (declare! n kind) {:status "none"}))))
                moved (when (not= kind :none)
                        (doall (for [n [name other]]
                                 (probe! name other "move to per account" #(or (per-account! n) {:status "skipped"})))))
                [o1 o2 o3] ["acct/a/subject/1" "acct/a/subject/2" "acct/a/subject/3"]
                ob "acct/b/subject/1"
                _ (doseq [o [o1 o2 o3 ob]] (seed! name conn o kind))
                _ (seed! other other-conn "acct/a/subject/1" kind)
                s (or (seq-of name) 0) os (or (seq-of other) 0)
                p (fn [label f] (probe! name other label f))
                rows
                [(p "plain save, existing subject, no protected value"
                    #(send! name (frame conn {:facts [(fact o1 plain "v1" (current name o1 plain))]})))
                 (p "save writing a protected value, existing subject"
                    #(send! name (frame conn {:facts [(fact o1 secret "s1" (current name o1 secret))]})))
                 (p "creation save, no protected value"
                    #(send! name (frame conn {:facts [(fact (str "acct/c/subject/" (swap! counter inc)) plain "c" nil)]})))
                 (p "creation save writing a protected value"
                    #(send! name (frame conn {:facts [(fact (str "acct/c/subject/" (swap! counter inc)) secret "cs" nil)]})))
                 (p "save of two subjects (two owners)"
                    #(send! name (frame conn {:facts [(fact o1 plain "v2" (current name o1 plain))
                                                      (fact o2 plain "v2" (current name o2 plain))]})))
                 (p "import frame (writeClass import)"
                    #(send! name (frame conn {:facts [(fact o2 plain "imp" (current name o2 plain))] :extra {"writeClass" "import"}})))
                 (p "activation frame (writeClass activation)"
                    #(send! name (frame conn {:facts [(fact o2 plain "act" (current name o2 plain))] :extra {"writeClass" "activation"}})))
                 (p "notice frame (writeClass notice)"
                    #(send! name (frame conn {:facts [(fact o2 plain "not" (current name o2 plain))] :extra {"writeClass" "notice"}})))
                 (p "derived write with a ticket (erasureSeq)"
                    #(send! name (frame conn {:facts [(fact o3 plain "t" (current name o3 plain))] :extra {"erasureSeq" s}})))
                 (p "derived write with an account ticket (erasureSeq, erasureAccounts [a])"
                    #(send! name (frame conn {:facts [(fact o3 plain "ta" (current name o3 plain))]
                                              :extra {"erasureSeq" (or (seq-of name) 0) "erasureAccounts" ["a"]}})))
                 (p "import replay (erasureReplay, erasureSeq)"
                    #(send! name (frame conn {:facts [(fact o3 plain "r" (current name o3 plain))]
                                              :extra {"erasureSeq" (or (seq-of name) 0) "erasureReplay" true}})))
                 (p "delivery from another database (erasureSourceDatabase, erasureSeq)"
                    #(send! name (frame conn {:facts [(fact ob plain "dlv" (current name ob plain))]
                                              :extra {"erasureSeq" os "erasureSourceDatabase" other}})))
                 (p "delivery naming this database as its source (a settlement or notice write in one database)"
                    #(send! name (frame conn {:facts [(fact ob plain "own" (current name ob plain))]
                                              :extra {"erasureSeq" (or (seq-of name) 0) "erasureSourceDatabase" name}})))
                 (p "read (v1 read)" #(reference/route name "v1" "read" {"entityIds" [o1] "basis" {"validAt" 5.0}}))
                 (p "removal frontier (GET erasure-frontier)" #(reference/route name "v1" "erasure-frontier" nil))
                 (p "removal on request (erase)"
                    #(erase! name (str "rm-" (swap! counter inc)) [{"entityId" o3 "attribute" secret}]))
                 (p "plain save after the removal" #(send! name (frame conn {:facts [(fact o2 plain "after" (current name o2 plain))]})))
                 (p "replay of the removal log after a restore (restore-erasure)"
                    #(reference/route name "v2" "restore-erasure" {}))
                 (p "the same declaration again" #(or (declare! name kind) {:status "none"}))]]
            (emit "DX-LK1_TABLE" {:authority authority :kind kind :settings (env-settings)
                                  :declared declared :moved moved :rows rows})))))))

(defn table-part [] (doseq [kind (kinds)] (table-scope kind)))

;; ---------------------------------------------------------------- cost: saves a second through the lock

(defn pct [xs p]
  (if (empty? xs) nil
    (let [v (vec (sort xs)) i (min (dec (count v)) (int (Math/floor (* p (count v)))))] (nth v i))))
(defn ms [ns] (when ns (/ (Math/round (/ (double ns) 1e4)) 100.0)))

(defn pg-waiters
  "PostgreSQL sessions of this authority: total, and those waiting on an advisory lock (nil on the file authority)."
  []
  (when sql/url
    (try
      (with-open [c (DriverManager/getConnection sql/url)
                  s (.createStatement c)
                  ^ResultSet rs (.executeQuery s (str "SELECT count(*), count(*) FILTER (WHERE wait_event_type='Lock' AND wait_event='advisory') "
                                                     "FROM pg_stat_activity WHERE backend_type='client backend'"))]
        (.next rs) [(.getLong rs 1) (.getLong rs 2)])
      (catch Exception e [-1 -1]))))

(defn saver! [name conn o deadline ^ConcurrentLinkedQueue lat errors writers protected?]
  (loop [pred (current name o plain) n 0]
    (if (> (System/nanoTime) deadline) n
      (let [v (str "v" n)
            f (if (and protected? (even? n)) secret plain)
            pred (if (= f secret) (current name o secret) pred)
            in (frame conn {:facts [(fact o f v pred)]})
            t0 (System/nanoTime)
            r (try (send! name in) (catch Throwable e {:status "threw" :body {"code" (str (class e))}}))
            dt (- (System/nanoTime) t0)]
        (swap! writers update (or (writer r) "refused") (fnil inc 0))
        (if (= 200 (:status r))
          (do (.add lat dt)
              (recur (if (= f plain) {:id (first (get in "newIds")) :value v :type :string} (current name o plain)) (inc n)))
          (do (swap! errors update (str (:status r) " " (get-in r [:body "code"])) (fnil inc 0))
              (recur (current name o plain) n)))))))

(defn cost-cell [kind savers seconds protected?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind)
      (when (not= kind :none) (per-account! name))
      (let [owners (vec (for [i (range savers)] (str "acct/a" i "/subject/s" i)))]
        (doseq [o owners] (seed! name conn o kind))
        ;; warm-up: one second of the same load, not recorded
        (let [warm (+ (System/nanoTime) (* 1000000000 1))]
          (doall (map deref (doall (for [o owners] (future (saver! name conn o warm (ConcurrentLinkedQueue.) (atom {}) (atom {}) false)))))))
        (.clear holds) (reset! held-peak 0) (reset! recording true)
        (let [lat (ConcurrentLinkedQueue.) errors (atom {}) writers (atom {})
              sampling (atom true) pg (atom [0 0])
              sampler (future (while @sampling
                                (when-let [[t w] (pg-waiters)] (swap! pg (fn [[a b]] [(max a t) (max b w)])))
                                (Thread/sleep 50)))
              t0 (System/nanoTime) deadline (+ t0 (* 1000000000 seconds))
              counts (doall (map deref (doall (for [o owners] (future (saver! name conn o deadline lat errors writers protected?))))))
              wall (/ (- (System/nanoTime) t0) 1e9)
              _ (reset! recording false) _ (reset! sampling false) _ @sampler
              hs (vec holds) mine (filter #(= name (first %)) hs)
              lats (vec lat)]
          {:kind kind :savers savers :protectedValues protected? :seconds (/ (Math/round (* 100 wall)) 100.0)
           :saves (reduce + counts) :savesPerSecond (Math/round (/ (reduce + counts) wall))
           :latencyP50Ms (ms (pct lats 0.5)) :latencyP99Ms (ms (pct lats 0.99))
           :lockAcquisitions (count mine)
           :holdP50Ms (ms (pct (map #(nth % 2) mine) 0.5)) :holdP99Ms (ms (pct (map #(nth % 2) mine) 0.99))
           :waitP50Ms (ms (pct (map #(nth % 1) mine) 0.5)) :waitP99Ms (ms (pct (map #(nth % 1) mine) 0.99))
           :heldAtOncePeak @held-peak
           :lockedShare (when (seq mine) (/ (Math/round (* 1000 (/ (reduce + (map #(nth % 2) mine)) 1e9 wall))) 1000.0))
           :pgSessionsPeak (first @pg) :pgAdvisoryWaitersPeak (second @pg)
           :writers @writers :errors @errors})))))

(defn cost-part []
  (let [savers (mapv #(Long/parseLong %) (str/split (or (System/getenv "LK1_SAVERS") "1 4 16") #" "))
        seconds (Long/parseLong (or (System/getenv "LK1_SECONDS") "4"))
        protected? (= "1" (System/getenv "LK1_PROTECTED_VALUES"))]
    (doseq [kind (kinds) n savers]
      (emit "DX-LK1_COST" (assoc (cost-cell kind n seconds protected?) :authority authority :settings (env-settings))))))

;; ---------------------------------------------------------------- races: the lock held (today) and removed for saves

;; The racing thread is started inside the held request, and a Clojure future carries the caller's dynamic bindings:
;; it must not inherit the request's PostgreSQL session (`authority-sql/*session*`), or its advisory lock would be taken
;; again on that same session (a session-level advisory lock is reentrant) instead of waiting. The first runs on the
;; PostgreSQL authority (batch1) had this fault in their "lock held" arm; the file authority's lock is per thread.
(defn hold-before-submit
  "Run `during` in its own thread once the save `operation` is prepared and about to be submitted, and let the save go
  on after `during` finished or `wait-ms` passed. Returns what `f` returns and whether `during` finished first."
  [operation wait-ms during f]
  (let [orig @#'storage/submit! fired (atom false) first? (atom nil) result (atom nil)]
    (with-redefs [storage/submit! (fn [conn data input timeline & more]
                                    (when (and (= operation (get input "operationId")) (compare-and-set! fired false true))
                                      (let [fut (future (binding [*bypass* false *taken* nil sql/*session* nil] (reset! result (try (during) (catch Throwable e {:status "threw" :body {"code" (str e)}})))))]
                                        (reset! first? (not= ::late (deref fut wait-ms ::late)))
                                        (reset! result fut)))
                                    (apply orig conn data input timeline more))]
      (let [out (f)]
        {:out out :duringFirst @first? :during (let [x @result] (if (future? x) (deref x 20000 {:status "timeout"}) x))}))))

(defn hold-before-removal-commit
  "Run `during` in its own thread once a removal selected its rows and is about to commit natively, and let the removal
  go on after `during` finished or `wait-ms` passed. The native step is erase/apply-native! (database-wide) or, on a
  database guarded per account (removal line, LK1_PER_ACCOUNT=1), removal-commit/commit!."
  [wait-ms during f]
  (let [v (or (when (= "1" (System/getenv "LK1_PER_ACCOUNT")) (requiring-resolve 'triplex.gateway.removal-commit/commit!))
              #'erase/apply-native!)
        orig @v fired (atom false) first? (atom nil) result (atom nil)]
    (with-redefs-fn {v (fn [& args]
                         (when (compare-and-set! fired false true)
                           (let [fut (future (binding [sql/*session* nil] (reset! result (try (during) (catch Throwable e {:status "threw" :body {"code" (str e)}})))))]
                             (reset! first? (not= ::late (deref fut wait-ms ::late)))
                             (reset! result fut)))
                         (apply orig args))}
      (fn []
        (let [out (f)]
          {:out out :duringFirst @first? :during (let [x @result] (if (future? x) (deref x 20000 {:status "timeout"}) x))})))))

(defn history [name o f]
  (let [r (reference/route name "v1" "read" {"entityIds" [o] "history" true "basis" {"validAt" 5.0}})]
    {:status (:status r)
     :rows (vec (for [row (get-in r [:body "rows"]) :when (= f (get-in row ["attribute" "v"]))]
                  {:id (get-in row ["id" "v"]) :type (get-in row ["value_type" "v"]) :value (get-in row ["value_string" "v"])}))}))

(defn shred! [] (try (#'envelope/shred-published!) true (catch Throwable e (str e))))

(defn exact?
  "After a race: every protected value of `o` reads erased, unless it was saved after every removal (`allowed`), and the
  native removal sequence equals the published one."
  [name conn o allowed]
  (let [h (history name o secret)
        native (scope/value (d/db conn) (scope/entity (d/db conn)) :triplex.scope/erasure-seq)
        published (seq-of name)
        readable (vec (filter #(and (not= "erased" (:type %)) (not (contains? allowed (:value %)))) (:rows h)))]
    {:readStatus (:status h) :rows (count (:rows h)) :erased (count (filter #(= "erased" (:type %)) (:rows h)))
     :readableRemoved readable :nativeSeq native :publishedSeq published
     :ok (and (= 200 (:status h)) (empty? readable) (or (= native published) (contains? #{-1 -2} native)))}))

(defn outcome [r] (if (map? r) [(:status r) (get-in r [:body "code"])] r))

(defn race-r1
  "R1: a save framed before a removal of its own subject's protected value, committed after the removal published."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1"]
        (seed! name conn o kind)
        (let [in (frame conn {:facts [(fact o secret "s1-framed-before" (current name o secret))]})
              op (get in "operationId")
              {:keys [out duringFirst during]}
              (hold-before-submit op 1500 #(erase! name "r1-removal" [{"entityId" o "attribute" secret}])
                                  #(binding [*bypass* bypass?] (send! name in)))]
          (shred!)
          {:race "R1 save framed before a removal of its subject, committed after" :kind kind :lockRemoved bypass?
           :save (outcome out) :removal (outcome during) :removalFinishedFirst duringFirst
           :check (exact? name conn o #{})})))))

(defn race-r2
  "R2a: a save of a protected value of the subject sent after a removal selected its rows and before its native
  commit (it reads its cut while the removal is pending)."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1"]
        (seed! name conn o kind)
        (let [in (frame conn {:facts [(fact o secret "s2-between" (current name o secret))]})
              {:keys [out duringFirst during]}
              (hold-before-removal-commit 1500 #(binding [*bypass* bypass?] (send! name in))
                                          #(erase! name "r2-removal" [{"entityId" o "attribute" secret}]))]
          (shred!)
          {:race "R2a save sent after a removal selected its rows, before its native commit" :kind kind :lockRemoved bypass?
           :removal (outcome out) :save (outcome during) :saveFinishedFirst duringFirst
           ;; saved before the removal committed, the value must be removed too; saved after, it may stay
           :check (exact? name conn o (if (and (= 200 (:status during)) (not duringFirst)) #{"s2-between"} #{}))})))))

(defn- native-var []
  (or (when (= "1" (System/getenv "LK1_PER_ACCOUNT")) (requiring-resolve 'triplex.gateway.removal-commit/commit!))
      #'erase/apply-native!))

(defn race-r2b
  "R2b: a save that read its cut before a removal started commits after the removal selected its rows and before the
  removal's native commit (three steps: the save held at submit, the removal held at its native step, the save
  released, then the removal released)."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1"]
        (seed! name conn o kind)
        (let [in (frame conn {:facts [(fact o secret "s2b-committed-between" (current name o secret))]})
              op (get in "operationId")
              at-submit (promise) go-save (promise) at-native (promise) go-native (promise)
              orig-submit @#'storage/submit! v (native-var) orig-native @v]
          (with-redefs-fn {#'storage/submit! (fn [conn data input timeline & more]
                                               (when (= op (get input "operationId"))
                                                 (deliver at-submit true) (deref go-save 5000 nil))
                                               (apply orig-submit conn data input timeline more))
                           v (fn [& args] (deliver at-native true) (deref go-native 5000 nil) (apply orig-native args))}
            (fn []
              (let [save (future (binding [*bypass* bypass?] (send! name in)))
                    _ (deref at-submit 5000 nil)
                    removal (future (binding [*bypass* false *taken* nil]
                                      (try (erase! name "r2b-removal" [{"entityId" o "attribute" secret}])
                                           (catch Throwable e {:status "threw" :body {"code" (str e)}}))))
                    reached (deref at-native 1500 false)
                    _ (deliver go-save true)
                    s (deref save 10000 {:status "timeout"})
                    _ (deliver go-native true)
                    r (deref removal 20000 {:status "timeout"})]
                (shred!)
                {:race "R2b save read its cut before a removal, committed between the removal's selection and its commit"
                 :kind kind :lockRemoved bypass? :removalSelectedBeforeSaveCommitted reached
                 :save (outcome s) :removal (outcome r)
                 ;; committed before the removal's native commit, the value must be removed by it
                 :check (exact? name conn o #{})}))))))))

(defn race-r6
  "R6: a plain save of another account's subject sent while a removal is between its intent and its native commit:
  served, waits, or refused."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1" ob "acct/b/subject/1"]
        (seed! name conn o kind) (seed! name conn ob kind)
        (let [in (frame conn {:facts [(fact ob plain "other-account" (current name ob plain))]})
              t (atom nil)
              {:keys [out duringFirst during]}
              (hold-before-removal-commit 1500 #(let [t0 (System/nanoTime)
                                                       r (binding [*bypass* bypass?] (send! name in))]
                                                   (reset! t (ms (- (System/nanoTime) t0))) r)
                                          #(erase! name "r6-removal" [{"entityId" o "attribute" secret}]))]
          {:race "R6 another account's plain save while a removal is pending" :kind kind :lockRemoved bypass?
           :removal (outcome out) :save (outcome during) :saveFinishedFirst duringFirst :saveMs @t
           :ok true})))))

(defn race-r7
  "R7: a removal's progress while four savers of other accounts save without pause: how many native attempts it took
  and how long (the database-wide removal retries whenever any save moved the head since its selection)."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1" others (vec (for [i (range 4)] (str "acct/r7c" i "/subject/1")))]
        (seed! name conn o kind) (doseq [x others] (seed! name conn x kind))
        (let [v (native-var) orig @v attempts (atom 0) stop (atom false) refused (atom {})
              ;; a refused save or read (503 while a removal is pending, on the database-wide rule) is counted, and the
              ;; saver goes on with the subject's value as it last knew it
              savers (doall (for [x others]
                              (future (binding [*bypass* bypass?]
                                        (loop [pred (current name x plain) n 0]
                                          (if @stop n
                                            (let [in (frame conn {:facts [(fact x plain (str "r7-" n) pred)]})
                                                  r (try (send! name in) (catch Throwable e {:status "threw"}))]
                                              (when-not (= 200 (:status r))
                                                (swap! refused update (str (:status r) " " (get-in r [:body "code"])) (fnil inc 0)))
                                              (recur (if (= 200 (:status r)) {:id (first (get in "newIds")) :value (str "r7-" n) :type :string}
                                                       (try (current name x plain) (catch Throwable _ pred)))
                                                     (inc n)))))))))
              _ (Thread/sleep 300)
              t0 (System/nanoTime)
              r (with-redefs-fn {v (fn [& args] (swap! attempts inc) (apply orig args))}
                  #(erase! name "r7-removal" [{"entityId" o "attribute" secret}]))
              removal-ms (ms (- (System/nanoTime) t0))
              _ (reset! stop true)
              sent (reduce + (map #(deref % 10000 0) savers))]
          {:race "R7 a removal's progress beside four busy savers of other accounts" :kind kind :lockRemoved bypass?
           :removal (outcome r) :removalMs removal-ms :nativeAttempts @attempts :saverRequests sent :saverRefusals @refused
           :check (exact? name conn o #{})})))))

(defn race-r3
  "R3: a save prepared before the protection declaration, committed after it (no lock on either side today)."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (let [o "acct/a/subject/1"
            in (frame conn {:facts [(fact o secret "clear-before-declaration" nil)]})
            {:keys [out duringFirst during]}
            (hold-before-submit (get in "operationId") 1500 #(or (declare! name kind) {:status "none"})
                                #(binding [*bypass* bypass?] (send! name in)))
            h (history name o secret)]
        {:race "R3 save prepared before the declaration, committed after" :kind kind :lockRemoved bypass?
         :save (outcome out) :declaration (outcome during) :declarationFirst duringFirst
         :protectedRowsStored (count (:rows h)) :readStatus (:status h)
         :ok (not (and (= 200 (:status out)) (= 200 (:status during))))}))))

(defn race-r4
  "R4: a derived write holding a ticket (erasureSeq) for another account's subject, a removal published meanwhile."
  [kind bypass?]
  (reference/in-scope
    (fn [name conn]
      (declare! name kind) (per-account! name)
      (let [o "acct/a/subject/1" ob "acct/b/subject/1"]
        (seed! name conn o kind) (seed! name conn ob kind)
        (let [s (seq-of name)
              in (frame conn {:facts [(fact ob plain "derived" (current name ob plain))]
                              :extra (cond-> {"erasureSeq" s} (= "1" (System/getenv "LK1_PER_ACCOUNT")) (assoc "erasureAccounts" ["b"]))})
              {:keys [out duringFirst during]}
              (hold-before-submit (get in "operationId") 1500 #(erase! name "r4-removal" [{"entityId" o "attribute" secret}])
                                  #(binding [*bypass* bypass?] (send! name in)))
              native (scope/value (d/db conn) (scope/entity (d/db conn)) :triplex.scope/erasure-seq)]
          (let [after (and (= 200 (:status out)) duringFirst (= 200 (:status during)))
                per-account? (= "1" (System/getenv "LK1_PER_ACCOUNT"))]
            {:race "R4 ticketed derived write (other account), a removal published meanwhile" :kind kind :lockRemoved bypass?
             :save (outcome out) :removal (outcome during) :removalFinishedFirst duringFirst :ticket s
             :committedAfterRemoval after :nativeSeqAfter native
             :check (exact? name conn o #{})
             ;; database-wide: a ticket names the whole database, so it may commit only if no removal published between
             ;; its read and its commit; per account it names account b only, which the removal of account a never touches
             :ok (or per-account? (not after))}))))))

(defn race-r5
  "R5: a delivery into this database from another database (erasureSourceDatabase), the source publishing a removal
  of the subject the delivered value came from while the delivery waits. No transaction in this database can see the
  source's sequence."
  [kind bypass? same?]
  (reference/in-scope
    (fn [src src-conn]
      (reference/in-scope
        (fn [dst dst-conn]
          (let [src (if same? dst src) src-conn (if same? dst-conn src-conn)]
            (declare! dst kind) (when-not same? (declare! src kind))
            (let [o "acct/a/subject/1" od "acct/a/subject/9"]
              (seed! src src-conn o kind) (seed! dst dst-conn od kind)
              (let [s (seq-of src)
                    copied (get-in (current src o secret) [:value])
                    in (frame dst-conn {:facts [(fact od plain (str "derived-from:" copied) (current dst od plain))]
                                        :extra {"erasureSeq" s "erasureSourceDatabase" src}})
                    {:keys [out duringFirst during]}
                    (hold-before-submit (get in "operationId") 1500 #(erase! src "r5-removal" [{"entityId" o "attribute" secret}])
                                        #(binding [*bypass* bypass?] (send! dst in)))]
                {:race (str "R5 delivery from " (if same? "the same" "another") " database, the source removing meanwhile")
                 :kind kind :lockRemoved bypass? :save (outcome out) :removal (outcome during) :removalFinishedFirst duringFirst
                 ;; violation: the derived value committed although the source published a removal after the ticket
                 :ok (not (and (= 200 (:status out)) duringFirst (= 200 (:status during))))}))))))))

(defn race-part []
  (let [ks (filter #{:unsealed :sealed} (kinds))]
    (doseq [kind ks bypass? [false true]]
      (doseq [r [#(race-r1 kind bypass?) #(race-r2 kind bypass?) #(race-r2b kind bypass?) #(race-r3 kind bypass?)
                 #(race-r4 kind bypass?) #(race-r5 kind bypass? false) #(race-r5 kind bypass? true) #(race-r6 kind bypass?)
                 #(race-r7 kind bypass?)]]
        (emit "DX-LK1_RACE" (assoc (try (r) (catch Throwable e {:error (str e)})) :authority authority
                                   :settings (env-settings)))))))

(defn main
  "LK1_PARTS: any of table cost race (default all three), in that order, in this one JVM."
  []
  (let [parts (set (str/split (or (not-empty (System/getenv "LK1_PARTS")) "table cost race") #" "))
        status (atom 0)]
    (doseq [[k f] [["table" table-part] ["cost" cost-part] ["race" race-part]] :when (parts k)]
      (try (f) (catch Throwable e (reset! status 1) (emit "DX-LK1_PART_FAILED" {:part k :error (str e)}))))
    (emit "DX-LK1_DONE" {:parts (sort parts) :status @status})
    (shutdown-agents)
    (System/exit @status)))
