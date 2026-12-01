(ns era4-tickets
  "[DX-ERA9, A2] The three helpers of DX-ACT9's act9/tickets.clj that this option's in-process gates use (era4/races.clj
  gate (e), and through it the reviews' attack suites era5/attack5.clj to attack7.clj and cost5.clj), moved here so they
  run on the one branch, which does not hold the account-ticket line. Copied from act9/tickets.clj at 8ad6ede88 (DX-ACT9,
  `c2aa3d416`), unchanged but for this namespace: nothing of the account-ticket line's product code (TX2_ACCOUNT_TICKETS,
  main.clj `source-ticket!`) is here or needed. `after?` keeps its name and meaning: the derived writes name their account
  (`erasureAccounts`, the removal line's per-account ticket, DX-ERA2, on the one branch) unless ACT9_ARM=before.
  Loaded after wfix1/regression.clj, era2/gate.clj and era3/attack.clj."
  (:require [era2-gate :as g] [era3-attack :as x]))

(def arm (or (System/getenv "ACT9_ARM") "after"))
(def after? (= arm "after"))
(def tally (atom {}))
(defn bump! [& ks] (swap! tally update (vec ks) (fnil inc 0)))

(defn- doc-of [kind acct i]
  (case kind
    :frame (str "settlement-values-" acct ":answer:" i)
    :notice (str "settlement-notices-" acct ":recorded-notices:" i)
    :publish (str "lazy/account/releases/" acct "/" i)
    :delivery (str "receiver:" acct ":" i)))

(defn- recipient-checks! [rcp rconn label gone delivered]
  ;; the recipient: a removed value only in a delivery that landed (each was sent before or with the removal's start),
  ;; its own journal, and nowhere else
  (let [allowed (reduce (fn [m [v doc tx]] (update m v (fnil into #{}) [doc tx])) {} delivered)
        hits (g/foreign-copies rconn (into {} (for [[v _] gone] [v (get allowed v #{})])))]
    (x/oracle! label (empty? hits) "the recipient holds no removed value outside the deliveries that landed before the removal began"
               (take 5 hits))
    (bump! :recipient-copies-before-removal (count delivered))))
