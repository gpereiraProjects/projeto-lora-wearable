import { loadEnvironment, gpsHttpsConfig } from "../src/config.js";
loadEnvironment();
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { request } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { gpsProxyTarget } from "../src/drones/gpsProxyTarget.js";

// A LAN-only TLS entrance for GPS ingestion. The dashboard and flight APIs stay on localhost.
const config = gpsHttpsConfig();
const { host, tokenHash } = config;
const endpoint = "/api/ingest/drones/drone-tt-01/gps";
const target = gpsProxyTarget();
export function gpsHttpsHandler(req, res) {
  const reply = (status, error) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error })); };
  if (req.url !== endpoint || req.method !== "POST") { reply(404, "Endpoint indisponível"); return; }
  const bearer = req.headers.authorization;
  if (!bearer?.startsWith("Bearer ") || bearer.length > 256 || !timingSafeEqual(
    createHash("sha256").update(bearer.slice(7)).digest(), Buffer.from(tokenHash, "hex"))) {
    reply(401, "Credencial inválida"); req.resume(); return;
  }
  const chunks = []; let size = 0;
  req.on("data", chunk => {
    size += chunk.length;
    if (size <= 65536) chunks.push(chunk);
  });
  req.on("end", () => {
    if (size > 65536) { reply(413, "Payload demasiado grande"); return; }
    const upstream = request({ ...target, path: endpoint, method: "POST", timeout: 4000,
      headers: { "Content-Type": "application/json", authorization: bearer, "Content-Length": size } }, response => {
      res.writeHead(response.statusCode, { "Content-Type": "application/json", ...(response.headers["retry-after"] ? { "Retry-After": response.headers["retry-after"] } : {}) });
      response.pipe(res);
    });
    upstream.on("timeout", () => upstream.destroy(new Error("Timeout")));
    upstream.on("error", () => { if (!res.headersSent) reply(503, "Central indisponível"); else res.destroy(); });
    req.on("aborted", () => upstream.destroy());
    upstream.end(Buffer.concat(chunks));
  });
}
const server = createServer({
  key: readFileSync(config.tlsKey),
  cert: readFileSync(config.tlsCert),
  minVersion: "TLSv1.2",
}, gpsHttpsHandler);
server.requestTimeout = 5000;
server.headersTimeout = 5000;
server.listen(config.port, host, () => console.log(`GPS HTTPS: https://${host}:${config.port}${endpoint}`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
