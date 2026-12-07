import { createSocket } from "node:dgram";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";

const FRESH_MS = 5000;
const disabledReason = "Gateway Tello desativado no backend (TELLO_ENABLED=false)";
const ranges = Object.freeze({ bat: [0, 100], h: [0, 30000], tof: [0, 65535], time: [0, 8640000],
  temp: [-40, 150], templ: [-40, 150], temph: [-40, 150], pitch: [-180, 180], roll: [-180, 180],
  yaw: [-360, 360], vgx: [-10000, 10000], vgy: [-10000, 10000], vgz: [-10000, 10000],
  baro: [-1000, 50000], agx: [-100000, 100000], agy: [-100000, 100000], agz: [-100000, 100000] });

// Keep SDK units: h/tof in cm, velocities in dm/s, temperatures in degrees C.
export function parseTelloState(packet) {
  if (!packet.length || packet.length > 4096) return null;
  const telemetry = {};
  for (const field of packet.toString("utf8").trim().split(";")) {
    const [key, raw, extra] = field.split(":");
    if (!Object.hasOwn(ranges, key)) continue;
    if (extra !== undefined || Object.hasOwn(telemetry, key) || !/^-?\d+(?:\.\d+)?$/.test(raw ?? "")) return null;
    const value = Number(raw), [min, max] = ranges[key];
    if (!Number.isFinite(value) || value < min || value > max || (key === "bat" && !Number.isInteger(value))) return null;
    telemetry[key] = value;
  }
  return Object.hasOwn(telemetry, "bat") ? telemetry : null;
}

const actions = Object.freeze({
  takeoff: "takeoff", land: "land", stop: "stop",
  forward_20: "forward 20", back_20: "back 20",
  left_20: "left 20", right_20: "right 20",
  up_20: "up 20", down_20: "down 20",
});

