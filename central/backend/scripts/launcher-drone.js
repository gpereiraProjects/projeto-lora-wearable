import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import dotenv from "dotenv";

// Return only launcher metadata. Never print .env contents, credentials or hashes.
export function inspectDroneConfiguration(backendDir, interfaces = networkInterfaces) {
  const file = resolve(backendDir, ".env.drone-tt");
  if (!existsSync(file)) return { enabled: false };
  const config = dotenv.parse(readFileSync(file));
  for (const key of ["TELLO_FLIGHT_ENABLED", "DRONE_EXECUTION_ENABLED"]) {
    if (!["true", "false"].includes(config[key]))
      throw new Error(`${key} deve estar explicitamente definido como true/false em .env.drone-tt`);
  }
  if (config.DOTENV_CONFIG_OVERRIDE)
    throw new Error("Remover DOTENV_CONFIG_OVERRIDE de .env.drone-tt para preservar a precedência deste ficheiro");
  if (config.HOST && config.HOST !== "127.0.0.1" || config.PORT && config.PORT !== "3001" || config.STORAGE && config.STORAGE !== "postgres")
    throw new Error("O lançador local exige HOST=127.0.0.1, PORT=3001 e STORAGE=postgres no perfil drone");
  const host = config.TT_HTTPS_HOST ?? "";
  const port = Number(config.TT_HTTPS_PORT ?? 3443);
  const warnings = [];
  if (!host) warnings.push("TT_HTTPS_HOST não está definido em .env.drone-tt");
  else if (isIP(host) !== 4 || host === "0.0.0.0") warnings.push("TT_HTTPS_HOST deve ser o IPv4 específico da interface local do GPS");
  const active = isIP(host) === 4 && Object.values(interfaces()).flat().some(item =>
    item && (item.family === "IPv4" || item.family === 4) && item.address === host);
  if (host && isIP(host) === 4 && host !== "0.0.0.0" && !active)
    warnings.push("O IP de TT_HTTPS_HOST não está ativo neste PC; liga o hotspot/router e reinicia o lançador para ativar o GPS HTTPS");
  if (!Number.isInteger(port) || port < 1 || port > 65535) warnings.push("TT_HTTPS_PORT deve ser uma porta entre 1 e 65535");
  else if ([3001, 5173, 55432].includes(port)) warnings.push("TT_HTTPS_PORT entra em conflito com uma porta reservada ao dashboard/base de dados");
  for (const [key, fallback] of [["TT_TLS_KEY", ".tt-tls/server.key"], ["TT_TLS_CERT", ".tt-tls/server.pem"]]) {
    const file = resolve(backendDir, config[key] ?? fallback);
    if (!existsSync(file) || !statSync(file).isFile()) warnings.push(`${key}: ficheiro TLS não encontrado`);
  }
  if (!/^[a-f0-9]{64}$/i.test(config.DRONE_TT_TOKEN_SHA256 ?? ""))
    throw new Error("DRONE_TT_TOKEN_SHA256 deve estar definido com um hash SHA-256 válido em .env.drone-tt");
  return { enabled: true, host, port, proxyReady: warnings.length === 0, warnings,
    environmentKeys: Object.keys(config) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(inspectDroneConfiguration(process.cwd()))); }
  catch (error) { console.log(JSON.stringify({ error: error.message })); process.exitCode = 1; }
}
