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

| Startup error                               | What to do                                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Use a different port for each listener`    | Give the playground API, Console, write gateway and read gateway different ports. A [gateway](/console) sends requests to Datomic.        |
| `EADDRINUSE` when the playground API starts | Choose a free port with `--port`. The API and Console use local listeners. Docker binds the two gateway ports. [Port settings](/settings) |

## Stop an incomplete start and retry

1. Run `pnpm playground stop` in another terminal at the same checkout. In the lab run,
   stop succeeded while `/health` still returned HTTP 503.
2. Wait for `Stopped the playground and removed its database.` The lab API listener closed
   and its Docker containers, volumes and network were gone.
3. Fix the cause shown in the first terminal. Run `pnpm playground start` again. The lab restart
   returned HTTP 200 from `/health` and reloaded the original note.

## To confirm at the release candidate

| Unverified symptom                                                                     | What to check                                                                                                                          |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Datomic download or checksum error                                                     | Check the connection for downloads and the reported file. The checksum checks that the downloaded bytes match the expected file.       |
| Download, extraction or image build reports a space error                              | Check free disk space on the host and inside Docker. Building the image needs room for the unpacked distribution and the images.       |
| Docker command fails because Docker is stopped                                         | Check that Docker is running and that the terminal uses the local daemon, the process that owns the containers.                        |
| Stop cannot reach the launcher, or reports that the run directory is being initialized | If the first terminal is active, press **Ctrl+C** there and wait for cleanup. Try stop again once initialization or shutdown finishes. |

An ordinary laptop with Docker still needs the clean startup and stop check in
[Getting started](/getting-started#to-confirm-at-the-release-candidate).
