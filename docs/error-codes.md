---
description: How to read a refusal from the local API, the Console tools and the SDK, tell whether anything was written, and decide whether to retry, with every code, its cause and what to do.
---

# Error codes

By the end of this page you will be able to look at any refusal from Triplex and answer three questions about it: was anything written, is it safe to send again, and what should change before you do. Those answers are what your retry code depends on. A retry that resends a save which already committed, or that gives up on one that never reached the database, is a bug that only shows up when the network misbehaves.

We have met refusals on almost every page so far, one at a time. Here we put them side by side, provoke the ones we have not seen yet, and look at what each reply tells you beyond its code. Every playground request on this page is either a read or is refused before anything is written, so none of them changes your playground.

## Outcome groups

If you have worked with HTTP APIs, you probably sort errors by status code: 4xx is your fault, 5xx is the server's. That rule gets you most of the way here, but not all of it. Two refusals with status 409 can need opposite handling: `StaleSave` means the subject changed and you should read again before deciding anything, while `PublishBusy`, from the playground's Apply policy to account action, means the same request will work if you wait. So in Triplex you branch on the code, and the code puts every refusal into one of four groups:

<svg role="img" viewBox="0 0 930 360" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>Every refusal falls into one of four groups: refused, already saved, busy or not ready, and unknown, each with example codes and what to do next</title>
  <defs>
    <marker id="ec-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="235" y="12" width="460" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="465" y="37" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A request came back refused, or did not come back</text>
  <line x1="465" y1="52" x2="120" y2="88" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="465" y1="52" x2="350" y2="88" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="465" y1="52" x2="580" y2="88" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="465" y1="52" x2="810" y2="88" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <rect x="10" y="92" width="220" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="120" y="113" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Refused</text>
  <text x="120" y="131" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Nothing was written.</text>
  <rect x="240" y="92" width="220" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="350" y="113" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Already saved</text>
  <text x="350" y="131" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Written once, earlier.</text>
  <rect x="470" y="92" width="220" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="580" y="113" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Busy or not ready</text>
  <text x="580" y="131" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Nothing was written.</text>
  <rect x="700" y="92" width="220" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="810" y="113" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Unknown</text>
  <text x="810" y="131" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">It may have been written.</text>
  <rect x="10" y="156" width="220" height="112" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="120" y="178" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">InvalidInput</text>
  <text x="120" y="196" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">SubjectNotFound</text>
  <text x="120" y="214" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">StaleSave</text>
  <text x="120" y="232" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">InvalidTripleError</text>
  <text x="120" y="250" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">TransactionConflictError</text>
  <rect x="240" y="156" width="220" height="112" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="350" y="196" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">duplicate: true</text>
  <text x="350" y="214" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">CommandAlreadyCommittedError</text>
  <rect x="470" y="156" width="220" height="112" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="580" y="187" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Starting</text>
  <text x="580" y="205" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">PublishBusy</text>
  <text x="580" y="223" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">LoadBusy</text>
  <text x="580" y="241" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">busy: true</text>
  <rect x="700" y="156" width="220" height="112" rx="6" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="810" y="196" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">BackendError after a save</text>
  <text x="810" y="214" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">No reply at all</text>
  <text x="810" y="232" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">TransactionOutcomeUnknown</text>
  <line x1="120" y1="268" x2="120" y2="290" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="350" y1="268" x2="350" y2="290" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="580" y1="268" x2="580" y2="290" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <line x1="810" y1="268" x2="810" y2="290" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow)"/>
  <text x="120" y="312" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Change the request, or read</text>
  <text x="120" y="330" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">again, before sending it.</text>
  <text x="350" y="312" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Treat it as done and use</text>
  <text x="350" y="330" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">the earlier receipt.</text>
  <text x="580" y="312" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Wait, then send the</text>
  <text x="580" y="330" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">same request again.</text>
  <text x="810" y="312" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Look up the command ID, or</text>
  <text x="810" y="330" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">resend the same save.</text>
</svg>

Read the diagram column by column. Three of the four groups are definite: either nothing happened, or the change was made once, earlier. Only the last group is a real unknown, and it only arises for requests that write. The rest of this page is about recognising which group you are in from the reply in front of you, starting with the local API.

## Refusals from the local API

The [Introduction](/getting-started) showed the refusals you meet while getting set up: a missing content type, `localhost` in place of `127.0.0.1`, a misspelled field, double quotes around the JSON. We build on those here. You will need the `api` function and the `S` variable from that page, and one more small function that prints only the HTTP status of a request. Its first argument is the port and path, so it works for the Console as well:

```sh
status() { curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:$1"; }
```

### The order of checks

The API does not collect every problem with a request and report them together. It checks the request in a fixed order and answers with the first check that fails. Here is that order, read from the playground's HTTP server:

<svg role="img" viewBox="0 0 820 530" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The ten checks the local API makes on a request, in order, and the status and code it answers with when each one fails</title>
  <defs>
    <marker id="ec-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <text x="40" y="22" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Each check, in order</text>
  <text x="500" y="22" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-2)">traceId is null in these replies</text>
  <rect x="40" y="32" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="52" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">1. Sent to 127.0.0.1 and the printed port</text>
  <rect x="40" y="72" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="92" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">2. A POST to an action that exists</text>
  <rect x="40" y="112" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="132" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">3. Content-Type is application/json</text>
  <rect x="40" y="152" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="172" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4. The playground has finished loading</text>
  <rect x="40" y="192" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="212" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">5. The body is at most 96,000 bytes</text>
  <rect x="40" y="232" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="252" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">6. The body is valid JSON</text>
  <text x="500" y="292" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-2)">traceId is set in these replies</text>
  <rect x="40" y="302" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="322" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">7. Every field matches the action's inputs</text>
  <rect x="40" y="342" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="362" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">8. The account, subject or policy run exists</text>
  <rect x="40" y="382" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="402" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">9. The action's own rules hold</text>
  <rect x="40" y="422" width="400" height="30" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="54" y="442" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">10. The database answers</text>
  <rect x="40" y="482" width="400" height="34" rx="5" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="240" y="504" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Every check passed: the reply has ok: true</text>
  <line x1="240" y1="62" x2="240" y2="70" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="102" x2="240" y2="110" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="142" x2="240" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="182" x2="240" y2="190" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="222" x2="240" y2="230" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="262" x2="240" y2="300" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="240" y1="332" x2="240" y2="340" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="372" x2="240" y2="380" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="412" x2="240" y2="420" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="240" y1="452" x2="240" y2="480" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="47" x2="496" y2="47" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="87" x2="496" y2="87" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="127" x2="496" y2="127" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="167" x2="496" y2="167" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="207" x2="496" y2="207" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="247" x2="496" y2="247" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="317" x2="496" y2="317" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="357" x2="496" y2="357" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="397" x2="496" y2="397" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <line x1="440" y1="437" x2="496" y2="437" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow2)"/>
  <rect x="500" y="32" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="52" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">403 OriginDenied</text>
  <rect x="500" y="72" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="92" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">404 RouteNotFound</text>
  <rect x="500" y="112" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="132" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">415 UnsupportedContentType</text>
  <rect x="500" y="152" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="172" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">503 Starting</text>
  <rect x="500" y="192" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="212" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">413 RequestTooLarge</text>
  <rect x="500" y="232" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="252" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">400 InvalidJson</text>
  <rect x="500" y="302" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="322" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">400 InvalidInput</text>
  <rect x="500" y="342" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="362" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">404 AccountNotFound, SubjectNotFound</text>
  <rect x="500" y="382" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="512" y="402" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">400 or 409, such as StaleSave</text>
  <rect x="500" y="422" width="305" height="30" rx="5" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="512" y="442" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">500 BackendError, 400 gateway code</text>
