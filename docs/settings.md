# Configure the local services

Set listener ports, fixture size and memory when you start the playground. The launcher opens a local API and separate read and write gateways. All three listeners bind to loopback, the network interface for requests from the same machine. [Getting started](/getting-started)

| Start setting                   | Default | Units and scope                                                                           |
| ------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `--port`                        | `4186`  | Local API and playground page port                                                        |
| `--write-port`                  | `8486`  | Datomic write gateway port                                                                |
| `--read-port`                   | `8487`  | Datomic read gateway port                                                                 |
| `--memory-scale`                | `1`     | Memory multiplier for the laptop stack. Accepts `1`, `2` or `4`.                          |
| `--larger`                      | Off     | Generate the larger synthetic fixture instead of loading the bundled small one.           |
| `--tier`                        | `small` | Select the fixture tier. An external tier needs a data source.                            |
| `--data`, `PLAYGROUND_DATA_URL` | Unset   | External fixture source. `--data` takes precedence.                                       |
| `--replay`                      | Off     | Seed a compatible `full` tier bundle by replaying its frames.                             |
| `PLAYGROUND_PNPM_STORE`         | Unset   | Package store directory for launcher workspace setup.                                     |
| `DOCKER_HOST`, `DOCKER_CONTEXT` | Unset   | Docker connection for the local stack. The launcher uses a named context when one is set. |

Choose distinct explicit port values. A `0` asks the launcher to allocate an available port. The launcher accepts unreserved ports from 1,024 through 65,535.

## Restart to change startup settings

Stop and start the playground to change ports or memory. Select a new fixture at startup to change the data size. Stopping removes the playground database, so start from a fresh fixture when repeating a save walkthrough.

The laptop profile sets PostgreSQL `synchronous_commit` to `on` at every memory multiplier. The playground options configure a local fixture. The server profile has separate gateway and database settings. [Release profile](/profile)

## To confirm at the release candidate

- Confirm the launcher or deployment settings enable `TX2_PINNED_SHORTCUT`, `TX2_PINNED_CUT_LOOKUP`, and the tuned reader on its actual read process.
- Confirm which writer and database settings select one commit per subject's save.
- Confirm the per-account removal rule and the attribute catalogue are active on the same database. Record the catalogue's fresh-database requirements, its effective state and the removal worker and authority settings.
- Record which parts of the server profile the release's local launcher uses. The settings above come from the playground source on this branch.
