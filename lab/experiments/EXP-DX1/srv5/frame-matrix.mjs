// [DX-SRV5] Why: a crossed experiment separates row cost from value size and includes old values absent from the
// estimate. Rejected: fitting one slope to whatever frames a release happens to pack.
export const frameMatrix = ["activation", "notice"].flatMap((kind) => [
  ...["assert", "retract"].flatMap((operation) =>
    [1, 4].flatMap((rows) => [64, 768].map((bytes) => ({ kind, operation, rows, bytes, holdout: false })))),
  { kind, operation: "retract", rows: 4, bytes: 4096, holdout: true },
  { kind, operation: "shrink", rows: 1, bytes: 4096, holdout: true },
]);

export function percentile(values, fraction) {
  if (values.length === 0) return null;
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
}

export function summary(values) {
  return { n: values.length, p50: percentile(values, 0.5), p99: percentile(values, 0.99), max: percentile(values, 1) };
}

export function calibrateFrames(points, cells) {
  const compare = (a, b) => ({
    rows: b.sdkRows.p50 - a.sdkRows.p50,
    kib: (b.wireBytes.p50 - a.wireBytes.p50) / 1024,
    us: (b.applyMs.p50 - a.applyMs.p50) * 1000,
  });
  const fits = [];
  for (const kind of ["activation", "notice"]) {
    const fitCells = cells.filter((cell) => cell.kind === kind && !cell.holdout);
    const slopes = fitCells.filter((cell) => cell.bytes === 64).map((small) => {
      const large = fitCells.find((cell) => cell.operation === small.operation && cell.rows === small.rows && cell.bytes === 768);
      const delta = compare(small, large);
      return { operation: small.operation, rows: small.rows,
        usPerKiB: delta.rows === 0 && delta.kib > 0 ? delta.us / delta.kib : null };
    });
    const validSlopes = slopes.flatMap((slope) => slope.usPerKiB === null ? [] : [slope.usPerKiB]);
    const kibUs = Math.max(0, percentile(validSlopes, 0.5) ?? 0);
    const rowSlopes = fitCells.filter((cell) => cell.rows === 1).map((few) => {
      const many = fitCells.find((cell) => cell.operation === few.operation && cell.rows === 4 && cell.bytes === few.bytes);
      const delta = compare(few, many);
      return delta.rows > 0 ? (delta.us - kibUs * delta.kib) / delta.rows : null;
    });
    const validRowSlopes = rowSlopes.filter((slope) => slope !== null);
    if (validSlopes.length !== 4 || validRowSlopes.length !== 4) {
      fits.push({ kind, slopes, reason: "row and byte contrasts were not independently observed" });
      continue;
    }
    const rowUs = Math.max(0, percentile(validRowSlopes, 0.5));
    const variableUs = (point) => rowUs * point.frame.rows + kibUs * point.frame.bytes / 1024;
    const kindPoints = points.filter((point) => point.shape.kind === kind);
    const training = kindPoints.filter((point) => !point.shape.holdout);
    const holdout = kindPoints.filter((point) => point.shape.holdout);
    // Fit a one-sided bound on the training observations. Leave the large retractions out of all fitting.
    const fixedUs = Math.max(0, ...training.map((point) => point.frame.applyMs * 1000 - variableUs(point)));
    const holdoutResidualUs = summary(holdout.map((point) => point.frame.applyMs * 1000 - fixedUs - variableUs(point)));
    const oldHoldoutResidualUs = summary(holdout.map((point) =>
      point.frame.applyMs * 1000 - (point.estimate.us + 70 * (point.frame.bytes - point.estimate.wire) / 1024)));
    fits.push({ kind, slopes, rowUs, kibUs, fixedUs, holdoutResidualUs, oldHoldoutResidualUs,
      supports70: validSlopes.every((slope) => slope >= 35 && slope <= 105) && oldHoldoutResidualUs.max <= 0 });
  }
  return fits;
}