</svg>

Follow the boxes on the left from top to bottom. A request stops at the first check it fails, and the box to its right is the reply it gets. Everything above the gap is checked by the HTTP server before any action code runs, and everything below it is checked by the action. The last box has two codes because one action, `native`, passes the database gateway's own code through with status 400; we come back to it below.

The order matters as soon as a request has more than one mistake. Send a request to `localhost` and to an action that does not exist:

```console
$ curl --silent -H 'Content-Type: application/json' -d '{}' http://localhost:4186/api/nothing | jq -c '.error'
{"code":"OriginDenied","message":"Use this process's printed loopback address"}
```

The address is check 1, so that is all you hear about. The bad action name is never looked at. Now fix the address but leave out the content type as well as getting the action wrong:

```console
$ curl --silent -d '{}' http://127.0.0.1:4186/api/nothing | jq -c '.error'
{"code":"RouteNotFound","message":"See /openapi.json for available actions"}
```

Check 2 comes before check 3, so the missing header goes unmentioned. The same happens further down. Ask for an account that does not exist, with a `limit` that is out of range:

```console
$ api subjects '{"accountId":"nope","limit":500}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.limit"}
```

The reply names the limit and says nothing about the account, because inputs are checked before anything is looked up. Fix the limit and send it again:

```console
$ api subjects '{"accountId":"nope","limit":5}' | jq -c '.error'
{"code":"AccountNotFound","message":"Choose a fixture account"}
```

That is not a new problem caused by your fix. It was there all along, behind the first one. When fixing one refusal produces a different one, you are working your way down the list, and the new code tells you that every check above it now passes.

You might expect a body that is valid JSON but not an object, such as an empty array, to get `InvalidJson`. It does not:

```console
$ api current '[]' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request"}
```

`InvalidJson` means the text did not parse at all. `[]` parses, so it passes check 6, and the input check then refuses it because an action's input is always an object. A bare `Invalid request`, with no field name after it, means the problem is the request as a whole: it is not an object, a required field is missing, or a field is one the action does not know.

The size check, number 5, comes before the JSON is even parsed. Build a request whose subject ID is 100,000 characters long, with `jq` doing the quoting, and then one of 90,000 characters:

```console
$ api current "$(jq -nc --arg id "$(printf '%0100000d' 0)" '{accountId: "deep-1", subjectId: $id}')" | jq -c '.error'
{"code":"RequestTooLarge","message":"JSON request exceeds the local limit"}
$ api current "$(jq -nc --arg id "$(printf '%090000d' 0)" '{accountId: "deep-1", subjectId: $id}')" | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.subjectId"}
```

The first body is 100,037 bytes, over the 96,000-byte limit, and is refused unread with HTTP status 413. The second is 90,037 bytes. It passes the size check, gets parsed, and is then refused at check 7, because a subject ID can be at most 80 characters long.

### Timings on a refused request

A refused reply still carries `timings`, and two of its fields tell you how far the request got. `traceId` is `null` when the HTTP server refused the request before any action ran. `gatewayMs` is the time the request spent in the database gateway, when the playground observed any; it is `null` when the request never reached the gateway, and also when no gateway timing was recorded for it. Keep a jq filter in a variable that prints the code and those two facts:

```sh
seen='{code: .error.code, traced: (.timings.traceId != null), reachedGateway: (.timings.gatewayMs != null)}'
```

Now try three refusals that stop at different checks. A missing content type stops at check 3, an unknown subject at check 8, and a read past the head at check 10:

```console
$ curl --silent -d '{}' http://127.0.0.1:4186/api/accounts | jq -c "$seen"
{"code":"UnsupportedContentType","traced":false,"reachedGateway":false}
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}' | jq -c "$seen"
{"code":"SubjectNotFound","traced":true,"reachedGateway":false}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' | jq -c "$seen"
{"code":"BackendError","traced":true,"reachedGateway":true}
```

Only the third request has a gateway timing, and here that matches how far each request got. It is a useful field for your logs, but it is a measurement, not a record of what the database did. A `null` can also mean the timing was not collected, so it does not prove that a save never reached the database; for a save whose outcome you do not know, look for its command ID whatever `gatewayMs` says. A set `gatewayMs` does not prove a write either, as the refused saves further down show: it means the action talked to the database, not that it wrote anything.

### Refusals from the read actions

The Introduction met `AccountNotFound` with a misspelled account name. `SubjectNotFound` has a less obvious cause: a correct subject ID sent with the wrong account:

```console
$ api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

The subject exists, but in `deep-1`. The account a subject belongs to is part of its ID, and the API checks that the two agree, so a script that loops over accounts cannot read one account's subject through another account by mistake. Send a `wide-2` subject with `wide-2` and the read works:

```console
$ api current '{"accountId":"wide-2","subjectId":"acct/wide-2/pl:00000001"}' | jq -c '{ok, position}'
{"ok":true,"position":89}
```

[Journal and field history](/history) paged through the journal with two fields, `snapshotPosition` and `beforePosition`. `snapshotPosition` works on its own and pins the first page. `beforePosition` does not, and sending it without `snapshotPosition` gets its own code:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":60}' | jq -c '.error'
{"code":"MissingSnapshotPosition","message":"Pass snapshotPosition with beforePosition"}
$ status 4186/api/history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":60}'
400
```

