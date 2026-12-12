import "dotenv/config";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { request } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { gpsProxyTarget } from "../src/drones/gpsProxyTarget.js";

// A LAN-only TLS entrance for GPS ingestion. The dashboard and flight APIs stay on localhost.
const host = process.env.TT_HTTPS_HOST;
const tokenHash = process.env.DRONE_TT_TOKEN_SHA256;
if (!host || !/^[a-f0-9]{64}$/i.test(tokenHash ?? "")) throw new Error("Configurar TT_HTTPS_HOST e DRONE_TT_TOKEN_SHA256");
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
  key: readFileSync(process.env.TT_TLS_KEY ?? ".tt-tls/server.key"),
  cert: readFileSync(process.env.TT_TLS_CERT ?? ".tt-tls/server.pem"),
  minVersion: "TLSv1.2",
}, gpsHttpsHandler);
server.requestTimeout = 5000;
server.headersTimeout = 5000;
server.listen(Number(process.env.TT_HTTPS_PORT ?? 3443), host, () => console.log(`GPS HTTPS: https://${host}:${process.env.TT_HTTPS_PORT ?? 3443}${endpoint}`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
