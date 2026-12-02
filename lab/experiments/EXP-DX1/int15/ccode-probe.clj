;; OPUS-INT15: th1/full-idents.clj (the head copy, unchanged) followed by two lines printing the c-code form and its gensyms
;; [DX-TH1] Why: inventory stored-function identities with every installer namespace loaded.
;; Rejected: changing the historical main-only checks (their baselines depend on that load order).
(require 'triplex.gateway.main)
(require 'triplex.gateway.account-claims
         'triplex.gateway.commit
         'triplex.gateway.erase
         'triplex.gateway.general-prefetch
         'triplex.gateway.group
         'triplex.gateway.group-prepare
         'triplex.gateway.ha-shared
         'triplex.gateway.layout-replay
         'triplex.gateway.owner-layout
         'triplex.gateway.subject-create
         'triplex.gateway.subject-hints
         'triplex.gateway.subject-owners
         'triplex.gateway.subject-save
         '[clojure.data.json :as json])
(import '[java.nio.charset StandardCharsets]
        '[java.security MessageDigest])

(defn- identity-value [value]
  (cond
    (and (keyword? value) (some-> (namespace value) (.startsWith "triplex")))
    (str value)

    (and (string? value) (re-matches #"[0-9a-f]{64}" value))
    value

    (and (seq? value) (not (instance? clojure.lang.LazySeq value)))
    (let [bytes (.getBytes (pr-str value) StandardCharsets/UTF_8)
          digest (.digest (MessageDigest/getInstance "SHA-256") bytes)]
      (str "code:" (apply str (map #(format "%02x" %) digest))))))

(let [gateway-ns (sort (filter #(.startsWith (str %) "triplex.gateway.")
                               (map ns-name (all-ns))))
      identities (into (sorted-map)
                       (for [ns gateway-ns
                             [sym v] (ns-interns ns)
                             :let [identity (identity-value (var-get v))]
                             :when identity]
                         [(str ns "/" sym) identity]))]
  (println "DX-TH1_NAMESPACES" (json/write-str (map str gateway-ns)))
  (println "DX-TH1_IDENTS" (json/write-str identities)))
(shutdown-agents)

(println "INT15_CCODE_FORM" (pr-str triplex.gateway.layout-replay/c-code))
(println "INT15_CCODE_GENSYMS" (pr-str (sort (distinct (re-seq #"p[0-9]+__[0-9]+#" (pr-str triplex.gateway.layout-replay/c-code))))))