The snapshot says which state of the journal the pages are cut from, so that saves arriving while you page do not shift the pages under you. A `beforePosition` without it has nothing to be measured against. Add the snapshot and you get the page:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":89,"beforePosition":60}' | jq -c '[.records[].position]'
[53,6]
```

The [Change feed](/change-feed) cursor, `fromT`, is easy to get wrong in a different way. It looks like a number, so the natural thing is to send it as one:

```console
$ api feed '{"fromT":1000}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
```

It has to be a string of digits. Datomic counts in signed 64-bit integers, and a JSON number in JavaScript loses precision above 2<sup>53</sup>, so a cursor sent as a number could quietly point somewhere else. Sending it as text keeps every digit. Text is still checked, though: a string of digits larger than the biggest signed 64-bit value is refused with its own code:

```console
$ api feed '{"fromT":"9999999999999999999"}' | jq -c '.error'
{"code":"InvalidCursor","message":"The native cursor exceeds a signed 64-bit tick"}
```

The text has a fixed form too. It must be digits with no leading zero and at most 19 of them, so `"0090"` is refused at the input check, before the feed looks at its value:

```console
$ api feed '{"fromT":"0090"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
```

The fix for all three is to send back the `nextT` from the previous reply, exactly as you received it. Here is the case the API cannot catch for you. A cursor that is well formed but far ahead of the database is not refused. Send the largest value it accepts:

```console
$ api feed '{"fromT":"9223372036854775807"}' | jq -c '{ok, records: (.records | length), nextT}'
{"ok":true,"records":0,"nextT":"9223372036854775807"}
```

The reply is a success with no records, and `nextT` is the cursor you sent. A program that polls with this cursor gets empty pages forever and never sees an error. If a feed reader goes quiet while the database is clearly changing, compare its cursor with the one a feed call without `fromT` starts from:

```console
$ api feed '{}' | jq -c '{fromT, nextT}'
{"fromT":"4949","nextT":"4949"}
```

Here the feed starts at tick 4949, nowhere near the cursor above.

A policy run ID, the `policyRunId` that the `publish` action returns when it applies a policy to an account, belongs to that account, and the `release` action checks that too. The `accounts` reply lists one run the playground made at startup. Read it through `deep-1`, then through `wide-2`:

```console
$ R=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
$ api release "{\"accountId\":\"deep-1\",\"subjectId\":\"acct/deep-1/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '{ok, state: .progress.state}'
{"ok":true,"state":"complete"}
$ api release "{\"accountId\":\"wide-2\",\"subjectId\":\"acct/wide-2/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '.error'
{"code":"ReleaseNotFound","message":"Choose a policy run from this account"}
```

Same policy run ID, and from the other account it is "not found", not "forbidden". The API does not tell one account that another account's run exists. [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) covers the action itself.

### Codes from the Datomic gateway

Every code so far was chosen by the playground. The `native` action is different: it sends your Datalog straight to the Datomic read gateway, and when the gateway refuses the query or its basis with HTTP 400, 409 or 422, the playground passes the gateway's own code through, with HTTP status 400. Any other gateway failure comes back as `BackendError` with HTTP status 500. Send a query that does not parse:

```console
$ api native '{"query":"[:find ?x :where"}' | jq -c '.error'
{"code":"InvalidValue","message":"The Datomic gateway rejected this query or basis"}
```

The message is the playground's, and the same for every gateway refusal. The code is the part that tells you what happened. To see a different one, take the example query from the `accounts` reply and run it at two positions. First at position 5, before our subject had any facts:

```console
$ Q=$(api accounts '{}' | jq -r '.examples[0].query')
$ api native "$(jq -nc --arg q "$Q" '{query: $q, position: 5}')" | jq -c '{ok, records, position}'
{"ok":true,"records":[],"position":5}
```

That is not an error. Position 5 exists, and at that position the answer is empty. Now ask at position 90, one past the head:

```console
$ api native "$(jq -nc --arg q "$Q" '{query: $q, position: 90}')" | jq -c '.error'
{"code":"BasisNotAvailable","message":"The Datomic gateway rejected this query or basis"}
$ status 4186/api/native "$(jq -nc --arg q "$Q" '{query: $q, position: 90}')"
400
```

This is the gateway's name for the problem we met in [Positions and pinned reads](/pinned-reads), where `earlier` at position 90 waited about two seconds and failed with `BackendError` and status 500. The mistake is the same, and so is the two-second wait for the position to arrive. The difference is only in how each action reports it: `native` passes the gateway's code through, and `earlier` does not. An empty answer, on the other hand, is never a refusal. If you expected rows and got none, check the position before you look for an error.

### Refusals from the save actions

`save`, `duplicate`, `publish`, `erase` and `load` can change the playground. Run the following `save` requests on your own fresh playground. The `seen` filter shows where the store refused each of the three inputs from [Saves and receipts](/saves-and-receipts).

```console
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"errors-note-1","changes":{":subject/status":"Done"}}' | jq -c "$seen"
{"code":"InvalidInput","traced":true,"reachedGateway":false}
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"errors-ahead-1","changes":{":subject/note":"Form received"}}' | jq -c "$seen"
{"code":"FuturePosition","traced":true,"reachedGateway":true}
$ api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":0,"commandId":"errors-before-1","changes":{":subject/note":"Form received"}}' | jq -c "$seen"
{"code":"StaleSave","traced":true,"reachedGateway":true}
```

The input check refuses the first request because `save` accepts `Active` and `Review` as statuses. For the other two, `save` looks up the command ID before it can write. It compares `expectedPosition` with the head and returns `FuturePosition` because 9000 is ahead of 89. It reads the subject at position 0 and returns `StaleSave` because the subject did not exist there. Check the head with the `S` variable from the Introduction.

```console
$ api current "$S" | jq -c '{position}'
{"position":89}
```

The fresh playground starts at 89 and the three refusals leave that position unchanged. A refused save can have a `gatewayMs` value from a read. The error code tells you the outcome.

Each definite code tells you what to change. `StaleSave` and `FuturePosition` mean your read is out of date, so read `current` again and decide from what you see. `CommandReused` means your command ID already belongs to a save with different content, so this change needs an ID of its own. `PublishBusy` and `LoadBusy` mean another run is in progress, so wait and send the same request.

The one that is not definite is `BackendError` from a `save`. The save may or may not have committed. Send the exact same request again, with the same `commandId`, `expectedPosition` and `changes`, while the same playground run is up (stopping the playground deletes its database, and with it the record of which command IDs were saved). If the first attempt committed, you get its receipt back with `duplicate: true`, and no second save is made. If it did not, this attempt tries the save again, and it can still be refused like any other: with `StaleSave` if the subject's facts changed in the meantime, in which case you read again and decide, or with `BackendError` again if the gateway is still unreachable. So the same request, resent, saves at most once, and you keep resending it until you get a receipt or a definite refusal. That is why the command ID is a required field of `save`.

### Every code the local API returns

Here is the full list. Read the "Written?" column first: it answers the first of the three questions, and it says "No" on every row except the two with status 500.

| HTTP | Code                      | Why it happens                                                                                                | Written?            | What to do                                                                                                                             |
| ---- | ------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `InvalidInput`            | A field is missing, unknown, the wrong type or out of range, or the body is not an object.                    | No                  | Fix the field the message names. A bare `Invalid request` means the body as a whole: not an object, a missing field or an unknown one. |
| 400  | `InvalidJson`             | The body does not parse as JSON.                                                                              | No                  | Send valid JSON. Check the shell quoting first.                                                                                        |
| 400  | `MissingSnapshotPosition` | `history` received `beforePosition` without `snapshotPosition`.                                               | No                  | Send both, from the previous page's reply.                                                                                             |
| 400  | `InvalidCursor`           | A `feed` cursor is above the largest signed 64-bit value.                                                     | No                  | Send the `nextT` from the previous reply.                                                                                              |
| 400  | `EmptyLoad`               | `load` received a save rate and a read rate of zero.                                                          | No                  | Set one rate above zero.                                                                                                               |
| 400  | `NotRemovalExample`       | `erase` named a subject other than the removal example.                                                       | No                  | Use the IDs in `accounts.removalExample`.                                                                                              |
| 400  | A gateway code            | `native` sent a query or position the Datomic gateway refused, such as `InvalidValue` or `BasisNotAvailable`. | No                  | Fix the query, or use a position from a reply of this database.                                                                        |
| 403  | `OriginDenied`            | The request's address or `Origin` is not the playground's printed address.                                    | No                  | Use `127.0.0.1` and the printed port.                                                                                                  |
| 404  | `RouteNotFound`           | The path is not an action, or the method is not `POST`.                                                       | No                  | Check the name against `/openapi.json`.                                                                                                |
| 404  | `AccountNotFound`         | The account ID is not in the data set.                                                                        | No                  | Use an account from `api accounts '{}'`.                                                                                               |
| 404  | `SubjectNotFound`         | The subject is not in that account, including a subject ID from another account.                              | No                  | Use a subject from `api subjects` for the same account.                                                                                |
| 404  | `ReleaseNotFound`         | The policy run ID is unknown or belongs to another account.                                                   | No                  | Use the `policyRunId` that `publish` returned for this account.                                                                        |
| 409  | `StaleSave`               | The subject changed after the read at `expectedPosition`, or did not exist then.                              | No                  | Read `current` again and send a new save. The refused one stored nothing, its `commandId` included.                                    |
| 409  | `FuturePosition`          | `expectedPosition` is ahead of the database.                                                                  | No                  | Read `current` again and use its `position`.                                                                                           |
| 409  | `CommandReused`           | The `commandId` belongs to a save with different content.                                                     | No                  | Give the new change its own `commandId`.                                                                                               |
| 409  | `PublishBusy`             | A policy activation is being committed, or the account is still storing answers.                              | No                  | Wait, then poll `release` or send the same request.                                                                                    |
| 409  | `LoadBusy`                | A `load` run is already active.                                                                               | No                  | Wait for it to finish.                                                                                                                 |
| 413  | `RequestTooLarge`         | The body is over 96,000 bytes.                                                                                | No                  | Send a smaller request.                                                                                                                |
| 415  | `UnsupportedContentType`  | The request lacks `Content-Type: application/json`.                                                           | No                  | Set the header, or use `api`.                                                                                                          |
| 500  | `BackendError`            | The database could not complete the action.                                                                   | Unknown for a write | For a `save`, resend the exact request. For a read, read again.                                                                        |
| 500  | `ServerError`             | The server failed outside any action.                                                                         | Unknown for a write | As for `BackendError`, and see [Troubleshooting](/troubleshooting).                                                                    |
| 503  | `Starting`                | The playground is still loading its data.                                                                     | No                  | Wait until `GET /health` returns `{"ready":true}`.                                                                                     |
| 503  | `ErasureUnavailable`      | The removal example is not available in this run.                                                             | No                  | Check whether `accounts` returns `removalExample`.                                                                                     |

### The same codes over MCP

An agent connected to the playground over MCP calls the same actions, and gets the same codes in a different wrapper. Send the unknown-subject read as an MCP tool call:

```console
$ curl --silent -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}' \
    http://127.0.0.1:4186/mcp | jq -c '.result | {isError, error: .structuredContent.error}'
{"isError":true,"error":{"code":"SubjectNotFound","message":"Choose a subject in this account"}}
$ status 4186/mcp '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}'
200
```

The HTTP status is 200, because the MCP call itself worked. The refusal is inside the result, marked `isError`, with the same `code` and `message` the plain API returned. So an agent should branch on `error.code` exactly as your scripts do, and ignore the HTTP status. The one exception is a tool name that does not exist, which is a protocol error rather than a refused action:

```console
$ curl --silent -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"nothing","arguments":{}}}' \
    http://127.0.0.1:4186/mcp | jq -c '.error'
{"code":-32602,"message":"Unknown tool"}
```

## Refusals from the Console tools

The Console's tools run on a separate server with its own checks, and its refusals are shaped differently. There is no `ok` field and no `timings`. A refused call returns an object with an `error` field and nothing else. Ask for subject 999:

```console
$ tool read_subject '{"account":"deep-1","subject":999}' | jq -c '.'
{"error":{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}}
$ status 4187/api/tools/read_subject '{"account":"deep-1","subject":999}'
400
```

The message gives the valid range, which is the thing you need to fix the request. Most Console refusals are HTTP status 400 like this one. A few come from the server's own checks, before the tool runs, and have other statuses. A tool name that does not exist is a 404:

```console
$ tool read_everything '{}' | jq -c '.'
{"error":{"code":"UnknownTool","message":"No tool named read_everything"}}
$ status 4187/api/tools/read_everything '{}'
404
```

On your own playground, use the shell helper to see the HTTP 403 for a write tool without an `Origin` header.

```console
$ tool save_facts '{}' | jq -c '.'
{"error":{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}}
$ status 4187/api/tools/save_facts '{}'
403
```

The server checks for the Console's `Origin` header before reading a write tool's body. The shell helper omits that header. The Console's MCP process takes calls over stdio.

Two more refusals come from the server itself and not from a tool. A path under `/api/` that is not a Console route is a 404 with its own code, and a tool called with `GET` is a 405:

```console
$ curl --silent -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4187/api/nothing | jq -c '.'
{"error":{"code":"NotFound","message":"/api/nothing"}}
$ curl --silent http://127.0.0.1:4187/api/tools/read_subject | jq -c '.'
{"error":{"code":"MethodNotAllowed","message":"POST a JSON body"}}
```

So in the Console, a refusal with any status other than 400 means the request never reached a tool. Fix the address, the method or where you call from, and the tool runs.

### Input checks in the Console

The Console checks a tool's inputs with its own schema, and its messages read differently from the API's. Send the subject number as a word:

```console
$ tool read_subject '{"account":"deep-1","subject":"one"}' | jq -r '.error.code, .error.message'
InvalidInput
✖ Invalid input: expected number, received string
  → at subject
