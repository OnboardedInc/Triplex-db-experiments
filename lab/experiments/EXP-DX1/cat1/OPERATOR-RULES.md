# Attribute catalogue operator rules

1. Keep the removal authority outside the data backups. Keep its current records when restoring data.
2. Stop all writers before an offline restore, a copy, or a promotion that could lose writes.
3. Open the restored or copied database with a fresh `TX2_ATTRIBUTE_CATALOGUE_INCARNATION`.
   Set the same value on every gateway for that database. Keep the value across ordinary restarts.
4. Run the removal restore procedure using the verified authority for the same native database.
   The restore reinstates the policy and replays removals. It retires catalogue admission before replay.
   Reading, saving and removing can continue after restore. Saves stop recording new catalogue names,
   and new protection declarations return `ProtectionCatalogueNotReady`.
5. Before starting gateways with `TX2_ATTRIBUTE_CATALOGUE` off, retire admission through a gateway
   with `TX2_ATTRIBUTE_CATALOGUE=1`. Send `POST /v1/db/{db}/catalogue-retire` with `{}` and wait
   for HTTP 200 if retirement has not already completed. Reconnect any option-off gateway that
   already opened the database.

A restore can keep the same native database ID and enough history to satisfy the previous checkpoint.
Use a fresh incarnation even when the restored database looks current. It does not restore admission.
New declarations need coverage to be established under the new incarnation.

See the [removal restore procedure](../era2/REMOVAL-PER-ACCOUNT.md#205-the-restore-procedure).
