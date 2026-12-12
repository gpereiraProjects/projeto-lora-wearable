import { createSocket } from "node:dgram";
import { isIP } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// This probe deliberately cannot arm, take off, land or move the aircraft.
const allowed = new Set(["command", "battery?", "streamon", "streamoff"]);
export async function probeTello({ host = "192.168.10.1", localAddress, video = false,
  durationMs = 8000, timeoutMs = 2500, commandPort = 8889, statePort = 8890, videoPort = 11111, localCommandPort = 0 } = {}) {
  if (isIP(host) !== 4 || isIP(localAddress ?? "") !== 4 || [host, localAddress].includes("0.0.0.0"))
    throw new Error("Indicar os endereços IPv4 do Tello e da interface local; não usar 0.0.0.0");
  if (!Number.isInteger(durationMs) || durationMs < 10 || durationMs > 60000 || !Number.isInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 10000)
    throw new Error("Duração ou timeout inválido");
  if (!Number.isInteger(localCommandPort) || localCommandPort < 0 || localCommandPort > 65535 || [statePort, videoPort].includes(localCommandPort))
    throw new Error("Porta UDP local de comandos inválida");
  const command = createSocket("udp4"), state = createSocket("udp4"), camera = video ? createSocket("udp4") : null;
  const sockets = [command, state, camera].filter(Boolean);
  let pending = null, transportError = null, streaming = false;
  const report = { host, localAddress, groundOnly: true, sdkConnected: false, batteryPercent: null,
    statePackets: 0, videoPackets: 0, videoBytes: 0, videoRequested: video, videoStopped: null };
  for (const s of sockets) s.on("error", error => {
    transportError = error; pending?.reject(error);
  });
  const bind = (s, port) => new Promise((resolve, reject) => {
    const onError = error => reject(error);
    s.once("error", onError); s.bind(port, localAddress, () => { s.off("error", onError); resolve(); });
  });
  command.on("message", (buffer, peer) => {
    if (peer.address === host && peer.port === commandPort && buffer.length < 1024)
      pending?.resolve(buffer.toString("utf8").trim());
  });
  state.on("message", (buffer, peer) => {
    if (peer.address === host && buffer.length <= 4096 && buffer.toString("utf8").includes("bat:")) report.statePackets++;
  });
  camera?.on("message", (buffer, peer) => {
    if (peer.address === host) { report.videoPackets++; report.videoBytes += buffer.length; }
  });
  async function ask(text) {
    if (!allowed.has(text)) throw new Error("Comando fora do diagnóstico no solo");
    if (transportError) throw transportError;
    return new Promise((resolve, reject) => {
      const done = (fn, result) => { clearTimeout(timer); pending = null; fn(result); };
      const timer = setTimeout(() => done(reject, new Error(`Tello não respondeu a ${text}; verificar rede, IP e firewall`)), timeoutMs);
      pending = { resolve: result => done(resolve, result), reject: error => done(reject, error) };
      command.send(text, commandPort, host, error => { if (error) pending?.reject(error); });
    });
  }
  try {
    await bind(command, localCommandPort); await bind(state, statePort); if (camera) await bind(camera, videoPort);
    report.localCommandPort = command.address().port;
    if (await ask("command") !== "ok") throw new Error("Tello recusou o modo SDK");
    report.sdkConnected = true;
    const battery = await ask("battery?");
    if (!/^\d{1,3}$/.test(battery) || Number(battery) > 100) throw new Error("Resposta de bateria inválida");
    report.batteryPercent = Number(battery);
    if (video) {
      // Set before sending: an ACK can be lost even if the drone starts streaming.
      streaming = true;
      if (await ask("streamon") !== "ok") throw new Error("Tello recusou o vídeo");
    }
    await delay(durationMs);
    if (transportError) throw transportError;
    return report;
  } finally {
    if (streaming) {
      try { report.videoStopped = await ask("streamoff") === "ok"; }
      catch { report.videoStopped = false; }
    }
    for (const s of sockets) { try { s.close(); } catch {} }
  }
}
