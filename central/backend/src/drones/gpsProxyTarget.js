// Resolve only an HTTP origin; the GPS path and bearer forwarding remain fixed.
export function gpsProxyTarget(env = process.env) {
  let host = env.HOST || "127.0.0.1";
  if (["0.0.0.0", "::"].includes(host)) host = "127.0.0.1";
  const url = new URL(env.API_PROXY_TARGET || `http://${host.includes(":") ? `[${host}]` : host}:${env.PORT || 3001}`);
  if (url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("API_PROXY_TARGET deve ser uma origem HTTP sem credenciais, caminho ou query");
  return { hostname: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || 80) };
}
