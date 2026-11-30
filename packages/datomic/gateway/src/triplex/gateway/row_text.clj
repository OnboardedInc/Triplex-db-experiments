(ns triplex.gateway.row-text
  "[DX-RT1] The stored row text must be the row the gateway checked (S5 sixth review, R6-1 and R6-3).

  Every check before a save is stored (privacy and sealing, the frame checks, the account checks, fact-map) reads the
  decoded row. What is stored is the client's row text. So a new row's text is refused (400, nothing stored) unless:
  - every mode: its header is the checked row's own header, character for character: version 2, the ID's length and
    the ID, the 16 hex characters of `valid_from` and of `valid_to` (16 dashes when it has none), the reference
    region's length and the region (the row's `value_string` for a reference row, empty for any other); then one
    marker character (not compared: the gateway never reads it, and its own fixture encoder writes `-` where the SDK
    writes `P`); then `[\"`, the row's position as 16 digits and `\"`, where the commit function writes the final
    position (storage.clj `offset`);
  - rows mode (`rows` decoded, `rowTexts` stored): the text's body, decoded as the gateway decodes every stored text
    (`lean` columns), equals the decoded row in all 17 columns. Retraction columns are not compared: a text never
    carries them (a born-retired row's text has them null). Numbers compare as the double they denote, two integers
    exactly. In the text modes the row IS the text's decoding, so only the header part applies.

  Loaded lazily (requiring-resolve from storage/input-rows), after every namespace whose stored code is compared: a
  new form in storage.clj would renumber the generated names of namespaces loaded after it (index-hints)."
  (:require [triplex.gateway.codec :as codec] [triplex.gateway.lean :as lean] [triplex.gateway.slim :as slim]))

(set! *warn-on-reflection* true)

