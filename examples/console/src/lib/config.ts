// [DX-CON1] Reading the configuration through its tools: the types in the live release and each type's description.
import { useQueries } from "@tanstack/react-query";
import { callTool, type Answer } from "./api";
import { useTool } from "@/hooks/use-tool";
import { useConnection, useTools } from "./catalogue";
import type { DescribeType, ListReleases, ListTypes } from "./types";

export function useTypes() {
  const tools = useTools();
  const playground = useConnection().data?.playground;
  return useTool<ListTypes>(
    "list_entity_types",
    {
      includeLoaded:
        playground && tools.accepts("list_entity_types", "includeLoaded") ? true : undefined,
    },
    { enabled: tools.has("list_entity_types") },
  );
}

/** Every type of the live release, described; for the new-type sheet's checks and the Objects tab. */
export function useTypeInput() {
  const tools = useTools();
  const playground = useConnection().data?.playground;
  return playground && tools.accepts("describe_entity_type", "includeLoaded")
    ? { includeLoaded: true }
    : {};
}

export function useDescribedTypes(names: string[], enabled = true) {
  const ref = useTypeInput();
  return useQueries({
    queries: names.map((name) => {
      const input = { name, ...ref };
      return {
        queryKey: ["tool", "describe_entity_type", input],
        queryFn: () => callTool<DescribeType>("describe_entity_type", input),
        enabled,
        staleTime: 5_000,
      };
    }),
  }) as { data?: Answer<DescribeType>; isPending: boolean; isError: boolean; error: unknown }[];
}

export const VALUE_TYPES = [
  "text",
  "number",
  "integer",
  "int64",
  "boolean",
  "date",
  "instant",
  "enumOf",
  "ref",
] as const;
export const valueTypeWords: Record<string, string> = {
  text: "text",
  number: "number",
  integer: "integer",
  int64: "exact integer",
  boolean: "boolean",
  date: "date",
  instant: "instant",
  enumOf: "enum",
  ref: "ref",
};
const reservedAttributePrefix = /^:(_|tenant\/|triplex|f\/|db\/|console\/)/;
// [DX-SUBJ1] Why: Console forms follow the write guard for subject identity fields.
// Rejected: reserving the full subject namespace (it blocks editing a playground note).
export function isReservedAttribute(attribute: string) {
  return (
    attribute === ":subject/account" ||
    attribute === ":subject/member" ||
    reservedAttributePrefix.test(attribute)
  );
}
export const LOADER_PREFIXES = ["pl", "wk", "i9", "sec", "doc", "page", "directory"];
export const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** Release ID to label, for journal rows that name the release a write was pinned to. */
export function useReleaseLabels() {
  const tools = useTools();
  const q = useTool<ListReleases>(
    "list_releases",
    { limit: 50 },
    { enabled: tools.has("list_releases") },
  );
  return new Map((q.data?.releases ?? []).map((r) => [r.id, r.label]));
}
