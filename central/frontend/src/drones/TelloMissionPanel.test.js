import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `tello-panel-test-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { TelloMissionPanel, TelloTelemetry, TelloSafetyStatus } from "./src/drones/TelloMissionPanel.jsx";
      export function panel(props) { return renderToStaticMarkup(<TelloMissionPanel {...props}/>); }
      export function telemetry(props) { return renderToStaticMarkup(<TelloTelemetry {...props}/>); }
      export function safety(props) { return renderToStaticMarkup(<TelloSafetyStatus {...props}/>); }
    `, loader: "jsx", resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
    loader: { ".css": "empty" },
    // Effects do not run in static rendering; avoid Leaflet's browser-only module initialization.
    plugins: [{ name: "leaflet-ssr", setup(builder) {
      builder.onResolve({ filter: /^leaflet$/ }, () => ({ path: "leaflet", namespace: "leaflet-ssr" }));
      builder.onLoad({ filter: /.*/, namespace: "leaflet-ssr" }, () => ({ contents: "export const map = () => {}; export const tileLayer = () => {}; export const layerGroup = () => {}; export const circleMarker = () => {}; export const latLngBounds = () => {};" }));
    } }],
  });
  render = require(output).panel;
});

test("telemetry distinguishes SDK, battery age, UDP counters, stale altitude and disabled gateway", () => {
  const telemetry = require(output).telemetry;
  const status = { enabled: true, configured: true, host: "192.168.10.1", serverTime: 10000,
    sdkConfirmedAt: 9000, sdkConnected: true, batteryUpdatedAt: 6000, batteryPercent: 70,
    batteryFresh: true, stateListening: true, stateFresh: true, statePackets: 24, lastStateAt: 9000,
    telemetry: { h: 125, tof: 130, time: 12, templ: 30, temph: 35 } };
  const html = telemetry({ status, elapsedMs: 2000, fresh: true });
  assert.match(html, /Handshake SDK \(command\)/); assert.match(html, /Estado UDP 8890/);
  assert.match(html, /Bateria Tello \(última leitura\)/); assert.match(html, /Idade: 6 s/);
  assert.match(html, /24 pacotes válidos/); assert.match(html, /1\.25 m/);
  assert.match(html, /estado de voo permanece por confirmar/);
  const stale = telemetry({ status, elapsedMs: 6000, fresh: true });
  assert.match(stale, /A aguardar telemetria recente/); assert.match(stale, /última leitura/);
  assert.match(telemetry({ status: { enabled: false }, fresh: true }), /Desativado no backend/);
});
after(() => rmSync(output, { force: true }));

test("console preserves eleven command buttons, diagnostic, telemetry and video placeholder with safe initial controls", () => {
  const html = render({});
  const commands = [...html.matchAll(/<button[^>]*data-tello-action="([^"]+)"[^>]*>/g)];
  assert.equal(commands.length, 11);
  for (const [button] of commands) {
    assert.match(button, /disabled=""/);
    assert.match(button, /aria-haspopup="dialog"/);
  }
  for (const text of ["Testar ligação Tello", "Bateria Tello", "Última resposta", "Vídeo do Tello", "stream ao vivo", "A consultar gateway"]) assert.ok(html.includes(text), text);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /<dialog[^>]*aria-labelledby="[^"]+"[^>]*aria-describedby="[^"]+"/);
  assert.match(html, /Não há emergências ativas na central para selecionar/);
  assert.doesNotMatch(html, /role="combobox"/);
  assert.doesNotMatch(html, /class="badge danger"/);
});

