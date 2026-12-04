---
description: What to do when the playground does not start, does not stop, or refuses a request, with the exact message for each problem, why it happens, the command that fixes it and how to check.
---

# Troubleshooting

This page is for when something went wrong: the playground did not start, a request you expected to work was refused, an agent cannot see the Console's tools, or `pnpm playground stop` failed. Find what you see in the table below and go to its section. Each section quotes the message, says why it happens, gives the command that fixes it, and shows how to check that the fix worked.

The curl examples on this page either read data or show a request the server refuses, so none of them changes your playground. The only command here that deletes anything is `pnpm playground stop`. It deletes a run's database, containers, volumes, network, image and run folder, and stopping a matched run, including by Ctrl+C in its launcher terminal, requests cleanup that deletes its database and Docker resources, so the page asks you to match the run to your checkout before you run it, every time; [Matching a run to this checkout](#matching-a-run-to-this-checkout) shows how. Where the page cannot tell who owns a folder or a Docker resource, it tells you to leave it in place and shows how to look at it without changing it. The examples use the `api` and `tool` functions from the [Introduction](/getting-started#the-local-api); if you are in a new terminal, paste them again from there.

| What you see                                                                                  | Where to look                                                                                                                                                       |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `The playground already has a run. Use pnpm playground stop first.`                           | [A second start in the same checkout](#a-second-start-in-the-same-checkout), or [A run folder left by a stopped launcher](#a-run-folder-left-by-a-stopped-launcher) |
| `A playground port is in use. Pass 0 to the relevant option: ...`                             | [A port in use](#a-port-in-use)                                                                                                                                     |
| `The Triplex Console exited during startup`                                                   | [The Console port](#the-console-port)                                                                                                                               |
| `Use a different port for each listener`, or `Choose port 0 or an unreserved port ...`        | [Port options the launcher refuses](#port-options-the-launcher-refuses)                                                                                             |
| The launcher's list of commands, `Unknown option`, or `Choose a memory scale of 1, 2 or 4`    | [Other options the launcher refuses](#other-options-the-launcher-refuses)                                                                                           |
| `Choose a Docker daemon on this machine`                                                      | [A Docker daemon on another machine](#a-docker-daemon-on-another-machine)                                                                                           |
| A line that starts with `Docker` and contains `Cannot connect to the Docker daemon`           | [Docker is not running](#docker-is-not-running)                                                                                                                     |
| `Datomic distribution download returned HTTP ...` or `Datomic distribution checksum mismatch` | [Datomic download errors](#datomic-download-errors)                                                                                                                 |
| `... did not become ready`, or a container name followed by `exited`                          | [Containers that do not become ready](#containers-that-do-not-become-ready)                                                                                         |
| `Hosted snapshot is absent. Loading the committed fixture.`                                   | [The hosted snapshot is absent](#the-hosted-snapshot-is-absent)                                                                                                     |
| `{"ready":false}` from `/health`, or the code `Starting`                                      | [Starting while the playground loads](#starting-while-the-playground-loads)                                                                                         |
| `api` prints nothing, or curl says `Couldn't connect to server`                               | [Connection refused](#connection-refused)                                                                                                                           |
| `OriginDenied` from the API, or `HostRefused` from the Console                                | [Requests to localhost or another address](#requests-to-localhost-or-another-address)                                                                               |
| `OriginRequired` or `OriginRefused` from a Console tool                                       | [Changing Console tools from curl](#changing-console-tools-from-curl)                                                                                               |
| `BackendError` from `earlier` with a `position` you chose                                     | [A read past the latest position](#a-read-past-the-latest-position)                                                                                                 |
| `PublishBusy`                                                                                 | [PublishBusy from Apply policy to account](#publishbusy-from-apply-policy-to-account)                                                                               |
| `BackendError` from a save, or `ServerError`                                                  | [BackendError or ServerError on a save](#backenderror-or-servererror-on-a-save)                                                                                     |
| Claude Code has no Triplex tools, or `Run pnpm playground start first`                        | [Console tools missing from Claude Code](#console-tools-missing-from-claude-code)                                                                                   |
| `Parse error` from the API's MCP server                                                       | [Parse error from the API MCP server](#parse-error-from-the-api-mcp-server)                                                                                         |
| `pnpm playground stop` prints an error                                                        | [Stop errors](#stop-errors)                                                                                                                                         |

## The order of a start

Most start failures make sense once you know the order in which `pnpm playground start` does its work. It checks its options and your Docker settings first, then opens the local API, and only after that installs the workspace, downloads Datomic and starts containers. The drawing lists the steps as they appear in `examples/playground/cli.ts` and the files it calls, with an example of what you see when each step fails:

<svg role="img" viewBox="0 0 860 500" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The eight steps of pnpm playground start, with example failures and API readiness during loading</title>
  <defs>
    <marker id="ts-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <text x="20" y="22" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">What the launcher does, in order</text>
  <text x="480" y="22" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-2)">Example of what you see when that step fails</text>
  <rect x="20" y="36" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="55" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">1. Checks before anything starts</text>
  <text x="34" y="73" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">run folder, options, Docker address, ports</text>
  <rect x="480" y="36" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="55" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">The playground already has a run.</text>
  <text x="494" y="73" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Choose a Docker daemon on this machine</text>
  <line x1="420" y1="59" x2="476" y2="59" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="82" x2="220" y2="94" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="94" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="113" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">2. The local API opens its port</text>
  <text x="34" y="131" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">prints Starting the Datomic stack…</text>
  <rect x="480" y="94" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="113" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">listen EADDRINUSE: address already in use</text>
  <text x="494" y="131" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">A playground port is in use. …</text>
  <line x1="420" y1="117" x2="476" y2="117" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="140" x2="220" y2="152" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="152" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="171" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">3. Install and build the workspace</text>
  <text x="34" y="189" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">pnpm and turbo print their own output</text>
  <rect x="480" y="152" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="180" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Playground workspace setup failed: …</text>
  <line x1="420" y1="175" x2="476" y2="175" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="198" x2="220" y2="210" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="210" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="229" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">4. Read the data set</text>
  <text x="34" y="247" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">for the committed set, checksum and size</text>
  <rect x="480" y="210" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="238" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Playground fixture checksum or size mismatch</text>
  <line x1="420" y1="233" x2="476" y2="233" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="256" x2="220" y2="268" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="268" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="34" y="287" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">5. Download Datomic, build the image</text>
  <text x="34" y="305" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">first request to the Docker daemon</text>
  <rect x="480" y="268" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="287" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Datomic distribution checksum mismatch</text>
  <text x="494" y="305" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Docker … failed: Cannot connect to …</text>
  <line x1="420" y1="291" x2="476" y2="291" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="314" x2="220" y2="326" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="326" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="345" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">6. Start PostgreSQL, transactor, gateways</text>
  <text x="34" y="363" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">each one polled with a 150-second deadline</text>
  <rect x="480" y="326" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="345" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Datomic transactor did not become ready</text>
  <text x="494" y="363" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">A playground port is in use. (gateway port)</text>
  <line x1="420" y1="349" x2="476" y2="349" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="372" x2="220" y2="384" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="384" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="34" y="403" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">7. Write the invented data</text>
  <text x="34" y="421" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">/health turns from 503 to 200</text>
  <rect x="480" y="384" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="494" y="412" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Until here, valid actions answer 503 Starting</text>
  <line x1="420" y1="407" x2="476" y2="407" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 4" marker-end="url(#ts-arrow)"/>
  <line x1="220" y1="430" x2="220" y2="442" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <rect x="20" y="442" width="400" height="46" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="34" y="461" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">8. Start the Console</text>
  <text x="34" y="479" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">then the startup lines are printed</text>
  <rect x="480" y="442" width="360" height="46" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="494" y="470" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">The Triplex Console exited during startup</text>
  <line x1="420" y1="465" x2="476" y2="465" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ts-arrow)"/>
</svg>

Read the left column from top to bottom. A start stops at the first step that fails. The launcher then tries to remove what that start created, its containers, its image and its network, and deletes its run folder once that cleanup has succeeded. If the cleanup fails too, the run folder stays behind, and the message you see can be the cleanup's error instead of the one from the step that failed.

The two outlined steps are the ones that are easy to misread. With valid settings and the workspace set up, the image build in step 5 is the first command that needs the Docker daemon, so a stopped Docker is normally reported only after the install, the build and the Datomic download have run. Step 8 is the first time the launcher opens the Console's port, so a taken Console port is reported only after the whole database is up and loaded. The failures in step 1, and a taken API port in step 2, happen before the workspace setup begins.

### Two checks before you start

You can catch both late failures before you start. First, ask Docker for its server version:

```console
$ docker version --format '{{.Server.Version}}'
29.5.2
```

This command asks the daemon for its version. If it cannot reach the daemon, fix that connection before you start the playground. A version number shows that a daemon answered; it does not prove that the image build will work. Run it in the terminal you start the playground from. If you have set `DOCKER_CONTEXT` or `DOCKER_HOST` there, [A Docker daemon on another machine](#a-docker-daemon-on-another-machine) explains which daemon the launcher picks. Second, check whether the playground's four default ports are free:

```console
$ for p in 4186 4187 8486 8487; do if lsof -tiTCP:$p -sTCP:LISTEN >/dev/null; then echo "$p in use"; else echo "$p free"; fi; done
4186 in use
4187 in use
8486 in use
8487 in use
```

On our machine all four were in use, because a playground from another checkout was running. A start from this checkout would have failed at step 2. It also means that a reply on 4186 here came from that other checkout's playground, not from one in this checkout. [A port in use](#a-port-in-use) shows how to look at what holds a port.

## The run folder and its Docker daemon

The launcher records each run in a folder at the root of its checkout, `.runtime/playground`, and writes the run's details to `owner.json` inside it: `prefix`, the name of the run, which every container, volume, network and image of the run carries as the value of the Docker label `triplex.playground`; `pid`, the launcher's process; `port` and `consolePort`, the ports it opened; and `dockerHost` and `context`, the Docker endpoint the launcher saw at start and the name of the context it used, if any. The file also holds a stop token, which the commands below leave out. `pnpm playground stop` acts on whatever `owner.json` names when it runs, and it reaches Docker through the recorded context name when there is one, otherwise through the recorded endpoint.

### Matching a run to this checkout

Do this before every `pnpm playground stop` on this page, from the root of the checkout, and keep other terminals from starting or stopping a run in this checkout until you have finished. `stop` acts on whatever `owner.json` names when it runs and takes no prefix from you to compare against, so the match cannot rest on that file alone. A record left over from another run can look exactly like the right one.

**1. Confirm the run's prefix without `owner.json`.** The prefix comes from the start itself: the line of JSON that begins `{"stack":` in the terminal that started the run, or a record you kept from that same start. Put it in a variable:

```sh
EXPECTED='the stack value from that start'
```

If you have neither the startup output nor a record from that start, you cannot confirm which run this is. Do not stop it; follow [When the owner cannot be established](#when-the-owner-cannot-be-established).

**2. Read `owner.json` once and validate it.** The check below applies the launcher's own rules for each field, including the shape of the stop token, and never prints the token. It passes the bytes it read to jq with `printf`, which leaves them unchanged:

```sh
OWNER=$(cat .runtime/playground/owner.json) &&
  printf '%s\n' "$OWNER" | jq -e -s -c '
    def port_ok: type == "number" and . == floor and (. == 0 or (. >= 1024 and . <= 65535))
      and (. as $p | [4222, 4566, 5432, 6379, 15442, 16686, 17019, 28492, 28580] | any(. == $p) | not);
    if length == 1 and (.[0] | type) == "object"
       and (.[0].prefix | type == "string" and test("^tx2-[a-z0-9]{1,18}-[a-f0-9]{12}$"))
       and (.[0].token | type == "string" and test("^[a-f0-9]{48}$"))
       and (.[0].pid | type == "number" and . == floor and . >= 1 and . <= 9007199254740991)
       and (.[0].port | port_ok)
       and (.[0].consolePort | . == null or port_ok)
       and (.[0].dockerHost | type == "string")
       and (.[0].context | . == null or type == "string")
    then .[0] | {prefix, pid, port, consolePort, dockerHost, context}
    else empty end'
```

If this prints an error or nothing, the owner record is missing, empty, cut short, holds more than one object, or has a field the launcher would not accept; go to [When the owner cannot be established](#when-the-owner-cannot-be-established). Otherwise, take every value from that one read, so that a file rewritten in between cannot mix two runs, and compare the prefix with the one you confirmed:

```sh
P=$(printf '%s\n' "$OWNER" | jq -r '.prefix')
PID=$(printf '%s\n' "$OWNER" | jq -r '.pid')
PORT=$(printf '%s\n' "$OWNER" | jq -r '.port')
HOST=$(printf '%s\n' "$OWNER" | jq -r '.dockerHost')
CTX=$(printf '%s\n' "$OWNER" | jq -r '.context // empty')
D=$(if [ -n "$CTX" ]; then echo "--context=$CTX"; else echo "--host=$HOST"; fi)
[ "$P" = "$EXPECTED" ] && echo "prefix matches"
```

If the last line does not print `prefix matches`, the record names a different run. Leave it in place.

**3. Check that Docker still points where it did.** If `$CTX` is set, this command must print the same endpoint as `$HOST`:

```sh
docker context inspect "$CTX" --format '{{.Endpoints.docker.Host}}'
```

You must also not have replaced the Docker service at that endpoint since the start. A context can be repointed, and a server version or an empty listing from a new daemon does not tell you that it is the old one.

**4. Check the launcher.** `ps -o command= -p "$PID"` prints one of three things:

- **A `node` command for `examples/playground/cli.ts start`.** The run is live. Resolve the script path: take the path to `cli.ts` from that command, and if it is relative, join it to the process's working directory, which `lsof -a -d cwd -p "$PID" -Fn | sed -n 's/^n//p'` prints. The result must be this checkout's `examples/playground/cli.ts`. Then `lsof -a -p "$PID" -iTCP:"$PORT" -sTCP:LISTEN -t` must print `$PID`, which means that process holds the recorded API port.
- **Nothing.** The recorded launcher has ended. On its own this says nothing about whose run the record describes; the prefix you confirmed in step 1 is what makes it yours.
- **Any other process.** The process ID has been reused, and the record cannot be matched. Leave everything in place.

**5. Recheck immediately before `stop`.** Repeat step 2 with a fresh read of `owner.json`, so that `prefix matches` prints again, and repeat step 3. Then run `pnpm playground stop` straight away.

With the run matched, you can list what it owns. The checks `${D:?}` and `${P:?}` make each command fail at once if a variable is empty, so it cannot fall back to your terminal's default daemon or match every run:

```sh
docker "${D:?}" ps -a --filter "label=triplex.playground=${P:?}" --format '{{.Names}} {{.Status}}'
docker "${D:?}" volume ls -q --filter "label=triplex.playground=${P:?}"
docker "${D:?}" network ls -q --filter "label=triplex.playground=${P:?}"
docker "${D:?}" image ls -q --filter "label=triplex.playground=${P:?}"
```

These are the same four listings `stop` makes. A run that is up has four containers, named after the prefix with `-pg`, `-tx`, `-write` and `-read` at the end. Each listing must exit without an error: a listing that fails tells you nothing, not that the run has nothing.

### Checking that a stopped run is gone

After a `pnpm playground stop` that printed `Stopped the playground and removed its database.`, check the result without running `stop` again. A second `stop` reads whatever `owner.json` names at that moment, and if another terminal has started a new run in this checkout, it would delete that one. Check the folder instead:

```console
$ test ! -e .runtime/playground && test ! -L .runtime/playground && echo "no run folder"
no run folder
```

Before repeating the four listings, verify that the saved selector still reaches the original daemon, with the check in step 3 of [Matching a run to this checkout](#matching-a-run-to-this-checkout). Then repeat the listings, in the same terminal so that `D` and `P` still hold the old run's values. All four must exit without an error and print nothing. If a run folder exists again, or a listing fails, keep everything as it is and match the run again before you do anything else.

### When the owner cannot be established

If `owner.json` is missing, empty, cut short or invalid, if you cannot confirm the run's prefix from its startup output or a record from that start, if the record names a different prefix, or if you cannot confirm which Docker daemon the run used, leave the run folder and the Docker resources in place. A missing owner can mean a start that has not finished writing it, but it can also mean a file lost after the run created its containers, and an empty folder is not evidence that the Docker cleanup succeeded. You can look without changing anything:

```sh
ls -la .runtime/playground
docker ps -a --filter label=triplex.playground --format '{{.Names}} {{.Label "triplex.playground"}} {{.Status}}'
```

The second command lists every playground container on the daemon your terminal selects, from every checkout, with its run prefix. The `{"stack":` line in the terminal that started the run, if you still have it, gives that run's prefix. Removing a folder or Docker resources by hand is your decision once you know whose they are. This page gives no recipe for it, because from here it cannot tell which checkout, run and daemon a resource belongs to.

## Starting the playground

### A second start in the same checkout

The launcher prints this message and stops at step 1 (it comes from `examples/playground/cli.ts`, line 185):

```text
The playground already has a run. Use pnpm playground stop first.
```

The launcher refuses to start while the checkout's run folder exists. One checkout holds one run at a time. Match the run as in [Matching a run to this checkout](#matching-a-run-to-this-checkout). If its launcher is alive, its addresses are the startup lines in the terminal where it runs, and if that run is the one you want, use it. If its launcher has ended, go to [A run folder left by a stopped launcher](#a-run-folder-left-by-a-stopped-launcher).

To replace a live, matched run with a fresh one, copy out any replies you want to keep, recheck as in step 5 of the match, then stop it from this checkout. This deletes the run's database, containers, volumes, network, image and run folder:

```sh
pnpm playground stop
```

When it prints `Stopped the playground and removed its database.`, check that the run is gone as in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone). Then start:

```sh
pnpm playground start
```

Check the new run with `curl --silent http://127.0.0.1:4186/health`, which answers `{"ready":true}` once the data is loaded, and wait for the `Triplex Console:` line.

A run in a different checkout does not trigger this message, because its run folder is inside that other checkout. It can still cause a port conflict if both runs use the same ports, as described in [A port in use](#a-port-in-use).

### A run folder left by a stopped launcher

You can get the same message when the launcher of the recorded run has ended. The launcher deletes its run folder during its cleanup, which runs after Ctrl+C, after a `SIGTERM`, after a stop request from `pnpm playground stop`, and after a start that failed. If the launcher ends without running its cleanup, for example after `kill -9`, or after a terminal hangup that sends it `SIGHUP`, its run folder can remain and its Docker containers can keep running, with whatever data the run had loaded. The cleanup also cannot finish when Docker is unreachable, as in [Docker is not running](#docker-is-not-running).

The launcher cannot reattach to a run whose launcher has ended, so the only way forward in this checkout is to stop it, which deletes the run's database, containers, volumes, network, image and run folder. If you might need that data, leave the run as it is. Otherwise:

1. Match the run as in [Matching a run to this checkout](#matching-a-run-to-this-checkout), steps 1 to 4. You need the prefix from the run's startup output or a record from that start; the `ps` check printing nothing is not enough by itself. If you cannot confirm the prefix, or the owner cannot be established, follow [When the owner cannot be established](#when-the-owner-cannot-be-established) instead.
2. Check that the recorded daemon answers:

   ```sh
   docker "${D:?}" version --format '{{.Server.Version}}'
   ```

   If the recorded Docker service is unavailable, leave the run folder and resources in place. Resume the read-only checks after that service is available.

3. Run the four listings, and read them. They show what `stop` is about to delete.
4. Recheck as in step 5 of the match, then run `pnpm playground stop` in this checkout.
5. Check that the run is gone as in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone).

### A port in use

For a bind error the launcher recognises on the API or a gateway port, it prints the original error and then this line of its own (from `cli.ts`, line 452):

```text
A playground port is in use. Pass 0 to the relevant option: --port (API), --console-port, --write-port, or --read-port.
```

The launcher prints the hint when the error's text matches `address already in use`, `port is already allocated`, `ports are not available` or `EADDRINUSE`. It does not work out which port it was, so read the original error above the hint for the address it names. For the API's port it is Node's `EADDRINUSE` error, at step 2. For a gateway port, 8486 or 8487, it is Docker's error, at step 6, after the install, the download and the image build. A taken Console port does not get the hint; see [The Console port](#the-console-port).

The playground needs four ports: 4186 for the API, 4187 for the Console, and 8486 and 8487 for the write and read gateways. You can look at which process listens on a port. `lsof` can report more than one, so the loop runs `ps` for each:

```console
$ for pid in $(lsof -tiTCP:4186 -sTCP:LISTEN); do ps -o pid=,comm= -p "$pid"; done
18364 node
```

Here it is a `node` process, and `lsof -a -d cwd -p 18364` showed us that it runs from another checkout. Treat the process ID, the listener and the working directory as clues, not as proof of who owns a run: a gateway port, for example, is held by Docker, not by a launcher. The simple fix leaves the other process alone. Start this one on other ports; with `0`, the launcher asks the system for a free port:

```sh
pnpm playground start --port 0 --console-port 0 --write-port 0 --read-port 0
```

The startup lines then show the API and Console ports it chose. Use them wherever this guide writes `4186` or `4187`, and define `api` and `tool` again with those ports, because both functions name the default ports. To check, ask the new API's `/health` on its printed port; it answers `{"ready":true}` once the data is loaded. If you intend to delete the other playground's database and run resources, follow the matched-stop procedure in its checkout, starting with [Matching a run to this checkout](#matching-a-run-to-this-checkout).

#### The Console port

The Console's port is the exception. It is opened last, at step 8, by a separate process. When that process exits early, the launcher reports this message (from `examples/playground/console.ts`, line 67), and its port hint does not match it:

```text
The Triplex Console exited during startup
```

The Console process can print its own error first: a Node `EADDRINUSE` error for a taken port, or `The Triplex Console build is missing` for a missing build. Read that error to know which it was. The launcher then tries to clean up the stack it started, and reports the message above if the cleanup succeeds; if the cleanup fails, the error you see is the cleanup's. For a port conflict, check that the cleanup finished, with the `test` command in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone) printing `no run folder`. Once cleanup succeeds, start again with `--console-port 0` and check the printed Console address.

### Port options the launcher refuses

Two messages come from the port options themselves, at step 1, before anything has started. The first one (from `cli.ts`, line 207) means two of the four options name the same nonzero port:

```text
Use a different port for each listener
```

Give each listener its own port. `0` is the one value you can repeat, because each `0` gets its own free port. The second message (from `examples/playground/stack.ts`, line 42) means a port number is outside what the launcher accepts:

```text
Choose port 0 or an unreserved port between 1024 and 65535
```

The launcher refuses a value that is not a whole number, a port below 1024 or above 65535, and nine ports it keeps clear of because other development services use them: 4222, 4566, 5432, 6379, 15442, 16686, 17019, 28492 and 28580. Pick another number, or `0`.

### Other options the launcher refuses

Node's argument parser refuses an unknown option before the launcher dispatches the command:

```console
$ pnpm -s playground start --prot 4186 2>&1 | grep -m1 'Error'
TypeError [ERR_PARSE_ARGS_UNKNOWN_OPTION]: Unknown option '--prot'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--prot"
```

A command the launcher does not have is refused with its list of commands, printed as an error. Here are the first two lines:

```console
$ pnpm -s playground restart 2>&1 | grep -m1 -A1 '^Error'
Error: pnpm playground start [--port 4186] [--console-port 4187] [--write-port 8486] [--read-port 8487] [--memory-scale 1|2|4] [--larger | --tier NAME [--data SOURCE] [--replay]]
pnpm playground stop
```

There is no `restart`. To replace a run, follow [A second start in the same checkout](#a-second-start-in-the-same-checkout). The launcher also prints its list of commands and stops at step 1 when a combination of options does not fit together (from `cli.ts`, lines 188 to 194):

| Combination                                   | Why it is refused                                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--larger` with a `--tier` other than `small` | `--larger` makes a bigger copy of the committed data set, which is the `small` tier.                                                                               |
| A nonempty `--data` with the `small` tier     | `small` is the default tier, so this covers `--data` with no `--tier` as well as `--tier small`. That tier reads the data set in the checkout and takes no source. |
| `--replay` without `--tier full`              | Replaying saved changes works only with a `full` bundle.                                                                                                           |
| A `--tier` name of the wrong shape            | A tier name starts with a lowercase ASCII letter and holds at most 39 lowercase letters, digits or hyphens in total.                                               |

Two more options have messages of their own. `--memory-scale` accepts `1`, `2` or `4`, and anything else gets `Choose a memory scale of 1, 2 or 4`. A tier other than `small` and `r2-smoke-v3` needs a source, and without one the launcher prints `Set PLAYGROUND_DATA_URL or pass --data for the chosen tier`. [Playground settings](/settings) describes every option.

### A Docker daemon on another machine

The launcher prints this message at step 1 (from `cli.ts`, line 142) and starts nothing:

```text
Choose a Docker daemon on this machine
```

The playground publishes the gateways' ports on `127.0.0.1` of the machine that runs Docker, and the launcher connects to them at `127.0.0.1` on your machine, so the two have to be the same machine. The launcher therefore accepts a Docker address only if it is a local socket, `unix://` or `npipe://`, or `tcp://127.0.0.1:` or `tcp://localhost:` followed by a port. An `ssh://` address, or `tcp://` to any other host, is refused.

Which address it checks depends on two environment variables. If `DOCKER_CONTEXT` is set, the launcher uses the address of that named context, whatever `DOCKER_HOST` says. If only `DOCKER_HOST` is set, it uses `DOCKER_HOST`. With neither set, it uses the address of your current Docker context. Check both variables first:

```sh
echo "DOCKER_CONTEXT=$DOCKER_CONTEXT"
echo "DOCKER_HOST=$DOCKER_HOST"
```

If `DOCKER_CONTEXT` is set, inspect that context. If neither is set, inspect your current one, which `docker context show` names:

```sh
docker context inspect "${DOCKER_CONTEXT:-$(docker context show)}" --format '{{.Endpoints.docker.Host}}'
```

On a Mac with Docker Desktop or Colima, a local context prints a `unix://` path. To fix the address, change or clear the variable that is in effect in the terminal you start from: `unset DOCKER_CONTEXT` or `export DOCKER_CONTEXT=` with the name of a local context, or `unset DOCKER_HOST` if only that one is set. Switching the saved context with `docker context use` changes nothing while either variable is set. Changing these settings also changes which daemon later Docker commands in that terminal reach, so if a run already exists in this checkout, match it again before you act on it. Run the checks again, and start once the address they show is local.

### Docker is not running

The launcher reports a failed Docker command from its stack in one form (from `stack.ts`, line 72): `Docker`, the first two words of the Docker command, `failed:`, and Docker's own error output or the process error code. When the daemon is not running, Docker's output usually contains `Cannot connect to the Docker daemon`, and its exact wording depends on your Docker version.

With valid settings, the image build at step 5 is the first command that needs the daemon, so you see this after the install, the build and the Datomic download. When the build fails, the launcher's cleanup asks Docker which containers, volumes, networks and images to remove. If the daemon is still unreachable, that request fails too, and its error can replace the build's error, so the command named in the line can be one of the cleanup's listings, such as `Docker ps -aq failed:`. Because that cleanup did not finish, the run folder stays behind and the next start refuses it with `The playground already has a run.`

If the `docker` program itself is missing, the error depends on your settings. When the launcher has to look up a Docker context, it fails at step 1 with `spawnSync docker ENOENT`. With `DOCKER_HOST` set to a local address and no `DOCKER_CONTEXT`, it does not look one up, and a later stack command reports the missing program instead. Install Docker and start again.

To recover from a stopped daemon:

1. Check whether the daemon answers, in the terminal you start from:

   ```sh
   docker version --format '{{.Server.Version}}'
   ```

   If the recorded Docker service is unavailable, leave the run folder and resources in place. Resume the read-only checks after that service is available.

2. If the run folder was left behind, follow [A run folder left by a stopped launcher](#a-run-folder-left-by-a-stopped-launcher). A start that failed at the image build had created no containers yet, so its four listings should print nothing. If they show containers, the folder belongs to a different run than you thought: stop there and match the run again.
3. When the run folder is gone, run `pnpm playground start`. When the start gets past step 5, the launcher prints a line of JSON that begins `{"stack":` and names the `image` it built.

### Datomic download errors

At step 5 the launcher downloads Datomic 1.0.7745 from `datomic-pro-downloads.s3.amazonaws.com` and compares the file's SHA-256 checksum with the one in `examples/playground/runtime/SHA256SUMS`. Each `pnpm playground start` that reaches this step downloads and checks the archive again, because the launcher does not keep it between runs. Two messages come from this step (from `stack.ts`, lines 122 and 124):

| Message                                                         | Why it happens                                                          | What to do                                                                                                                              |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Datomic distribution download returned HTTP` and a status code | The download address answered with an error status, such as 403 or 404. | Check what the address answers with the request below, then start again.                                                                |
| `Datomic distribution checksum mismatch`                        | The bytes that arrived differ from the pinned file.                     | Start again. If a second download on a network you trust fails the same way, record the error and report it, with the network you used. |

When the network does not answer at all, the message is Node's instead, `fetch failed`, or a timeout error after three minutes. To see what the address answers from your machine, ask for the file's headers without downloading it:

```console
$ curl --silent --head https://datomic-pro-downloads.s3.amazonaws.com/1.0.7745/datomic-pro-1.0.7745.zip | head -1
HTTP/1.1 200 OK
```

A failing status here shows that the address answered but did not serve the file's headers. A `200` does not prove the full download will work, because the launcher downloads the whole file and checks it. A start can also fail at this step for lack of disk space, while the archive is unpacked into the run folder or while Docker builds the image. Look for a message such as `ENOSPC` or `no space left on device`. `df -h .` shows the free space for the checkout, and `docker system df`, run against the daemon the launcher uses, shows how much space Docker is using.

### Containers that do not become ready

At step 6 the launcher starts PostgreSQL, the Datomic transactor and the two gateways, and polls each one for readiness with a 150-second deadline. The deadline is checked between polls, so a check already in progress can run past it. When the deadline runs out, the launcher prints one of these messages (from `stack.ts`, lines 283, 394 and 537), followed by the last error it saw while waiting, when there was one:

```text
PostgreSQL did not become ready
Datomic transactor did not become ready
Datomic write gateway did not become ready
Datomic read gateway did not become ready
```

If the transactor or a gateway container has exited or died during this polling, the message is the container's name followed by `exited` (from `stack.ts`, line 383). When Docker returns log output for it, a colon and up to 40 lines of the container's log follow. Read those lines first: they are the container's own explanation, and the launcher's cleanup then tries to remove the container.

One possible cause is memory pressure. The launcher caps each container's memory: 256 MiB for PostgreSQL, 1,280 MiB for the transactor and 640 MiB for each gateway with the default `--memory-scale 1`, 2,816 MiB in total; `--memory-scale 2` doubles each cap and `4` multiplies it by four. The caps are limits, not a measured need, and a container can also reach its own cap. To see how much memory the daemon's virtual machine has, in bytes, ask the daemon the launcher uses:

```sh
docker info --format '{{.MemTotal}}'
```

If the logs suggest memory pressure, record the logs and the memory limit. The containers can need more memory than Docker's virtual machine has; changing the virtual machine's memory restarts it, which interrupts every container running in it, including other playgrounds and anything unrelated. On a later start, choose the playground memory scale for the new run with `--memory-scale`. If the start left its run folder behind, see [A run folder left by a stopped launcher](#a-run-folder-left-by-a-stopped-launcher) before you start again.

### The hosted snapshot is absent

This notice is the launcher's message, from `cli.ts`, line 241:

```text
Hosted snapshot is absent. Loading the committed fixture.
```

It appears when you start with `--tier r2-smoke-v3` and the built-in hosted copy for that tier answers its manifest request with HTTP 404. The built-in source is used when the effective source is empty or equals the built-in address. The CLI option, when present, takes precedence over the environment variable, so an empty `--data` selects the built-in source even when `PLAYGROUND_DATA_URL` is set. Any other source is not covered by this fallback. The launcher sees only the status: on a 404 it loads the data set committed in the checkout, the same one a plain `pnpm playground start` loads, with its usual checksum check. Any other failure stops the start: a network error, or `Cannot fetch the playground bundle manifest` for another status.

It is a notice, not an error, and the start goes on. If the committed data set is what you wanted, there is nothing to do; it is the data this guide uses. The notice is what tells you the fallback happened. To check the size of the data that loaded, count the accounts and subjects:

```console
$ api accounts '{}' | jq -c '{accounts: (.records | length), subjects: ([.records[].subjects] | add)}'
{"accounts":5,"subjects":192}
```

Five accounts and 192 subjects are the counts of the committed data set from the [Introduction](/getting-started#starting-the-playground).

### Starting while the playground loads

The local API opens its port at step 2, long before the data is in. That is deliberate: once the API is listening and the launcher has recorded its port, you can check its health and request a stop. We caught our playground while it was loading, and here is what it answered. The health check says it is not ready, with HTTP 503:

```console
$ curl --silent http://127.0.0.1:4186/health
{"ready":false}
$ curl --silent -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4186/health
503
```

While the data loads, a `POST` to a known action, sent to the right address with `Content-Type: application/json`, gets HTTP 503 and the code `Starting` (from `examples/playground/http.ts`, line 166):

```console
$ api accounts '{}' | jq -c '.error'
{"code":"Starting","message":"The playground is loading its data"}
```

A request that fails an earlier check gets that check's refusal instead. A request without `Content-Type: application/json` gets `UnsupportedContentType`, because that check comes before the readiness check. So if you see `UnsupportedContentType` during startup, fix the header first; the request would still be refused with `Starting` until the data is in:

```console
$ curl --silent -d '{}' http://127.0.0.1:4186/api/accounts | jq -c '.error'
{"code":"UnsupportedContentType","message":"Use application/json"}
```

This run's Console has not opened its listener yet, so on our machine the request was refused, as described in [Connection refused](#connection-refused). A response on that port can come from another process:

```console
$ curl --silent --show-error http://127.0.0.1:4187/api/catalogue
curl: (7) Failed to connect to 127.0.0.1 port 4187 after 0 ms: Couldn't connect to server
```

The terminal running the launcher shows how far it has got. Here is what each kind of output means:

| Output in the launcher's terminal                             | What it means                                                                                               |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `Starting the Datomic stack and loading synthetic data…`      | Step 2 is done: the API is listening. The install has started or is about to.                               |
| pnpm and turbo output                                         | Step 3: the workspace is being installed and built.                                                         |
| A line of JSON that begins `{"stack":` and names an `image`   | Step 5 is done: the image is built, and the containers are starting. The `stack` value is the run's prefix. |
| `Triplex playground:`, `OpenAPI:`, `MCP:`, `Triplex Console:` | Step 8 is done: the playground and the Console are both ready.                                              |

The fix is to wait. If a script starts the playground, have it repeat the health check until it succeeds, and stop waiting if the launcher exits. `--fail` makes curl return a non-zero status for the 503:

```console
$ until curl --silent --fail http://127.0.0.1:4186/health >/dev/null; do sleep 2; done; echo ready
ready
```

Ours was ready already, so the loop ended at once. This loop has no time limit, so if the launcher exits with an error, stop the loop and read that error. `/health` checks only that the API accepts actions. It does not check the database, and it turns ready before the Console has opened, so wait for the `Triplex Console:` line before you use the Console or its tools. To check, ask once more:

```console
$ curl --silent http://127.0.0.1:4186/health
{"ready":true}
```

### Stopping a start that did not finish

If a start is going wrong and you want to stop it before it fails on its own, the direct way is Ctrl+C in the terminal where you ran that start: that terminal is the run's own launcher, and Ctrl+C requests its cleanup, which deletes the run's database, containers, volumes, network, image and run folder, including anything already loaded. To stop it from another terminal instead, you need its prefix from the `{"stack":` line, which the launcher prints after step 5. Match the run as in [Matching a run to this checkout](#matching-a-run-to-this-checkout), including the live-launcher checks and the recheck in step 5, then run `pnpm playground stop` in that terminal. It requests the same cleanup. `stop` gives its stop request three seconds to be answered, and after the launcher accepts it with HTTP 202, waits up to 150 seconds while both `owner.json` and the recorded process are still there. Then it prints `Stopped the playground and removed its database.` Before the `{"stack":` line has appeared, you cannot confirm the prefix, so use Ctrl+C in the launcher's own terminal. If `stop` prints an error instead, see [Stop errors](#stop-errors).

Fix the cause shown in the first terminal. Check that the run is gone as in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone), then run `pnpm playground start`, and check the new run with `/health` and the `Triplex Console:` line.

## Requests to a running playground

### Connection refused

When nothing listens on the port you call, curl cannot connect. The `api` and `tool` functions pass `--silent` to curl, which hides curl's own error message, so you get no output at all. Add `--show-error` to see the message. To show it here without stopping our playground, we called port 4999, where nothing listens:

```console
$ curl --silent --show-error http://127.0.0.1:4999/health
curl: (7) Failed to connect to 127.0.0.1 port 4999 after 0 ms: Couldn't connect to server
```

curl's exit status 7 means the same thing, and it is what a script sees when it calls `api`:

```console
$ curl --silent http://127.0.0.1:4999/health; echo "exit $?"
exit 7
```

A connection is refused only when no process listens on the address and port you called. That happens when no playground is running on that port, when the launcher is still in step 1, or when it was started on other ports. This run's Console opens its listener only at step 8; before that, a response on that port can come from another process. Look at the terminal where you started the playground: if the startup lines are there, use the ports they show; if the launcher has exited, read its last message and find it in the table at the top of this page. To check, `curl --silent http://127.0.0.1:4186/health`, with your port, answers `{"ready":true}`. The opposite also happens: a reply on a default port can come from a playground in another checkout, so if the reply surprises you, look at which process holds the port as in [A port in use](#a-port-in-use).

### Requests to localhost or another address

`localhost` and `127.0.0.1` normally reach the same place, but the local API accepts only the address it printed. Ask for `/health` through `localhost`:

```console
$ curl --silent http://localhost:4186/health
{"ok":false,"records":[],"receipt":null,"position":null,"timings":{"totalMs":0,"clientMs":null,"gatewayMs":null,"transactorMs":null,"storageMs":null,"peerWaitMs":null,"traceId":null},"error":{"code":"OriginDenied","message":"Use this process's printed loopback address"}}
$ curl --silent -o /dev/null -w '%{http_code}\n' http://localhost:4186/health
403
```

The API compares the `Host` header of every request with `127.0.0.1` and its own port, and refuses anything else with HTTP 403 and `OriginDenied`; it also refuses an `Origin` header that names any other page (from `http.ts`, line 127). That check is what stops a web page open in your browser from sending requests to your playground. It applies to every address the API serves, so it shows up in three places that are easy to miss. A readiness loop that uses `localhost` does not end, because `--fail` turns the 403 into a failed check:

```console
$ curl --silent --fail http://localhost:4186/health >/dev/null; echo "exit $?"
exit 22
```

A browser opened at `http://localhost:4186/` shows the same refusal in place of the playground's page:

```console
$ curl --silent http://localhost:4186/ | jq -c '.error'
{"code":"OriginDenied","message":"Use this process's printed loopback address"}
```

And an MCP client configured with `http://localhost:4186/mcp` gets the refusal for every call:

```console
$ curl --silent -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' http://localhost:4186/mcp | jq -c '.error'
{"code":"OriginDenied","message":"Use this process's printed loopback address"}
```

The fix in each case is `127.0.0.1` and the port from the startup lines. The port has to match as well. If you reach the playground through a port forward that uses a different local port, for example SSH forwarding local port 9000 to 4186, the `Host` header names port 9000 and the API refuses it. We can send that header by hand to see the result:

```console
$ curl --silent -H 'Host: 127.0.0.1:9000' http://127.0.0.1:4186/health | jq -c '.error'
{"code":"OriginDenied","message":"Use this process's printed loopback address"}
```

For an SSH tunnel, keep the same port number at both ends and give the SSH destination, the machine the playground runs on: `ssh -L 4186:127.0.0.1:4186` followed by that machine's name. Then send requests to `http://127.0.0.1:4186`. The Console's server checks the `Host` header more loosely. It accepts `localhost`:

```console
$ curl --silent http://localhost:4187/api/catalogue | jq -c '{tools: (.tools | length)}'
{"tools":27}
```

It refuses another port, with its own code, `HostRefused`, and a message that names the address to use:

```console
$ curl --silent -H 'Host: 127.0.0.1:9000' http://127.0.0.1:4187/api/catalogue
{
  "error": {
    "code": "HostRefused",
    "message": "Use http://127.0.0.1:4187"
  }
}
```

To check a fix, repeat the request on the printed address: for the API, `/health` answers `{"ready":true}`; for the Console, the catalogue request returns its list of tools.

### Changing Console tools from curl

Seven of the Console's 27 tools change data, and over HTTP its server runs them only for a request whose `Origin` header names a loopback address on the Console's own port, such as `http://127.0.0.1:4187` (from `examples/demo-mcp/src/page.ts`, line 185). The Console's page in your browser sends that header with its requests and curl sends none, so the `tool` function gets a refusal before the tool reads its input:

```console
$ tool save_facts '{}' | jq -c '.error'
{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}
$ curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4187/api/tools/save_facts
403
```

The check is there so that a web page from another site, open in your browser, cannot change your playground. After the `Host` check passes, the Console refuses a request whose `Origin` is outside its allowed loopback origins on every route, reads included, with `OriginRefused`:

```console
$ curl --silent -H 'Origin: http://example.com' http://127.0.0.1:4187/api/catalogue
{
  "error": {
    "code": "OriginRefused",
    "message": "Requests come only from the console's own page"
  }
}
```

Nothing was written in either case. To run a changing tool, use the Console page in your browser at the `Triplex Console:` address, or connect an MCP client to the Console's MCP server, which runs over stdio, does not go through this check, and offers all 27 tools as described in [The Console's MCP server](/console#the-console-s-mcp-server). The 20 tools that only read work from `tool` as they are; [Error codes](/error-codes#refusals-from-the-console-tools) lists the Console's other refusals.

### A read past the latest position

The `earlier` action reads a subject at a position you choose. Choose one the store has not reached, and you get a general error, not a code of its own:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'
{"code":"BackendError","message":"The playground database could not complete the action"}
```

The reply has HTTP status 500 and took about three seconds on our playground. In Triplex 0.1 the `earlier` action passes the position to the database gateway. The gateway waits a short time for the store to reach a position it has not reached yet, and if the position is still not available, the action reports that failure as `BackendError`. The message does not say what was wrong, which is why it is listed here. Use a whole number from 0 up to the latest position of this same playground run; a negative number is refused with `InvalidInput` before anything is read. `earlier` itself tells you the latest position when you leave `position` out:

```console
$ api earlier "$S" | jq -c '{currentPosition}'
{"currentPosition":89}
```

On a freshly started playground with the default data set, that is 89, and a read at 89 or below works. The `native` action names the same mistake `BasisNotAvailable`, as [Codes from the Datomic gateway](/error-codes#codes-from-the-datomic-gateway) shows, and [Positions past the head](/pinned-reads#positions-past-the-head) covers reading near the latest position from the SDK.

### PublishBusy from Apply policy to account

The `publish` action, which the API lists as **Apply policy to account**, refuses with HTTP 409 and `PublishBusy` in two situations. Each has its own message (from `examples/playground/service.ts`, lines 808 and 810):

| Message                                            | Why                                                                                                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `A policy application is already starting`         | Another policy run, for any account, is between its first step and its reply. The playground starts one policy activation at a time; the background answer writes of different accounts can overlap. |
| `Answers are still being written for this account` | This account's previous run is still storing its answers in the background.                                                                                                                          |

Nothing was written. Wait and send the same request again. For the second message, you can see when the account is free by polling the previous run with the `release` action while its `progress.state` is `writing`. Both `complete` and `failed` end the run's hold on the account. Here is that check against the policy run the playground makes at startup with the default data set; the account, subject and count in it belong to that data set:

```console
$ R=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
$ api release "{\"accountId\":\"deep-1\",\"subjectId\":\"acct/deep-1/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '.progress | {state, written, total}'
{"state":"complete","written":16,"total":16}
```

All 16 answers are stored, so this run does not hold the account. [Polling a run of your own](/entity-types-at-runtime#polling-a-run-of-your-own) shows the same poll for a run you started, including the `writing` state.

### BackendError or ServerError on a save

`BackendError` with HTTP 500 from `save` means the database did not complete the action, and the save may or may not have committed. Send the identical request again, with the same `commandId`, `expectedPosition` and `changes`, while the same playground run is up. If the original save committed and the retry can read it back, the reply carries its receipt with `duplicate: true`; the retry can still fail if the database is still unavailable. [Refusals from the save actions](/error-codes#refusals-from-the-save-actions) explains why the retry is safe and what to do with each answer. `ServerError`, also HTTP 500, comes from a different handler, in the API's HTTP server outside any action (from `http.ts`, line 184), and you treat it the same way.

For `BackendError`, the launcher's terminal shows a line that starts `Playground action failed`, followed by the action's name and, when there is one, the name of the error (from `http.ts`, line 24). `ServerError` does not log this line. If reads fail the same way, match the run as in [Matching a run to this checkout](#matching-a-run-to-this-checkout) and look at its containers on the daemon it uses:

```sh
docker "${D:?}" ps -a --filter "label=triplex.playground=${P:?}" --format '{{.Names}} {{.Status}}'
```

The normal fully started stack has four running containers. If one shows `Exited`, read the launcher's terminal and that container's log with `docker "${D:?}" logs --tail 40` followed by its name. A fresh database needs a stop and a start, and the stop deletes the current one, so copy out any replies you need first and then follow [A second start in the same checkout](#a-second-start-in-the-same-checkout).

## MCP clients

### Console tools missing from Claude Code

The playground's last startup line is a command that registers the Console's MCP server with Claude Code, `claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp`. When a Claude Code session has none of the Console's tools, one of three things is usually the cause, and you can tell them apart in order.

First, there may be no registration visible from your project. A registration with `--scope local` belongs to the Claude Code project you ran `claude mcp add` in. If no registration with that name is visible from the project you are in, whether local or from another scope, `claude mcp get` says it cannot find it. Here the first sentence of its answer is enough:

```console
$ claude mcp get triplex-playground-console 2>&1 | cut -d. -f1
No MCP server named "triplex-playground-console"
```

That is the answer in a checkout where the command was never run. Run the `claude mcp add` command from the root of the checkout you start Claude Code in.

Second, the playground may not be running in the checkout the registration names. `$PWD` is expanded when you register, so the registration holds the full path of one checkout, and the process it starts looks for a run in that checkout only (from `cli.ts`, line 432). With no run there, it stops at once and the session gets no tools. Run it yourself to see why:

```console
$ node examples/playground/cli.ts console-mcp </dev/null 2>&1 | grep '^Error'
Error: Run pnpm playground start first
```

We ran this in a checkout with no run while a playground was running in another checkout, so a registration that names one checkout while the playground runs in another fails in the same way. Start the playground in the checkout the registration names, or register again from the checkout where it runs.

Third, the session may have started before the playground was ready, so the server failed to connect when the session started it. Wait for the startup lines, then reconnect the server from the `/mcp` command in Claude Code, or start a new session.

To check, run `claude mcp get triplex-playground-console` from the project you use. It shows whether the configured server connects. [The Console's MCP server](/console#the-console-s-mcp-server) explains how the process finds the playground.

### Parse error from the API MCP server

The API's own MCP server also runs over stdio, as `node examples/playground/cli.ts mcp`. It answers `tools/list` by itself, but passes each `tools/call` for one of its tools to the API. It uses the port recorded for this checkout's run when there is one, even if you pass `--port`; otherwise it uses `--port`, which defaults to 4186. When that forwarded request cannot be sent, gets no reply within 40 seconds, or gets a reply that is not JSON, the server answers with a JSON-RPC parse error, not a connection error (from `examples/playground/mcp.ts`, lines 90 and 91). Here we point it at port 4999, where nothing listens, and send one request of each kind:

```console
$ printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accounts","arguments":{}}}' \
    | node examples/playground/cli.ts mcp --port 4999 \
    | jq -c 'if .id == 1 then {id, tools: (.result.tools | length)} else . end'
{"id":1,"tools":13}
{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}
```

The tool list arrives, so the agent sees 13 tools, and the call then fails with `Parse error` and an `id` of `null`. The request was valid JSON, so in this example the error means the server could not fetch or read the API's reply. The same error also comes back for a line of input that is not valid JSON, and a tool name the server does not have gets `-32602` instead. A refused action, by contrast, is an ordinary result with `isError: true`. Check the port the server uses, start the playground or pass the right `--port`, and send the call again. Against a running playground on 4186:

```console
$ printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accounts","arguments":{}}}' | node examples/playground/cli.ts mcp | jq -c '{id, isError: .result.isError}'
{"id":2,"isError":false}
```

## Stopping the playground

### Stop errors

`pnpm playground stop` prints `Stopped the playground and removed its database.` when it removed a run. It prints `The playground is stopped.` when this checkout has no run folder; that says nothing about Docker. When `stop` fails, Node prints the error with a stack trace, and the message is on the line that starts with `Error:` or `TypeError:`. The rule for every row below is the same: before any retry, and before any Ctrl+C, match the run again as in [Matching a run to this checkout](#matching-a-run-to-this-checkout), because the run `owner.json` names can have changed since your last attempt. If cleanup keeps failing, keep the run folder and the listings as they are, and report the error with them.

| Message                                                       | What it means                                                                                                                                                                                          | What to do                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Run directory is being initialized or has no owner`          | The run folder exists without `owner.json`. A start may be in step 1, or the file may have been lost after the run started.                                                                            | Wait a few seconds and look again with `ls -la .runtime/playground`. If `owner.json` does not appear, follow [When the owner cannot be established](#when-the-owner-cannot-be-established).                     |
| `fetch failed`, or a timeout error                            | The process recorded in `owner.json` is running, but nothing answered the stop request at the recorded port within three seconds. The recorded process ID can also belong to a new, unrelated process. | Match the run. If the launcher is matched and still starting or stopping, wait for it and match again. If the process is not this checkout's launcher, the record cannot be matched; leave everything in place. |
| `The process refused the stop request`                        | Something answered at the recorded port but did not accept this checkout's stop token.                                                                                                                 | Match the run. If the listener on the recorded port is not this checkout's launcher, leave everything in place.                                                                                                 |
| `Shutdown is still waiting for its Docker resources`          | The launcher accepted the stop, and 150 seconds later its `owner.json` and its process were both still there.                                                                                          | Look at the launcher's terminal, which shows its cleanup, and wait for the launcher to exit. Then check as in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone).                      |
| `The playground owner changed`                                | When `stop` read `owner.json` a second time, it was missing or named a different run, or the recorded process was still alive.                                                                         | Match whatever run is recorded now before you decide anything about it.                                                                                                                                         |
| `Playground cleanup left owned Docker resources:` and a list  | Docker's removal commands finished, but resources labelled with the run were still there. The list holds their IDs, grouped as containers, volumes, networks and images.                               | Keep the run folder and that list, and investigate those resources with read-only Docker commands, such as `docker "${D:?}" inspect` followed by an ID, before anything else.                                   |
| A line that starts `Docker` and ends with Docker's own output | A Docker command failed. Docker may be unreachable, or it may have refused that one command.                                                                                                           | Read the command and Docker's message. If the recorded Docker service is unavailable, leave the run folder and resources in place. Resume the read-only checks after that service is available.                 |

Whichever row you followed, check the result before you start another run in this checkout, as in [Checking that a stopped run is gone](#checking-that-a-stopped-run-is-gone).
