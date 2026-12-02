(ns lr1r-common
  "[DX-LR1R] Helpers for the review's cases: real HTTP to a gateway on 127.0.0.1, waiting for a port, unloading a
  namespace (as a fresh process has it), and the state of every lazily resolved symbol."
  (:require [clojure.data.json :as json] [clojure.string :as str]))

(def lazy-syms
  "The 44 distinct symbols of the gateway's 75 requiring-resolve sites (grep on the pinned source; 34 and 62 before
  the save line's sixth pass joined the one branch), and the removal line's 61 (105 symbols in all; DX-ERA10's fix 2
  added the staging route's check)."
  '[datomic.config/prefetch-enabled? triplex.gateway.account-claims/account-for triplex.gateway.account-claims/apply-ids
    triplex.gateway.account-claims/check-ids! triplex.gateway.account-claims/find-claim triplex.gateway.account-claims/installing
    triplex.gateway.account-claims/on? triplex.gateway.account-claims/plain triplex.gateway.account-claims/route-data
    triplex.gateway.account-claims/route-plan triplex.gateway.account-claims/setting-t triplex.gateway.account-claims/stored-command
    triplex.gateway.account-claims/stored-ids triplex.gateway.account-claims/turn-on! triplex.gateway.at-least/await!
    ;; [DX-CAT2] The answer-path hook loads these only in the catalogue profile.
    triplex.gateway.attribute-catalogue/check-declaration! triplex.gateway.attribute-catalogue/check-restore-policy!
    triplex.gateway.attribute-catalogue/open-scope! triplex.gateway.attribute-catalogue/checkpoint!
    triplex.gateway.attribute-catalogue/native-ready
    triplex.gateway.attribute-catalogue/retire! triplex.gateway.attribute-catalogue/retire-locked!
    triplex.gateway.attribute-catalogue/retirement-ops! triplex.gateway.attribute-catalogue/pending-retirement
    triplex.gateway.attribute-catalogue/resume-retirement-locked!
    triplex.gateway.attribute-catalogue/ready triplex.gateway.attribute-catalogue/require-ready!
    triplex.gateway.catalogue-write/additions triplex.gateway.catalogue-write/close!
    triplex.gateway.catalogue-write/context triplex.gateway.catalogue-write/observe!
    triplex.gateway.catalogue-write/open! triplex.gateway.catalogue-write/routed! triplex.gateway.catalogue-write/stats
    triplex.gateway.failures/note! triplex.gateway.group/persisted-account triplex.gateway.import-bound/bound!
    triplex.gateway.import-bound/read-set! triplex.gateway.import-bound/removal-families triplex.gateway.key-pool/provision!
    triplex.gateway.key-pool/take-key-refilled! triplex.gateway.layout-replay/run! triplex.gateway.outcome/decided?
    triplex.gateway.outcome/fence! triplex.gateway.outcome/kind triplex.gateway.outcome/route-status triplex.gateway.outcome/unknown
    triplex.gateway.reply/commit-message triplex.gateway.reply/hidden triplex.gateway.reply/message
    triplex.gateway.subject-create/family-removed-at triplex.gateway.subject-create/record-families?
    triplex.gateway.subject-create/removed-creation?
    ;; [DX-INT8] The save line's sixth pass (on the one branch since 060ad0fdd) added these 10 sites' symbols. Their
    ;; namespaces are account-claims (the hook loads it) and commit, schema, predecessor (main requires them).
    triplex.gateway.account-claims/check-row-accounts! triplex.gateway.account-claims/close-window!
    triplex.gateway.account-claims/general-hash triplex.gateway.account-claims/guard!
    triplex.gateway.account-claims/unnamed-check! triplex.gateway.commit/code triplex.gateway.commit/load-profile
    triplex.gateway.commit/source-hash triplex.gateway.predecessor/enabled triplex.gateway.schema/attr
    ;; [DX-ERA6, the load hook's second commit] removal on request (this branch merged with b75d15488) added these 60
    ;; symbols: removal-commit, removal-repair and removal-ack (the hook loads them, last), removal-scope, main and
    ;; account-claims' encode (main loads removal-scope and itself; the hook loads account-claims).
    triplex.gateway.account-claims/encode triplex.gateway.main/connection triplex.gateway.main/db-uri
    triplex.gateway.main/connection-view triplex.gateway.main/connections
    triplex.gateway.removal-commit/catalogue-writer-profile triplex.gateway.removal-commit/catalogue-writer-required!
    triplex.gateway.removal-commit/catalogue-writable? triplex.gateway.removal-commit/ensure-catalogue-writer!
    triplex.gateway.removal-commit/writer-profile!
    triplex.gateway.removal-ack/acknowledged! triplex.gateway.removal-ack/journal
    triplex.gateway.removal-commit/*frame-input* triplex.gateway.removal-commit/*replay-rule*
    triplex.gateway.removal-commit/adopt-policy! triplex.gateway.removal-commit/after-refusal
    triplex.gateway.removal-commit/before-move-back! triplex.gateway.removal-commit/boundary-moved?
    triplex.gateway.removal-commit/check-restore-policy! triplex.gateway.removal-commit/stored-policy
    triplex.gateway.removal-commit/check-source! triplex.gateway.removal-commit/check-writes!
    triplex.gateway.removal-commit/clear-rows triplex.gateway.removal-commit/complete-pending!
    triplex.gateway.removal-commit/complete-stale! triplex.gateway.removal-commit/consistent?
    triplex.gateway.removal-commit/creation-removal triplex.gateway.removal-commit/decline-check!
    triplex.gateway.removal-commit/declined-keys triplex.gateway.removal-commit/declined-lookup-keys
    triplex.gateway.removal-commit/drop-copy-attributes! triplex.gateway.removal-commit/ensure-replay-rule!
    triplex.gateway.removal-commit/erase! triplex.gateway.removal-commit/log-cut
    triplex.gateway.removal-commit/may-turn-on triplex.gateway.removal-commit/protect!
    triplex.gateway.removal-commit/protection-sealed-only triplex.gateway.removal-commit/publish-for-read!
    triplex.gateway.removal-commit/rebuild! triplex.gateway.removal-commit/rebuild-log!
    triplex.gateway.removal-commit/reconcile! triplex.gateway.removal-commit/refuse-inconsistent!
    triplex.gateway.removal-commit/refuse-pending! triplex.gateway.removal-commit/replay-rule
    triplex.gateway.removal-commit/replay-rule-route! triplex.gateway.removal-commit/replay-rule?
    triplex.gateway.removal-commit/served triplex.gateway.removal-commit/stale-counter-ops
    triplex.gateway.removal-commit/staged-check!
    triplex.gateway.removal-commit/stamp-required! triplex.gateway.removal-commit/stamp-required-permitted
    triplex.gateway.removal-commit/recover-catalogue-policies!
    triplex.gateway.removal-commit/start-check! triplex.gateway.removal-commit/ticket-intent-ops
    triplex.gateway.removal-commit/turn-on! triplex.gateway.removal-commit/turn-on-replay-rule!
    triplex.gateway.removal-commit/typed-failure triplex.gateway.removal-commit/unsealed-declare!
    triplex.gateway.removal-repair/retire-log! triplex.gateway.removal-repair/shred-after-failure!
    triplex.gateway.removal-scope/add-entry-on triplex.gateway.removal-scope/bucket-guarded
    triplex.gateway.removal-scope/enabled triplex.gateway.removal-scope/ensure-ticket!
    triplex.gateway.removal-scope/entry-buckets triplex.gateway.removal-scope/entry-ops
    triplex.gateway.removal-scope/log-tries! triplex.gateway.removal-scope/per-account?
    triplex.gateway.removal-scope/selector-buckets triplex.gateway.removal-scope/verify-data!
    triplex.gateway.removal-scope/without-fence-ops])

(defn sym-state [s]
  (let [n (symbol (namespace s))]
    (cond (not (contains? (loaded-libs) n)) (if (find-ns n) :mid-load :not-loaded)
          :else (if-let [v (resolve s)] (if (.isBound ^clojure.lang.Var v) :bound :UNBOUND) :MISSING))))

(defn not-bound []
  (let [catalogue? (= "1" (System/getenv "TX2_ATTRIBUTE_CATALOGUE"))]
    (into (sorted-map)
          (keep (fn [s]
                  (when (or catalogue? (not (#{"triplex.gateway.attribute-catalogue" "triplex.gateway.catalogue-write"} (namespace s))))
                    (let [x (sym-state s)]
                      (when (not= x :bound) [(str s) x])))))
          lazy-syms)))

(defn unload! [n]
  (remove-ns n)
  (dosync (commute @#'clojure.core/*loaded-libs* disj n)))

(defn http
  "One request; {:status :type :code :body} or {:error class}. :body is the first 400 characters when not JSON."
  [method port path input]
  (try
    (let [c ^java.net.HttpURLConnection (.openConnection (java.net.URL. (str "http://127.0.0.1:" port path)))]
      (.setRequestMethod c method) (.setConnectTimeout c 2000) (.setReadTimeout c 30000)
      (when input
        (.setDoOutput c true) (.setRequestProperty c "Content-Type" "application/json")
        (with-open [o (.getOutputStream c)] (.write o (.getBytes (if (string? input) ^String input (json/write-str input)) "UTF-8"))))
      (let [status (.getResponseCode c)
            text (slurp (or (.getErrorStream c) (.getInputStream c)))
            parsed (try (json/read-str text) (catch Exception _ nil))]
        {:status status :type (.getContentType c) :code (when (map? parsed) (get parsed "code"))
         :message (when (map? parsed) (get parsed "message")) :json (when (map? parsed) parsed)
         :body (when-not (map? parsed) (subs text 0 (min 400 (count text))))}))
    (catch java.net.ConnectException _ {:error :refused})
    (catch Throwable t {:error (str (class t))})))

(defn wait-port [port ms]
  (let [end (+ (System/currentTimeMillis) ms)]
    (loop []
      (cond (try (with-open [_ (java.net.Socket. "127.0.0.1" (int port))] true) (catch Exception _ false)) true
            (> (System/currentTimeMillis) end) false
            :else (do (Thread/sleep 50) (recur))))))

(defn scope-wire [tag] (json/write-str ["triplex-scope-v1" "test" "lr1r" (str tag "-" (java.util.UUID/randomUUID)) 0]))

(defn summary [k m ok]
  (println k (pr-str (assoc m :ok (boolean ok))))
  (flush))
