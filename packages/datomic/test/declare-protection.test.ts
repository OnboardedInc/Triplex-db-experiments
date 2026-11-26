import { expect, it, vi } from "vitest";
import { DatomicClient, DatomicHttpError } from "../src/DatomicClient.js";

// [DX-ERA6 ninth pass, the owner's decision (iii)] declareProtection is sealed unless `sealed` is false. A database
// keeps its seal for good, so a declaration that leaves `sealed` out on a database already protected unsealed is sent
// once more unsealed after 409 ProtectionPolicyMismatch; an explicit seal is never changed by the client.
const mismatch = () => new DatomicHttpError(409, "ProtectionPolicyMismatch", "The protected attribute policy is immutable");

const sent = (request: { mock: { calls: unknown[][] } }) => request.mock.calls.map((c) => [c[0], c[1], c[2]]);

it("declares a new database sealed by default", async () => {
  const client = new DatomicClient("http://localhost");
  const request = vi.spyOn(client, "request" as never).mockResolvedValue({ sealed: true } as never);
  await client.declareProtection("s2-x", [":p/secret"]);
  expect(sent(request)).toEqual([["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: true }]]);
});

it("declares unsealed only when asked", async () => {
  const client = new DatomicClient("http://localhost");
  const request = vi.spyOn(client, "request" as never).mockResolvedValue({ sealed: false } as never);
  await client.declareProtection("s2-x", [":p/secret"], false);
  expect(sent(request)).toEqual([["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: false }]]);
});

it("keeps an existing unsealed database working when the seal is left out", async () => {
  const client = new DatomicClient("http://localhost");
  const request = vi
    .spyOn(client, "request" as never)
    .mockRejectedValueOnce(mismatch() as never)
    .mockResolvedValueOnce({ sealed: false, warning: { code: "UnsealedProtection" } } as never);
  await expect(client.declareProtection("s2-x", [":p/secret"])).resolves.toEqual({ sealed: false, warning: { code: "UnsealedProtection" } });
  expect(sent(request)).toEqual([
    ["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: true }],
    ["POST", "/v2/db/s2-x/protection", { attributes: [":p/secret"], sealed: false }],
  ]);
});

it("never changes an explicit seal, and passes every other refusal through", async () => {
  const client = new DatomicClient("http://localhost");
  const request = vi.spyOn(client, "request" as never).mockRejectedValue(mismatch() as never);
  await expect(client.declareProtection("s2-x", [":p/secret"], true)).rejects.toMatchObject({ code: "ProtectionPolicyMismatch" });
  expect(sent(request)).toHaveLength(1);
  const other = new DatomicClient("http://localhost");
  const refused = vi
    .spyOn(other, "request" as never)
    .mockRejectedValue(new DatomicHttpError(409, "ProtectionNeedsSeal", "sealed only") as never);
  await expect(other.declareProtection("s2-x", [":p/secret"])).rejects.toMatchObject({ code: "ProtectionNeedsSeal" });
  expect(sent(refused)).toHaveLength(1);
});