(def ^:private decode-columns @#'lean/decode-columns)
(def ^:private zeros "0000000000000000")

(defn- hex4 ^String [^long n]
  (let [s (Long/toHexString n)] (if (< (.length s) 4) (str (subs "0000" (.length s)) s) s)))
(defn- bits16 ^String [x]
  (let [s (Long/toHexString (Double/doubleToRawLongBits (double x)))] (str (subs zeros (.length s)) s)))

(defn header
  "The canonical header of a checked row, up to and including its reference region (the SDK's rowText.ts `encode` and
  the gateway's selftest/row-text write exactly this); nil when the row cannot have one."
  ^String [row]
  (let [id (:id row) from (:valid_from row) to (:valid_to row)
        ref (if (= "ref" (:value_type row)) (:value_string row) "")]
    (when (and (string? id) (number? from) (or (nil? to) (number? to)) (string? ref))
      (str "2" (hex4 (.length ^String id)) id (bits16 from) (if (nil? to) "----------------" (bits16 to))
           (hex4 (.length ^String ref)) ref))))

(defn body-shape
  "The top-level shape of the JSON array that starts at `from` and must end the text: [element count, start and end of
  element 6] when the text from `from` is `[`, top-level elements and the matching `]` as its last character; nil
  otherwise. A string-aware bracket scan (no second parse): the decode that follows proves the array is JSON."
  [^String text ^long from]
  (let [n (.length text)]
    (when (and (< from n) (= \[ (.charAt text (int from))))
      (loop [i (inc from) depth 1 in-string false escaped false elements 0 started false e6-start -1 e6-end -1]
        (if (>= i n)
          nil
          (let [c (.charAt text (int i))]
            (cond
              in-string (recur (inc i) depth (or escaped (not= c \")) (and (not escaped) (= c \\))
                               elements started e6-start e6-end)
              (= c \") (let [new (not started)]
                          (recur (inc i) depth true false (if (and new (= depth 1)) (inc elements) elements) true
                                 (if (and new (= depth 1) (= elements 6)) i e6-start) e6-end))
              (or (= c \[) (= c \{)) (let [new (and (= depth 1) (not started))]
                                       (recur (inc i) (inc depth) false false (if new (inc elements) elements) true
                                              (if (and new (= elements 6)) i e6-start) e6-end))
              (or (= c \]) (= c \})) (let [d (dec depth)]
                                       (if (zero? d)
                                         (when (= i (dec n))
                                           [elements e6-start (if (and (>= e6-start 0) (neg? e6-end)) i e6-end)])
                                         (recur (inc i) d false false elements started e6-start e6-end)))
              (and (= c \,) (= depth 1)) (recur (inc i) depth false false elements false e6-start
                                                (if (and (>= e6-start 0) (neg? e6-end)) i e6-end))
              (Character/isWhitespace c) (recur (inc i) depth false false elements started e6-start e6-end)
              :else (let [new (and (= depth 1) (not started))]
                      (recur (inc i) depth false false (if new (inc elements) elements) true
                             (if (and new (= elements 6)) i e6-start) e6-end)))))))))

(defn frame?
  "True when `text` is, character for character where the SDK's encoder (rowText.ts `encode`) is fixed: `row`'s
  canonical header; the marker the SDK writes (`P` on a `:_tx/position` row, `-` on any other); `[\"`, the row's
  position as 16 digits and `\"`; and then the rest of exactly one JSON array of 17 top-level elements, the last
  character of the text. A `:_tx/position` row's payload (element 6) is `null`, as the SDK writes it. [DX-RT1, review
  R1-2] Before, nothing after the position or the marker was compared: a row after the array was stored and served by
  reach, and an 18th column or another marker stopped the SDK's feed reader."
  [^String text row]
  (let [h (header row) p (:recorded_position row)]
    (boolean
      (when (and h (integer? p) (<= 0 p 9999999999999999))
        (let [n (.length h) digits (str p) digits (str (subs zeros (.length digits)) digits)
              position? (= ":_tx/position" (:attribute row))]
          (and (>= (.length text) (+ n 20))
               (.startsWith text h)
               (= (if position? \P \-) (.charAt text (int n)))
               (.startsWith text "[\"" (int (inc n)))
               (.startsWith text digits (int (+ n 3)))
               (= \" (.charAt text (int (+ n 19))))
               (when-let [[elements e6-start e6-end] (body-shape text (inc n))]
                 (and (= 17 elements)
                      (or (not position?) (= "null" (.trim ^String (subs text (int e6-start) (int e6-end)))))))))))))

(defn frame!
  "Refuses (400) a new row whose text is not its own frame (every mode): header, marker, position, one 17-element array
  and nothing after it."
  [^String text row]
  (when-not (frame? text row)
    (codec/invalid "A row text must be its row's: header, marker, position and one 17-column array with nothing after it")))

(defn- neg-zero? [x] (and (instance? Double x) (= Long/MIN_VALUE (Double/doubleToRawLongBits (double x)))))
(defn- exact ^java.math.BigDecimal [x]
  (cond (instance? java.math.BigDecimal x) x
        (or (instance? Double x) (instance? Float x)) (java.math.BigDecimal. (double x))
        :else (java.math.BigDecimal. (biginteger x))))

(defn same-value?
  "Equal as the JSON readers read them. Two doubles by their raw bits (so -0.0 and 0.0 differ); any other two numbers by
  their exact values ([DX-RT1, review R1-6]: a text spelling 9007199254740993 beside the row's 9007199254740992.0 is
  not equal, since the read route keeps the integer); anything else by equality."
  [a b]
  (if (and (number? a) (number? b))
    (if (and (instance? Double a) (instance? Double b))
      (== (Double/doubleToRawLongBits (double a)) (Double/doubleToRawLongBits (double b)))
      (and (= (neg-zero? a) (neg-zero? b)) (zero? (.compareTo (exact a) (exact b)))))
    (= a b)))

(defn decoded
  "A text's 17 columns decoded as every gateway reader decodes them (lean/decode); nil when it does not decode."
  [^String text]
  (try (let [values (slim/row-columns text)] (when (sequential? values) (decode-columns values false)))
       (catch Exception _ nil)))

(def ^:private double-columns #{:value_number :value_boolean :value_datetime :recorded_at :valid_from :valid_to})

(defn same-row?
  "The text decodes to the row in every one of its 17 columns. `wire` is the row as sent (tagged values as the request's
  JSON reader read them): a double column is compared with the number the request spelled, not only the double it
  denotes."
  ([^String text row] (same-row? text row nil))
  ([^String text row wire]
   (let [d (decoded text)]
     (boolean
       (and d (every? (fn [c]
                        (let [tagged (get wire (name c))
                              v (if (and (double-columns c) (map? tagged) (= "double" (get tagged "t")) (number? (get tagged "v")))
                                  (get tagged "v") (get row c))]
                          (same-value? v (get d c))))
                      lean/columns))))))

(defn rows-mode!
  "Rows mode: each new row's text, when one is sent, must be its row (frame and every column)."
  [input rows new-ids]
  (let [texts (get input "rowTexts")]
    (when (map? texts)
      (let [wires (into {} (keep (fn [w] (let [id (get-in w ["id" "v"])] (when (string? id) [id w])))) (get input "rows"))]
        (doseq [row rows
                :let [id (:id row)]
                :when (and (string? id) (contains? new-ids id))
                :let [text (get texts id)]
                :when (string? text)]
          (frame! text row)
          (when-not (same-row? text row (get wires id))
            (codec/invalid "A row text must decode to the row sent beside it")))))))
