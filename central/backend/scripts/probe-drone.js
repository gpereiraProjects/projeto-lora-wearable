import { droneConfig, probeDuration } from "../src/config.js";
import { DroneAdapter } from '../src/drones/drone.js';
const adapter = new DroneAdapter({ ...droneConfig(), enabled: true });
const durationMs = probeDuration();
if (!Number.isInteger(durationMs) || durationMs < 1000 || durationMs > 60000) throw new Error('DRONE_PROBE_MS deve estar entre 1000 e 60000');
adapter.start();
setTimeout(() => {
  const state = adapter.snapshot();
  console.log(JSON.stringify(state, null, 2));
  adapter.stop();
  process.exitCode = state.connected && state.positionFresh ? 0 : 1;
}, durationMs);
