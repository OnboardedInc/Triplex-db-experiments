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

(defn frame?
  "True when `text` starts with `row`'s canonical header, one marker character, then `[\"`, the row's position as 16
  digits and `\"`."
  [^String text row]
  (let [h (header row) p (:recorded_position row)]
    (boolean
      (when (and h (integer? p) (<= 0 p 9999999999999999))
        (let [n (.length h) digits (str p) digits (str (subs zeros (.length digits)) digits)]
          (and (>= (.length text) (+ n 20))
               (.startsWith text h)
               (.startsWith text "[\"" (int (inc n)))
               (.startsWith text digits (int (+ n 3)))
               (= \" (.charAt text (int (+ n 19))))))))))

(defn frame!
  "Refuses (400) a new row whose text's header or position frame is not its own (every mode)."
  [^String text row]
  (when-not (frame? text row)
    (codec/invalid "A row text's header must be its row's: identity, valid times, reference and position")))

(defn same-value?
  "Equal after the gateway's decoding: two integers exactly, two numbers as the double they denote (raw bits, so -0.0
  and 0.0 differ), anything else by equality."
  [a b]
  (if (and (number? a) (number? b))
    (if (and (integer? a) (integer? b))
      (== a b)
      (== (Double/doubleToRawLongBits (double a)) (Double/doubleToRawLongBits (double b))))
    (= a b)))

(defn decoded
  "A text's 17 columns decoded as every gateway reader decodes them (lean/decode); nil when it does not decode."
  [^String text]
  (try (let [values (slim/row-columns text)] (when (sequential? values) (decode-columns values false)))
       (catch Exception _ nil)))

(defn same-row?
  "The text decodes to the row in every one of its 17 columns."
  [^String text row]
  (let [d (decoded text)]
    (boolean (and d (every? #(same-value? (get row %) (get d %)) lean/columns)))))

(defn rows-mode!
  "Rows mode: each new row's text, when one is sent, must be its row (frame and every column)."
  [input rows new-ids]
  (let [texts (get input "rowTexts")]
    (when (map? texts)
      (doseq [row rows
              :let [id (:id row)]
              :when (and (string? id) (contains? new-ids id))
              :let [text (get texts id)]
              :when (string? text)]
        (frame! text row)
        (when-not (same-row? text row)
          (codec/invalid "A row text must decode to the row sent beside it"))))))
