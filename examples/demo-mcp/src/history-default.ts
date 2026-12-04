type Row = {
  attribute: string;
  valid_from: number | null;
  valid_to: number | null;
  recorded_position: number;
  retracted_at: number | null;
  value_type?: string | null;
  value_string?: string | null;
  value_number?: string | number | null;
  value_boolean?: number | null;
  value_datetime?: number | null;
  value_json?: string | null;
};

// [DX-CON4] Why: compare two different values in the saved intervals for the same field.
// Rejected: using field names or row counts (a save can repeat or close the same value).
export function historyDefault(rows: readonly Row[], now: number) {
  const fields = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.retracted_at !== null) continue;
    const field = fields.get(row.attribute) ?? [];
    field.push(row);
    fields.set(row.attribute, field);
  }
  const value = (r: Row) =>
    JSON.stringify([
      r.value_type,
      r.value_string,
      r.value_number,
      r.value_boolean,
      r.value_datetime,
      r.value_json,
    ]);

  for (const [attribute, field] of [...fields].sort(([a], [b]) => a.localeCompare(b))) {
    const current = field.filter(
      (r) => (r.valid_from ?? -Infinity) <= now && (r.valid_to ?? Infinity) > now,
    );
    if (current.length !== 1) continue;
    const latest = current[0]!;
    const earlier = field
      .filter(
        (r) =>
          r.valid_from !== null &&
          r.valid_to !== null &&
          r.valid_from < r.valid_to &&
          r.valid_to <= (latest.valid_from ?? -Infinity) &&
          value(r) !== value(latest),
      )
      .sort((a, b) => b.valid_to! - a.valid_to!);
    const previous = earlier[0];
    if (previous) {
      return {
        attribute,
        validAt: previous.valid_from! + Math.floor((previous.valid_to! - previous.valid_from!) / 2),
        position: Math.max(0, latest.recorded_position - 1),
      };
    }
  }
  return undefined;
}