export class TelloGateway {
  state = { lastSeen: null, batteryPercent: null, batteryUpdatedAt: null, lastError: null,
    lastCommandAt: null, flightState: "unknown", sdkConfirmedAt: null, lastStateAt: null,
    statePackets: 0, telemetry: null };
  #queue = Promise.resolve();
  #stateSocket = null;
  #starting = null;
  #stopped = false;
  #confirmed = false;
  #cancelCommand = null;
  stateListening = false;
  constructor({ enabled = false, flightEnabled = false, localAddress, host = "192.168.10.1", commandPort = 8889,
    statePort = 8890, timeoutMs = 2500, clock = Date.now, socketFactory = createSocket,
    interfaces = networkInterfaces } = {}) {
    if (enabled && (isIP(localAddress ?? "") !== 4 || localAddress === "0.0.0.0"))
      throw new Error("TELLO_BIND deve ser um IPv4 específico da rede local do Tello");
    if (isIP(host) !== 4 || host === "0.0.0.0" || ![commandPort, statePort].every(p => Number.isInteger(p) && p > 0 && p <= 65535) || !Number.isInteger(timeoutMs) || timeoutMs <= 0)
      throw new Error("Configuração Tello inválida");
    Object.assign(this, { enabled, flightEnabled, localAddress, host, commandPort, statePort, timeoutMs, clock, socketFactory, interfaces });
  }
  #fail(error) { this.#confirmed = false; this.state.lastError = error.message; }
  #validateInterface() {
    if (this.#stopped) throw new Error("Gateway Tello encerrado");
    const active = Object.values(this.interfaces()).flat().some(item => item &&
      (item.family === "IPv4" || item.family === 4) && item.address === this.localAddress);
    if (!active) throw new Error(`TELLO_BIND=${this.localAddress} não pertence a uma interface IPv4 ativa deste PC`);
  }
  #exclusive(operation) {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => {});
    return result;
  }
  snapshot() {
    const now = this.clock();
    const fresh = at => at !== null && now - at >= 0 && now - at <= FRESH_MS;
    const connected = this.enabled && !this.#stopped && this.#confirmed && !this.state.lastError && fresh(this.state.lastSeen);
    return {
      ...structuredClone(this.state),
      enabled: this.enabled,
      configured: this.enabled,
      disabledReason: this.enabled ? null : disabledReason,
      flightEnabled: this.enabled && this.flightEnabled,
      connected, sdkConnected: connected,
      stateListening: this.stateListening,
      stateFresh: this.stateListening && fresh(this.state.lastStateAt),
      batteryFresh: this.enabled && !this.#stopped && fresh(this.state.batteryUpdatedAt),
      serverTime: now,
      host: this.enabled ? this.host : null,
      localAddress: this.enabled ? this.localAddress : null,
      flightActions: Object.keys(actions),
    };
  }
  async start() {
    if (!this.enabled) return this.snapshot();
    if (this.#starting) return this.#starting;
    this.#starting = this.#openState().finally(() => { this.#starting = null; });
    return this.#starting;
  }
  async #openState() {
    let openingSocket = null;
    try {
      this.#validateInterface();
      if (this.stateListening) return this.snapshot();
      const socket = this.socketFactory("udp4");
      openingSocket = socket;
      this.#stateSocket = socket;
      let rejectBind;
      // This listener stays installed until socket close, including after bind.
      socket.on("error", error => {
        if (this.#stateSocket !== socket) return;
        const cause = new Error(`UDP ${this.statePort}: ${error.code ?? error.message}`);
        this.#fail(cause); rejectBind?.(cause);
        if (this.#stateSocket === socket) this.#stateSocket = null;
        this.stateListening = false;
        try { socket.close(); } catch {}
      });
      socket.on("close", () => {
        rejectBind?.(new Error("Recetor de estado encerrado durante bind")); rejectBind = null;
        if (this.#stateSocket !== socket) return;
        this.#stateSocket = null; this.stateListening = false;
        this.#fail(new Error("Recetor de estado Tello encerrado"));
      });
      socket.on("message", (packet, peer) => {
        if (this.#stopped || this.#stateSocket !== socket || peer.address !== this.host) return;
        const telemetry = parseTelloState(packet);
        if (!telemetry) return;
        const now = this.clock();
        Object.assign(this.state, { telemetry, lastStateAt: now, statePackets: this.state.statePackets + 1,
          batteryPercent: telemetry.bat, batteryUpdatedAt: now });
        // State packets alone never establish an SDK handshake or clear an error.
        if (this.#confirmed && !this.state.lastError) this.state.lastSeen = now;
      });
      await new Promise((resolve, reject) => {
        rejectBind = reject;
        socket.bind(this.statePort, this.localAddress, () => {
          rejectBind = null;
          if (this.#stopped || this.#stateSocket !== socket) { reject(new Error("Gateway Tello encerrado durante bind")); return; }
          this.stateListening = true; resolve();
        });
      });
      return this.snapshot();
    } catch (error) {
      this.#fail(error);
      if (openingSocket && this.#stateSocket === openingSocket) {
        this.#stateSocket = null; this.stateListening = false;
        await new Promise(resolve => { try { openingSocket.close(resolve); } catch { resolve(); } });
      }
      throw error;
    }
  }
  async #send(command) {
    const socket = this.socketFactory("udp4");
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error, answer) => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (error) { this.#fail(error); reject(error); } else resolve(answer);
        };
        // Never remove this listener: even a late error during close is handled.
        socket.on("error", error => finish(new Error(`UDP ${command}: ${error.code ?? error.message}`)));
        this.#cancelCommand = () => finish(new Error("Gateway Tello encerrado"));
        timer = setTimeout(() => finish(new Error(`Timeout UDP: Tello não respondeu a ${command} em ${this.timeoutMs} ms`)), this.timeoutMs);
        socket.on("message", (packet, peer) => {
          if (peer.address !== this.host || peer.port !== this.commandPort || packet.length > 1024) return;
          finish(null, packet.toString("utf8").trim());
        });
        socket.on("close", () => finish(new Error(`Socket UDP fechado antes da resposta a ${command}`)));
        socket.bind(0, this.localAddress, () => {
          if (settled || this.#stopped) return;
          socket.send(command, this.commandPort, this.host, error => { if (error) finish(error); });
        });
      });
    } finally {
      clearTimeout(timer); this.#cancelCommand = null;
      await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    }
  }
  async probe() {
    if (!this.enabled) return this.snapshot();
    return this.#exclusive(async () => {
      try {
        this.#validateInterface(); await this.start();
        const handshake = await this.#send("command");
        if (handshake !== "ok") throw new Error(`Resposta inesperada a command: ${handshake || "vazia"}`);
        this.state.sdkConfirmedAt = this.clock();
        const answer = await this.#send("battery?");
        if (!/^\d{1,3}$/.test(answer) || Number(answer) > 100) throw new Error(`Resposta de bateria inválida: ${answer || "vazia"}`);
        if (!this.stateListening) throw new Error("Recetor UDP de estado indisponível");
        this.#confirmed = true;
        Object.assign(this.state, { lastSeen: this.clock(), batteryPercent: Number(answer), batteryUpdatedAt: this.clock(), lastError: null });
      } catch (error) { this.#fail(error); }
      return this.snapshot();
    });
  }
  async command(action, confirmation) {
    return this.#exclusive(async () => {
      try {
        if (!Object.hasOwn(actions, action)) throw new Error("Ação Tello inválida");
        if (!this.enabled || !this.flightEnabled) throw new Error("Comandos de voo do Tello estão desativados neste PC");
        if (confirmation !== `COMANDAR TELLO ${action}`) throw new Error("Confirmação explícita obrigatória");
        this.#validateInterface();
        if (!this.snapshot().connected) throw new Error("Handshake SDK recente obrigatório; testa a ligação Tello");
        const answer = await this.#send(actions[action]);
        if (answer !== "ok") throw new Error(`O Tello recusou o comando: ${answer || "sem resposta"}`);
        Object.assign(this.state, { lastSeen: this.clock(), lastCommandAt: this.clock(), lastError: null });
        if (action === "takeoff") this.state.flightState = "airborne";
        if (action === "land") this.state.flightState = "landed";
        return this.snapshot();
      } catch (error) { this.#fail(error); throw error; }
    });
  }
  async stop() {
    this.#stopped = true; this.#confirmed = false; this.#cancelCommand?.();
    const socket = this.#stateSocket;
    this.#stateSocket = null; this.stateListening = false;
    if (socket) await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    await this.#starting?.catch(() => {});
    await this.#queue;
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
