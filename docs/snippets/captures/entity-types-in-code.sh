# Commands behind every output block on docs/entity-types-in-code.md, in page order.
# Run from the repository root. Nothing here talks to the playground: every example runs against
# the SDK's in-memory store, so the playground does not need to be running.
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$1"; }

# Attributes, Entity types, Typed helpers, Creating a version, Checked saves, Publishing a version,
# Saves the rules refuse, What a checked save checks, Checking values from outside your program,
# Pinning a version without enforcing it, Changing a rule, Publishing the next version,
# Publishing an earlier version again: one session, in page order.
# Regions: constructors, attribute-name, define, many, type-mistakes, assertion, handle, valid-from,
# nodes, commit, no-live, publish, save-run, refused, second-value, replace, untyped, unlisted,
# decode, revalidate, pin-only, create-run, diff, audit, publish-next, old-records, rollback, journal.
run docs/snippets/guide/entity-types-in-code-session.ts

# Entity types: the unique option (region unique).
run docs/snippets/guide/entity-types-in-code-unique.ts

# Typed helpers: what TypeScript reports for the two lines marked @ts-expect-error in the session
# file. The file is copied without those comments to a temporary folder and type-checked there.
T=$(mktemp -d) && ln -s "$PWD/node_modules" "$T/node_modules" \
  && grep -v '@ts-expect-error' docs/snippets/guide/entity-types-in-code-session.ts > "$T/session.ts" \
  && printf '{"extends":"%s/docs/snippets/tsconfig.json","include":[],"files":["session.ts"]}' "$PWD" > "$T/tsconfig.json" \
  && pnpm -s exec tsc --noEmit --pretty false -p "$T/tsconfig.json" | grep -o 'error TS.*'

# Publishing a version: two publishes at the same moment (region race), in its own session.
run docs/snippets/guide/entity-types-in-code-race.ts

# Several entity types in one version: its own session.
# Regions: both, conflict, partial, complete, dangling.
run docs/snippets/guide/entity-types-in-code-several.ts
