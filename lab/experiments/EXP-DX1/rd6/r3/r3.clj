(ns rd6-r3
  "[DX-RD6, third review] The reviewer's own checks of the hardening's second pass (exp/DX-RD7-pinned-read-hardening).
  They change none of the code under review: in-memory Datomic, the gateway's own route handler, the gate's own audit
  (rd7/audit.clj) and its own exit path (rd7-audit/uri-main). Run by r3/clj-run.sh on an image built from the pin, after
  the S5 harness (wfix1/regression.clj, w2/wide_gate.clj, s5/fuzz.clj), rd7/audit.clj and rd6/attacks.clj.

  plant-main (R3_PLANT): product saves on a subject S (one field superseded, so its old row text is in the history), a
  subject T and a form F that S references; then one raw transaction (a hypothetical writer); then one more product save.
  It counts the reach route's parsed-entity cache answering a pin differently warm (after a head read) than cold, then
  hands the database to the gate's own audit entry point, which prints DX-RD7_AUDIT and exits 0 (pass) or 1 (fail).
    d-old-value   S's superseded row text asserted again, S's revision unchanged                 (rule d must fail)
    e-reset       S's revision set back to 1 from 3 or more, no row touched                      (rule e must fail)
    born-rename   S given a new :triplex.entity/id and its superseded row text again, no revision (d's born exception)
    fold-other    a fold marker naming T on the transaction, S's superseded row text again        (d's fold exception)
    fold-self     a fold marker naming S itself, S's superseded row text again                    (d's fold exception)
    clean         nothing                                                                         (must pass)

  fold-main (owner-head setting): subjects get covering roots through product saves; the product folds them, once
  through its own path (a save over two rooted subjects takes the general writer, which folds what it touches) and once
  by owner-layout/fold!; reach answers (the cached route) at the head and at every position are compared warm against
  cold and against before the fold, in both directions: a parse cached before the fold served after it, and a parse
  cached after the fold (at the same revision) served at pins before it."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.reach :as reach] [triplex.gateway.storage :as storage]
            [wfix1-regression :as reference] [rd6-attacks :as a] [rd7-audit :as audit]))

(defn emit [tag m] (println tag (json/write-str m)) (flush))

(defn reach-at
  "The cached world route, as a caller reads it (no cache clearing)."
  [name o basis]
  (let [r (reference/route name "v2" "reach-many" {"roots" [o] "basis" basis "full" true})]
    [(:status r) (:body r)]))

(defn- untimed [[status body]] [status (if (map? body) (dissoc body "t" "basisT") body)])