```

The code is the familiar `InvalidInput`. The message is two lines: what was wrong, and where. Here is a difference that is easy to miss if you are used to the API. The API refuses any field it does not know:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","colour":"red"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request"}
```

The Console drops fields it does not know and carries on:

```console
$ tool read_subject '{"account":"deep-1","subject":1,"colour":"red","attribute":":subject/status"}' | jq -c '{subjectId, facts: [.facts[].value]}'
{"subjectId":"acct/deep-1/pl:00000001","facts":["Active"]}
```

So a misspelled optional input to a Console tool is not refused. It is ignored, and the tool runs without it. If a tool seems to ignore an input such as `attribute` or `basis`, check its spelling against the [tool catalogue](/tools) before anything else.

One limit to know about in 0.1: a body that is not JSON comes back with the generic code `Error` and the JSON parser's message, not with a code of its own:

```console
$ tool read_subject '{' | jq -c '.'
{"error":{"code":"Error","message":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}}
```

The HTTP status is 400, as for any other input mistake. If your code sees `Error` with status 400, check that it sent valid JSON.

### Store refusals inside a tool

When the refusal comes from the store and not from the Console, the error object carries more. Ask `ask_across_subjects` for a count and force the index route on `:subject/role`, an attribute that is not declared for the index, as [Questions across subjects](/questions) explains. The first line defines that page's `ask` helper again, without its cursor argument, in case your shell is new. Here is the whole refusal:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1}"; }
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count","route":"index"' | jq '.error'
{
  "code": "AttributeNotIndexed",
  "message": "That attribute (or every attribute, on a database without a declaration) is not declared for the index, so the fast route cannot answer it. (store: AttributeNotIndexed, :subject/role is not declared)",
  "refused": true,
  "busy": false,
  "explanation": "That attribute (or every attribute, on a database without a declaration) is not declared for the index, so the fast route cannot answer it.",
  "storeCode": "AttributeNotIndexed",
  "storeMessage": ":subject/role is not declared",
  "status": 409,
  "route": "index"
}
```

Two flags sort these for you. `refused: true` means the store answered and the answer is no: sending the same question again gets the same refusal. `busy: true` means the store is answering another question for this account, and the same question will work in a moment. The SDK waits out busy answers before the Console sees them, so you get `busy: true` only when that waiting has run out, and sending the question again is the right response. `storeCode`, `storeMessage` and `status` are the gateway's own answer, kept beside the Console's plain-language `explanation`. The Console replied with HTTP status 400; the 409 inside is the gateway's status.

Leave `route` at its default, `auto`, and the same question gets an answer:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count"' | jq -c '{count, route: .route.code, indexRefusal: .route.indexRefusal.code}'
{"count":16,"route":"sweep","indexRefusal":"AttributeNotIndexed"}
```

