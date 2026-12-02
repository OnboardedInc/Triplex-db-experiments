# Saving during a protection declaration

Triplex 0.1 returns a pending-declaration refusal to the caller after one send.
Use `isProtectedAttributePending(error.cause)` on the save's `WriteError` to
recognize the HTTP 409 and read `retryAfterMs`. The numeric JSON field takes
precedence. When that field is missing or nonnumeric, the SDK converts a
digits-only `Retry-After` value from seconds to milliseconds and clamps it to
1–5,000 ms. An absent or invalid header leaves the delay unset. The gateway
currently sends `Retry-After: 1`. Resubmission belongs to the caller.

1. Wait for the indicated delay.
2. If the standalone save is still intended, send the same logical save again
   with its original command identity and source constraints.
3. For a derived or grouped write, return to the writer that owns the read so it
   can validate the original source before submitting.
4. If the outcome is unknown, resolve the reported operation first.

The same-client resubmission succeeds with server-assigned record time. With
client-assigned record time, a pending refusal can leave a send-sequence gap
and the next submission on that client can return `CommitOrderGap`.

Two existing faults are deferred to 0.2.

- A rolled-back child save can leave a queue reservation that reorders later sends.
- A refused save without a command identity leaves its read snapshot held until it expires.
