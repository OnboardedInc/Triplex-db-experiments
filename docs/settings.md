# Playground startup settings

Set the ports, fixture and memory when you start the playground. The playground API and the read and write gateways listen on loopback, the network interface that accepts requests from the same machine. [Getting started](/getting-started)

| Setting                         | Default | What it changes                                                                                                                                |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port`                        | `4186`  | Local API and playground page port                                                                                                             |
| `--write-port`                  | `8486`  | Write gateway port                                                                                                                             |
| `--read-port`                   | `8487`  | Read gateway port                                                                                                                              |
| `--memory-scale`                | `1`     | Laptop stack memory multiplier. Accepts `1`, `2` or `4`.                                                                                       |
| `--larger`                      | Off     | Generates a larger version of the invented small fixture.                                                                                      |
| `--tier`                        | `small` | Selects a fixture by name. Any other tier needs an external data source.                                                                       |
| `--data`, `PLAYGROUND_DATA_URL` | Unset   | External fixture source for a tier other than `small`. `--data` takes precedence.                                                              |
| `--replay`                      | Off     | With a compatible `full` bundle, loads the fixture by applying its saved changes in order. The launcher also detects the replay bundle format. |
| `PLAYGROUND_PNPM_STORE`         | Unset   | Package store directory for workspace setup.                                                                                                   |
| `DOCKER_HOST`, `DOCKER_CONTEXT` | Unset   | Selects the local Docker connection. A named context, a saved connection, takes precedence over the host setting.                              |

**Choose distinct ports.** Use `0` to let the launcher allocate an available port. Explicit ports must be unreserved and between 1,024 and 65,535.

## Restart to change the local fixture, ports or memory

Stop and start the playground to change ports, memory or fixture size. Stopping removes the playground database. Start with a fresh fixture to repeat a save walkthrough.

The laptop configuration sets PostgreSQL `synchronous_commit` to `on` at each memory multiplier. Its read gateway uses the portable CPU and cache budget in the release profile. [Release profile](/profile)

## Release profile settings

<!-- release-profile -->

## To confirm at the release candidate

- **Console listener.** The portable playground branch adds `--console-port` with default `4187`. Confirm it is present in the final launcher and binds only to loopback.
- **Pinned-read options and reader.** Confirm `TX2_PINNED_SHORTCUT` and `TX2_PINNED_CUT_LOOKUP` are on in the deployed reader. Check the effective reader settings, including cache, cores and how many requests may read at once.
- **One commit per subject's save.** Check which writer and database settings select it. Read back a save with several fields and its receipt.
- **Per-account removal and attribute catalogue.** Check both on the same database. Record the catalogue's requirements for new databases, its effective state, and which worker and removal authority the launcher configures.
- **Local and server settings.** Record which server choices the candidate's laptop launcher uses. Read back PostgreSQL's `synchronous_commit` on the running candidate.
