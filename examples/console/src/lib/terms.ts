export const terms = {
  position: [
    "A position is the number of a save. Use it to read the database as it stood at that save.",
    "pinned-reads",
  ],
  "latest position": [
    "The number of the most recent save. Reads use it unless you choose an earlier position or record time.",
    "pinned-reads",
  ],
  "valid time": ["When a fact was true in the world it describes.", "valid-time-and-record-time"],
  "record time": [
    "When the database recorded a fact. Use it to see what was on record at an earlier time.",
    "valid-time-and-record-time",
  ],
  "reading as of": [
    "Choose when a fact was true and how far back to look in the saves.",
    "valid-time-and-record-time",
  ],
  "ID prefix": [
    "The beginning of an ID after the account, such as pl: for subjects. Records that share a prefix can be queried together.",
    "questions#kinds",
  ],
  "entity type": [
    "A named set of fields and rules for a record. Facts can also be saved without a type.",
    "entity-types-and-versions",
  ],
  version: [
    "A saved set of definitions and rules. Creating a new version keeps earlier versions available.",
    "entity-types-and-versions",
  ],
  publish: [
    "Select a version to use for new typed saves. Publishing leaves existing facts as they are.",
    "entity-types-and-versions",
  ],
  policy: [
    "A rule that calculates an answer for each subject in an account. A run reads facts at the position that selected the rule.",
    "entity-types-at-runtime#applying-a-policy-to-an-account",
  ],
  receipt: [
    "The confirmation of a save, including its position and record time.",
    "saves-and-receipts",
  ],
  retire: [
    "End a fact from now on. Earlier reads still show the value for the dates it was true.",
    "corrections-and-retirements",
  ],
  correct: [
    "Save a different value for a past date. An earlier record-time read can still show the old value.",
    "corrections-and-retirements",
  ],
  "change feed": [
    "Saves in position order. A program can remember its place and resume reading from there.",
    "change-feed",
  ],
  "protected field": [
    "A text field whose value can be removed on request. Later reads, including reads of the past, show a removal marker.",
    "removal",
  ],
  account: [
    "A group of subjects and records in the same database. Each account has its own IDs.",
    "concepts",
  ],
} as const;
