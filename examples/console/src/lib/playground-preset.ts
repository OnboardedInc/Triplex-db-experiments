export function hasExampleAnswer(result?: {
  bindings?: readonly unknown[];
  rows?: readonly unknown[];
  count?: number;
  groups?: readonly unknown[];
}) {
  return Boolean(
    result &&
    (result.bindings?.length ||
      result.rows?.length ||
      (result.count ?? 0) > 0 ||
      result.groups?.length),
  );
}

// [DX-CON4] Why: only a settled, complete answer can rule out a preset.
// Rejected: treating missing data, a timeout or a partial page as an empty answer.
export function presetStatus(check: {
  isFetching: boolean;
  isError: boolean;
  data?: Parameters<typeof hasExampleAnswer>[0] & { complete?: boolean };
}) {
  if (check.isFetching) return "checking";
  if (check.isError || !check.data) return "unverified";
  if (hasExampleAnswer(check.data)) return "available";
  return check.data.complete === false ? "unverified" : "empty";
}
