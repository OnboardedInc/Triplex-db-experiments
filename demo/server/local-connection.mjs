// [DX-CON1] On the rented machine itself: write the private connection file the console's functions read, from the
// ready file demo/server-up.sh wrote, pointing at the gateways on this machine's loopback (no SSH forward).
// Same fields as demo/connect.sh writes on the Mac. Usage: node demo/server/local-connection.mjs READY_FILE STATE_FILE
import fs from "node:fs";
import { connectionFromReady, readReady } from "./connection.mjs";
const [readyFile, stateFile] = process.argv.slice(2);
const x = readReady(fs.readFileSync(readyFile, "utf8"));
const writeUrl = `http://127.0.0.1:${x.writePort}`,
  readUrl = `http://127.0.0.1:${x.readPort}`;
for (const url of [writeUrl, readUrl]) {
  const res = await fetch(url + "/health", { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error("A gateway is not healthy: " + res.status);
}
const connection = connectionFromReady(x, writeUrl, readUrl);
fs.writeFileSync(stateFile + ".tmp", JSON.stringify(connection, null, 2) + "\n", { mode: 0o600 });
fs.renameSync(stateFile + ".tmp", stateFile);
console.log(
  `CONNECTED LOCALLY ${x.kind}: head ${x.head}, records ${x.recordsAtBringUp}, pinned reads ${JSON.stringify(x.pinnedReads)}`,
);