test("console offers active incident selection and queries weather through the real provider", () => {
  const html = render({
    drones: [{ serverTime: "2026-12-06T12:00:00Z", lastPosition: { latitude: 39.55, longitude: -8 } }],
    incidents: [{ id: "alert-1", eventId: 7, kind: "automatic_alarm", fall_detected: true,
      cardiac_change_detected: false, technicianId: "tech-1", sessionId: "session-1", createdAt: "2026-12-11T13:49:00Z",
      site: "Baixa, Lisboa", location: { latitude: 38.73, longitude: -9.14 } }],
    technicians: [{ id: "tech-1", name: "Ana Martins" }], sessions: [{ id: "session-1", technicianId: "tech-1", site: "Baixa, Lisboa" }],
    telemetry: [{ deviceId: "wearable-1", event_id: 7, bpm_valid: true, bpm_mean: 88, bpm_reference: 75 }],
  });
  const source = readFileSync(join(process.cwd(), "src", "drones", "TelloMissionPanel.jsx"), "utf8");
  assert.match(html, /Mapa da missão do Tello/);
  assert.match(html, /39\.550000, -8\.000000/);
  assert.match(html, /Selecionar incidente de destino/);
  assert.match(html, /<span class="lg-field-value">Ana Martins · Queda detetada/);
  assert.match(html, /Baixa, Lisboa · 38\.73000, -9\.14000/);
  assert.match(html, /Técnico responsável<\/dt><dd>Ana Martins/);
  assert.match(html, /A aguardar dados meteorológicos/);
  assert.match(source, /searchable searchLabel="Pesquisar técnico, alerta ou localidade"/);
  assert.match(source, /onChange=\{event => setSelectedIncidentId\(event\.target\.value\)\}/);
  assert.match(source, /fetchLocalWeather\(targetLocation/);
  assert.doesNotMatch(source, /demoDispatchIncidents|Valores mock/);
});

test("manual controls retain eleven commands in four named groups", () => {
  const html = render({});
  assert.equal([...html.matchAll(/<fieldset class="tello-command-group"/g)].length, 4);
  for (const label of ["Voo / ligação", "Deslocação", "Altitude", "Rotação"]) assert.ok(html.includes(`<legend>${label}</legend>`));
  const altitude = html.match(/<legend>Altitude<\/legend>(.*?)<\/fieldset>/s)[1];
  assert.match(altitude, /data-tello-action="up"/);
  assert.match(altitude, /data-tello-action="down"/);
  const rotation = html.match(/<legend>Rotação<\/legend>(.*?)<\/fieldset>/s)[1];
  assert.match(rotation, /data-tello-action="ccw_45"/); assert.match(rotation, /data-tello-action="cw_45"/);
  assert.match(rotation, /Rodar 45 graus à esquerda/); assert.match(rotation, /Rodar 45 graus à direita/);
  assert.match(html, /atalhos enviam imediatamente um movimento/);
});

test("video and router controls use protected API routes and accessible confirmation without native confirm", () => {
  const source = readFileSync(join(process.cwd(), "src", "drones", "TelloMissionPanel.jsx"), "utf8");
  const html = render({});
  assert.match(html, /Vídeo do Tello/);
  assert.match(html, /aria-labelledby="[^"]+-router"/);
  assert.match(source, /\/api\/tello\/video\?t=/);
  assert.match(source, /removeAttribute\("src"\)/);
  assert.match(source, /api\(`tello\/video\/\$\{action\}`/);
  assert.match(source, /api\("tello\/router"/);
  assert.match(source, /api\("tello\/discover"/);
  assert.doesNotMatch(source, /window\.confirm/);
});

test("uncertainty and supervised keepalive are visible without claiming confirmed physical flight", () => {
  const safety = require(output).safety;
  const html = safety({ status: { uncertain: true, lastCommand: { state: "uncertain", action: "takeoff" },
    keepalive: { active: false, lastSentAt: 10000, reason: "Sem operador recente" } } });
  assert.match(html, /role="alert"/); assert.match(html, /Resultado incerto \(uncertain\)/);
  assert.match(html, /Testar ligação Tello antes de novos movimentos/);
  assert.match(html, /Aterrar continuam disponíveis/);
  assert.match(html, /Keepalive supervisionado: suspenso/); assert.match(html, /Sem operador recente/);
  assert.match(safety({ status: { keepalive: { active: true } } }), /Keepalive supervisionado: ativo/);
  const evidence = safety({ status: { uncertain: true, uncertainCommand: { action: "takeoff", physicalEvidence: { h: 25, tof: 32 } } } });
  assert.match(evidence, /altura 25 cm/); assert.match(evidence, /ToF 32 cm/);
  assert.match(evidence, /não confirmam o ACK nem removem a quarentena/);
  assert.doesNotMatch(safety({ status: { uncertain: false, lastCommand: { state: "uncertain", resolvedAt: 20000 } } }), /role="alert"/);
});

test("recovery has accessible quick confirmation and the movement modal closes before awaiting transport", () => {
  const source = readFileSync(join(process.cwd(), "src", "drones", "TelloMissionPanel.jsx"), "utf8");
  assert.match(source, /role="alertdialog" aria-labelledby=\{`\$\{titleId\}-recovery`\} aria-describedby=/);
  assert.match(source, /Recuperação rápida:/);
  assert.match(source, /isRecoveryAction\(action\) \? availability.recoveryEnabled : availability.enabled/);
  const confirm = source.slice(source.indexOf("async function confirmCommand"), source.indexOf("async function videoAction"));
  assert.ok(confirm.indexOf("dialog.current?.close()") < confirm.indexOf("await requests.current?.execute(action)"));
});