(defn stale-pins
  "Pins at which the options-off reach answer differs warm from cold: cold = cache cleared, then the pinned read;
  warm = cache cleared, a head read of every id (fills the cache at each entity's current revision), then the pinned
  read. Returns [count first-few]."
  [name ids pins]
  (let [found (vec (for [p pins o ids
                         :let [basis {"validAt" 5.0 "recordedPosition" p}
                               cold (do (reach/forget! name) (a/with-mode :off #(reach-at name o basis)))
                               _ (reach/forget! name)
                               _ (a/with-mode :off #(doseq [x ids] (reach-at name x {"validAt" 5.0})))
                               warm (a/with-mode :off #(reach-at name o basis))]
                         :when (not= cold warm)]
                     [p o]))]
    [(count found) (vec (take 4 found))]))

(defn- history-text [db e needle]
  (:v (first (filter #(and (not (:added %)) (str/includes? ^String (:v %) needle))
                     (d/datoms (d/history db) :eavt e (d/entid db :triplex.entity/row))))))

(defn plant-main []
  (let [kind (or (System/getenv "R3_PLANT") "clean")]
    (reference/in-scope
      (fn [name conn]
        (let [S "acct/rd6/subject/s" T "acct/rd6/subject/t" F "acct/rd6/form/f" S2 "acct/rd6/subject/s-renamed" N "acct/rd6/subject/n"]
          (a/save! name conn {:set [[S ":fz/f0" "zero"] [S ":fz/f1" "alpha"] [S ":fz/ref" (str "ref:" F)]]})
          (a/save! name conn {:set [[T ":fz/f0" "tee"]]})
          (a/save! name conn {:set [[F ":fz/f0" "eff"]]})
          (a/save! name conn {:set [[S ":fz/f1" "bravo"]]})
          (a/save! name conn {:set [[S ":fz/f0" "zero-two"]]})
          (a/save! name conn {:set [[T ":fz/f0" "tee-two"]]})
          (let [db (d/db conn)
                eid #(d/entid db [:triplex.entity/id %])
                s (eid S) t (eid T)
                row-a (d/entid db :triplex.entity/row) rev-a (d/entid db :triplex.entity/rev) id-a (d/entid db :triplex.entity/id)
                alpha (history-text db s "alpha")
                rev-s (:v (first (d/datoms db :eavt s rev-a)))
                fold-attr! #(when-not (d/entid (d/db conn) :triplex.owner/folded)
                              @(d/transact conn [{:db/ident :triplex.owner/folded :db/valueType :db.type/ref
                                                  :db/cardinality :db.cardinality/one}]))
                _ (assert (and alpha (>= (long rev-s) 3)) (str "setup: superseded text " (boolean alpha) ", revision " rev-s))
                planted (case kind
                          "d-old-value" @(d/transact conn [[:db/add s row-a alpha]])
                          "e-reset" @(d/transact conn [[:db/add s rev-a 1]])
                          "born-rename" @(d/transact conn [[:db/add s id-a S2] [:db/add s row-a alpha]])
                          "fold-other" (do (fold-attr!) @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded t] [:db/add s row-a alpha]]))
                          "fold-self" (do (fold-attr!) @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s] [:db/add s row-a alpha]]))
                          ;; [fourth review] against the narrowed exceptions
                          ;; born-pre-datom: an entity with one datom before (no ID yet) gets an ID and S's old row text in a
                          ;; later transaction, no revision: not a birth under "no datom at all before", so (d) must count it
                          "born-pre-datom" (let [r @(d/transact conn [{:db/id "n" :db/doc "rd6-r3 pre-existing entity"}])
                                                 n (d/resolve-tempid (:db-after r) (:tempids r) "n")]
                                             @(d/transact conn [[:db/add n id-a N] [:db/add n row-a alpha]]))
                          ;; fold-retire: a fold tag naming S, and a retirement marker that retires S's live f1 row, no
                          ;; revision: S's live rows change, so the fold exception must not hold
                          "fold-retire" (let [live (first (filter #(str/includes? ^String (:v %) "bravo") (d/datoms db :eavt s row-a)))
                                              marker (str (subs (:v live) 0 (+ 5 (Integer/parseInt ^String (:v live) 1 5 16))) "0000000000000099" "0000000000000000" "x")]
                                          (fold-attr!)
                                          @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s] [:db/add s :triplex.entity/retired marker]]))
                          ;; id-move (a probe, not a break of rule d by its words): S's ID moves to a new entity, which is
                          ;; born with S's old row text and no revision; S keeps its rows and moves its revision up
                          "id-move" (do @(d/transact conn [[:db/retract s id-a S] [:db/add s rev-a (inc (long rev-s))]])
                                        @(d/transact conn [[:db/add "n" id-a S] [:db/add "n" row-a alpha]]))
                          ;; birth-raw (legitimate, must pass): a new entity born in one transaction with its ID, five rows
                          ;; (S's row texts) and a retirement marker, no revision
                          "birth-raw" (let [texts (vec (take 5 (map :v (d/datoms (d/history db) :eavt s row-a))))]
                                        @(d/transact conn (into [[:db/add "n" id-a N]
                                                                 [:db/add "n" :triplex.entity/retired (str (subs (first texts) 0 (+ 5 (Integer/parseInt ^String (first texts) 1 5 16))) "0000000000000099" "0000000000000000" "x")]]
                                                                (for [x texts] [:db/add "n" row-a x]))))
                          "clean" nil)
                _ (a/save! name conn {:set [[T ":fz/f9" "after"]]})
                top (a/head conn)
                ids (cond-> [S T F] (= kind "born-rename") (conj S2) (#{"born-pre-datom" "birth-raw"} kind) (conj N))
                [stale first-stale] (stale-pins name ids (range 1 (inc top)))
                x (audit/audit conn)]
            ;; [DX-TH3] Why: bind the gate to this database and log length. Rejected: an aggregate count can describe another database.
            (emit "DX-RD6R3_PLANT" {:plant kind :planted (boolean planted) :database name :transactions (:transactions x)
                                    :revisionBefore rev-s :head top
                                    :reachCacheStale stale :firstStale first-stale
                                    :rules (audit/failures x) :revisionless (:revisionlessChanges x)
                                    :folds (:revisionlessFolds x) :revisionRegressions (:revisionRegressions x)
                                    :violations (:violations x)})
            ;; the gate's own exit path: every database at the template (this JVM's one scope), one DX-RD7_AUDIT line
            (audit/uri-main "datomic:mem://{db}" (str "rd6-r3 plant " kind))))))))

