import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { readEnvironmentFile, validateLauncherEnvironment, gpsConfig, storageConfig } from "../src/config.js";

// Return only launcher metadata. Never print .env contents, credentials or hashes.
export function inspectDroneConfiguration(backendDir, interfaces = networkInterfaces) {
  const file = resolve(backendDir, ".env");
  if (!existsSync(file)) throw new Error("Criar central/backend/.env a partir de .env.example");
  const config = readEnvironmentFile(file);
  validateLauncherEnvironment(config);
  const gps = gpsConfig(config);
  const host = gps.host ?? "";
  const port = gps.port;
  const warnings = [];
  if (!host) warnings.push("TT_HTTPS_HOST não está definido em .env");
  else if (isIP(host) !== 4 || host === "0.0.0.0") warnings.push("TT_HTTPS_HOST deve ser o IPv4 específico da interface local do GPS");
  const active = isIP(host) === 4 && Object.values(interfaces()).flat().some(item =>
    item && (item.family === "IPv4" || item.family === 4) && item.address === host);
  if (host && isIP(host) === 4 && host !== "0.0.0.0" && !active)
    warnings.push("O IP de TT_HTTPS_HOST não está ativo neste PC; liga o hotspot/router e reinicia o lançador para ativar o GPS HTTPS");
  if (!Number.isInteger(port) || port < 1 || port > 65535) warnings.push("TT_HTTPS_PORT deve ser uma porta entre 1 e 65535");
  else if ([3001, 5173, 55432].includes(port)) warnings.push("TT_HTTPS_PORT entra em conflito com uma porta reservada ao dashboard/base de dados");
  for (const [key, fallback] of [["TT_TLS_KEY", gps.tlsKey], ["TT_TLS_CERT", gps.tlsCert]]) {
    const file = resolve(backendDir, fallback);
    if (!existsSync(file) || !statSync(file).isFile()) warnings.push(`${key}: ficheiro TLS não encontrado`);
  }
  if (!/^[a-f0-9]{64}$/i.test(gps.tokenHash ?? ""))
    warnings.push("DRONE_TT_TOKEN_SHA256 ausente/inválido; proxy GPS não iniciado");
  return { enabled: true, storage: storageConfig(config).storage, host, port, proxyReady: warnings.length === 0, warnings,
    environmentKeys: Object.keys(config) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(inspectDroneConfiguration(process.cwd()))); }
  catch (error) { console.log(JSON.stringify({ error: error.message })); process.exitCode = 1; }
}
