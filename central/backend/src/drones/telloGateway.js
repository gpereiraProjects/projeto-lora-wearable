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
  forward: "forward", back: "back", left: "left", right: "right", up: "up", down: "down",
  cw_45: "cw 45", ccw_45: "ccw 45",
});
const stepActions = new Set(["forward", "back", "left", "right", "up", "down"]);
export const isRecoveryAction = action => action === "stop" || action === "land";

export class TelloGateway {
  state = { lastSeen: null, batteryPercent: null, batteryUpdatedAt: null, lastError: null,
    lastCommandAt: null, flightState: "unknown", sdkConfirmedAt: null, lastStateAt: null,
    statePackets: 0, telemetry: null, lastCommand: { state: "idle", action: null }, uncertainCommand: null, lastKeepaliveAt: null };
  #normal = [];
  #priority = [];
  #draining = null;
  #physicalInFlight = null;
  #flightSessionHold = false;
  #normalPhysicalPending = null;
  #uncertain = false;
  #controlEpoch = 0;
  #retired = new Map();
  #operatorAt = null;
  #operatorTimer = null;
  #keepaliveTimer = null;
  #keepalivePending = false;
  #flightEvidence = null;
  #stateSocket = null;
  #starting = null;
  #stopped = false;
  #confirmed = false;
  #cancelCommand = null;
  #controlSocket = null;
  #controlReady = false;
  #controlPending = null;
  #controlQuarantineUntil = 0;
  #videoStreamRequested = false;
  stateListening = false;
  constructor({ enabled = false, flightEnabled = false, localAddress, host = "192.168.10.1", commandPort = 8889,
    statePort = 8890, timeoutMs = 2500, clock = Date.now, socketFactory = createSocket,
    interfaces = networkInterfaces, relayToken = "", routerMode = false, timeouts = {},
    localCommandPort = 9000, keepaliveCommand = routerMode ? "command" : "keepalive", movementStepCm = 30,
    keepaliveIntervalMs = 8000, operatorActivityMs = 25000, sessionFreshMs = 15000,
    lateResponseMs = 30000, schedule = setTimeout, cancel = clearTimeout, logResponse = (command, response) => console.info(`Tello resposta ${command}: ${JSON.stringify(response)}`) } = {}) {
    if (enabled && !routerMode && (isIP(localAddress ?? "") !== 4 || localAddress === "0.0.0.0"))
      throw new Error("TELLO_BIND deve ser um IPv4 específico da rede local do Tello");
    if ((!routerMode && (isIP(host) !== 4 || host === "0.0.0.0")) || ![commandPort, statePort].every(p => Number.isInteger(p) && p > 0 && p <= 65535) || !Number.isInteger(timeoutMs) || timeoutMs <= 0 || (routerMode && enabled && relayToken.length < 16))
      throw new Error("Configuração Tello inválida");
    if (!Number.isInteger(localCommandPort) || localCommandPort < 1 || localCommandPort > 65535 || localCommandPort === statePort)
      throw new Error("TELLO_LOCAL_PORT deve ser uma porta UDP local válida, diferente da porta de estado");
    if (!["command", "keepalive"].includes(keepaliveCommand))
      throw new Error("TELLO_KEEPALIVE_COMMAND deve ser command ou keepalive");
    if (!Number.isInteger(movementStepCm) || movementStepCm < 20 || movementStepCm > 500)
      throw new Error("TELLO_MOVE_STEP_CM deve ser um inteiro entre 20 e 500");
    Object.assign(this, { enabled, flightEnabled, localAddress,
      host: !routerMode && isIP(host) === 4 && host !== "0.0.0.0" ? host : null,
      commandPort, statePort, timeoutMs, clock, socketFactory, interfaces, relayToken, routerMode, localCommandPort, keepaliveCommand, movementStepCm, logResponse });
    this.timeouts = { diagnostic: timeoutMs, stop: 3000, movement: 7000, takeoff: 15000, land: 15000, ...timeouts };
    if (![...Object.values(this.timeouts), keepaliveIntervalMs, operatorActivityMs, sessionFreshMs, lateResponseMs].every(n => Number.isInteger(n) && n > 0))
      throw new Error("Tempos Tello devem ser inteiros positivos");
    Object.assign(this, { keepaliveIntervalMs, operatorActivityMs, sessionFreshMs, lateResponseMs, schedule, cancel });
  }
  #fail(error) { this.#confirmed = false; this.state.lastError = error.message; this.#syncKeepalive(); }
  #connected() {
    const age = this.clock() - this.state.lastSeen;
    return this.enabled && !this.#stopped && this.#confirmed && !this.#uncertain && !this.state.lastError &&
      this.state.lastSeen !== null && age >= 0 && (age <= this.sessionFreshMs || this.#flightSessionHold);
  }
  #keepaliveReason() {
    if (!this.enabled || this.#stopped) return "Gateway desativado ou encerrado";
    if (this.#operatorAt === null || this.clock() - this.#operatorAt < 0 || this.clock() - this.#operatorAt >= this.operatorActivityMs)
      return "Sem atividade recente de operador autenticado";
    if (this.#physicalInFlight) return "Comando de voo em curso; keepalive temporariamente suspenso";
    if (!this.#connected()) return "A aguardar novo handshake SDK confirmado, sem incerteza ou erro";
    return null;
  }
  noteOperatorActivity() {
    if (!this.enabled || this.#stopped) return;
    this.#operatorAt = this.clock();
    this.cancel(this.#operatorTimer);
    this.#operatorTimer = this.schedule(() => { this.#operatorTimer = null; this.#syncKeepalive(); }, this.operatorActivityMs);
    this.#operatorTimer?.unref?.();
    this.#syncKeepalive();
  }
  #syncKeepalive() {
    if (this.#keepaliveReason()) {
      this.cancel(this.#keepaliveTimer); this.#keepaliveTimer = null;
      return;
    }
    if (this.#keepaliveTimer !== null || this.#keepalivePending) return;
    this.#keepaliveTimer = this.schedule(() => {
      this.#keepaliveTimer = null;
      if (this.#keepaliveReason()) return;
      this.#keepalivePending = true;
      void this.#exclusive(async () => {
        if (this.#keepaliveReason()) return;
        this.#validateInterface();
        // The TT UART bridge already confirms SDKOn/command during probe.
        // Use that acknowledged exchange for bridge supervision rather than
        // relying on the UDP keepalive command being implemented over UART.
        const command = this.keepaliveCommand;
        const answer = await this.#send(command, { onSent: () => { this.state.lastKeepaliveAt = this.clock(); } });
        if (answer !== "ok") throw new Error(`Keepalive (${command}) recusado: ${answer || "sem resposta"}`);
        this.state.lastSeen = this.clock();
        if (command === "command") this.state.sdkConfirmedAt = this.state.lastSeen;
      }).catch(error => this.#fail(error)).finally(() => { this.#keepalivePending = false; this.#syncKeepalive(); });
    }, this.keepaliveIntervalMs);
    this.#keepaliveTimer?.unref?.();
  }
  #validateInterface() {
    if (this.#stopped) throw new Error("Gateway Tello encerrado");
    if (this.routerMode && !this.localAddress) return;
    const active = Object.values(this.interfaces()).flat().some(item => item &&
      (item.family === "IPv4" || item.family === 4) && item.address === this.localAddress);
    if (!active) throw new Error(`TELLO_BIND=${this.localAddress} não pertence a uma interface IPv4 ativa deste PC`);
  }
  #exclusive(operation, priority = false) {
    const result = new Promise((resolve, reject) => (priority ? this.#priority : this.#normal).push({ operation, resolve, reject }));
    if (!this.#draining) this.#draining = Promise.resolve().then(async () => {
      try {
        while (this.#priority.length || this.#normal.length) {
          const job = this.#priority.shift() ?? this.#normal.shift();
          try { job.resolve(await job.operation()); } catch (error) { job.reject(error); }
        }
      } finally { this.#draining = null; }
    });
    return result;
  }
  snapshot() {
    const now = this.clock();
    const fresh = at => at !== null && now - at >= 0 && now - at <= FRESH_MS;
    const connected = this.#connected();
    const keepaliveReason = this.#keepaliveReason();
    return {
      ...structuredClone(this.state),
      enabled: this.enabled,
      configured: this.enabled,
      disabledReason: this.enabled ? null : disabledReason,
      flightEnabled: this.enabled && this.flightEnabled,
      movementStepCm: this.movementStepCm,
      connected, sdkConnected: connected,
      uncertain: this.#uncertain,
      movementInProgress: this.#physicalInFlight !== null || this.#normalPhysicalPending !== null,
      queue: { priority: this.#priority.length, normal: this.#normal.length },
      flightState: this.stateListening && fresh(this.state.lastStateAt) ? this.state.flightState : "unknown",
      keepalive: { active: !keepaliveReason, lastSentAt: this.state.lastKeepaliveAt,
        command: this.keepaliveCommand,
        reason: keepaliveReason || (this.keepaliveCommand === "command" ? "Operador ativo; supervisão SDK por command" : "Operador ativo; sessão SDK supervisionada") },
      localCommandPort: this.routerMode ? null : this.localCommandPort,
      commandQuarantineUntil: !this.routerMode && now < this.#controlQuarantineUntil ? this.#controlQuarantineUntil : null,
      stateListening: this.stateListening,
      stateFresh: this.stateListening && fresh(this.state.lastStateAt),
      batteryFresh: this.enabled && !this.#stopped && fresh(this.state.batteryUpdatedAt),
      serverTime: now,
      host: this.enabled ? this.host : null,
      routerMode: this.routerMode,
      localAddress: this.enabled ? this.localAddress : null,
      flightActions: Object.keys(actions),
    };
  }
  async start() {
    if (!this.enabled || this.routerMode) return this.snapshot();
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
        const sessionWasRecent = this.#connected();
        Object.assign(this.state, { telemetry, lastStateAt: now, statePackets: this.state.statePackets + 1,
          batteryPercent: telemetry.bat, batteryUpdatedAt: now });
        this.#reconcileFlight(telemetry, now);
        // State packets alone never establish an SDK handshake or clear an error.
        if (sessionWasRecent) this.state.lastSeen = now;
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
  #reconcileFlight(telemetry, now) {
    const { h, time, tof } = telemetry;
    const kind = [h, time, tof].every(Number.isFinite) ?
      h >= 20 && tof >= 20 && time > 0 ? "likely_airborne" : h <= 10 && tof <= 20 ? "likely_grounded" : "unknown" : "unknown";
    const old = this.#flightEvidence;
    if (!old || old.kind !== kind || now - old.at > FRESH_MS || time < old.motorTime) {
      this.#flightEvidence = { kind, since: now, at: now, motorTime: time, count: 1 };
      this.state.flightState = "unknown"; return;
    }
    old.at = now; old.count++;
    // Several corroborating frames and a time trend; height alone proves nothing.
    this.state.flightState = old.count >= 3 && (kind === "likely_airborne" && time > old.motorTime && now - old.since >= 1000 ||
      kind === "likely_grounded" && time === old.motorTime && now - old.since >= 2000) ? kind : "unknown";
    if (kind === "likely_grounded" && time !== old.motorTime) this.#flightEvidence = null;
  }
  async #sendDirect(command, { expectResponse, timeoutMs, onSent, physical }) {
    // Let already queued UDP callbacks run while no request owns the socket.
    // This cannot exclude datagrams that arrive after the next send.
    const epoch = this.#controlEpoch;
    if (this.#controlSocket) await new Promise(resolve => setImmediate(resolve));
    if (this.#stopped) throw new Error("Gateway Tello encerrado");
    if (epoch !== this.#controlEpoch && !isRecoveryAction(command))
      throw new Error("Comando cancelado pela recuperação prioritária");
    const quarantined = this.clock() < this.#controlQuarantineUntil;
    const unconfirmedRecovery = quarantined && physical && isRecoveryAction(command);
    if (quarantined && !unconfirmedRecovery) {
      throw new Error(`Canal UDP em quarentena por ${Math.ceil((this.#controlQuarantineUntil - this.clock()) / 1000)} s; aguarda antes de testar a ligação`);
    }
    let socket = this.#controlSocket, fresh = false;
    if (!socket) {
      socket = this.socketFactory("udp4");
      this.#controlSocket = socket; fresh = true;
      socket.on("message", (packet, peer) => {
        if (this.#controlSocket === socket && peer.address === this.host && peer.port === this.commandPort && packet.length <= 1024)
          this.#controlPending?.receive(packet.toString("utf8"));
      });
      socket.on("error", error => {
        if (this.#controlSocket !== socket) return;
        const cause = new Error(`UDP controlo: ${error.code ?? error.message}`);
        if (this.#controlPending) this.#controlPending.finish(cause); else this.#fail(cause);
        this.#controlSocket = null; this.#controlReady = false;
        try { socket.close(); } catch {}
      });
      socket.on("close", () => {
        if (this.#controlSocket !== socket) return;
        this.#controlSocket = null; this.#controlReady = false;
        const cause = new Error("Socket UDP de controlo encerrado");
        if (this.#controlPending) this.#controlPending.finish(cause); else if (!this.#stopped) this.#fail(cause);
      });
    }
    let pending;
    try {
      return await new Promise((resolve, reject) => {
        let settled = false, transmitted = false, timer, drain;
        const deadline = this.clock() + timeoutMs;
        const finish = (error, answer) => {
          if (settled) return;
          settled = true; this.cancel(timer); this.cancel(drain);
          if (this.#controlPending === pending) this.#controlPending = null;
          if (error) {
            error.transmitted = transmitted;
            if (transmitted && !this.#stopped) this.#controlQuarantineUntil = this.clock() + this.lateResponseMs;
            this.#fail(error); reject(error);
          } else resolve(answer);
        };
        pending = { finish, receive: raw => {
          if (!settled && transmitted) this.logResponse(command, raw);
          const answer = raw.trim();
          // A recovery sent during quarantine may execute, but an old ACK is
          // indistinguishable from its ACK. Never claim that it was confirmed.
          if (settled || !transmitted || !expectResponse || unconfirmedRecovery) return;
          if (this.clock() >= deadline) {
            finish(Object.assign(new Error(`Resposta UDP tardia a ${command}, após ${timeoutMs} ms; resultado não confirmado`), { code: "TELLO_TIMEOUT" }));
          } else finish(null, answer);
        } };
        this.#controlPending = pending;
        this.#cancelCommand = error => finish(error ?? new Error("Gateway Tello encerrado"));
        timer = this.schedule(() => finish(Object.assign(new Error(`Timeout UDP: Tello não respondeu a ${command} em ${timeoutMs} ms`), { code: "TELLO_TIMEOUT" })), timeoutMs);
        const send = () => {
          if (settled || this.#stopped) return;
          transmitted = true; onSent?.();
          socket.send(command, this.commandPort, this.host, error => {
            if (settled) return;
            if (error) { finish(error); return; }
            if (unconfirmedRecovery) {
              finish(Object.assign(new Error(`Recuperação ${command} enviada durante quarentena; resultado físico não confirmado`), { code: "TELLO_RECOVERY_UNCONFIRMED" }));
            } else if (!expectResponse) {
              // Video commands need no ACK in SDK 3. Drain possible replies
              // before allowing another request on this same UDP endpoint.
              this.cancel(timer);
              drain = this.schedule(() => finish(null, null), this.timeouts.diagnostic);
            }
          });
        };
        if (fresh) socket.bind(this.localCommandPort, this.localAddress, () => {
          if (this.#controlSocket !== socket) return;
          this.#controlReady = true; send();
        });
        else if (this.#controlReady) send();
        else finish(new Error("Socket UDP de controlo ainda não está disponível"));
      });
    } finally {
      if (this.#controlPending === pending) this.#controlPending = null;
      this.#cancelCommand = null;
    }
  }
  async #send(command, { expectResponse = true, timeoutMs = this.timeouts.diagnostic, onSent, physical = false } = {}) {
    if (!this.host) throw new Error("TT não encontrado nesta rede; usa Procurar TT");
    if (!this.routerMode) return this.#sendDirect(command, { expectResponse, timeoutMs, onSent, physical });
    const socket = this.socketFactory("udp4");
    let timer, transmitted = false, retire = physical || !expectResponse;
    const deadline = this.clock() + timeoutMs;
    try {
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error, answer) => {
          if (settled) return;
          settled = true; this.cancel(timer);
          if (error) { error.transmitted = transmitted; retire ||= transmitted; }
          if (error) { this.#fail(error); reject(error); } else resolve(answer);
        };
        // Never remove this listener: even a late error during close is handled.
        socket.on("error", error => finish(new Error(`UDP ${command}: ${error.code ?? error.message}`)));
        this.#cancelCommand = error => finish(error ?? new Error("Gateway Tello encerrado"));
        timer = this.schedule(() => finish(Object.assign(new Error(`Timeout UDP: Tello não respondeu a ${command} em ${timeoutMs} ms`), { code: "TELLO_TIMEOUT" })), timeoutMs);
        socket.on("message", (packet, peer) => {
          if (peer.address !== this.host || peer.port !== this.commandPort || packet.length > 1024) return;
          if (settled) return; // Old socket remains reserved during quarantine; late ACKs cannot reach the next request.
          const raw = packet.toString("utf8"); this.logResponse(command, raw);
          if (this.clock() >= deadline) {
            finish(Object.assign(new Error(`Resposta UDP tardia a ${command}, após ${timeoutMs} ms; resultado não confirmado`), { code: "TELLO_TIMEOUT" })); return;
          }
          finish(null, raw.trim());
        });
        socket.on("close", () => finish(new Error(`Socket UDP fechado antes da resposta a ${command}`)));
        socket.bind(0, this.localAddress ?? "0.0.0.0", () => {
          if (settled || this.#stopped) return;
          const wire = this.routerMode ? `${this.relayToken}|${command}` : command;
          transmitted = true; onSent?.();
          socket.send(wire, this.commandPort, this.host, error => {
            if (error) finish(error);
            else if (!expectResponse) finish(null, null);
          });
        });
      });
    } finally {
      this.cancel(timer); this.#cancelCommand = null;
      if (retire && !this.#stopped) {
        const closeTimer = this.schedule(() => { this.#retired.delete(socket); try { socket.close(); } catch {} }, this.lateResponseMs);
        closeTimer?.unref?.(); this.#retired.set(socket, closeTimer);
      } else await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    }
  }
  async discover() {
    if (!this.enabled || !this.routerMode) throw new Error("A procura só está disponível no modo router");
    if (!this.relayToken || this.relayToken.length < 16) throw new Error("TELLO_RELAY_TOKEN deve ter pelo menos 16 caracteres");
    return this.#exclusive(async () => {
    this.#validateInterface();
    const socket = this.socketFactory("udp4");
    let timer, rejectPending;
    socket.on("error", error => { this.#fail(error); rejectPending?.(error); });
    try {
      await new Promise((resolve, reject) => {
        rejectPending = reject;
        socket.bind(0, this.localAddress ?? "0.0.0.0", () => { socket.setBroadcast(true); resolve(); });
      });
      const broadcasts = new Set(["255.255.255.255"]);
      for (const group of Object.values(this.interfaces())) for (const item of group ?? []) {
        if ((item.family === "IPv4" || item.family === 4) && !item.internal) {
          const parts = item.address.split("."); parts[3] = "255"; broadcasts.add(parts.join("."));
        }
      }
      const peer = await new Promise((resolve, reject) => {
        rejectPending = reject;
        this.#cancelCommand = () => reject(new Error("Gateway Tello encerrado"));
        timer = this.schedule(() => reject(new Error("TT não encontrado; confirma a ligação ao ponto de acesso do gateway")), this.timeouts.diagnostic);
        socket.on("message", (packet, candidate) => {
          if (candidate.port !== this.commandPort || !/^ok$/i.test(packet.toString("utf8").trim())) return;
          this.cancel(timer); resolve(candidate);
        });
        const wire = `${this.relayToken}|command`;
        for (const address of broadcasts) socket.send(wire, this.commandPort, address, () => {});
      });
      this.host = peer.address;
      return this.snapshot();
    } finally {
      this.cancel(timer); rejectPending = null; this.#cancelCommand = null;
      await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    }
    });
  }
  async configureRouter() {
    if (!this.enabled || !this.routerMode) throw new Error("A configuração do TT só está disponível no modo router");
    return this.#exclusive(async () => {
      this.#validateInterface();
      const answer = await this.#send("router");
      if (!/^ok$/i.test(answer ?? "")) throw new Error(`O TT recusou a configuração do router: ${answer || "sem resposta"}`);
      Object.assign(this.state, { lastSeen: this.clock(), lastError: null });
      return this.snapshot();
    });
  }
  async startVideo(video) {
    return this.#exclusive(async () => {
      if (!this.enabled || !video?.enabled) throw new Error("Gateway de vídeo Tello não está configurado");
      this.#validateInterface();
      if (!this.snapshot().connected) throw new Error("Testa e confirma a ligação ao Tello antes de iniciar o vídeo");
      await video.stop();
      await video.start();
      try {
        await new Promise(resolve => setTimeout(resolve, 250));
        if (!video.running) throw new Error(video.snapshot().lastError || "O recetor de vídeo terminou durante o arranque");
        this.#videoStreamRequested = true;
        const recover = (valid, sent) => this.#exclusive(async () => {
          if (!valid()) return;
          try { await this.#send("streamoff", { expectResponse: false }); }
          catch (error) { console.warn(`Vídeo Tello: streamoff falhou: ${error.message}`); }
          await new Promise(resolve => setTimeout(resolve, 300));
          if (valid()) await this.#send("streamon", { expectResponse: false, onSent: sent });
        });
        await this.#send("streamon", { expectResponse: false, onSent: () => video.startWatchdog?.(recover) });
        Object.assign(this.state, { lastSeen: this.clock(), lastError: null });
        return video.snapshot();
      } catch (error) { await video.stop(); throw error; }
    });
  }
  async stopVideo(video) {
    return this.#exclusive(async () => {
      if (this.enabled && this.#videoStreamRequested && this.host) {
        try { await this.#send("streamoff", { expectResponse: false }); }
        finally { this.#videoStreamRequested = false; await video?.stop(); }
      } else if (video) await video.stop();
      return video?.snapshot();
    });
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
        if (!this.routerMode && !this.stateListening) throw new Error("Recetor UDP de estado indisponível");
        this.#confirmed = true; this.#uncertain = false; this.state.uncertainCommand = null;
        if (this.state.lastCommand.state === "uncertain") this.state.lastCommand.resolvedAt = this.clock();
        Object.assign(this.state, { lastSeen: this.clock(), batteryPercent: Number(answer), batteryUpdatedAt: this.clock(), lastError: null });
        this.#syncKeepalive();
      } catch (error) { this.#fail(error); }
      return this.snapshot();
    });
  }
  async #batteryBeforeTakeoff() {
    let answer;
    try { answer = await this.#send("battery?"); }
    catch (error) {
      throw Object.assign(new Error(`Bateria indisponível para descolar; leitura battery? falhou: ${error.message}`), { code: "TELLO_BATTERY_UNAVAILABLE", cause: error });
    }
    if (!/^\d{1,3}$/.test(answer) || Number(answer) > 100) {
      this.state.batteryPercent = null; this.state.batteryUpdatedAt = null;
      if (this.#confirmed && !this.state.lastError) this.state.lastSeen = this.clock();
      throw Object.assign(new Error(`Bateria indisponível para descolar: resposta inválida a battery? (${answer || "vazia"})`), { code: "TELLO_BATTERY_UNAVAILABLE" });
    }
    Object.assign(this.state, { batteryPercent: Number(answer), batteryUpdatedAt: this.clock(), lastSeen: this.clock() });
    if (this.state.batteryPercent < 20)
      throw Object.assign(new Error(`Bateria fraca para descolar (< 20%): ${this.state.batteryPercent}%`), { code: "TELLO_BATTERY_LOW" });
  }
  async command(action, confirmation) {
    const recovery = isRecoveryAction(action), epoch = this.#controlEpoch;
    if (!recovery && (this.#normalPhysicalPending || this.#physicalInFlight || this.#priority.length)) throw new Error("Já existe um comando físico ou recuperação em curso");
    // Validate before granting priority or interrupting an outstanding physical wait.
    if (!Object.hasOwn(actions, action)) throw new Error("Ação Tello inválida");
    if (!this.enabled || !this.flightEnabled) throw new Error("Comandos de voo do Tello estão desativados neste PC");
    if (confirmation !== `COMANDAR TELLO ${action}`) throw new Error("Confirmação explícita obrigatória");
    if (recovery) {
      this.#controlEpoch++; // Previously queued movements must not resume after recovery.
      if (this.#physicalInFlight && !isRecoveryAction(this.#physicalInFlight))
        this.#cancelCommand?.(Object.assign(new Error("Espera de ACK interrompida por recuperação prioritária; resultado físico incerto"), { code: "TELLO_PREEMPTED" }));
    }
    const reservation = recovery ? null : {};
    if (reservation) this.#normalPhysicalPending = reservation;
    try { return await this.#exclusive(async () => {
      let sent = false, statePacketsAtSend = 0;
      try {
        this.#validateInterface();
        if (!recovery) {
          if (epoch !== this.#controlEpoch) throw new Error("Movimento em fila cancelado pela recuperação prioritária");
          if (!this.#connected()) throw new Error("Handshake SDK recente obrigatório, sem erro ou incerteza; testa a ligação Tello");
          if (action !== "takeoff") {
            if (!this.snapshot().batteryFresh || !Number.isFinite(this.state.batteryPercent)) throw new Error("Bateria recente obrigatória antes de descolar ou mover");
            if (this.state.batteryPercent < 20) throw new Error("Descolagem e movimentos exigem bateria de pelo menos 20%");
          }
        }
        this.#flightSessionHold = this.#connected();
        this.#physicalInFlight = action;
        this.#syncKeepalive();
        if (action === "takeoff") {
          await this.#batteryBeforeTakeoff();
          if (epoch !== this.#controlEpoch) throw new Error("Descolagem cancelada pela recuperação prioritária");
        }
        const answer = await this.#send(stepActions.has(action) ? `${actions[action]} ${this.movementStepCm}` : actions[action], {
          physical: true,
          timeoutMs: this.timeouts[action] ?? this.timeouts.movement,
          onSent: () => { sent = true; statePacketsAtSend = this.state.statePackets; this.state.lastCommand = { state: "sent", action, sentAt: this.clock() }; },
        });
        if (answer !== "ok") throw Object.assign(new Error(`O Tello ${/^error/i.test(answer) ? "recusou o comando" : "devolveu resposta inesperada"}: ${answer || "vazia"}`), { code: /^error/i.test(answer) ? "TELLO_REJECTED" : "TELLO_UNEXPECTED" });
        this.state.lastCommand = { ...this.state.lastCommand, state: "acked", completedAt: this.clock() };
        this.state.lastCommandAt = this.clock();
        // Recovery ACK never silently re-establishes a failed/uncertain SDK session.
        if (!this.#uncertain && this.#confirmed && !this.state.lastError) this.state.lastSeen = this.clock();
        this.#physicalInFlight = null;
        if (this.#normalPhysicalPending === reservation) this.#normalPhysicalPending = null;
        return this.snapshot();
      } catch (error) {
        if (sent) {
          const unexpected = error.code === "TELLO_UNEXPECTED";
          const uncertain = error.code !== "TELLO_REJECTED" && !unexpected;
          this.#uncertain ||= uncertain;
          this.state.lastCommand = { ...this.state.lastCommand, state: uncertain ? "uncertain" : unexpected ? "unconfirmed" : "rejected", completedAt: this.clock(), error: error.message };
          const telemetry = this.state.telemetry, age = this.clock() - this.state.lastStateAt;
          if (error.code === "TELLO_TIMEOUT" && ["takeoff", "land"].includes(action) && this.stateListening &&
              this.state.statePackets > statePacketsAtSend && this.state.lastStateAt !== null && age >= 0 && age <= FRESH_MS &&
              (action === "takeoff" ? telemetry?.h >= 20 || telemetry?.tof >= 30 : telemetry?.h <= 5 && telemetry?.h != null)) {
            this.state.lastCommand.physicalEvidence = { observedAt: this.state.lastStateAt, h: telemetry.h ?? null, tof: telemetry.tof ?? null };
          }
          if (uncertain && !this.state.uncertainCommand) this.state.uncertainCommand = { ...this.state.lastCommand };
          if (unexpected && !this.routerMode) this.#controlQuarantineUntil = this.clock() + this.lateResponseMs;
          if (uncertain || unexpected) this.#fail(error);
          else if (this.#confirmed && !this.state.lastError) this.state.lastSeen = this.clock();
        } else {
          if (!this.#uncertain) this.state.lastCommand = { state: "rejected", action, completedAt: this.clock(), error: error.message };
          if (this.#physicalInFlight === action && !["TELLO_BATTERY_LOW", "TELLO_BATTERY_UNAVAILABLE"].includes(error.code)) this.#fail(error);
        }
        throw error;
      } finally { this.#flightSessionHold = false; this.#physicalInFlight = null; this.#syncKeepalive(); }
    }, recovery); } finally { if (reservation && this.#normalPhysicalPending === reservation) this.#normalPhysicalPending = null; }
  }
  async stop() {
    this.#stopped = true; this.#confirmed = false; this.#cancelCommand?.();
    this.cancel(this.#keepaliveTimer); this.#keepaliveTimer = null;
    this.cancel(this.#operatorTimer); this.#operatorTimer = null;
    const socket = this.#stateSocket;
    this.#stateSocket = null; this.stateListening = false;
    if (socket) await new Promise(resolve => { try { socket.close(resolve); } catch { resolve(); } });
    await this.#starting?.catch(() => {});
    await this.#draining;
    const control = this.#controlSocket;
    this.#controlSocket = null; this.#controlReady = false;
    if (control) await new Promise(resolve => { try { control.close(resolve); } catch { resolve(); } });
    for (const [retired, timer] of this.#retired) {
      this.cancel(timer);
      await new Promise(resolve => { try { retired.close(resolve); } catch { resolve(); } });
    }
    this.#retired.clear();
  }
}

export function mountTelloRoutes(app, tello, userFor, video) {
  const operator = (q, r) => {
    if (userFor(q)?.role === "operator") { tello.noteOperatorActivity(); return true; }
    r.status(403).json({ error: "Acesso reservado ao operador" });
    return false;
  };
  app.get("/api/tello/status", (q, r) => { if (operator(q, r)) r.json(tello.snapshot()); });
  app.get("/api/tello/video/status", (q, r) => { if (operator(q, r)) r.json(video?.snapshot() ?? { enabled: false, running: false }); });
  app.get("/api/tello/video", (q, r) => {
    if (!operator(q, r)) return;
    if (!video?.running) return r.status(503).json({ error: "Vídeo Tello parado" });
    video.attach(r);
  });
  app.post("/api/tello/video/start", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.startVideo(video)); } catch (error) { next(error); }
  });
  app.post("/api/tello/video/stop", async (q, r, next) => {
    if (!operator(q, r)) return;
    try { r.json(await tello.stopVideo(video)); } catch (error) { next(error); }
  });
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
}
