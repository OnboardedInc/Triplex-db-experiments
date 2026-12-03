---
description: Check readiness, resolve a port conflict and stop a partial playground run.
---

# Diagnose a local startup failure

Read the terminal where you ran `pnpm playground start`. Start the walkthrough when
`Triplex Console:` and `OpenAPI:` appear. [Getting started](/getting-started)

## Check whether the playground is ready

| What you see                                             | What is happening                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Starting the Datomic stack and loading synthetic data…` | Startup has begun. This line appears before the dependency install and database setup finish.                                        |
| pnpm progress and workspace build output                 | The launcher is installing dependencies and building the code.                                                                       |
| A summary containing `stack` and `image`                 | The launcher has prepared the image and is starting the database services.                                                           |
| `GET /health` returns HTTP 503 with `{"ready":false}`    | The local API is listening and setup is in progress. A request to an action such as `current` returns HTTP 503 with code `Starting`. |
| `GET /health` returns HTTP 200 with `{"ready":true}`     | The API can run actions.                                                                                                             |

Seeding writes the initial invented facts into the database after its services start. The small
data set is in the checkout. The launcher prints the ready addresses after the Console starts.

## Choose a different port

| Startup error                            | What to do                                                                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Use a different port for each listener` | Give the playground API, Console, write gateway and read gateway different ports. A [gateway](/console) sends requests to Datomic.                               |
| A playground port is in use              | Pass `0` to the option for that listener to choose a free port. The API, Console, write gateway and read gateway each have an option. [Port settings](/settings) |

## Stop an incomplete start and retry

1. Run `pnpm playground stop` in another terminal at the same checkout. In the lab run,
   stop succeeded while `/health` still returned HTTP 503.
2. Wait for `Stopped the playground and removed its database.` The lab API listener closed
   and its Docker containers, volumes and network were gone.
3. Fix the cause shown in the first terminal. Run `pnpm playground start` again. The lab restart
   returned HTTP 200 from `/health` and reloaded the original note.

## Diagnose download, Docker and stop errors

| What you see                                               | What to do                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Datomic download returns an HTTP error                     | Check the download connection and use the status code in the error to diagnose the failure.                              |
| `Datomic distribution checksum mismatch`                   | The downloaded bytes differ from the pinned checksum. Retry after checking the download connection.                      |
| Download, extraction or image build runs out of disk space | Check free disk space on the host and inside Docker. The unpacked distribution and Docker images both need space.        |
| Docker reports it cannot connect to the daemon             | Start Docker and check that the terminal selects the local Docker service. [Settings](/settings)                         |
| Stop cannot reach the launcher or the run has no owner yet | Press **Ctrl+C** in the terminal running the playground and wait for cleanup. Run `pnpm playground stop` again to check. |
