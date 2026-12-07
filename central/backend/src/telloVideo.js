import { spawn as spawnProcess } from "node:child_process";
import { isIP } from "node:net";

const jpegStart = Buffer.from([0xff, 0xd8]);
const jpegEnd = Buffer.from([0xff, 0xd9]);

export class TelloVideoGateway {
  constructor({ enabled = false, ffmpegPath = "ffmpeg", port = 11111, bindAddress, maxFrameBytes = 4 * 1024 * 1024,
    stopTimeoutMs = 1500, spawn = spawnProcess } = {}) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("TELLO_VIDEO_PORT inválido");
    if (!Number.isInteger(maxFrameBytes) || maxFrameBytes < 1024) throw new Error("Limite JPEG inválido");
    if (bindAddress && (isIP(bindAddress) !== 4 || bindAddress === "0.0.0.0")) throw new Error("TELLO_VIDEO_BIND deve ser um IPv4 específico");
    Object.assign(this, { enabled, ffmpegPath, port, bindAddress, maxFrameBytes, stopTimeoutMs, spawn,
      running: false, process: null, buffer: Buffer.alloc(0), frame: null, lastFrameAt: null, lastError: null, clients: new Set() });
  }
  snapshot() { return { enabled: this.enabled, running: this.running, lastFrameAt: this.lastFrameAt, lastError: this.lastError }; }
  async start() {
    if (!this.enabled) throw new Error("Vídeo Tello não está configurado neste PC");
    if (this.running) return this.snapshot();
    const bind = this.bindAddress || "0.0.0.0";
    const input = `udp://${bind}:${this.port}?fifo_size=1000000&overrun_nonfatal=1`;
    try {
      const process = this.spawn(this.ffmpegPath, ["-loglevel", "error", "-fflags", "nobuffer", "-i", input, "-an", "-vf", "fps=15,scale=640:-2", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      process.once("error", error => { this.lastError = `Não foi possível iniciar ffmpeg: ${error.message}`; this.running = false; });
      process.once("exit", () => { this.running = false; this.process = null; });
      process.stdout.on("data", chunk => this.accept(chunk));
      process.stderr.on("data", chunk => { this.lastError = String(chunk).trim().slice(-300); });
      this.process = process; this.running = true; this.lastError = null;
      return this.snapshot();
    } catch (error) { this.lastError = error.message; throw error; }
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
      this.frame = this.buffer.subarray(start, end + 2); this.buffer = this.buffer.subarray(end + 2); this.lastFrameAt = new Date().toISOString();
      for (const client of this.clients) this.writeFrame(client, this.frame);
    }
  }
  writeFrame(response, frame) { response.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`); response.write(frame); response.write("\r\n"); }
  attach(response) {
    response.writeHead(200, { "Cache-Control": "no-store", Connection: "keep-alive", "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
    this.clients.add(response); if (this.frame) this.writeFrame(response, this.frame);
    response.on("close", () => this.clients.delete(response));
  }
  async stop() {
    this.running = false;
    for (const client of this.clients) client.end(); this.clients.clear();
    const child = this.process; this.process = null;
    if (child && child.exitCode === null && !child.killed) await new Promise(resolve => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} finish(); }, this.stopTimeoutMs);
      child.once("exit", finish);
      try { child.kill("SIGTERM"); } catch { finish(); }
    });
    this.buffer = Buffer.alloc(0);
    return this.snapshot();
  }
}
