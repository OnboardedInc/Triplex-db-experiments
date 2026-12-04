import { attrs, editable } from "./fixture.ts";

type Schema = {
  type: "object" | "string" | "integer";
  description?: string;
  properties?: Record<string, Schema>;
  required?: readonly string[];
  anyOf?: readonly { required: readonly string[] }[];
  enum?: readonly string[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minProperties?: number;
  pattern?: string;
  additionalProperties?: false;
};
const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const text = (maxLength: number): Schema => ({ type: "string", minLength: 1, maxLength });
const int = (minimum: number, maximum = Number.MAX_SAFE_INTEGER): Schema => ({
  type: "integer",
  minimum,
  maximum,
});
const accountId = text(64);
const subject = { accountId, subjectId: text(96) };
const position = int(0);
const commandId: Schema = { ...text(100), pattern: "^[A-Za-z0-9:_-]+$" };
const state: Schema = { type: "string", enum: ["Active", "Review"] };
const changes: Schema = {
  ...object(
    {
      [attrs.role]: text(160),
      [attrs.status]: state,
      [attrs.note]: text(500),
    },
    [],
  ),
  minProperties: 1,
};
const save = object({ ...subject, commandId, expectedPosition: position, changes });

type Definition = {
  title: string;
  description: string;
  schema: Schema;
  effect?: "write" | "remove";
};
export const actions = {
  accounts: {
    title: "Accounts",
    description:
      "List live playground accounts and subject counts, with fixture dates and native query examples.",
    schema: object({}),
  },
  subjects: {
    title: "Subjects",
    description: "List subjects in an account with a numeric offset.",
    schema: object({ accountId, offset: position, limit: int(1, 200) }, ["accountId"]),
  },
  current: {
    title: "Read current",
    description:
      "Read a subject's values at a fresh recorded position and the demo's current business time.",
    schema: object(subject),
  },
  earlier: {
    title: "Read earlier",
    description: "Read an exact earlier cut and compare it to current values.",
    schema: object({ ...subject, position, validAt: position }, ["accountId", "subjectId"]),
  },
  history: {
    title: "Subject journal",
    description:
      "Page through one subject's transactions, newest first. Pass both cursor fields on the next page.",
    schema: object({ ...subject, snapshotPosition: position, beforePosition: position }, [
      "accountId",
      "subjectId",
    ]),
  },
  feed: {
    title: "Change feed",
    description:
      "Poll the ordered Datomic log. Pass nextT as fromT to resume. T is an inclusive native tick, encoded as decimal text.",
    schema: object(
      {
        fromT: { ...text(19), pattern: "^(0|[1-9][0-9]*)$" },
        waitMs: int(0, 2000),
      },
      [],
    ),
  },
  save: {
    effect: "write",
    title: "Save fields",
    description:
      "Atomically edit a subject at the observed position. Resend the exact request with the same commandId to recover the receipt.",
    schema: save,
  },
  duplicate: {
    effect: "write",
    title: "Replay same save",
    description:
      "Submit the same save request twice and return both receipts. The second request reuses the first transaction.",
    schema: save,
  },
  publish: {
    effect: "write",
    title: "Apply policy to account",
    description:
      "Select a policy for the account and store one answer per subject. Every answer in a policy run is calculated from the facts at the policy activation position (activationPosition), including answers stored later. Each stored batch has its own write position. Poll the release tool using policyRunId to follow answer writes. Publishing a configuration version only selects it for new saves and calculates nothing.",
    schema: object({
      ...subject,
      label: { ...text(80), description: "Policy name" },
      reviewStatus: { ...state, description: "Flag subjects with this status" },
    }),
  },
  release: {
    title: "Policy run progress",
    description:
      "Read answer-writing progress and the selected subject's stored answer when available. Use policyRunId from the Apply policy to account reply. releaseId is also accepted.",
    schema: {
      ...object(
        {
          ...subject,
          policyRunId: { ...text(140), description: "Policy run ID (preferred)" },
          releaseId: { ...text(140), description: "Policy run ID (compatibility alias)" },
        },
        ["accountId", "subjectId"],
      ),
      anyOf: [{ required: ["policyRunId"] }, { required: ["releaseId"] }],
    },
  },
  erase: {
    effect: "remove",
    title: "Remove the protected example",
    description:
      "Remove the invented protected value listed in accounts.removalExample and read its marker at the original cut.",
    schema: object({ ...subject, expectedPosition: position }, ["accountId", "subjectId"]),
  },
  native: {
    title: "Run Datomic Datalog",
    description:
      "Read-only vector or map EDN in the documented gateway query grammar. Default basis is a fresh exact position.",
    schema: object({ query: text(8000), position }, ["query"]),
  },
  load: {
    effect: "write",
    title: "Run laptop load",
    description:
      "Run a bounded read/write exercise and return observed p50 and p99. Saves target a dedicated synthetic subject.",
    schema: object({
      savesPerSecond: int(0, 8),
      readsPerSecond: int(0, 20),
      seconds: int(1, 8),
    }),
  },
} satisfies Record<string, Definition>;

export type Action = keyof typeof actions;
export type Payload = {
  accountId?: string;
  subjectId?: string;
  commandId?: string;
  offset?: number;
  limit?: number;
  expectedPosition?: number;
  changes?: Partial<Record<(typeof editable)[number], string>>;
  position?: number;
  validAt?: number;
  snapshotPosition?: number;
  beforePosition?: number;
  fromT?: string;
  waitMs?: number;
  label?: string;
  reviewStatus?: string;
  policyRunId?: string;
  releaseId?: string;
  query?: string;
  savesPerSecond?: number;
  readsPerSecond?: number;
  seconds?: number;
};
export class ActionError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function ownsAction(name: string): name is Action {
  return Object.hasOwn(actions, name);
}

function validate(schema: Schema, value: unknown, path: string): void {
  const invalid = () => {
    throw new ActionError(400, "InvalidInput", `Invalid ${path}`);
  };
  if (schema.type === "string") {
    if (
      typeof value !== "string" ||
      value.length < (schema.minLength ?? 0) ||
      value.length > (schema.maxLength ?? Infinity) ||
      (schema.pattern && !new RegExp(schema.pattern).test(value)) ||
      (schema.enum && !schema.enum.includes(value))
    )
      invalid();
    return;
  }
  if (schema.type === "integer") {
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < (schema.minimum ?? -Infinity) ||
      value > (schema.maximum ?? Infinity)
    )
      invalid();
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const obj = value as Record<string, unknown>;
  const properties = schema.properties!;
  if (
    schema.required?.some((key) => !Object.hasOwn(obj, key)) ||
    Object.keys(obj).length < (schema.minProperties ?? 0)
  )
    invalid();
  for (const [key, field] of Object.entries(obj)) {
    if (!Object.hasOwn(properties, key)) invalid();
    validate(properties[key]!, field, path + "." + key);
  }
}

export function inputFor(action: Action, value: unknown): Payload {
  validate(actions[action].schema, value, "request");
  const input = value as Payload;
  // [DX-LBL1] Why: either ID spelling selects the same run. Rejected: silently picking one when the IDs disagree.
  if (action === "release") {
    const { policyRunId, releaseId } = input;
    if (policyRunId === undefined && releaseId === undefined)
      throw new ActionError(400, "InvalidInput", "Give a policy run ID (policyRunId)");
    if (policyRunId !== undefined && releaseId !== undefined && policyRunId !== releaseId)
      throw new ActionError(400, "InvalidInput", "policyRunId and releaseId must match");
  }
  return input;
}

export type Timing = {
  totalMs: number;
  clientMs: number | null;
  gatewayMs: number | null;
  transactorMs: number | null;
  storageMs: number | null;
  peerWaitMs: number | null;
  traceId: string | null;
};
export type Result = {
  records?: readonly unknown[];
  receipt?: unknown;
  position?: number;
  [key: string]: unknown;
};
export type Reply = {
  records: readonly unknown[];
  receipt: unknown;
  position: number | null;
  timings: Timing;
  ok: boolean;
  error?: { code: string; message: string };
  [key: string]: unknown;
};
export type Invoke = (name: Action, input: unknown) => Promise<{ status: number; reply: Reply }>;

export const outputSchema = {
  type: "object",
  required: ["ok", "records", "receipt", "position", "timings"],
  properties: {
    ok: { type: "boolean" },
    records: { type: "array", items: {} },
    receipt: {
      type: ["object", "null"],
      properties: {
        txId: { type: "string" },
        position: { type: "integer", minimum: 0 },
        recordedAt: { type: "number" },
        commandId: { type: "string" },
      },
    },
    position: { type: ["integer", "null"], minimum: 0 },
    policyRunId: { type: "string", description: "Policy run ID" },
    activationPosition: { type: "integer", minimum: 0, description: "Policy activation position" },
    lastAnswerWritePosition: {
      type: ["integer", "null"],
      minimum: 0,
      description: "Last answer write position. Null until an answer batch is stored.",
    },
    timings: {
      type: "object",
      required: [
        "totalMs",
        "traceId",
        "clientMs",
        "gatewayMs",
        "peerWaitMs",
        "transactorMs",
        "storageMs",
      ],
      properties: {
        totalMs: { type: "number", minimum: 0 },
        traceId: { type: ["string", "null"] },
        ...Object.fromEntries(
          ["clientMs", "gatewayMs", "peerWaitMs", "transactorMs", "storageMs"].map((key) => [
            key,
            { type: ["number", "null"], minimum: 0 },
          ]),
        ),
      },
    },
    error: {
      type: "object",
      properties: { code: { type: "string" }, message: { type: "string" } },
    },
  },
};

export function openapi() {
  return {
    openapi: "3.1.0",
    info: { title: "Triplex playground", version: "0.1.0" },
    paths: Object.fromEntries(
      Object.entries(actions).map(([name, action]) => [
        `/api/${name}`,
        {
          post: {
            operationId: name,
            summary: action.title,
            description: action.description,
            requestBody: {
              required: true,
              content: { "application/json": { schema: action.schema } },
            },
            responses: Object.fromEntries(
              Object.entries({
                200: "Action result",
                400: "Invalid input or query",
                403: "Origin refused",
                413: "Request too large",
                415: "Unsupported content type",
                404: "Not found",
                409: "Conflict",
                503: "Unavailable",
                500: "Unexpected error",
              }).map(([status, description]) => [
                status,
                {
                  description,
                  content: {
                    "application/json": { schema: { $ref: "#/components/schemas/Reply" } },
                  },
                },
              ]),
            ),
          },
        },
      ]),
    ),
    components: { schemas: { Reply: outputSchema } },
  };
}
