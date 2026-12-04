---
description: How to check readiness, resolve a port conflict and stop a playground run that did not finish starting.
---

# Troubleshooting

Read the output in the terminal where you ran `pnpm playground start`. The playground is ready when
the lines `Triplex Console:` and `OpenAPI:` appear, as described in the [Introduction](/getting-started).

## Readiness messages

| Output                                                   | Meaning                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Starting the Datomic stack and loading synthetic data…` | Startup has begun. This line appears before the dependency install and database setup finish.                                                                                                                                                                                                      |
| pnpm progress and workspace build output                 | The launcher is installing dependencies and building the code.                                                                                                                                                                                                                                     |
| A summary containing `stack` and `image`                 | The launcher has prepared the image and is starting the database services.                                                                                                                                                                                                                         |
| `GET /health` returns HTTP 503 with `{"ready":false}`    | The local API is listening and setup is in progress. A `POST` to an action such as `current`, sent with `Content-Type: application/json`, returns HTTP 503 with code `Starting`. Without that content type the reply is HTTP 415 `UnsupportedContentType`, because the transport checks run first. |
| `GET /health` returns HTTP 200 with `{"ready":true}`     | The API is accepting actions. This flag does not check the database or the Console, and it can turn ready before the Console has opened.                                                                                                                                                           |

Seeding writes the initial invented facts into the database after its services start. The small
data set is in the checkout. The launcher prints the ready addresses after the Console starts.

## Port conflicts

| Startup error                            | What to do                                                                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Use a different port for each listener` | Give the playground API, Console, write gateway and read gateway different ports. A [gateway](/architecture#the-processes) sends requests to Datomic.                       |
| A playground port is in use              | Pass `0` to the option for that listener to choose a free port. The API, Console, write gateway and read gateway each have an option. See [Playground settings](/settings). |

## Stopping and repeating an incomplete start

1. Run `pnpm playground stop` in another terminal at the same checkout. In the lab run,
   stop succeeded while `/health` still returned HTTP 503.
2. Wait for `Stopped the playground and removed its database.` In the lab run, the API listener closed
   and its Docker containers, volumes and network were removed.
3. Fix the cause shown in the first terminal. Run `pnpm playground start` again. The lab restart
   returned HTTP 200 from `/health` and reloaded the original note.

## Download, Docker and stop errors

| Message or symptom                                         | Action                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Datomic download returns an HTTP error                     | Check the download connection and use the status code in the error to diagnose the failure.                                                                                                                 |
| `Datomic distribution checksum mismatch`                   | The downloaded bytes differ from the pinned checksum. If a fresh download fails the same check, record the error and check that the distribution being served is the pinned version before you start again. |
| Download, extraction or image build runs out of disk space | Check free disk space on the host and inside Docker. The unpacked distribution and Docker images both need space.                                                                                           |
| Docker reports it cannot connect to the daemon             | Start Docker and check that the terminal selects the local Docker service. See [Playground settings](/settings).                                                                                            |
| Stop cannot reach the launcher or the run has no owner yet | Press **Ctrl+C** in the terminal running the playground and wait for cleanup. Run `pnpm playground stop` again to check.                                                                                    |
