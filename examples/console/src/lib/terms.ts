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
    "Point live at a version so new typed saves that follow live use its rules.",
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
    "A field configured so its saved value can be removed on request. Later reads of that value, including reads of the past, show a removal marker.",
    "removal",
  ],
  "Both time axes": [
    "Compare when a value was true with what the database knew about that date.",
    "valid-time-and-record-time",
  ],
  Journal: [
    "See the saves that changed records, with their positions, times and actors.",
    "history",
  ],
  Configuration: [
    "See versions of the database rules and which version is published.",
    "entity-types-and-versions",
  ],
  Objects: [
    "The definitions saved in a version, such as its entity types and rules.",
    "entity-types-and-versions",
  ],
  Refs: [
    "Names that point to versions. A ref can move to a different version.",
    "entity-types-at-runtime",
  ],
  live: ["The version used for new typed saves that follow this ref.", "entity-types-at-runtime"],
  test: ["A ref used to try a version without changing live.", "entity-types-at-runtime"],
  "Ask your assistant": [
    "Use the same database tools through an assistant or try a request here.",
    "using-triplex-from-an-agent",
  ],
  "Ask across subjects": ["Find, count or compare records in one account.", "questions"],
  "Believed at": [
    "Choose a position or record time to see what the database knew at that point.",
    "valid-time-and-record-time",
  ],
  "Retracted at (position)": [
    "The position at which this stored row was withdrawn. A closed valid interval can remain in the record.",
    "history",
  ],
  "Create version": [
    "Save the definitions as a new version so they can be reviewed or published.",
    "entity-types-and-versions",
  ],
  "Publish version": [
    "Point live at this version so new typed saves that follow live use its rules.",
    "entity-types-and-versions",
  ],
  "Publish this version again": [
    "Point live back at this previously published version for new typed saves.",
    "entity-types-and-versions",
  ],
  account: [
    "A group of subjects and records in the same database. Each account has its own IDs.",
    "accounts",
  ],
} as const;
