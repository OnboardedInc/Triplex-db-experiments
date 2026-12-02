// [DX-ERA3 ninth review, row 1 of the builder's section 0] What the one branch's SDK does with a claimed command's save
// that committed and was then answered 503: with the one branch's code (OutcomeUnknown) and with this line's
// (ErasureFrontierUnavailable). Copied into packages/datomic/test only for its run (era3/REVIEW-9.md).
import { expect, it, vi } from "vitest";
import { DatomicClient, DatomicHttpError } from "../src/DatomicClient.js";

const committed = {
  commandId: "edit",
  txId: "_tx/original",
  receipt: {
    status: "committed",
    operationId: "op-1",
    position: { t: "long", v: "2" },
    t: { t: "long", v: "1012" },
    recordedAt: { t: "double", v: 1001 },
  },
};
const input = {
  operationId: "op-1",
  attemptId: "a-1",
  sourceK: null,
  claims: [{ commandId: "edit", txId: "_tx/original", timestamp: 1000 }],
  position: 2,
  newIds: [],
  rows: [],
};

it.each([
  ["OutcomeUnknown", "the one branch's answer to a save whose SQL failure came after the commit"],
  ["ErasureFrontierUnavailable", "this line's answer to the same save"],
])("transactCommand, a committed save answered 503 %s (%s)", async (code) => {
  const client = new DatomicClient("http://localhost");
  vi.spyOn(client, "transact").mockRejectedValue(new DatomicHttpError(503, code, code));
  const lookup = vi.spyOn(client, "request").mockResolvedValue(committed);
  const outcome = await client.transactCommand("s2-test", input).then(
    (r) => `receipt ${JSON.stringify(r)}`,
    (e) => `thrown ${e?.code} ${e?.status}`,
  );
  console.log("ERA3_ROW1", code, outcome, "claim lookups", lookup.mock.calls.length);
  expect(typeof outcome).toBe("string");
});
