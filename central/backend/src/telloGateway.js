import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { isIP } from "node:net";

const actions = Object.freeze({
  takeoff: "takeoff", land: "land", stop: "stop",
  forward_20: "forward 20", back_20: "back 20",
  left_20: "left 20", right_20: "right 20",
  up_20: "up 20", down_20: "down 20",
});

export class TelloGateway {
  state = { lastSeen: null, batteryPercent: null, lastError: null, lastCommandAt: null, flightState: "unknown" };
  constructor({ enabled = false, flightEnabled = false, localAddress, host = "192.168.10.1", commandPort = 8889, timeoutMs = 2500, relayToken = "", routerMode = false, clock = Date.now } = {}) {
    if (enabled && (!routerMode && (isIP(localAddress ?? "") !== 4 || localAddress === "0.0.0.0")))
      throw new Error("TELLO_BIND deve ser um IPv4 específico da rede local do Tello");
    if ((!routerMode && (isIP(host) !== 4 || host === "0.0.0.0")) || !Number.isInteger(commandPort) || !Number.isInteger(timeoutMs))
      throw new Error("Configuração Tello inválida");
    Object.assign(this, { enabled, flightEnabled, localAddress, host: isIP(host) === 4 ? host : null, commandPort, timeoutMs, relayToken, routerMode, clock });
  }
  snapshot() {
    return {
      configured: this.enabled,
      flightEnabled: this.enabled && this.flightEnabled,
      connected: this.state.lastSeen !== null && this.clock() - this.state.lastSeen <= 5000,
      host: this.enabled ? this.host : null,
      routerMode: this.routerMode,
      localAddress: this.enabled ? this.localAddress : null,
      flightActions: Object.keys(actions),
      ...this.state,
    };
  }
  async send(command, { expectResponse = true } = {}) {
    if (!this.host) throw new Error("TT não encontrado nesta rede; usa Procurar TT");
    const socket = createSocket("udp4");
    try {
      await new Promise((resolve, reject) => {
        socket.once("error", reject);
        socket.bind(0, this.localAddress, () => { socket.removeAllListeners("error"); resolve(); });
      });
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("O Tello não respondeu; verifica a rede local e a bateria")), this.timeoutMs);
        socket.on("message", (packet, peer) => {
          if (peer.address !== this.host || peer.port !== this.commandPort || packet.length > 1024) return;
          clearTimeout(timer); resolve(packet.toString("utf8").trim());
        });
        const wire = this.relayToken ? `${this.relayToken}|${command}` : command;
        socket.send(wire, this.commandPort, this.host, error => {
          if (error) { clearTimeout(timer); reject(error); }
          else if (!expectResponse) { clearTimeout(timer); resolve(null); }
        });
      });
    } finally {
      await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    }
  }
  async discover() {
    if (!this.enabled || !this.routerMode) throw new Error("A procura só está disponível no modo router");
    const socket = createSocket("udp4");
    try {
      await new Promise((resolve, reject) => {
        socket.once("error", reject);
        socket.bind(0, this.localAddress || "0.0.0.0", () => { socket.removeAllListeners("error"); socket.setBroadcast(true); resolve(); });
      });
      const broadcasts = new Set(["255.255.255.255"]);
      for (const group of Object.values(networkInterfaces())) for (const item of group ?? []) {
        if (item.family === "IPv4" && !item.internal) {
          const parts = item.address.split("."); parts[3] = "255"; broadcasts.add(parts.join("."));
        }
      }
      const peer = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("TT não encontrado no Xiaomi 13T; confirma que o hotspot está ligado e o TT reiniciou em modo router")), this.timeoutMs);
        socket.on("message", (packet, candidate) => {
          if (candidate.port !== this.commandPort || !/^ok$/i.test(packet.toString("utf8").trim())) return;
          clearTimeout(timer); resolve(candidate);
        });
        for (const address of broadcasts) socket.send("command", this.commandPort, address, () => {});
      });
      this.host = peer.address;
      return this.snapshot();
    } finally { await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } }); }
  }
  async probe() {
    if (!this.enabled) return this.snapshot();
    try {
      if (await this.send("command") !== "ok") throw new Error("O Tello recusou o modo SDK");
      const answer = await this.send("battery?");
      if (!/^\d{1,3}$/.test(answer) || Number(answer) > 100) throw new Error("Resposta de bateria inválida");
      Object.assign(this.state, { lastSeen: this.clock(), batteryPercent: Number(answer), lastError: null });
    } catch (error) { this.state.lastError = error.message; }
    return this.snapshot();
  }
  async command(action, confirmation) {
    if (!Object.hasOwn(actions, action)) throw new Error("Ação Tello inválida");
    if (!this.enabled || !this.flightEnabled) throw new Error("Comandos de voo do Tello estão desativados neste PC");
    if (confirmation !== `COMANDAR TELLO ${action}`) throw new Error("Confirmação explícita obrigatória");
    const answer = await this.send(actions[action]);
    if (answer !== "ok") throw new Error(`O Tello recusou o comando: ${answer || "sem resposta"}`);
    Object.assign(this.state, { lastSeen: this.clock(), lastCommandAt: this.clock(), lastError: null });
    if (action === "takeoff") this.state.flightState = "airborne";
    if (action === "land") this.state.flightState = "landed";
    return this.snapshot();
  }
  async startVideo() {
    if (!this.enabled) throw new Error("Gateway Tello não está configurado neste PC");
    if (await this.send("command") !== "ok") throw new Error("O Tello recusou o modo SDK");
    await this.send("streamon", { expectResponse: false });
    Object.assign(this.state, { lastSeen: this.clock(), lastError: null });
    return this.snapshot();
  }
  async configureRouter() {
    if (!this.enabled) throw new Error("Gateway Tello não está configurado neste PC");
    const answer = await this.send("router");
    if (!/^ok/i.test(answer)) throw new Error(`O TT recusou a configuração do router: ${answer || "sem resposta"}`);
    Object.assign(this.state, { lastSeen: this.clock(), lastError: null });
    return this.snapshot();
  }
  async stopVideo() {
    if (!this.enabled) return this.snapshot();
    await this.send("streamoff", { expectResponse: false });
    return this.snapshot();
  }
}

export function mountTelloRoutes(app, tello, userFor, video) {
  const operator = (q, r) => {
    if (userFor(q)?.role === "operator") return true;
    r.status(403).json({ error: "Acesso reservado ao operador" });
    return false;
  };
  app.get("/api/tello/status", (q, r) => { if (operator(q, r)) r.json(tello.snapshot()); });
  app.post("/api/tello/probe", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.probe()); } catch (error) { next(error); }
  });
  app.post("/api/tello/command", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.command(q.body?.action, q.body?.confirmation)); } catch (error) { next(error); }
  });
  app.post("/api/tello/router", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.configureRouter()); } catch (error) { next(error); }
  });
  app.post("/api/tello/discover", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.discover()); } catch (error) { next(error); }
  });
  app.get("/api/tello/video/status", (q, r) => { if (operator(q, r)) r.json(video?.snapshot() ?? { enabled: false, running: false }); });
  app.post("/api/tello/video/start", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { await video.start(); await tello.startVideo(); r.json(video.snapshot()); } catch (error) { video?.stop(); next(error); }
  });
  app.post("/api/tello/video/stop", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { await tello.stopVideo(); await video.stop(); r.json(video.snapshot()); } catch (error) { next(error); }
  });
  app.get("/api/tello/video", (q, r) => {
    if (!operator(q, r)) return;
    if (!video?.running) return r.status(409).json({ error: "Vídeo do Tello não está iniciado" });
    video.attach(r);
  });
}