Sixteen subjects, counted by the slow route that reads each subject, and the reply records the refusal that sent it there. A refusal you did not see is still in the reply, which is how you find out that a question you expected to be fast was not.

### Saves through the Console tools

The API's `save` makes you choose a command ID, and that is what makes a resend safe. Most of the Console's write tools do not take one. The catalogue says which do; ask it for every tool that changes data:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.changes) | {name, commandId: (.inputSchema.properties | has("commandId"))}'
{"name":"define_entity_type","commandId":false}
{"name":"move_live","commandId":false}
{"name":"create_entity","commandId":true}
{"name":"save_facts","commandId":false}
{"name":"correct_past_value","commandId":false}
{"name":"retire_fact","commandId":false}
{"name":"remove_on_request","commandId":false}
```

Only `create_entity` takes one, and its description in the catalogue says what a repeat does:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | select(.name == "create_entity") | .inputSchema.properties.commandId.description'
Idempotency key; repeating it returns CommandAlreadyCommitted
```

So a `create_entity` call with a `commandId` is safe to send again after a lost reply: if the first one committed, the second is refused with `CommandAlreadyCommitted` and nothing new is created. That refusal says the command ID is taken, not that it was taken by the entity you meant, so if your command IDs could ever be reused, read the entity it created and compare it with the values you sent before you treat the work as done. The other tools make up a new command ID on every call, so calling `save_facts` again after a lost reply can save a second time. Before you send one of those again, look in the subject's journal for the first call's change. Finding it settles the question. Not finding it does not, while the first call could still be on its way to the store, so wait and look again before you decide it failed; [Console and MCP tools](/console) shows how, and [MCP client connections](/agents) covers the same case for agents.

The rest of what can go wrong in a Console save comes from reading the tools' code, because showing it would change the playground. `save_facts` commits only if the record's facts have not changed since the tool read them. If another save got in first, the call is refused with the store's own tag as the code, `TransactionConflictError`, and nothing is written: read the subject again and decide from what you see. `create_entity` handles that case itself by trying up to three times, and answers `Conflict` if every try loses. And because the Console passes store failures through by their tag, a save whose outcome is unknown on the Datomic store arrives as the code `WriteError`. It is not the only code that can follow a write, though. Several write tools commit first and then read the result back or check it, and that later step can fail with a read error, a gateway code or `RemovalUnavailable` after the change has been committed. So after any error from a write tool whose outcome you are not sure of, check the journal, or the operation's receipt, before you send it again.

### Every code the Console tools return

The table lists the codes by where they come from. The first rows are the server's own checks, which are the only ones with a status other than 400. As in the API's table, read the "Written?" column first. It describes the tool's save. A write tool that has already committed can still fail afterwards while it reads its result back, with one of the read or gateway codes below, so for a write tool any code other than a definite refusal of the input means you have to look. The table lists the common codes; a tool can also return its own code or a gateway's code from the operation it ran, and the server answers HTTP 500 if something fails outside a tool.

