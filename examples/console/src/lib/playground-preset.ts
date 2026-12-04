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
