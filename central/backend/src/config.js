// No eager environment snapshot or implicit .env loading: callers choose when to read.
// Functions accept an injected environment so integration tests remain isolated.
import dotenv from "dotenv";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";

export const DEFAULTS = Object.freeze({
  databaseUrl: "postgres://guardian:CHANGE_ME_DEV_ONLY@localhost:55432/guardian",
  demoPassword: "CHANGE_ME_DEV_ONLY",
  host: "127.0.0.1", port: 3001,
  origins: "http://localhost:5173,http://127.0.0.1:5173",
  associationRadiusM: 50, droneEndpoint: "tcp://127.0.0.1:5760",
  telloHost: "192.168.10.1", telloLocalPort: 9000, telloVideoPort: 11111,
  httpsPort: 3443, tlsKey: ".tt-tls/server.key", tlsCert: ".tt-tls/server.pem",
  ttnBaseUrl: "https://eu1.cloud.thethings.network",
});
export function loadEnvironment(options = {}) {
  return dotenv.config({ quiet: true, ...options });
}
export function readEnvironmentFile(file) {
  return dotenv.parse(readFileSync(file));
}
function integer(value, fallback, name, min, max) {
  const number = Number(value ?? fallback);
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error(`${name} deve ser um inteiro entre ${min} e ${max}`);
  return number;
}
function safetyFlag(env, name) {
  if (env[name] !== undefined && !["true", "false"].includes(env[name]))
    throw new Error(`${name} deve ser true/false em .env`);
  return env[name] === "true";
}
export function runtimeFlags(env = process.env) {
  return { droneExecutionEnabled: safetyFlag(env, "DRONE_EXECUTION_ENABLED"),
    telloFlightEnabled: safetyFlag(env, "TELLO_FLIGHT_ENABLED") };
}
export function storageConfig(env = process.env) {
  const storage = env.STORAGE ?? "postgres";
  if (!["memory", "postgres"].includes(storage)) throw new Error("STORAGE deve ser memory ou postgres");
  const localDatabaseUrl = env.POSTGRES_PASSWORD
    ? `postgres://guardian:${encodeURIComponent(env.POSTGRES_PASSWORD)}@localhost:55432/guardian`
    : DEFAULTS.databaseUrl;
  return { storage, memory: storage === "memory", databaseUrl: env.DATABASE_URL ?? localDatabaseUrl,
    dockerOverride: env.GUARDIAN_DOCKER_DATABASE === "1", demoRestoreFile: env.GUARDIAN_DEMO_RESTORE_FILE,
    demoPassword: env.DEMO_PASSWORD ?? DEFAULTS.demoPassword,
    postgresTestUrl: env.POSTGRES_TEST_URL ?? localDatabaseUrl };
}
export function httpConfig(env = process.env) {
  return { host: env.HOST ?? DEFAULTS.host, port: integer(env.PORT, DEFAULTS.port, "PORT", 1, 65535),
    origins: (env.WEB_ORIGINS ?? DEFAULTS.origins).split(","), cookieSecure: env.COOKIE_SECURE === "true" };
}
export function associationConfig(env = process.env) {
  const radiusM = Number(env.WEARABLE_ASSOCIATION_RADIUS_M ?? DEFAULTS.associationRadiusM);
  if (!Number.isFinite(radiusM) || radiusM <= 0 || radiusM > 1000)
    throw new Error("WEARABLE_ASSOCIATION_RADIUS_M deve ser superior a 0 e até 1000 metros");
  return { radiusM };
}
export function ttnMqttConfig(env = process.env) {
  const enabled = env.TTN_MQTT_ENABLED === "true";
  if (!enabled) return { enabled };
  const applicationId = env.TTN_APPLICATION_ID?.trim(), apiKey = env.TTN_MQTT_API_KEY?.trim(), url = env.TTN_MQTT_URL?.trim();
  if (!applicationId || !/^[a-z0-9][a-z0-9-]*$/.test(applicationId) || !apiKey || !url)
    throw new Error("Configuração MQTT TTN incompleta: TTN_APPLICATION_ID, TTN_MQTT_API_KEY e TTN_MQTT_URL são obrigatórios");
  let endpoint;
  try { endpoint = new URL(url); } catch { throw new Error("TTN_MQTT_URL deve usar mqtts:// sem credenciais no URL"); }
  if (endpoint.protocol !== "mqtts:" || !endpoint.hostname || endpoint.username || endpoint.password ||
      (endpoint.pathname && endpoint.pathname !== "/") || endpoint.search || endpoint.hash)
    throw new Error("TTN_MQTT_URL deve usar mqtts:// sem credenciais no URL");
  return { enabled, applicationId, apiKey, url };
}
export function ttnDownlinkConfig(env = process.env) {
  const baseUrl = (env.TTN_BASE_URL ?? DEFAULTS.ttnBaseUrl).replace(/\/$/, "");
  const applicationId = env.TTN_APPLICATION_ID, apiKey = env.TTN_API_KEY;
  if (!applicationId || !apiKey)
    throw new Error("Configura TTN_APPLICATION_ID e TTN_API_KEY no backend para enviar downlinks");
  return { baseUrl, applicationId, apiKey };
}
export function droneConfig(env = process.env) {
  const endpoint = env.DRONE_ENDPOINT ?? DEFAULTS.droneEndpoint;
  let url;
  try { url = new URL(endpoint); } catch { throw new Error("Endpoint SITL deve ser tcp/udp local com porta explícita"); }
  if (!["tcp:", "udp:"].includes(url.protocol) || !["127.0.0.1", "localhost"].includes(url.hostname) || !url.port)
    throw new Error("Endpoint SITL deve ser tcp/udp local com porta explícita");
  return { enabled: env.DRONE_ENABLED === "true", endpoint,
    systemId: integer(env.DRONE_SYSTEM_ID, 1, "DRONE_SYSTEM_ID", 1, 255),
    componentId: integer(env.DRONE_COMPONENT_ID, 1, "DRONE_COMPONENT_ID", 1, 255) };
}
export function telloConfig(env = process.env) {
  const enabled = env.TELLO_ENABLED === "true", routerMode = env.TELLO_ROUTER_MODE === "true";
  const localAddress = env.TELLO_BIND, host = env.TELLO_HOST ?? DEFAULTS.telloHost;
  const relayToken = env.TELLO_RELAY_TOKEN ?? "";
  if (enabled && !routerMode && (isIP(localAddress ?? "") !== 4 || localAddress === "0.0.0.0"))
    throw new Error("TELLO_BIND deve ser um IPv4 específico da rede local do Tello");
  if ((!routerMode && (isIP(host) !== 4 || host === "0.0.0.0")) || (routerMode && enabled && relayToken.length < 16))
    throw new Error("Configuração Tello inválida");
  const localCommandPort = integer(env.TELLO_LOCAL_PORT, DEFAULTS.telloLocalPort, "TELLO_LOCAL_PORT", 1, 65535);
  if (localCommandPort === 8890)
    throw new Error("TELLO_LOCAL_PORT deve ser uma porta UDP local válida, diferente da porta de estado");
  const keepaliveCommand = env.TELLO_KEEPALIVE_COMMAND ?? (routerMode ? "command" : "keepalive");
  if (!["command", "keepalive"].includes(keepaliveCommand))
    throw new Error("TELLO_KEEPALIVE_COMMAND deve ser command ou keepalive");
  return { enabled, flightEnabled: safetyFlag(env, "TELLO_FLIGHT_ENABLED"), localAddress, host,
    relayToken, routerMode, localCommandPort, keepaliveCommand,
    movementStepCm: integer(env.TELLO_MOVE_STEP_CM, 30, "TELLO_MOVE_STEP_CM", 20, 500) };
}
export function telloVideoConfig(env = process.env) {
  return { enabled: env.TELLO_VIDEO_ENABLED === "true", ffmpegPath: env.TELLO_FFMPEG ?? "ffmpeg",
    port: integer(env.TELLO_VIDEO_PORT, DEFAULTS.telloVideoPort, "TELLO_VIDEO_PORT", 1, 65535) };
}
export function gpsConfig(env = process.env) {
  return { tokenHash: env.DRONE_TT_TOKEN_SHA256, host: env.TT_HTTPS_HOST,
    port: Number(env.TT_HTTPS_PORT ?? DEFAULTS.httpsPort),
    tlsKey: env.TT_TLS_KEY ?? DEFAULTS.tlsKey, tlsCert: env.TT_TLS_CERT ?? DEFAULTS.tlsCert };
}
export function gpsHttpsConfig(env = process.env) {
  const config = gpsConfig(env);
  if (isIP(config.host ?? "") !== 4 || config.host === "0.0.0.0" || !/^[a-f0-9]{64}$/i.test(config.tokenHash ?? ""))
    throw new Error("Configurar TT_HTTPS_HOST IPv4 específico e DRONE_TT_TOKEN_SHA256 antes de iniciar HTTPS");
  config.port = integer(env.TT_HTTPS_PORT, DEFAULTS.httpsPort, "TT_HTTPS_PORT", 1, 65535);
  return config;
}
export function gpsProxyConfig(env = process.env) {
  let host = env.HOST || DEFAULTS.host;
  if (["0.0.0.0", "::"].includes(host)) host = DEFAULTS.host;
  let url;
  try { url = new URL(env.API_PROXY_TARGET || `http://${host.includes(":") ? `[${host}]` : host}:${env.PORT || DEFAULTS.port}`); }
  catch { throw new Error("API_PROXY_TARGET deve ser uma origem HTTP sem credenciais, caminho ou query"); }
  if (url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("API_PROXY_TARGET deve ser uma origem HTTP sem credenciais, caminho ou query");
  return { hostname: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || 80) };
}
export function sitlBinaryPath(env = process.env) {
  return path.join(env.USERPROFILE ?? "", "Documents", "Mission Planner", "sitl", "ArduCopter.exe");
}
export function probeDuration(env = process.env) { return Number(env.DRONE_PROBE_MS ?? 8000); }

// Launcher-specific local topology; transport/session safety checks remain in adapters.
export function validateLauncherEnvironment(env) {
  runtimeFlags(env);
  if (env.DOTENV_CONFIG_OVERRIDE)
    throw new Error("Remover DOTENV_CONFIG_OVERRIDE de .env para preservar a precedência deste ficheiro");
  if (env.HOST && env.HOST !== DEFAULTS.host || env.PORT && env.PORT !== String(DEFAULTS.port))
    throw new Error("O lançador local exige HOST=127.0.0.1, PORT=3001 no arranque integrado");
  storageConfig(env);
}

export function prepareDemoEnvironment(env = process.env) {
  env.STORAGE = "memory";
  env.TELLO_FLIGHT_ENABLED ??= "false";
  env.DRONE_EXECUTION_ENABLED ??= "false";
}

// CLI probing accepts its own explicit arguments; do not validate unrelated flight setup here.
export function telloProbePort(env = process.env) {
  return env.TELLO_LOCAL_PORT ?? String(DEFAULTS.telloLocalPort);
}
