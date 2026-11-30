import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.API_PROXY_TARGET || "http://127.0.0.1:3001";
  const proxy = {
    "/api": { target },
    "/ws": { target, ws: true },
  };
  return {
    plugins: [react(), tailwindcss()],
    server: { port: 5173, strictPort: true, preTransformRequests: false, proxy },
    preview: { port: 4173, strictPort: true, proxy },
  };
});
