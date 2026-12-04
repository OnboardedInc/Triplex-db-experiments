# Playground settings

Set the ports, fixture and memory when you start the playground. The API and the Console listen on IPv4 loopback, and the playground publishes the two gateways' container ports on the host's IPv4 loopback, so all four accept requests from the same machine only. The start command is described in the [Introduction](/getting-started).

| Setting                         | Default | What it changes                                                                                                                                                                                                                                |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port`                        | `4186`  | Local API and playground page port                                                                                                                                                                                                             |
| `--console-port`                | `4187`  | Browser Console port                                                                                                                                                                                                                           |
| `--write-port`                  | `8486`  | Write gateway port                                                                                                                                                                                                                             |
| `--read-port`                   | `8487`  | Read gateway port                                                                                                                                                                                                                              |
| `--memory-scale`                | `1`     | Laptop stack memory multiplier. Accepts `1`, `2` or `4`.                                                                                                                                                                                       |
| `--larger`                      | Off     | Generates a larger version of the invented small fixture.                                                                                                                                                                                      |
| `--tier`                        | `small` | Selects a fixture by name. `small` uses the committed fixture. `r2-smoke-v3` uses its built-in hosted source and falls back to the committed fixture when the hosted copy is absent. Every other tier needs `--data` or `PLAYGROUND_DATA_URL`. |
| `--data`, `PLAYGROUND_DATA_URL` | Unset   | External fixture source for a tier other than `small`. `--data` takes precedence over the environment value, and `--data` with `small` is refused.                                                                                             |
| `--replay`                      | Off     | With a compatible `full` bundle, loads the fixture by applying its saved changes in order. The launcher also detects the replay bundle format.                                                                                                 |
| `PLAYGROUND_PNPM_STORE`         | Unset   | Package store directory for workspace setup.                                                                                                                                                                                                   |
| `DOCKER_HOST`, `DOCKER_CONTEXT` | Unset   | Selects the local Docker connection. A named context, a saved connection, takes precedence over the host setting.                                                                                                                              |

**Each listener needs a different port.** Use `0` to make the launcher allocate an available port. Explicit ports must be unreserved and between 1,024 and 65,535.

## Restarts for a different fixture, port or memory setting

Stop and start the playground to change ports, memory or fixture size. Stopping removes the playground database. Start with a newly loaded fixture to repeat a save walkthrough.

The laptop launcher uses the 0.1 profile's settings for the gateways and SDK. It assigns the read gateway two cores, a 32 MiB object cache and 12 read permits. The server profile uses three assigned cores and a 3,072 MiB object cache with the same permit count.

The launcher starts PostgreSQL with `synchronous_commit=on` at every memory multiplier, passed on PostgreSQL's command line. At startup the playground checks the settings each gateway reports, not PostgreSQL's; the lab's launch check is what reads the PostgreSQL value back with `SHOW synchronous_commit`. The other profile settings are listed in the [0.1 runtime settings](/profile).

## 0.1 runtime settings

<!-- release-profile -->

## Save and removal settings

Two settings at different layers work together for subject saves. `TRIPLEX_DATOMIC_ORDERED_SAVES=1` makes the SDK build eligible saves in the ordered shape. `TX2_SUBJECT_SAVE=1` turns on the gateway's subject writer, which takes a save when its own checks accept it; the general writer handles the rest. `TX2_GROUP_COMMIT=0` keeps saves in separate commits. When a save first uses a field and the attribute catalogue records it, the save commits alone even if grouping is turned on. Saves from the SDK are described in the [SDK reference](/sdk).

The playground declares protection and turns on the per-account removal rule in a separate, newly created lean database for its removal example. Both gateways use the same local Docker volume for the removal authority. The playground sets the key deletion grace period to zero for the example. The profile disables timed completion of pending removals and disables database-wide completion. The removal example is described in [Protected fields and removal on request](/removal).
