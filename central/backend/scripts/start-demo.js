// Same private configuration as the integrated launcher; only storage is overridden.
import { loadEnvFile } from "node:process";
loadEnvFile(".env");
process.env.STORAGE = "memory";
process.env.TELLO_FLIGHT_ENABLED ??= "false";
process.env.DRONE_EXECUTION_ENABLED ??= "false";
await import("../src/index.js");
