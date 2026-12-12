import { telloProbePort } from "../src/config.js";
import { parseArgs } from "node:util";
import { networkInterfaces } from "node:os";
import { writeFile } from "node:fs/promises";
import { probeTello } from "../src/drones/telloProbe.js";

const { values } = parseArgs({ options: {
  bind: { type: "string" }, host: { type: "string", default: "192.168.10.1" },
  video: { type: "boolean", default: false }, duration: { type: "string", default: "8000" },
  "local-port": { type: "string", default: telloProbePort() },
  output: { type: "string" }, help: { type: "boolean", default: false },
} });
if (values.help || !values.bind) {
  console.log("Tello pousado: node scripts/probe-tello.js --bind <IP-local-na-rede-do-drone> [--host 192.168.10.1] [--local-port 9000] [--video] [--output report.json]");
  console.log("Envia apenas command, battery? e, com --video, streamon/streamoff. Nunca envia comandos de voo.");
  if (!values.help) process.exitCode = 1;
} else {
  const localIps = Object.values(networkInterfaces()).flat().filter(Boolean).map(x => x.address);
  if (!localIps.includes(values.bind)) throw new Error("O IP --bind não pertence a uma interface ativa deste PC");
  const report = await probeTello({ host: values.host, localAddress: values.bind,
    video: values.video, durationMs: Number(values.duration), localCommandPort: Number(values["local-port"]) });
  report.videoNote = "Pacotes recebidos não confirmam imagens descodificadas, deteção de obstáculos ou navegação autónoma.";
  if (values.output) await writeFile(values.output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.statePackets || (values.video && (!report.videoPackets || !report.videoStopped))) process.exitCode = 1;
}
