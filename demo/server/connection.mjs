// [DX-SUBJ1] Why: the rented benchmark still issues v1 metadata while the Console uses v2.
// Rejected: updating the benchmark producer (its frozen readers require a v1 file).
export function readReady(input) {
  const ready = JSON.parse(input);
  if (
    !ready?.workingCopy ||
    !["triplex-demo-ready/1", "triplex-demo-ready/2"].includes(ready.version) ||
    !Array.isArray(ready.roster)
  )
    throw new Error("The server is not ready on a working copy");

  const v1 = ready.version === "triplex-demo-ready/1";
  const roster = ready.roster.map((entry) => {
    const { account, namespace } = entry;
    const firstSubject = v1 ? entry.firstPerson : entry.firstSubject;
    const subjects = v1 ? entry.people : entry.subjects;
    if (
      typeof account !== "string" ||
      typeof namespace !== "string" ||
      !Number.isSafeInteger(firstSubject) ||
      firstSubject < 0 ||
      !Number.isSafeInteger(subjects) ||
      subjects < 0
    )
      throw new Error("Invalid subject roster in the server readiness file");
    return { account, namespace, firstSubject, subjects };
  });
  return { ...ready, roster };
}

export function connectionFromReady(ready, writeUrl, readUrl) {
  return {
    version: "triplex-demo-connection/2",
    kind: ready.kind,
    database: ready.database,
    scope: ready.scope,
    writeUrl,
    readUrl,
    workingCopy: ready.workingCopy === true,
    recordsAtBringUp: ready.recordsAtBringUp,
    headAtBringUp: ready.head,
    physicalTAtBringUp: ready.physicalT,
    sealed: ready.sealed,
    roster: ready.roster,
    // [DX-SUBJ1] Why: both archived layouts retain their original attribute keys.
    // Rejected: rewriting sealed data or exposing its old names as playground defaults.
    subjectAttributeNamespace: "person",
    clocks: ready.clocks ?? null,
    lastRecordedAtBringUp: ready.lastRecordedAt ?? null,
    loaderPositionRows: ready.loaderPositionRows === true,
    memory: ready.memory ?? null,
    pinnedReads: ready.pinnedReads ?? null,
    workingCopyMadeAt: ready.workingCopyMadeAt ?? null,
    readyAt: ready.startedAt ?? null,
    connectedAt: new Date().toISOString(),
  };
}