| HTTP | Code                       | Why it happens                                                                                                                                                     | Written?    | What to do                                                                          |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------- |
| 403  | `HostRefused`              | The request's `Host` is not a loopback address with the Console's port.                                                                                            | No          | Use the printed Console address.                                                    |
| 403  | `OriginRefused`            | The request carries an `Origin` from another page.                                                                                                                 | No          | Call from the Console's page, curl or MCP.                                          |
| 403  | `OriginRequired`           | A tool that changes data was called without the Console page's `Origin`.                                                                                           | No          | Use the browser or MCP for the nine write tools.                                    |
| 404  | `UnknownTool`              | There is no tool with that name.                                                                                                                                   | No          | Check `GET /api/catalogue`.                                                         |
| 404  | `NotFound`                 | The path under `/api/` is not a Console route.                                                                                                                     | No          | Call `/api/tools/<name>`.                                                           |
| 405  | `MethodNotAllowed`         | The call used a method other than `POST`.                                                                                                                          | No          | Send a `POST` with a JSON body.                                                     |
| 400  | `InvalidInput`             | An input is missing, malformed or not allowed with another one, or the body is over 1,048,576 characters as JavaScript counts them (UTF-16 code units, not bytes). | No          | Fix the input. The message names it.                                                |
| 400  | `Error`                    | The body is not JSON.                                                                                                                                              | No          | Send valid JSON.                                                                    |
| 400  | `UnknownAccount`           | The account is not in the database.                                                                                                                                | No          | Use an account from `list_accounts`.                                                |
| 400  | `UnknownSubject`           | The subject number is outside the account's range.                                                                                                                 | No          | Use a number in the range the message gives.                                        |
| 400  | `UnknownType`              | The entity type is not in the version `live` points at.                                                                                                            | No          | Define it with `define_entity_type`.                                                |
| 400  | `UnknownRelease`           | The configuration version ID is not in this database.                                                                                                              | No          | Use an ID from `list_releases`.                                                     |
| 400  | `NoRelease`                | No version is published yet, so `live` points at nothing.                                                                                                          | No          | Define an entity type first.                                                        |
| 400  | `AlreadyLive`              | `move_live` named the version `live` already points at.                                                                                                            | No          | Nothing to do.                                                                      |
| 400  | `RecordTimeOutOfRange`     | A `basis` names a `recordedAt` before this database's first record time.                                                                                           | No          | Use a time inside the range the message gives.                                      |
| 400  | `Reserved`                 | The name belongs to the loader or the store, such as an attribute starting `:triplex`.                                                                             | No          | Choose another name.                                                                |
| 400  | `AttributeTypeFixed`       | The attribute already exists with another value type.                                                                                                              | No          | Add a new attribute key.                                                            |
| 400  | `InvalidAttribute`         | The attribute name or value does not fit the record being changed.                                                                                                 | No          | Read the message. It says which rule applies.                                       |
| 400  | `InvalidValue`             | A value does not match its tag or the SDK value domain.                                                                                                            | No          | Check the value and its type.                                                       |
| 400  | `UnknownReference`         | `create_entity` names a referenced entity that has no current facts.                                                                                               | No          | Check the entity ID.                                                                |
| 400  | `ReferenceTargetMismatch`  | `create_entity` names a referenced entity of another type.                                                                                                         | No          | Point the reference at an entity of the declared type.                              |
| 400  | `NotAWorkingCopy`          | The tool changes data and this connection does not allow changes.                                                                                                  | No          | Connect to the playground.                                                          |
| 400  | `NothingToCorrect`         | The field had no value on the correction date.                                                                                                                     | No          | Check the date with `field_history`.                                                |
| 400  | `NothingToRetire`          | The field has no current value.                                                                                                                                    | No          | Nothing to do.                                                                      |
| 400  | `ConfigurationMoved`       | Another version was created while this one was prepared, twice in a row.                                                                                           | No          | Read the types again and retry.                                                     |
| 400  | `TransactionConflictError` | Another save changed the record between the tool's read and its save.                                                                                              | No          | Read again and decide whether to save.                                              |
| 400  | `Conflict`                 | `create_entity` lost to another change three times in a row.                                                                                                       | No          | Send the same call again.                                                           |
| 400  | `StaleSave`                | A record changed after `expectedPosition`.                                                                                                                         | No          | Read the record again before saving.                                                |
| 400  | `AccountMismatch`          | A reference points outside the record's account.                                                                                                                   | No          | Use a reference in the same account.                                                |
| 400  | `CommandAlreadyCommitted`  | `create_entity` received a `commandId` that is already saved.                                                                                                      | Yes, before | Do not send it again. Read the entity it created and check it is the one you meant. |
| 400  | `WriteError`               | A write tool's save failed in the store, possibly with an unknown outcome.                                                                                         | Look it up  | Read the subject's journal before calling again.                                    |
| 400  | `QueryRefused`             | The query would read every record, or uses a clause this tool does not run.                                                                                        | No          | Ask one subject, or use `ask_across_subjects`.                                      |
| 400  | `DatalogValidationError`   | The query is malformed.                                                                                                                                            | No          | Fix the query. The message names the variable or clause.                            |
| 400  | `InvalidCursor`            | A `query` cursor uses the old format, or the request changed its query, source, position, record time or valid time.                                               | No          | Start the query again without a cursor.                                             |
| 400  | `Deadline`                 | The store stopped the query at its 30-second deadline.                                                                                                             | No          | Ask a narrower question.                                                            |
| 400  | `ReadDeclined`             | The read gateway declined the read.                                                                                                                                | No          | Try again.                                                                          |
| 400  | `Inconsistent`             | A page of a question moved position while it was read.                                                                                                             | No          | Ask the question again.                                                             |
| 400  | `RemovalUnavailable`       | The playground did not connect or verify the removal tool.                                                                                                         | No          | Restart the playground.                                                             |
| 400  | `NotShown`                 | `remove_on_request` ran on a database with protected fields but no removal runner.                                                                                 | No          | Run the playground's removal example instead.                                       |
| 400  | A store code               | The store refused a question, as in the section above.                                                                                                             | No          | Read `explanation`. If `busy` is `true`, try again.                                 |

The store codes you are most likely to meet are `AttributeNotIndexed`, `CursorMismatch`, `ProtectedValueLookup`, `UnsupportedOperation` and `BasisNotAvailable`. Each one arrives with its `explanation` sentence, so you do not need a table to read them.

## Errors from the SDK

The SDK does not throw when a save or a read fails. A failed operation is an Effect failure, and the failure is a value with a `_tag` naming the error. Earlier pages used `Effect.flip` to print these, and here we look at what it does. Save with a command ID, then run the same save again and flip the result. We shorten the save ID in the message so the output is the same on every run:

<<< @/snippets/guide/errors.ts#flip

```text
CommandAlreadyCommittedError
Command note-0001 already committed as _tx/...
```

`Effect.flip` swaps success and failure: the failure becomes the value, so we can print it like any other value. An error is more than a message. Each tag has its own fields, and this one carries the command ID and the ID of the save that already committed:

<<< @/snippets/guide/errors.ts#fields

```text
note-0001 _tx/...
```

TypeScript only lets us read `transactionId` inside the `if`, because only `CommandAlreadyCommittedError` has it. That is the pattern for everything below: check the tag, then use the fields that tag guarantees.

### Handling one kind of error

Printing an error is fine for a guide. In real code you want to handle one kind of failure and let the rest through, and `Effect.catchTag` does that. Here a duplicate save is not a problem at all, because we can look up the original and carry on with its position:

<<< @/snippets/guide/errors.ts#catch

```text
1
```

We got position 1, the original save, and the program never saw a failure. To handle several kinds in one place, `Effect.catchTags` takes one handler per tag. Here we send a note with a NUL character in it, which the store refuses:

<<< @/snippets/guide/errors.ts#tags

```text
fix the value: Value is outside memory/kv's exact storage domain
```

The `InvalidTripleError` handler ran. A failure with a tag you did not list would have passed through unchanged.

You might wonder what happens if you name a tag that `transact` never fails with. A common way to do that is to carry a playground code such as `StaleSave` over into SDK code:

<<< @/snippets/guide/errors.ts#wrong-tag

TypeScript refuses that line, and its message lists the six tags `transact` can fail with: `WriteError`, `InvalidTripleError`, `TransactionConflictError`, `CommandAlreadyCommittedError`, `ConstraintViolationError` and `ReadError`. The snippet keeps the line only so that the type check proves it is refused. So you cannot write a handler for an error that `transact` never returns, and the compiler's message is the complete list for your version of the SDK.

