import type { Connection } from "./store.ts";

type Example = { sentence: string; description: string; input: Record<string, unknown> };

// [DX-CON4] Why: the sentence and runnable input travel together for each tool.
// Rejected: adapting the archived examples, which refer to records and fields absent here.
export function playgroundToolExamples(connection: Connection): Record<string, Example> {
  const playground = connection.playground;
  const first = connection.roster.find((account) => account.subjects > 0) ?? connection.roster[0];
  if (!playground || !first) return {};
  const account = first.account;
  const subject = first.firstSubject + (first.subjects > 2 ? 1 : 0);
  const entity = first.namespace + "pl:" + String(subject).padStart(8, "0");
  const who = `subject ${subject} of ${account}`;
  const note = ":subject/note";
  const at = new Date(playground.earlyAt ?? playground.validAt).toISOString();
  const date = at.slice(0, 10);
  const earlier = new Date(
    Math.min(playground.validAt - 1, Date.parse(at) + 86_400_000),
  ).toISOString();
  const root = { account, subject };
  const prefix = { prefix: "pl:", shape: "pl:{8 digits}" };
  const query = { find: ["?note"], where: [["?record", note, "?note"]] };
  const removal = playground.removalExample ?? { account, subject };
  const label = playground.policyRun?.label ?? "the loaded version";
  const attributes = [{ key: ":vehicle/plate", valueType: "text", required: true }];
  const subjects =
    subject < first.firstSubject + first.subjects - 1 ? [subject, subject + 1] : [subject];
  const example = (sentence: string, description: string, input: Example["input"] = {}) => ({
    sentence,
    description,
    input,
  });
  return {
    create_account: example(
      "Create the Field Team account with the key field-team.",
      "Registers a new account and returns its directory and receipt.",
      { account: "field-team", name: "Field Team" },
    ),
    create_subject: example(
      `Add a subject named Field Coordinator to ${account} with Active status.`,
      "Gives a new subject its next number in an existing account and returns its receipt.",
      { account, name: "Field Coordinator", status: "Active" },
    ),
    database_summary: example(
      "How many facts were loaded initially, how many subjects and accounts are there, and what is the head?",
      "Shows the size of this playground and where its latest save is.",
    ),
    list_accounts: example(
      "List the playground accounts and how many subjects each has.",
      "Lists each account and its subject numbers.",
    ),
    list_entity_types: example(
      "Which entity types are defined here?",
      "Lists the entity types in the published version, or in the loaded version before publication.",
      { includeLoaded: true },
    ),
    describe_entity_type: example(
      "What fields and rules does the Subject type define?",
      "Shows a type’s fields and rules in the selected version, with revision details for its definitions.",
      { name: "Subject", includeLoaded: true },
    ),
    define_entity_type: example(
      "Create and publish a version with a Vehicle type that requires a text plate.",
      "Creates a version with the given type. It publishes the version unless you ask to keep it for testing.",
      { name: "Vehicle", attributes },
    ),
    list_releases: example(
      "Show the versions the playground has loaded or published.",
      "Lists versions and their types. You can compare the definitions in two versions.",
    ),
    move_live: example(
      `Look up ${label} in the version list and publish it for new typed saves.`,
      "Selects the given version for new typed saves.",
      { versionId: playground.policyRun?.versionId },
    ),
    create_entity: example(
      `After publishing the Vehicle type, add a vehicle with plate DEMO-01 to ${account}.`,
      "Adds a record using a published type and returns the saved record and its receipt.",
      { account, type: "Vehicle", attributes: { ":vehicle/plate": "DEMO-01" } },
    ),
    list_entities: example(
      `List records explicitly saved with the Subject type in ${account}.`,
      "Lists records saved with the given type. The example subjects have facts without a type.",
      { account, type: "Subject" },
    ),
    read_entity: example(
      `Read the facts on the record ${entity}.`,
      "Reads one record’s facts and any type recorded on them.",
      { entity },
    ),
    find_subjects: example(
      `List up to five subjects in ${account} starting at ${subject}.`,
      "Finds subjects by number in an account.",
      { account, from: subject, count: 5 },
    ),
    read_subject: example(
      `Read the facts about ${who}.`,
      "Reads the facts about one subject at the selected date and position.",
      root,
    ),
    read_many_subjects: example(
      `Read subjects ${subjects.join(" and ")} of ${account} at the same position.`,
      "Reads up to sixteen subjects from the same account at one position.",
      { account, subjects },
    ),
    read_subject_at: example(
      `Compare the note for ${who} on ${date} with the note known now.`,
      "Compares what is true now with what was true on a chosen date and what was recorded about that date earlier.",
      { ...root, at, attribute: note },
    ),
    field_history: example(
      `Show the latest history rows for the note on ${who}.`,
      "Lists saved intervals for a field and the position at which each withdrawn row was retracted.",
      { entity, attribute: note },
    ),
    query: example(
      `Find the note recorded about ${who}.`,
      "Runs a Datalog query on one subject, a group of subjects or a set of named records.",
      { query, from: { subject: root } },
    ),
    save_facts: example(
      `Set the note on ${who} to Reviewed from now on.`,
      "Saves new values for one record and returns the receipt and the values read back.",
      { entity, changes: { [note]: "Reviewed" } },
    ),
    correct_past_value: example(
      `Record that the note on ${who} was Reviewed from ${earlier.slice(0, 10)}.`,
      "Sets a value for a past date and shows what was on record before and after the correction.",
      { entity, attribute: note, value: "Reviewed", validFrom: earlier },
    ),
    retire_fact: example(
      `Retire the note on ${who}.`,
      "Ends the current value of a field. Its earlier dates stay in the record.",
      { entity, attribute: note },
    ),
    change_feed: example(
      `Show the first saves for ${account}.`,
      "Lists saves in position order, including what changed and who saved it. To recover a receipt, give its command ID and optionally its account.",
      // [DX-CON5] Why: start at the seeded saves so newer writes in other accounts cannot empty this page.
      // Rejected: letting the sample start at the tail of the unfiltered database journal.
      { account, after: 0, limit: 5 },
    ),
    evaluate_derivation: example(
      `Find the note for ${who} and show which fact it came from.`,
      "Calculates a result from a subject’s facts and shows which facts it used.",
      { ...root, derivation: { name: "subject-note", query, identity: ["?note"] } },
    ),
    remove_on_request: example(
      `Remove the protected example value for subject ${removal.subject} of ${removal.account}.`,
      "Removes the protected example value and verifies that reads show a removal marker.",
      { account: removal.account, subject: removal.subject },
    ),
    list_kinds: example(
      `Which ID prefixes are in ${account} and what count or lower bound is available for each?`,
      "Lists prefixes and reports each count as exact or a lower bound.",
      { account },
    ),
    describe_kind: example(
      `What fields appear on subject records in ${account}?`,
      "Shows fields and sample values on records with the selected ID prefix.",
      { account, ...prefix },
    ),
    indexed_attributes: example(
      `Which fields on subject records in ${account} are indexed?`,
      "Shows which fields have lookups and which positions those lookups cover.",
      { account, kind: prefix },
    ),
    list_ids: example(
      `List the first five subject IDs in ${account}.`,
      "Lists or counts IDs that start with the chosen prefix.",
      { account, ...prefix, limit: 5 },
    ),
    ask_across_subjects: example(
      `Which subject records in ${account} have Active status at this position and date?`,
      "Lists, counts, groups, sorts or sums records with one ID prefix in an account at the selected position and date.",
      {
        account,
        kind: prefix,
        where: [{ attribute: ":subject/status", op: "eq", value: "Active" }],
        result: "list",
      },
    ),
  };
}
