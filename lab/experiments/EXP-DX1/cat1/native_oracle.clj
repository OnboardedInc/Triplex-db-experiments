(ns catalogue-oracle
  (:require [clojure.data.json :as json]
            [clojure.string :as str]
            [datomic.api :as d])
  (:import [java.io ByteArrayInputStream]
           [java.nio ByteBuffer]
           [java.util Base64]
           [java.util.zip InflaterInputStream]))

;; [DX-CAT2] Why: decode observed EAVT row bytes independently of the writer, including private storage encodings.
;; Rejected: reading the plan's field list or calling the gateway's row decoder (both can repeat the same mistake).
(defn field [^String text]
  (when-not (= \2 (.charAt text 0))
    (throw (ex-info "Unexpected row layout" {:version (.charAt text 0)})))
  (let [id-end (+ 5 (Integer/parseInt (subs text 1 5) 16))
        ref-length (Integer/parseInt (subs text (+ id-end 32) (+ id-end 36)) 16)
        body (subs text (+ id-end 37 ref-length))]
    (cond
      (str/starts-with? body "Z1")
      (let [size (Integer/parseInt (subs body 2 10) 16)
            compressed (.decode (Base64/getDecoder) (subs body 10))]
        (with-open [stream (InflaterInputStream. (ByteArrayInputStream. compressed))]
          (let [bytes (.readNBytes stream (inc (* size 2)))
                chars (char-array size)]
            (when-not (= (* size 2) (alength bytes)) (throw (ex-info "Compressed row length differed" {})))
            (.get (.asCharBuffer (ByteBuffer/wrap bytes)) chars)
            (nth (json/read-str (String. chars)) 3))))

      (.startsWith body "!1" 19)
      (let [mask (Integer/parseInt (subs body 21 25) 16)
            values (json/read-str (subs body 25))]
        (when-not (bit-test mask 1) (throw (ex-info "Packed row has no field" {})))
        (nth values (if (bit-test mask 0) 1 0)))

      :else (nth (json/read-str body) 3))))

(defn same! [label expected actual]
  (when-not (= expected actual)
    (throw (ex-info (str label " differed") {:expected expected :actual actual}))))

(defn compare-cut! [label db declared expected]
  (let [history (d/history db)
        eligible (fn [name] (and (string? name) (not-empty name) (not (str/starts-with? name ":_tx/")) (not (contains? declared name))))
        ;; [DX-CAT2] Why: the first name and row must share a transaction. Rejected: set equality alone (a later repair could hide a gap).
        births (reduce (fn [by-name datom]
                         (let [name (field (:v datom)) tx (:tx datom)]
                           (if (eligible name) (update by-name name (fnil min tx) tx) by-name)))
                       {} (filter :added (d/datoms history :aevt :triplex.entity/row)))
        names (set (keys births))
        catalogue (d/entid db :triplex.catalog/ready)
        values (set (map :v (d/datoms db :eavt catalogue :triplex.catalog/seen)))
        assertions (filter :added (d/datoms history :aevt :triplex.catalog/seen))]
    (when (some? expected) (same! (str label " logical history") expected names))
    (same! (str label " catalogue and history") names values)
    (same! (str label " one physical assertion per name") (zipmap names (repeat 1)) (frequencies (map :v assertions)))
    (same! (str label " first rows and membership in the same transactions") births (into {} (map (juxt :v :tx)) assertions))
    (println "DX-CAT2 cut" label "basis" (or (d/as-of-t db) (d/basis-t db)) "names" (count values))))