A failure you do not handle stays a failure. `Effect.exit` shows the outcome without throwing:

<<< @/snippets/guide/errors.ts#uncaught

```text
Failure
```

Run the whole file to see every output above in order:

```console
$ pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/errors.ts
CommandAlreadyCommittedError
Command note-0001 already committed as _tx/...
note-0001 _tx/...
1
fix the value: Value is outside memory/kv's exact storage domain
Failure
```

### Whether anything was written

Now back to the three questions from the top of the page. For a save, the tag answers the first one. This function sorts a failure into three answers:

<<< @/snippets/guide/error-codes-outcomes.ts#outcome

Three tags mean the store refused the save before writing anything. One means the save is already stored. For everything else, the function says "look it up", and it is deliberately cautious. A plain `WriteError` can come from a definite refusal such as an empty command ID, but on the Datomic store it can also come from a save whose fate is not known, and the tag alone does not tell those apart. Looking the command ID up with `transactionByCommand` is a read or two on the Datomic store. It tells you whether a save under that command ID was recorded; it does not tell you that the recorded save is the change you meant, which the recipe below checks as well. Try the function on four real failures from the in-memory store:

<<< @/snippets/guide/error-codes-outcomes.ts#classify

```text
a NUL character in the note: InvalidTripleError -> refused
a precondition that does not hold: TransactionConflictError -> refused
the same command ID again: CommandAlreadyCommittedError -> already saved
an empty command ID: WriteError -> look it up
position: 1 -> 1
```

The last line is the proof. Four refused saves, and the store is still at position 1, the one save that worked. If you are used to wrapping several SQL statements in a transaction and rolling back when one fails, a Triplex save already behaves that way: it is all or nothing, so a refusal never leaves part of a save behind.

Here is the case the function guards against. The Datomic store reports an unknown outcome with `TransactionOutcomeUnknown`, and its tag is `WriteError`. The in-memory store never produces one, so we build one by hand to look at it:

<<< @/snippets/guide/error-codes-outcomes.ts#unknown

```text
WriteError outcome-unknown note-0002
true look it up
```

Its `_tag` is `WriteError`, so `Effect.catchTag("WriteError", ...)` catches it together with every definite `WriteError`. A handler that treats every `WriteError` as "refused, nothing written" is wrong exactly in this case. The `reason` field, `outcome-unknown`, is what tells them apart, and `commandId` tells you what to look up.

### A save with an unknown outcome

When the reply to a save is lost, you cannot tell whether the save committed. With a command ID you do not need to guess: look the command up, and use what you find or send the save again. What you find needs one check. A command ID says which save it was, not what the save contained, so a bug that reuses an ID for a different change would otherwise look like success. This function stores a description of the change in the save's `correlationId` and compares it when the lookup finds something:

<<< @/snippets/guide/error-codes-outcomes.ts#recipe

`Effect.catch` handles any failure, and `outcomeOf` decides what to do with it. A refusal stays a failure, because sending it again would be refused again. Anything else leads to a lookup by command ID. Here the description is the note's text; [Retries and command IDs](/retries-and-command-ids) builds a hash of the whole change instead.

We cannot make the in-memory store lose a reply, so we simulate both ways it can happen. In the first, the save commits and then the reply is lost. In the second, the failure comes before the save reaches the store. The third run is the mistake the check is there for: a different note sent with the first run's command ID:

<<< @/snippets/guide/error-codes-outcomes.ts#recipe-runs

```text
{ position: 2, how: 'found the earlier save' }
position: 2
{ position: 3, how: 'sent again' }
position: 3
CommandReused position: 3
```

Look at the positions. In the first case the save committed at position 2, the lookup found it with the same description, and nothing new was written: the store is still at 2. In the second case the lookup found nothing, the save was sent again, and it committed once, at 3. Both end with one save of the change, and the code did not need to know which case it was in. The third is refused with `CommandReused` and writes nothing, instead of reporting someone else's save as its own. If the lookup finds nothing while the first attempt could still be on its way, sending again with the same command ID is still safe: whichever attempt commits first claims the ID, and the other is refused with `CommandAlreadyCommittedError`, which leads back to the lookup. That is the reason to give every save a command ID.

### SDK errors from saves and reads

These are the tags you will meet, with the page that showed each one. The "Written?" column is the answer `outcomeOf` gives.

| `_tag`                         | Raised by             | Why it happens                                                                                                                | Written?    | What to do                                                                                             |
| ------------------------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| `InvalidTripleError`           | A save                | A value is outside what the store keeps exactly, as in [Value types](/value-types).                                           | No          | Fix the value. The error's `value` field holds it.                                                     |
| `TransactionConflictError`     | A save                | A precondition does not hold, as in [Saves and receipts](/saves-and-receipts).                                                | No          | Read again and build a new save from the fresh read.                                                   |
| `ConstraintViolationError`     | A save with `enforce` | The save breaks a rule of its entity type, as in [Manage entity types in code](/entity-types-in-code#saves-the-rules-refuse). | No          | Fix the record. `violations` lists each rule.                                                          |
| `CommandAlreadyCommittedError` | A save                | The command ID already belongs to a committed save.                                                                           | Yes, before | Read the original save, `transactionId`, and check it is this change before treating the save as done. |
| `WriteError`                   | A save                | Many causes, from an empty command ID to an unknown outcome. Check `reason`.                                                  | Look it up  | Look the command ID up with `transactionByCommand`.                                                    |
| `ReadError`                    | A read, or a save     | The store could not read, as in [Journal and field history](/history).                                                        | Look it up  | Retry a read. For a save, look the command ID up.                                                      |
| `DatalogValidationError`       | A query               | The query is malformed, as in [Questions across subjects](/questions).                                                        | Not a write | Fix the query. The message says where.                                                                 |
| `PaginationCursorError`        | A paged query         | The cursor does not belong to this query, as in [Positions and pinned reads](/pinned-reads).                                  | Not a write | Start the query again. `reason` says which part did not match.                                         |

## Errors only on the Datomic store

The in-memory store cannot show the next few, because they come from talking to the Datomic gateways over the network. Your application meets them in production. Here is what each one means and what the SDK does about it before your code sees anything.

### Settling an unknown outcome

With most database drivers, a timeout on a write leaves the question to you: the driver reports the timeout, and you work out whether the write happened. The Datomic store asks the gateway first. Every save is sent with an operation ID, and when the reply does not arrive, the store uses that ID to find out what happened:

<svg role="img" viewBox="0 0 880 280" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>What the Datomic store does with the answer to a save: a 4xx means nothing was written, though a conflict can be replayed, and a 5xx or no answer leads to asking the gateway about the operation, which ends in a receipt, a fenced operation that can be prepared again, or TransactionOutcomeUnknown after 45 seconds</title>
  <defs>
    <marker id="ec-arrow3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="10" y="92" width="170" height="52" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="95" y="114" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A save is sent</text>
  <text x="95" y="132" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">with an operation ID</text>
  <line x1="180" y1="108" x2="226" y2="44" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <line x1="180" y1="126" x2="226" y2="132" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <rect x="230" y="20" width="200" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="330" y="47" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">The gateway answers 4xx</text>
  <rect x="230" y="110" width="200" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="330" y="137" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">5xx, or no answer</text>
  <line x1="430" y1="42" x2="476" y2="42" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <line x1="430" y1="132" x2="476" y2="132" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <rect x="480" y="20" width="390" height="44" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="675" y="47" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Nothing written; a conflict may be replayed</text>
  <rect x="480" y="110" width="390" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="675" y="137" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Ask the gateway whether the operation committed</text>
  <line x1="675" y1="154" x2="148" y2="196" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <line x1="675" y1="154" x2="440" y2="196" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <line x1="675" y1="154" x2="730" y2="196" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ec-arrow3)"/>
  <rect x="10" y="200" width="275" height="60" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="147" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">It committed</text>
  <text x="147" y="244" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">You get the receipt.</text>
  <rect x="300" y="200" width="280" height="60" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="440" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">It did not commit</text>
  <text x="440" y="244" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Fenced; can be prepared again.</text>
  <rect x="595" y="200" width="275" height="60" rx="6" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="732" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">No answer within 45 s</text>
  <text x="732" y="244" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">TransactionOutcomeUnknown</text>
