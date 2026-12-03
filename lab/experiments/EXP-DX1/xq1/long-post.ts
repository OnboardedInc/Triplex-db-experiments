// [DX-SRV4] Two helpers for xq1/server.ts's long requests on the rented server (lab only).
// postJson: a JSON POST through node:http with one overall deadline. Why: fetch (undici) also ends a request whose
//   answer headers have not arrived within its own headersTimeout of 300 s, whatever AbortSignal.timeout says; the index
//   backfill answers once, at its end (34 minutes at 1 billion), so SRV3's b4 failed at 5 minutes (try 3).
//   Rejected: an undici Agent with headersTimeout 0 (undici is not a dependency of the lab; node:http has no such limit).
// ticker: prints "<label> <elapsed> s: <probe text>" every `everyMs` while a long request runs; a failing probe prints
//   its message and the ticker goes on. Returns the function that stops it.
import http from "node:http";
import https from "node:https";

export function postJson(url: URL, body: unknown, timeoutMs: number, headers: Record<string, string> = {}): Promise<{ status: number; body: any; ms: number }> {
  const t0 = performance.now();
  const text = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(url, {
      method: "POST", headers: { ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(text) },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        clearTimeout(deadline);
        const raw = Buffer.concat(chunks).toString("utf8");
        try { resolve({ status: res.statusCode ?? 0, body: raw ? JSON.parse(raw) : null, ms: performance.now() - t0 }); }
        catch { reject(new Error(`${url.pathname}: answer ${res.statusCode} is not JSON: ${raw.slice(0, 200)}`)); }
      });
      res.on("error", (error) => { clearTimeout(deadline); reject(error); });
    });
    const deadline = setTimeout(() => req.destroy(new Error(`${url.pathname}: no answer within ${timeoutMs} ms`)), timeoutMs);
    req.on("error", (e) => { clearTimeout(deadline); reject(e); });
    req.end(text);
  });
}

export function ticker(label: string, everyMs: number, probe: () => Promise<string>): () => void {
  const t0 = Date.now();
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    const elapsed = Math.round((Date.now() - t0) / 1000);
    try { console.log(`${label} ${elapsed} s: ${await probe()}`); }
    catch (e: any) { console.log(`${label} ${elapsed} s: (progress probe failed: ${String(e?.message ?? e).slice(0, 120)})`); }
    finally { busy = false; }
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