(defn fold-main []
  (let [fold! @(requiring-resolve 'triplex.gateway.owner-layout/fold!)
        head-enabled @(requiring-resolve 'triplex.gateway.owner-layout/enabled)
        out (atom nil)]
    (when-not head-enabled (throw (ex-info "fold-main needs TX2_SUBJECT_OWNER_HEAD=1" {})))
    (reference/in-scope
      (fn [name conn]
        (let [os (vec (for [i (range 5)] (str "acct/rd6r3/subject/k" i)))
              F "acct/rd6r3/form/g"
              eid (fn [o] (d/entid (d/db conn) [:triplex.entity/id o]))
              root? (fn [db o] (boolean (when-let [ra (d/entid db :triplex.owner/root)] (first (d/datoms db :eavt (eid o) ra)))))
              rev (fn [db o] (:v (first (d/datoms db :eavt (eid o) :triplex.entity/rev))))]
          (a/save! name conn {:set [[F ":fz/f0" "form"]]})
          (doseq [[i o] (map-indexed vector os)]
            (a/save! name conn {:set [[o ":fz/f0" (str "a" i)] [o ":fz/f1" (str "b" i)] [o ":fz/f2" (str "c" i)] [o ":fz/f3" (str "d" i)]]})
            (a/save! name conn {:set [[o ":fz/f1" (str "b" i "-2")]]})
            (when (odd? i) (a/save! name conn {:retire [[o ":fz/f2"]]}))
            (when (= i 2) (a/save! name conn {:set [[o ":fz/ref" (str "ref:" F)]]}))
            (a/save! name conn {:set [[o ":fz/f3" (str "d" i "-2")]]}))
          (let [db0 (d/db conn)
                rooted (filterv #(root? db0 %) os)
                pins (range 1 (inc (a/head conn)))
                at-head {"validAt" 5.0}
                ;; one read each: the heads first, then every pin; with forget-each? the cache is cleared before each
                ;; read (the cold reference), otherwise the reads run as a caller's would and fill the cache
                every (fn [pins forget-each?]
                        (let [rd (fn [o b] (when forget-each? (reach/forget! name)) (reach-at name o b))]
                          (into {} (concat (for [o os] [[:head o] (untimed (rd o at-head))])
                                           (for [o os p pins] [[p o] (rd o {"validAt" 5.0 "recordedPosition" p})])))))
                cmp (fn [x y] (vec (for [[k v] x :when (not= v (get y k))] k)))
                pin-keys (fn [m] (into {} (filter (fn [[k _]] (number? (first k))) m)))
                _ (reach/forget! name)
                before (every pins false)                        ; the cache holds pre-fold parses at each revision
                revs-before (into {} (for [o os] [o (rev db0 o)]))
                ;; fold 1, the product's own path: a save over the first two rooted subjects takes the general writer,
                ;; which folds what it touches and then saves (the save moves their revisions)
                [p1 p2] rooted
                path-save (when (and p1 p2) (a/save! name conn {:set [[p1 ":fz/f0" "both-1"] [p2 ":fz/f0" "both-2"]]}))
                ;; fold 2, owner-layout/fold! directly on every other rooted subject (no save: revisions stay)
                direct (vec (drop 2 rooted))
                _ (doseq [o direct] (fold! conn (d/db conn) (eid o)))
                db1 (d/db conn)
                pins1 (range 1 (inc (a/head conn)))
                ;; direction 1: parses cached before the fold, served after it
                warm-1 (every pins1 false)
                cold (every pins1 true)
                ;; direction 2: the cache cleared, the heads read first (post-fold parses at the unchanged revisions of the
                ;; directly folded subjects), then every pin before the fold served from them
                _ (reach/forget! name)
                warm-2 (every pins1 false)
                ;; one more save on a directly folded subject, then everything again, warm (as left) and cold
                _ (when-let [o (first direct)] (a/save! name conn {:set [[o ":fz/f1" "after-fold"]]}))
                pins2 (range 1 (inc (a/head conn)))
                warm-3 (every pins2 false)
                cold-3 (every pins2 true)
                lean-diff (count (for [o os p pins2
                                       :let [q {"entityIds" [o] "basis" {"validAt" 5.0 "recordedPosition" p}}]
                                       :when (not= (a/lean-read name q) (a/with-mode :off #(a/lean-read name q)))] 1))
                x (audit/audit conn)
                folded (vec (filter #(not (root? db1 %)) rooted))
                result {:subjects (count os) :rooted (count rooted) :foldedByPath (if path-save 2 0) :foldedDirect (count direct)
                        :rootsGone (count folded) :directRevisionsUnchanged (every? #(= (revs-before %) (rev db1 %)) direct)
                        :pinsBeforeFold (count pins) :readsPerPass (count cold) :readsAfterSave (count cold-3)
                        :warmVsCold1 (count (cmp warm-1 cold)) :warmVsCold2 (count (cmp warm-2 cold))
                        :warmVsCold3 (count (cmp warm-3 cold-3))
                        :pinsBeforeFoldChanged (count (cmp (pin-keys before) (pin-keys cold)))
                        :firstDifferences (vec (take 4 (concat (cmp warm-1 cold) (cmp warm-2 cold) (cmp warm-3 cold-3)
                                                               (cmp (pin-keys before) (pin-keys cold)))))
                        :leanOnVsOff lean-diff
                        :folds (:revisionlessFolds x) :revisionless (:revisionlessChanges x) :rules (audit/failures x)}]
            (reset! out result)
            (emit "DX-RD6R3_FOLD" result)))))
    (let [r @out
          ok (and r (>= (:rooted r) 3) (= (:rootsGone r) (:rooted r)) (:directRevisionsUnchanged r)
                  (every? zero? (map r [:warmVsCold1 :warmVsCold2 :warmVsCold3 :pinsBeforeFoldChanged :leanOnVsOff]))
                  (empty? (:rules r)) (seq (:folds r)))]
      (emit "DX-RD6R3_FOLD_RESULT" {:pass (boolean ok)})
      (shutdown-agents)
      (System/exit (if ok 0 1)))))

(defn fold-gate-main
  "[fourth review] A legitimate shape the narrowed fold exception must still pass: subjects with many rows (R3_FIELDS,
  default 40, each edited twice, some retired) get covering roots through product saves; two are folded by the product's
  own path (a save over both takes the general writer) and the rest by owner-layout/fold!; then the gate's own audit entry
  point (exit 0 expected, the folds counted under the exception)."
  []
  (let [fold! @(requiring-resolve 'triplex.gateway.owner-layout/fold!)
        n (Long/parseLong (or (System/getenv "R3_FIELDS") "40"))]
    (reference/in-scope
      (fn [name conn]
        (let [os (vec (for [i (range 4)] (str "acct/rd6r3/subject/m" i)))
              eid (fn [o] (d/entid (d/db conn) [:triplex.entity/id o]))
              root? (fn [db o] (boolean (when-let [ra (d/entid db :triplex.owner/root)] (first (d/datoms db :eavt (eid o) ra)))))]
          ;; many legacy rows, then single-field edits: the covering root holds at most 4 texts (owner_root text-limit),
          ;; so it forms over the edited fields while the other rows stay plain
          (doseq [[i o] (map-indexed vector os)]
            (a/save! name conn {:set (vec (for [j (range n)] [o (str ":fz/f" j) (str o "-" j)]))})
            (doseq [j [0 1 2]] (a/save! name conn {:set [[o (str ":fz/f" j) (str o "-" j "-b")]]})))
          (let [db0 (d/db conn) rooted (filterv #(root? db0 %) os) [p1 p2 p3] rooted]
            ;; folds through the product's own paths: a retirement does not qualify for the cover, so the owner-head
            ;; writer folds first (p1); a save over two owners takes the general writer, which folds what it touches (p2, p3)
            (when p1 (a/save! name conn {:retire [[p1 ":fz/f7"]]}))
            (when (and p2 p3) (a/save! name conn {:set [[p2 ":fz/f9" "both-2"] [p3 ":fz/f9" "both-3"]]}))
            (doseq [o (drop 3 rooted)] (fold! conn (d/db conn) (eid o)))
            (let [x (audit/audit conn) db1 (d/db conn)]
              (emit "DX-RD6R3_FOLD_GATE" {:database name :transactions (:transactions x)
                                          :fieldsPerSubject n :rooted (count rooted) :rootsGone (count (remove #(root? db1 %) rooted))
                                          :liveRowsPerSubject (into {} (for [o os] [o (count ((requiring-resolve 'triplex.gateway.owner-root/live) db1 (eid o) nil))]))
                                          :folds (:revisionlessFolds x) :revisionless (:revisionlessChanges x) :rules (audit/failures x)})
              (audit/uri-main "datomic:mem://{db}" "rd6-r3 fold-many"))))))))

(defn root-plant-main
  "[fourth review] Against the narrowed fold exception, owner-head setting. The exception compares the owner's live rows
  (owner_root.clj `live`) before and after; `live` filters retirement markers and the root's mask out of the plain rows
  only, while the reach parse the cache keeps (reach.clj parse-entity) filters the root's inline texts by them too. Plant
  (R3_PLANT=fold-mark-inline): a subject S with a covering root; one transaction tags a fold of S and retires one of the
  root's inline texts with a marker, revision unchanged. Then the cache probe and the gate's own audit entry point."
  []
  (let [kind (or (System/getenv "R3_PLANT") "clean")
        root-of @(requiring-resolve 'triplex.gateway.owner-root/root)
        live @(requiring-resolve 'triplex.gateway.owner-root/live)]
    (reference/in-scope
      (fn [name conn]
        (let [S "acct/rd6r3/subject/r" T "acct/rd6r3/subject/u" F "acct/rd6r3/form/g"]
          (a/save! name conn {:set [[F ":fz/f0" "form"]]})
          (a/save! name conn {:set [[S ":fz/f0" "a"] [S ":fz/f1" "b"] [S ":fz/f2" "c"] [S ":fz/f3" "d"] [S ":fz/ref" (str "ref:" F)]]})
          (a/save! name conn {:set [[S ":fz/f1" "b2"]]})
          (a/save! name conn {:set [[S ":fz/f3" "d2"]]})
          (a/save! name conn {:set [[T ":fz/f0" "tee"]]})
          (let [db (d/db conn) s (d/entid db [:triplex.entity/id S])
                cover (root-of db s)
                inline (first (:texts cover))
                _ (assert inline (str "setup: S has no covering root with inline texts: " (pr-str (keys cover))))
                marker (str (subs inline 0 (+ 5 (Integer/parseInt ^String inline 1 5 16))) "0000000000000099" "0000000000000000" "x")
                live-before (mapv :v (live db s nil))
                rev-a (d/entid db :triplex.entity/rev)
                marker-of (fn [^String text] (str (subs text 0 (+ 5 (Integer/parseInt text 1 5 16))) "0000000000000099" "0000000000000000" "x"))
                planted (case kind
                          "fold-mark-inline" @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s] [:db/add s :triplex.entity/retired marker]])
                          "mark-inline" @(d/transact conn [[:db/add s :triplex.entity/retired marker]])
                          ;; [fifth review] fold-swap-markers: a marker on the second inline text is put in place by a
                          ;; transaction that moves the revision; then one fold-tagged transaction retires the first inline
                          ;; text and un-retires the second (S's parse changes: the gate must fail it)
                          "fold-swap-markers" (let [t2 (second (:texts cover))
                                                    _ (assert t2 "setup: S's root holds fewer than two inline texts")
                                                    rev (:v (first (d/datoms db :eavt s rev-a)))]
                                                @(d/transact conn [[:db/add s :triplex.entity/retired (marker-of t2)] [:db/add s rev-a (inc (long rev))]])
                                                @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s]
                                                                   [:db/add s :triplex.entity/retired marker]
                                                                   [:db/retract s :triplex.entity/retired (marker-of t2)]]))
                          ;; fold-root-mask: one fold-tagged transaction rewrites S's root with the same texts and the first
                          ;; inline text's ID added to the mask (S's parse drops that text: the gate must fail it)
                          "fold-root-mask" (let [encode @(requiring-resolve 'triplex.gateway.owner-root/encode)
                                                 row-id @(requiring-resolve 'triplex.gateway.owner-root/row-id)
                                                 raw (encode (:position cover) (:clock cover) (vec (sort (conj (set (:mask cover)) (row-id inline)))) (:texts cover))]
                                             @(d/transact conn [[:db/add "datomic.tx" :triplex.owner/folded s] [:db/add s :triplex.owner/root raw]]))
                          "clean" nil)
                live-after (mapv :v (live (d/db conn) s nil))
                _ (a/save! name conn {:set [[T ":fz/f9" "after"]]})
                top (a/head conn)
                [stale first-stale] (stale-pins name [S T F] (range 1 (inc top)))
                x (audit/audit conn)]
            (emit "DX-RD6R3_PLANT" {:plant kind :planted (boolean planted) :database name :transactions (:transactions x)
                                    :inlineTexts (count (:texts cover))
                                    :liveListUnchanged (= live-before live-after) :head top
                                    :reachCacheStale stale :firstStale first-stale
                                    :rules (audit/failures x) :revisionless (:revisionlessChanges x)
                                    :folds (:revisionlessFolds x) :revisionRegressions (:revisionRegressions x)})
            (audit/uri-main "datomic:mem://{db}" (str "rd6-r3 plant " kind))))))))