</svg>

Start at the left. A 4xx answer means the gateway refused this attempt and wrote nothing, and most 4xx refusals go straight to your code. Two kinds do not. A conflict (`CasConflict`, `CommandConflict`, and some clock conflicts) is a serialization conflict, which the store prepares again from a fresh read when the save is safe to replay, as described under `serialization-conflict` below. And the gateway's 4xx report that the operation ID was already sent is treated like a missing answer. A 5xx or no answer goes through the box on the right, and only the bottom-right box reaches your code as an unknown outcome:

- **It committed.** You get the receipt as if the reply had never been lost.
- **It did not commit.** The store fences the operation, which records its ID at the gateway so that it can never commit later, even if it is still on its way. The fence can also find that the operation committed after all, which is the first case. A save that is safe to replay is then prepared again from a fresh read, the same way it does when another save got in first, as long as its retry allowance is not used up; otherwise it fails with `serialization-conflict`.
- **No answer within 45 seconds.** The store gives up and fails with `TransactionOutcomeUnknown`. The window is `resolutionTimeoutMs` in `makeDatomicRuntime`, and it counts from when the save was first sent. The error means the store could not get a definite answer that matched this save before the deadline, whether because the gateway was unreachable or because its answers could not settle the question. It carries `commandId` when the save claimed exactly one command ID. The lookup recipe above is the way through.

That is the same split the playground API uses, which is why the first diagram on this page applies at every layer.

### WriteError reasons

Many `WriteError`s from the Datomic store carry a `reason` field that says which kind you have. Read the last column to see which ones are definite:

| `reason`                 | What it means                                                                                                                                                                                                                                                                 | Written? |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `outcome-unknown`        | `TransactionOutcomeUnknown`: the save could not be settled within the resolution window.                                                                                                                                                                                      | Unknown  |
| `serialization-conflict` | Another save got in while this one was being prepared, or an attempt was fenced and never applied, and the store did not replay it: either the save is not marked safe to replay, or its replays ran out (12 by default, `maxRetries`, and at least 32 for a clock conflict). | No       |
| `save-too-large`         | With the save-size rule on, the save has more than 1,000 facts.                                                                                                                                                                                                               | No       |
| `save-request-too-large` | With the save-size rule on, the request is over the 4 MiB limit the SDK and the gateway share.                                                                                                                                                                                | No       |
| `commit-order`           | The gateway refused the save with a code starting `CommitOrder`, about the order of this client's saves.                                                                                                                                                                      | No       |
| `unsupported-value-type` | The store does not support this kind of value.                                                                                                                                                                                                                                | No       |

Any other 4xx refusal is a `WriteError` with no `reason`, and a message such as `Datomic transaction was rejected (CODE, 409)` that names the gateway's code. `outcomeOf` above says "look it up" for every `WriteError`, which is always safe and costs one read. Once you know these reasons, you can let it skip the lookup for the definite ones:

<<< @/snippets/guide/error-codes-outcomes.ts#by-reason

Try both functions on three `WriteError`s. The first is a real one from the in-memory store, the empty command ID from earlier. The other two are built by hand, because the in-memory store never produces them:

<<< @/snippets/guide/error-codes-outcomes.ts#by-reason-runs

```text
no reason: look it up -> look it up
unsupported-value-type: look it up -> refused
outcome-unknown: look it up -> look it up
```

The second column is `outcomeOf`, the third is `outcomeByReason`. Only the definite reason changes the answer. A `WriteError` without a reason, and the unknown outcome, still lead to a lookup, which is the behaviour you want when you are not sure.

Run the whole file to see every output from it on this page, in order:

```console
$ pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/error-codes-outcomes.ts
a NUL character in the note: InvalidTripleError -> refused
a precondition that does not hold: TransactionConflictError -> refused
the same command ID again: CommandAlreadyCommittedError -> already saved
an empty command ID: WriteError -> look it up
position: 1 -> 1
WriteError outcome-unknown note-0002
true look it up
{ position: 2, how: 'found the earlier save' }
position: 2
{ position: 3, how: 'sent again' }
position: 3
no reason: look it up -> look it up
unsupported-value-type: look it up -> refused
outcome-unknown: look it up -> look it up
```

### Gateway codes in cause

A `WriteError` or `ReadError` from the Datomic store often has a `DatomicHttpError` as its `cause`, with the gateway's `status` and `code`, the same codes `native` passed through earlier on this page. The read errors you can match directly are `DatomicBasisNotAvailable` (code `BasisNotAvailable`, the position has not reached the read gateway in time) and `DatomicAtLeastTimeout` (code `AtLeastTimeout`, the gateway did not catch up with your last save in time). Both are `ReadError`s, so retrying the read is safe.

### Retries the SDK makes for you

A read refused with 503 `ReadBusy`, because the read gateway's queue was full, is retried by the client within its deadline, since reading twice is harmless. A save is different. A save whose outcome stays unknown is never resent for you, and a save refused with 409 `ProtectedAttributePending` is returned to you to decide. [Protected fields and removal on request](/removal) shows how to recognise that one with `isProtectedAttributePending`.

You have now seen every group a refusal can fall into, and for each code on this page you can say whether anything was written and what to do next. The next page covers the tools we have been calling with `tool` since the first page, and how to hand them to an agent: [Console and MCP tools](/console).
