// [DX-SUBJ1] Why: the new-type form and release tool validate the same schema keys.
// Rejected: using the fact-write pattern (it allows a digit after the slash).
export const releaseAttributeKey = /^:[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/;

export function subjectAttribute(field: string, namespace = "subject") {
  return `:${namespace}/${field}`;
}
