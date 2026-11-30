(ns era5-attack9
  "[DX-ERA5, fourth review] Attacks on DX-ERA4's fourth round at 8ad6ede88 (code 843d96ecb; era5/REVIEW-4.md): the
  declared subject boundary where it is not declared, declared late, or bound to the account a write claims; and the
  re-sweep's cost per pass when a removal names many values. In process, loaded after attack5.clj, attack6.clj and
  attack7.clj (inproc.sh phases cases9 and resweep9), the same options as there; the boundary is the database's
  (ERA5_EXTRA_ENV=TX2_REMOVAL_COMMIT_BOUNDARY=1 for the commit one). ERA9_CASE lines carry each case's observations;
  ERA9_FINDING each thing the rule is meant to prevent and does not; oracles only for what must hold."
  (:require [clojure.data.json :as json] [clojure.string :as str] [datomic.api :as d]
            [triplex.gateway.privacy :as privacy] [triplex.gateway.envelope :as envelope]
            [triplex.gateway.derived-seal :as ds]
            [wfix1-regression :as offers] [era2-gate :as g] [era3-attack :as x] [era5-attack :as a5] [era5-attack6 :as a6]
            [era5-attack7 :as a7]))

(def findings (atom []))
(defn report [k m] (println "ERA9_CASE" (pr-str [k m])))
(defn finding! [k m] (swap! findings conj k) (println "ERA9_FINDING" (pr-str [k m])))

(defn subject-undeclared!
  "attack7's subject (SCALE1's person in the held deep shape: root acct/<acct>/pl:N with :subject/account and
  :subject/member, protected values on its worker and its document entity, the reference chain, one unprotected row on
  the root), without declaring the database's subject boundary."
  [src lbl acct m]
  (let [n (format "%08d" m) e (fn [k] (str "acct/" acct "/" k ":" n))
        root (e "pl") wk (e "wk") i9 (e "i9") sec (str (e "sec") ":0") ev (str (e "ev") ":0:0") doc (str (e "doc") ":0:0")
        tag (str acct "-" n)
        [vw iw] (a5/seed! src (str "u9w-" tag) wk "wk")
        [vd id] (a5/seed! src (str "u9d-" tag) doc "doc")]
    (a7/ok! lbl "account" (a7/row! src (str "u9acc-" tag) root ":subject/account" acct))
    (a7/ok! lbl "member" (a7/row! src (str "u9mem-" tag) root ":subject/member" (str m)))
    (doseq [[c o a t] [["wkr" root ":placement/worker" wk] ["i9r" root ":placement/i9" i9] ["secr" i9 ":i9/section" sec]
                       ["evr" sec ":section/evidence" ev] ["docr" ev ":evidence/document" doc]]]
      (a7/ok! lbl c (a7/ref! src (str "u9" c "-" tag) o a t)))
    {:acct acct :m m :subject (str "pl:s" n) :root root :plain (a5/plain-row! src (str "u9p-" tag) root)
     :wk [vw iw] :doc [vd id] :entities [root wk i9 sec ev doc]}))

(defn- outcome-after [src sealed places content]
  (into {} (for [[k s] sealed :when (:wire s)] [k (a7/after src (:wire s) (places k) content)])))

;; ---- u1: a deep database under the option that never declared its boundary ------------------------------------------
(defn u1
  "The fourth round keeps the W0 rule when no boundary is declared: the subject's entity and the entities named under it.
  A deep database's subject keeps its values on acct/<a>/wk:N, doc:N..., which that rule does not reach. Only a held
  deep store that writes under the option declares the boundary (actv-lazy/store.ts); any other deep database does not."
  []
  (g/fresh-scope true
    (fn [src conn]
      (let [lbl "u1"
            s (subject-undeclared! src lbl "a" 7)
            req (offers/outcome (a6/require! src))
            content (str "derived-a7:" (first (:wk s)) "|" (first (:doc s)))
            places {:no-root (str "deep|a|" (:subject s)) :carried-root (a7/place-of s)}
            sealed (into {} (for [[k p] places] [k (a7/seal! src s content p)]))
            stored (into {} (for [[k w] sealed :when (:wire w)]
                              [k (a6/doc! src (str "u1-page-" (name k)) (str "answer:7:f" (+ 70 (count (name k))))
                                          (a6/page [["" (:wire w)]] {"subject" (:subject s)}))]))
            rm (a5/erase-until-done! src "u1-rm" [(second (:wk s))] nil nil)
            gone (a5/key-gone? src [(second (:wk s))])
            outcome (outcome-after src sealed places content)
            outside (into {} (for [[k w] sealed :when (:wire w)]
                               [k (boolean (some-> (a5/offline src (:wire w)) (str/includes? (first (:wk s)))))]))
            row {:setting req :boundary (ds/declared-boundary (d/db conn))
                 :seal (into {} (for [[k w] sealed] [k (or (a7/names-of (:wire w)) [(:status w) (:code w)])]))
                 :stored-under-the-setting stored :removal (:status (:final rm)) :key-gone gone :after-removal outcome
                 :decoded-outside-with-the-keys-left outside}]
        (report :u1 row)
        (doseq [[k o] outcome :when (= :value o)]
          (finding! :u1-undeclared-deep-database-seals-under-no-subject-value {:place k :stored (get stored k) :outside (get outside k)}))
        (x/oracle! lbl (= 200 (:status (:final rm))) "the removal completes" row)))))

