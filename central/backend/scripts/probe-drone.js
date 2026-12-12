import { DroneAdapter } from '../src/drones/drone.js';
const adapter = new DroneAdapter({ enabled: true, endpoint: process.env.DRONE_ENDPOINT ?? 'tcp://127.0.0.1:5760',
  systemId: Number(process.env.DRONE_SYSTEM_ID ?? 1), componentId: Number(process.env.DRONE_COMPONENT_ID ?? 1) });
const durationMs = Number(process.env.DRONE_PROBE_MS ?? 8000);
if (!Number.isInteger(durationMs) || durationMs < 1000 || durationMs > 60000) throw new Error('DRONE_PROBE_MS deve estar entre 1000 e 60000');
adapter.start();
setTimeout(() => {
  const state = adapter.snapshot();
  console.log(JSON.stringify(state, null, 2));
  adapter.stop();
  process.exitCode = state.connected && state.positionFresh ? 0 : 1;
}, durationMs);
