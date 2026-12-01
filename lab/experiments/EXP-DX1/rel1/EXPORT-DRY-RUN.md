# DX-EXP1 integration export dry run

The exporter read `origin/exp/DX-INT1` at `ed0933c611b456f3f5bd24065433f08b763f3710`. It printed 108 diagnostic lines and exited 2. The empty destination was removable with `rmdir` and there was no inventory or staging directory. The complete redacted diagnostics and exit status are in the lab evidence folder under `DX-EXP1/dry-run.log` and `DX-EXP1/dry-run.status`.

| Rule | Count |
| --- | ---: |
| `credential` | 1 |
| `docs-include` | 19 |
| `docs-link` | 26 |
| `email` | 15 |
| `home-path` | 2 |
| `ipv4` | 2 |
| `missing-input` | 22 |
| `module-path` | 3 |
| `notice-missing` | 2 |
| `package-license` | 4 |
| `package-publication` | 3 |
| `runtime-path` | 3 |
| `script-path` | 6 |
| **Total** | **108** |

Counts are diagnostics. The two missing notices also appear as missing inputs and one causes a generated README link diagnostic. The current source has no tracked private-values dictionary. This run used the structural scan without an external dictionary.

## Builder list

1. **Restore upstream attribution.** Bring `NOTICE.md` and `licenses/TRIPLEX-MIT.txt` into the integration branch byte-for-byte from lab commit `c31efd127`. This also resolves the link from the generated README. The three package license files already match the reviewed MIT digest.
2. **Correct package metadata.** Add `"license": "UNLICENSED"` in `packages/datomic/package.json` and the `examples/{console,demo-mcp,playground}/package.json` files. Mark `packages/{core,http,testkit}/package.json` private and remove their registry publication configuration while retaining their MIT notices.
3. **Move portable playground build inputs.** Supply the six files named under `examples/playground/runtime/`. In `examples/playground/stack.ts:15–25`, point the launcher imports and config directory at them. In `examples/playground/cli.ts:8`, move the lab-grant dependency behind the lab entry point.
4. **Move the playground assets.** Retain the three UI files under `examples/playground/ui/` and update the read in `examples/playground/http.ts:110` to use that directory.
5. **Finish the release docs inventory.** Author `docs/{architecture,change-feed,console,local-api,pinned-reads,profile,publish,removal,sdk,settings}.md` and `docs/snippets/release/`. Point the 19 imports in `docs/{agents,getting-started,index}.md` at the retained snippets. Supply the release outputs runner named in the root package template, or update the pinned command to the reviewed runner's actual path.
6. **Resolve docs links from the release pages.** Update old routes in `docs/{agents,concepts,current-state,getting-started,roadmap,tools,troubleshooting}.md` to the retained pages. `docs/agents.md:14` also points to the generated full machine-readable docs. Bind that link to the verified release docs output or use a published URL once the approved site origin is known.
7. **Retarget the Markdown checker.** Change `scripts/check-markdown-code.mjs:103` to place the virtual consumers under the exported playground workspace so they resolve the built public exports.
8. **Trim scripts for omitted files.** In `examples/demo-mcp/package.json`, remove the `proof` and `prove` scripts and replace `gate:query` with a portable synthetic gate once its fixture is available. In `packages/core/package.json`, leave the two omitted benchmark and type-budget scripts on the lab side.
9. **Remove checkout-specific connection guidance.** In `examples/console/src/pages/about.tsx:139`, describe the active instance or its displayed state without a home-path fallback. In `examples/demo-mcp/src/mcp.ts:4`, describe the playground's temporary connection state.
10. **Resolve the gateway's two bind literals.** Review `packages/datomic/gateway/src/triplex/gateway/{ha_observer.clj:43,main.clj:925}` against the portable container profile. If an all-interface bind is required inside the container, record a narrow path/value exception with that reason. Use loopback where the gateway has no container-network consumers.
11. **Resolve illustrative identity and credential literals.** The 15 email matches are in `packages/core/test/Constraint.test.ts` and `packages/testkit/src/index.ts`. Substitute the generic fixture identity where address distinctness is immaterial. Where a case compares distinct values, use exact path/value exceptions for the reviewed synthetic addresses. `packages/datomic/test/question-reader.test.ts:74` contains a credential-shaped connection string. Assemble it at test runtime from the local fixture credentials so the test retains its original coverage.

The launcher, source build, private installation and release CI still require a complete candidate.