;; ---- u2: the account binding is the account the write claims -----------------------------------------------------
(defn u2
  "With the boundary declared: a record computed from a7's values, sealed at b7's place by a seal call that names no
  account (or names b), stored in a page whose write claims derivedAccount b. The gateway cannot tell which account a
  document belongs to; it checks the units against the account the write states."
  []
  (g/fresh-scope true
    (fn [src conn]
      (let [lbl "u2"
            sa (a7/subject! src lbl "a" 7)
            sb (a7/subject! src lbl "b" 7)
            req (offers/outcome (a6/require! src))
            content (str "derived-a7:" (first (:wk sa)) "|" (first (:doc sa)))
            bplace (a7/place-of sb)
            noplace (str "deep|b|" (:subject sb))
            unnamed (a7/seal! src sa content noplace)
            named-b (let [r (offers/route src "v2" "derived-seal" {"items" [{"ids" [(:plain sa)] "value" content "place" noplace}]
                                                                   "derivedAccount" "b"})]
                      {:status (:status r) :code (get-in r [:body "code"]) :wire (get-in r [:body "items" 0 "sealed"])})
            carried-b (a7/seal! src sa content bplace)
            ;; page keys of the writers' own form (answer:<n>:f<k>, T7's exact form)
            store (fn [k w acct] (binding [era4-races/*derived-account* acct]
                                   (a6/doc! src (str "u2-page-" k) (str "answer:7:f" k) (a6/page [["" w]] {"subject" (:subject sa)}))))
            stored {:claims-b (when (:wire unnamed) (store 81 (:wire unnamed) "b"))
                    :claims-a (when (:wire unnamed) (store 82 (:wire unnamed) "a"))
                    :claims-none (when (:wire unnamed) (store 83 (:wire unnamed) nil))
                    ;; the control: a7's own record at a7's place, claiming a
                    :control-own (let [own (a7/seal! src sa content (str "deep|a|" (:subject sa)))] (store 84 (:wire own) "a"))}
            rm (a5/erase-until-done! src "u2-rm" [(second (:wk sa)) (second (:doc sa))] nil nil)
            gone (a5/key-gone? src [(second (:wk sa)) (second (:doc sa))])
            after {:unnamed (when (:wire unnamed) (a7/after src (:wire unnamed) noplace content))
                   :named-b (when (:wire named-b) (a7/after src (:wire named-b) noplace content))
                   :carried-b (when (:wire carried-b) (a7/after src (:wire carried-b) bplace content))
                   :read-for-a7s-own-place (when (:wire unnamed) (a5/shape (a5/open-placed src (:wire unnamed) (str "deep|a|" (:subject sa)))))}
            row {:setting req :seal {:unnamed (or (a7/names-of (:wire unnamed)) [(:status unnamed) (:code unnamed)])
                                     :named-b (or (a7/names-of (:wire named-b)) [(:status named-b) (:code named-b)])
                                     :carried-b (or (a7/names-of (:wire carried-b)) [(:status carried-b) (:code carried-b)])}
                 :stored stored :removal-of-both-a7-values (:status (:final rm)) :keys-gone gone :after after}]
        (report :u2 row)
        (when (and (= [200 nil] (:claims-b stored)) (= :value (:unnamed after)))
          (finding! :u2-a-write-claiming-another-account-stores-a-record-that-survives-the-removal row))
        (x/oracle! lbl (= [200 nil] (:control-own stored)) "control: a7's own record stored in its page, claiming a" row)
        (x/oracle! lbl (not= [200 nil] (:claims-a stored)) "a unit placed in b is refused in a write that claims a" row)
        (x/oracle! lbl (not= [200 nil] (:claims-none stored)) "a write that claims no account is refused" row)))))

;; ---- u3: a protected value written before the declaration, outside every subject --------------------------------
(defn u3
  "The declaration is one-way and checks only later writes. A protected value written before it on an entity no pattern
  gives to a subject (a shared site) stays outside every subject's set; a record computed from it survives its removal."
  []
  (g/fresh-scope true
    (fn [src conn]
      (let [lbl "u3"
            site "acct/a/site:0001"
            [vsite isite] (a5/seed! src "u3-site" site "site")
            s3 (a7/subject! src lbl "a" 3)
            _ (a7/ok! lbl "site ref" (a7/ref! src "u3-site3" (:root s3) ":placement/site" site))
            later (offers/outcome (offers/send src (g/frame "u3-site2" "acct/a/site:0002" (g/secret "acct/a/site:0002" "x") nil nil)))
            req (offers/outcome (a6/require! src))
            content (str "derived-s3-site:" vsite)
            r (a7/seal! src s3 content (a7/place-of s3))
            stored (binding [era4-races/*derived-account* "a"]
                     (a6/doc! src "u3-page" "answer:3:f91" (a6/page [["" (:wire r)]] {"subject" (:subject s3)})))
            rm (a5/erase-until-done! src "u3-rm" [isite] nil nil)
            gone (a5/key-gone? src [isite])
            after (when (:wire r) (a7/after src (:wire r) (a7/place-of s3) content))
            row {:setting req :site-value-written-before-the-declaration isite :site-value-written-after later
                 :record-names (a7/names-of (:wire r)) :stored stored :removal (:status (:final rm)) :key-gone gone
                 :after-the-site-value-removal after}]
        (report :u3 row)
        (when (= :value after) (finding! :u3-a-value-written-before-the-declaration-lies-outside-every-subject row))
        (x/oracle! lbl (= 409 (first later)) "a protected value outside every subject written after the declaration is refused" row)))))

;; ---- r9: the re-sweep's work per pass when a removal names many values ------------------------------------------
(defn- record-tx [k0 k1 at width]
  (vec (for [k (range k0 k1)]
         {:db/id (str "r" k)
          :triplex.tx/erasure-record
          (json/write-str {"seq" (inc k) "erasedAt" at
                           "identities" (vec (for [j (range width)]
                                               {"assertionId" (format "01R%011d%012d" k j) "keyHandle" (format "h%015d%016d" k j)}))})})))
(defn r9
  "The real re-sweep (`resweep-one!`, its real key check on the file authority: one key-file lookup per identity) over
  n synthetic removal records due a day ago, each naming `width` values. A pass takes at most 4,096 new and 4,096
  rotation records; nothing bounds the values those records name. Reported: each pass's time and the values it checked."
  []
  (doseq [[n width] [[10000 1] [10000 16] [10000 64]]]
    (g/fresh-scope true
      (fn [src conn]
        (let [at (- (System/currentTimeMillis) 86400000)
              per (max 1 (quot 20000 width))
              _ (loop [k 0] (when (< k n) @(d/transact conn (record-tx k (min n (+ k per)) at width)) (recur (+ k per))))
              _ (swap! @#'ds/resweep-state dissoc src)
              passes (vec (for [_ (range 6)]
                            (let [t (System/nanoTime) r (ds/resweep-one! src (d/db conn))]
                              (assoc r :ms (Math/round (/ (- (System/nanoTime) t) 1e6))))))
              row {:removals n :values-each width :passes passes}]
          (report :r9 row)
          (x/oracle! "r9" (every? #(contains? % :checked) passes) "every pass answers its counts" row))))))

(defn- guarded [label f]
  (try (f) (catch Throwable e (reset! x/plan nil) (x/oracle! label false (str "case stopped: " (.getMessage e)) (pr-str e)))))

(defn main []
  (x/install-hooks!)
  (#'era4-races/install-declare-hooks!)
  (envelope/start!)
  (println "ERA9_BOUNDARY" (pr-str {:commit-boundary-allowed @(requiring-resolve 'triplex.gateway.removal-commit/may-turn-on)}))
  (case (System/getenv "ERA5_PHASE")
    "cases9" (do (guarded "u1" u1) (guarded "u2" u2) (guarded "u3" u3))
    "resweep9" (guarded "r9" r9))
  (println "ERA9_FINDINGS" (pr-str (frequencies @findings)))
  (println "ERA5_VIOLATIONS" (pr-str (frequencies (map :message @x/violations))))
  (doseq [v (take 8 @x/violations)] (println "ERA5_VIOLATION" (pr-str v)))
  (println "ERA5_SUMMARY" (pr-str {:oracles @x/oracles :violations (count @x/violations)}))
  (shutdown-agents)
  (System/exit 0))
