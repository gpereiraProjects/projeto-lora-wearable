import { createSocket } from "node:dgram";
import { isIP } from "node:net";

const actions = Object.freeze({
  takeoff: "takeoff", land: "land", stop: "stop",
  forward_20: "forward 20", back_20: "back 20",
  left_20: "left 20", right_20: "right 20",
  up_20: "up 20", down_20: "down 20",
});

export class TelloGateway {
  state = { lastSeen: null, batteryPercent: null, lastError: null, lastCommandAt: null, flightState: "unknown" };
  constructor({ enabled = false, flightEnabled = false, localAddress, host = "192.168.10.1", commandPort = 8889, timeoutMs = 2500, clock = Date.now } = {}) {
    if (enabled && (isIP(localAddress ?? "") !== 4 || localAddress === "0.0.0.0"))
      throw new Error("TELLO_BIND deve ser um IPv4 específico da rede local do Tello");
    if (isIP(host) !== 4 || host === "0.0.0.0" || !Number.isInteger(commandPort) || !Number.isInteger(timeoutMs))
      throw new Error("Configuração Tello inválida");
    Object.assign(this, { enabled, flightEnabled, localAddress, host, commandPort, timeoutMs, clock });
  }
  snapshot() {
    return {
      configured: this.enabled,
      flightEnabled: this.enabled && this.flightEnabled,
      connected: this.state.lastSeen !== null && this.clock() - this.state.lastSeen <= 5000,
      host: this.enabled ? this.host : null,
      localAddress: this.enabled ? this.localAddress : null,
      flightActions: Object.keys(actions),
      ...this.state,
    };
  }
  async send(command) {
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
        socket.send(command, this.commandPort, this.host, error => {
          if (error) { clearTimeout(timer); reject(error); }
        });
      });
    } finally {
      await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    }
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
}

export function mountTelloRoutes(app, tello, userFor) {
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
}
