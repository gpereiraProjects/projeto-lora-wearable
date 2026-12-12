import { spawn as spawnProcess } from "node:child_process";

const jpegStart = Buffer.from([0xff, 0xd8]);
const jpegEnd = Buffer.from([0xff, 0xd9]);

export class TelloVideoGateway {
  constructor({ enabled = false, ffmpegPath = "ffmpeg", port = 11111, maxFrameBytes = 4 * 1024 * 1024,
    stopTimeoutMs = 500, spawn = spawnProcess, clock = Date.now, signalTimeoutMs = 10000, startupTimeoutMs = 5000, log = console.error } = {}) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("TELLO_VIDEO_PORT inválido");
    if (!Number.isInteger(maxFrameBytes) || maxFrameBytes < 1024) throw new Error("Limite JPEG inválido");
    Object.assign(this, { enabled, ffmpegPath, port, maxFrameBytes, stopTimeoutMs, spawn, clock, signalTimeoutMs, startupTimeoutMs, log,
      running: false, process: null, stopping: null, watchdog: null, generation: 0, stderrTail: "", droppedPackets: 0, buffer: Buffer.alloc(0), frame: null, lastFrameAt: null, startedAt: null, lastError: null, clients: new Set() });
  }
  snapshot() {
    const now = this.clock();
    const frameAge = this.lastFrameAt ? now - Date.parse(this.lastFrameAt) : null;
    const signal = !this.running ? "stopped" : frameAge !== null && frameAge >= 0 && frameAge <= this.signalTimeoutMs ? "live" :
      !this.lastFrameAt && now - this.startedAt <= this.signalTimeoutMs ? "loading" : "no_signal";
    const lastError = this.lastError ?? (signal === "no_signal" ? "Sem frames de vídeo recentes; verificar o fluxo H.264 e a ligação UDP." : null);
    return { enabled: this.enabled, running: this.running, signal, lastFrameAt: this.lastFrameAt, lastError, droppedPackets: this.droppedPackets };
  }
  async start() {
    if (!this.enabled) throw new Error("Vídeo Tello não está configurado neste PC");
    if (this.running) return this.snapshot();
    if (this.stopping) await this.stopping;
    try {
      this.lastError = null; this.stderrTail = ""; this.droppedPackets = 0;
      const process = this.spawn(this.ffmpegPath, ["-hide_banner", "-loglevel", "warning", "-fflags", "nobuffer", "-flags", "low_delay", "-probesize", "32768", "-analyzeduration", "0", "-f", "h264", "-use_wallclock_as_timestamps", "1", "-i", `udp://0.0.0.0:${this.port}?overrun_nonfatal=1&fifo_size=50000000`, "-an", "-vf", "scale=640:-2", "-fps_mode", "vfr", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      this.process = process; this.startedAt = this.clock();
      this.frame = null; this.lastFrameAt = null; this.buffer = Buffer.alloc(0);
      process.stderr.on("data", chunk => { this.stderrTail = (this.stderrTail + String(chunk)).slice(-4096); this.log(`FFmpeg: ${String(chunk).trimEnd()}`); });
      process.on("error", error => { if (this.running && this.process === process) void this.fail(`FFmpeg: ${error.message}`); });
      process.stdout.on("data", chunk => { if (this.process === process) this.accept(chunk); });
      process.once("close", (code, signal) => { if (this.process === process) void this.fail(`FFmpeg terminou inesperadamente (${signal ?? `código ${code}`})`); });
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => finish(new Error("FFmpeg não arrancou a tempo")), this.startupTimeoutMs);
        const finish = error => { clearTimeout(timeout); process.off("spawn", started); process.off("error", failed); error ? reject(error) : resolve(); };
        const started = () => finish();
        const failed = error => finish(error);
        process.once("spawn", started); process.once("error", failed);
      });
      this.running = true;
      return this.snapshot();
    } catch (error) { await this.fail(`Falha ao iniciar vídeo: ${error.message}`); throw error; }
  }
  async fail(message) {
    const detail = this.stderrTail.trim().split(/\r?\n/).slice(-8).join("\n");
    const diagnostic = detail ? `${message}\n${detail}` : message;
    this.log(`Vídeo Tello: ${diagnostic}`);
    await this.stop(); this.lastError = diagnostic;
  }
  accept(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const start = this.buffer.indexOf(jpegStart); if (start < 0) { this.buffer = this.buffer.subarray(Math.max(0, this.buffer.length - 1)); return; }
      const end = this.buffer.indexOf(jpegEnd, start + 2);
      if (end < 0) {
        if (this.buffer.length - start > this.maxFrameBytes) {
          const next = this.buffer.indexOf(jpegStart, start + 2);
          this.buffer = next >= 0 ? this.buffer.subarray(next) : Buffer.alloc(0);
          continue;
        }
        this.buffer = this.buffer.subarray(start); return;
      }
      if (end + 2 - start > this.maxFrameBytes) { this.buffer = this.buffer.subarray(end + 2); continue; }
      this.frame = this.buffer.subarray(start, end + 2); this.buffer = this.buffer.subarray(end + 2);
      const first = !this.lastFrameAt; this.lastFrameAt = new Date(this.clock()).toISOString();
      if (first) { this.log(`Vídeo Tello: primeiro fotograma em ${this.lastFrameAt}`); clearTimeout(this.watchdog); this.watchdog = null; }
      for (const client of this.clients) this.writeFrame(client, this.frame);
    }
  }
  writeFrame(response, frame) { if (response.writableNeedDrain) return; response.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`); response.write(frame); response.write("\r\n"); }
  attach(response) {
    response.writeHead(200, { "Cache-Control": "no-store", Connection: "keep-alive", "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
    response.flushHeaders?.();
    this.clients.add(response); if (this.frame && this.snapshot().signal === "live") this.writeFrame(response, this.frame);
    response.on("close", () => this.clients.delete(response));
  }
  closeClients() { for (const client of this.clients) client.end(); this.clients.clear(); }
  startWatchdog(recover, { timeoutMs = 4000, maxRetries = 2 } = {}) {
    const generation = this.generation;
    let retries = 0;
    const schedule = () => {
      this.watchdog = setTimeout(async () => {
        this.watchdog = null;
        if (generation !== this.generation || !this.running || this.lastFrameAt) return;
        if (retries >= maxRetries) { await this.fail(`Sem pacotes de vídeo na porta UDP ${this.port}`); return; }
        retries++;
        let sent = false;
        try { await recover(() => generation === this.generation && this.running && !this.lastFrameAt, () => { sent = true; if (generation === this.generation && this.running && !this.lastFrameAt) schedule(); }); }
        catch (error) { this.log(`Vídeo Tello: falha na recuperação: ${error.message}`); }
        if (!sent && generation === this.generation && this.running && !this.lastFrameAt) schedule();
      }, timeoutMs);
      this.watchdog.unref?.();
    };
    clearTimeout(this.watchdog); schedule();
  }
  async stop() {
    if (this.stopping) return this.stopping;
    this.stopping = this.stopResources();
    try { return await this.stopping; } finally { this.stopping = null; }
  }
  async stopResources() {
    this.running = false; this.generation++;
    clearTimeout(this.watchdog); this.watchdog = null;
    this.closeClients();
    const child = this.process; this.process = null;
    if (child && child.exitCode === null && child.signalCode == null) await new Promise((resolve, reject) => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(() => { try { if (!child.kill("SIGKILL")) reject(new Error("Não foi possível terminar FFmpeg")); } catch (error) { reject(error); } }, this.stopTimeoutMs);
      child.once("close", finish);
      try { child.kill("SIGTERM"); } catch (error) { clearTimeout(timer); reject(error); }
    });
    this.buffer = Buffer.alloc(0); this.frame = null; this.lastFrameAt = null; this.startedAt = null;
    return this.snapshot();
  }
}

export function monitorTelloVideo(tello, video, { schedule = setInterval, cancel = clearInterval, log = console.error } = {}) {
  let stopping = false;
  const timer = schedule(() => {
    if (!video.running || tello.snapshot().connected || stopping) return;
    stopping = true;
    void tello.stopVideo(video).catch(error => log(`Vídeo Tello: ${error.message}`)).finally(() => { stopping = false; });
  }, 1000);
  timer?.unref?.();
  return () => cancel(timer);
}
