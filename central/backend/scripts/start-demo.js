// Same private configuration as the integrated launcher; only storage is overridden.
import { loadEnvironment, prepareDemoEnvironment } from "../src/config.js";
const result = loadEnvironment({ path: ".env" });
if (result.error) throw new Error("Não foi possível ler central/backend/.env");
prepareDemoEnvironment();
await import("../src/index.js");
