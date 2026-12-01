---
description: Read the startup terminal, check local readiness and stop a partial playground run.
---

# Diagnose a local startup failure

Look at the terminal where you started the playground. The line `Starting the Datomic stack and
loading synthetic data…` covers several steps. Wait for the `Triplex Console:` and `OpenAPI:` lines
before starting a walkthrough.

## Tell setup from seeding

| What you see                                          | What is happening                                                                                           |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| pnpm progress and workspace build output              | The launcher is preparing workspace dependencies and building the code.                                     |
| Datomic download or checksum error                    | The launcher could not obtain or verify the Datomic distribution it needs to build the local image.         |
| A startup summary containing `stack` and `image`      | The image is ready and the launcher is starting the database services.                                      |
| `GET /health` returns HTTP 503 with `{"ready":false}` | The API is listening while setup continues. This response can cover downloads, database startup or seeding. |
| `GET /health` returns HTTP 200 with `{"ready":true}`  | The data is loaded and the local API can run actions.                                                       |

Seeding writes the initial invented facts into the database after the database services start. The
small data set comes from the checkout. There is no separate start-of-seeding line in the
launcher. Use the printed addresses as the end of setup.

## Find port, disk and Docker errors

| Problem in the startup terminal                                | What to check                                                                                                                                              |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two listeners have the same port                               | Give the API, console, write gateway and read gateway different ports. A gateway is a process that sends a request to Datomic.                             |
| A port is already in use                                       | Choose a free port for the named service. The API and console bind local listeners. Docker binds the gateway ports. [Settings](/settings)                  |
| A download, extraction or Docker command reports a space error | Check available space on the host and available space inside Docker. Image building needs room for the unpacked distribution as well as the Docker images. |
| A command reports `Docker … failed`                            | Check that Docker is running and the terminal is using the intended local daemon. The daemon is the process that owns the Docker containers.               |

The duplicate-port check and the API readiness responses were exercised without Docker. Exact
messages for occupied ports, low disk and Docker failures are to confirm at the release candidate.

## Stop a partial start and try again

1. Run `pnpm playground stop` in a second terminal at the same checkout. If the API listener has
   already started, it can accept the stop request while data is loading.
2. If stop cannot reach the launcher and the first terminal is still active, press **Ctrl+C** there
   and wait for cleanup. If stop reports that the run directory is being initialized, let the
   launcher finish or close, then try stop again.
3. Fix the cause shown in the startup terminal. Run `pnpm playground start` again once stop
   confirms the run has ended.

Stopping an in-progress seed and restarting from a fresh database are to confirm at the release
candidate. [Getting started](/getting-started)
