import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { initialManualDronePosition, manualDroneGpsView, reduceManualDronePosition } from "./manualDronePosition.js";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `tello-panel-test-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { TelloMissionPanel, TelloTelemetry, TelloSafetyStatus, TelloOperationalAlerts, TelloQuickReadings, TelloMapPanel, TelloDroneDistance } from "./src/drones/TelloMissionPanel.jsx";
      export function panel(props) { return renderToStaticMarkup(<TelloMissionPanel {...props}/>); }
      export function telemetry(props) { return renderToStaticMarkup(<TelloTelemetry {...props}/>); }
      export function safety(props) { return renderToStaticMarkup(<TelloSafetyStatus {...props}/>); }
      export function alerts(props) { return renderToStaticMarkup(<TelloOperationalAlerts {...props}/>); }
      export function readings(props) { return renderToStaticMarkup(<TelloQuickReadings {...props}/>); }
      export function mapPanel(props) { return renderToStaticMarkup(<TelloMapPanel {...props}/>); }
      export function distance(props) { return renderToStaticMarkup(<TelloDroneDistance {...props}/>); }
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
  for (const text of ["Testar ligação", "Bateria", "Altitude", "GPS ESP32", "Última resposta", "Vídeo do Tello", "stream ao vivo", "A consultar gateway"]) assert.ok(html.includes(text), text);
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
  const selectedLabel = html.match(/<span class="lg-field-value">(.*?)<\/span>/s)[1];
  assert.match(selectedLabel, /^Ana Martins · Queda detetada · Baixa, Lisboa · \d{2}:\d{2}$/);
  assert.doesNotMatch(selectedLabel, /2026|38\.73000|-9\.14000/);
  assert.match(html, /<details class="tello-preflight"><summary>Avaliação pré-voo/);
  assert.match(html, /38\.730000, -9\.140000/);
  const mapHeader = html.match(/<section class="tello-map-panel".*?<div class="tello-media-heading">(.*?)<\/div>/s)[1];
  assert.match(mapHeader, /Última posição conhecida — desatualizado/);
  const mapFooter = html.match(/<div class="tello-map-footer">(.*?)<\/div>/s)[1];
  assert.match(mapFooter, /39\.550000, -8\.000000/);
  assert.doesNotMatch(mapFooter, /badge|desatualizado/);
  assert.match(html, /Técnico responsável<\/dt><dd>Ana Martins/);
  assert.match(html, /A aguardar dados meteorológicos/);
  assert.match(source, /searchable searchLabel="Pesquisar técnico, alerta ou localidade"/);
  assert.match(source, /onChange=\{event => setSelectedIncidentId\(event\.target\.value\)\}/);
  assert.match(source, /fetchLocalWeather\(targetLocation/);
  assert.doesNotMatch(source, /demoDispatchIncidents|Valores mock/);
});

test("pilot console groups eleven controls into safety, directional pad and vertical movement", () => {
  const html = render({});
  assert.equal([...html.matchAll(/<fieldset class="tello-command-group"/g)].length, 3);
  for (const label of ["Voo e Segurança", "Deslocação · 30 cm", "Altitude (30 cm) e Rotação"]) assert.ok(html.includes(`<legend>${label}</legend>`));
  const flight = html.match(/<legend>Voo e Segurança<\/legend>(.*?)<\/fieldset>/s)[1];
  assert.match(flight, /data-tello-action="takeoff"/);
  assert.match(flight, /data-tello-action="land"/);
  assert.match(flight, /data-tello-action="stop"/);
  assert.doesNotMatch(flight, /Testar ligação/);
  const direction = html.match(/<legend>Deslocação · 30 cm<\/legend>(.*?)<\/fieldset>/s)[1];
  for (const label of ["↑ Frente", "← Esquerda", "Direita →", "↓ Trás"]) assert.ok(direction.includes(label));
  assert.doesNotMatch(direction, /30 cm/);
  const vertical = html.match(/<legend>Altitude \(30 cm\) e Rotação<\/legend>(.*?)<\/fieldset>/s)[1];
  assert.ok(vertical.indexOf('data-tello-action="up"') < vertical.indexOf('data-tello-action="down"'));
  assert.match(vertical, /data-tello-action="ccw_45"/); assert.match(vertical, /data-tello-action="cw_45"/);
  assert.match(vertical, /Rodar 45 graus à esquerda/); assert.match(vertical, /Rodar 45 graus à direita/);
  assert.match(html, /popoverTarget="[^"]+"[^>]*aria-label="Atalhos de teclado"/i);
  assert.match(html, /popover="auto"/);
  assert.match(html, /atalhos enviam imediatamente um movimento/);
});

test("technical diagnostics are collapsed below flight controls and keep warnings outside the drawer", () => {
  const html = render({});
  assert.match(html, /<details class="tello-diagnostics"><summary>Diagnóstico técnico/);
  assert.ok(html.indexOf('data-tello-action="stop"') < html.indexOf('<details class="tello-diagnostics"'));
  const diagnostics = html.match(/<details class="tello-diagnostics">(.*?)<\/details>/s)[1];
  for (const label of ["Gateway", "Handshake SDK", "Estado UDP 8890", "ToF / tempo dos motores / temperatura", "Última resposta", "Keepalive supervisionado"]) assert.ok(diagnostics.includes(label), label);
  assert.doesNotMatch(diagnostics, /Resultado incerto|Os movimentos ficam bloqueados/);
  assert.ok(html.indexOf('class="tello-alert-banner"') < html.indexOf('class="tello-mission-grid"'));
  assert.doesNotMatch(html, /sem leitura — sem leitura recente/);
});

test("operational banner prioritizes TELLO_BIND errors and preserves disabled, stale and uncertain states", () => {
  const { alerts } = require(output);
  const error = "TELLO_BIND=192.168.10.2 não pertence a uma interface IPv4 ativa deste PC";
  const availability = { fresh: true, connected: false };
  const html = alerts({ view: { error, status: { lastError: error, flightEnabled: true } }, availability });
  assert.equal(html.split(error).length - 1, 1);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /Testa a ligação|Tello não confirmado/);
  assert.match(alerts({ view: { status: { flightEnabled: true } }, availability }), /Testa a ligação antes de comandar/);
  assert.match(alerts({ view: { phase: "stale" }, availability: { fresh: false } }), /Estado do gateway desatualizado ou indisponível/);
  assert.match(alerts({ view: { status: { enabled: false, disabledReason: "Gateway desligado" } }, availability }), /Gateway desligado/);
  assert.match(alerts({ view: { status: { flightEnabled: false } }, availability }), /comandos físicos estão bloqueados/);
  assert.match(alerts({ view: { status: { uncertain: true } }, availability }), /Resultado incerto/);
  assert.match(alerts({ view: {}, availability, videoStatus: { lastError: "Stream indisponível" } }), /Vídeo: Stream indisponível/);
});

test("quick readings label stale battery and relative altitude without claiming a current ESP32 fix", () => {
  const { readings } = require(output);
  const html = readings({ status: { batteryPercent: 70, telemetry: { h: 125 } }, fresh: false, gps: { position: {}, fresh: false } });
  assert.match(html, /70% · última leitura/);
  assert.match(html, /1\.25 m · última leitura/);
  assert.match(html, /Desatualizado/);
  const empty = readings({ gps: {} });
  assert.match(empty, /Sem leitura/); assert.match(empty, /Sem posição válida/);
});

test("map selection is available for stale or missing GPS and clearly labels a manual position throughout the console", () => {
  const { mapPanel, readings, distance } = require(output);
  const hardware = { position: { latitude: 38.73, longitude: -9.14 }, fresh: false };
  const start = reduceManualDronePosition(initialManualDronePosition, { type: "start", gpsFresh: false });
  const selecting = mapPanel({ gps: manualDroneGpsView(hardware, start) });
  assert.match(selecting, /data-selecting="true"/);
  assert.match(selecting, /Clica no mapa para definir a posição manual do drone/);
  assert.match(selecting, /Cancelar/);
  assert.match(mapPanel({ gps: manualDroneGpsView({ position: null, fresh: false }, initialManualDronePosition) }), /Definir posição/);
  const selected = reduceManualDronePosition(start, { type: "select", position: { latitude: 39.55, longitude: -8 }, gpsFresh: false });
  const gps = manualDroneGpsView(hardware, selected);
  const map = mapPanel({ gps });
  assert.match(map, /class="badge work-badge-warning" role="status">GPS manual/);
  assert.match(map, /39\.550000, -8\.000000/);
  assert.match(map, /Alterar posição/); assert.match(map, /Limpar/);
  assert.match(map, /Não confirma o estado físico de voo/);
  assert.doesNotMatch(map, /data-selecting="true"|Última posição conhecida/);
  assert.match(readings({ gps }), /class="tello-gps-manual">GPS manual/);
  const target = { latitude: 39.55, longitude: -8 };
  assert.match(distance({ gps, target }), /cerca de 0\.0 km em linha reta · GPS manual/);
  assert.doesNotMatch(distance({ gps, target }), /desatualizado/);

  const clear = reduceManualDronePosition(selected, { type: "clear" });
  const restored = manualDroneGpsView(hardware, clear);
  assert.match(mapPanel({ gps: restored }), /38\.730000, -9\.140000/);
  assert.doesNotMatch(mapPanel({ gps: restored }), /GPS manual|Alterar posição|Limpar/);
  assert.match(distance({ gps: restored, target }), /última posição conhecida, GPS desatualizado/);

  const fresh = manualDroneGpsView({ ...hardware, fresh: true }, selected);
  assert.match(mapPanel({ gps: fresh }), />GPS atual/);
  assert.doesNotMatch(mapPanel({ gps: fresh }), /GPS manual|Definir posição|Alterar posição|Limpar/);
  assert.match(readings({ gps: fresh }), />Atual/);
  assert.doesNotMatch(distance({ gps: fresh, target }), /GPS manual|desatualizado/);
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
  assert.match(html, /Testar ligação antes de novos movimentos/);
  assert.match(html, /Aterrar continuam disponíveis/);
  assert.match(html, /Keepalive supervisionado: suspenso/); assert.match(html, /Sem operador recente/);
  assert.match(safety({ status: { keepalive: { active: true } } }), /Keepalive supervisionado: ativo/);
  const evidence = safety({ status: { uncertain: true, uncertainCommand: { action: "takeoff", physicalEvidence: { h: 25, tof: 32 } } } });
  assert.match(evidence, /altura 25 cm/); assert.match(evidence, /ToF 32 cm/);
  assert.match(evidence, /não confirmam o ACK nem removem a quarentena/);
  assert.doesNotMatch(safety({ status: { uncertain: false, lastCommand: { state: "uncertain", resolvedAt: 20000 } } }), /role="alert"/);
  assert.match(safety({ status: { keepalive: { reason: "sem incerteza ou erro" } } }), /sem incerteza ou erro · Último envio: Não disponível\./);
});

test("recovery has accessible quick confirmation and the movement modal closes before awaiting transport", () => {
  const source = readFileSync(join(process.cwd(), "src", "drones", "TelloMissionPanel.jsx"), "utf8");
  assert.match(source, /role="alertdialog" aria-labelledby=\{`\$\{titleId\}-recovery`\} aria-describedby=/);
  assert.match(source, /Recuperação rápida:/);
  assert.match(source, /isRecoveryAction\(action\) \? availability.recoveryEnabled : availability.enabled/);
  const confirm = source.slice(source.indexOf("async function confirmCommand"), source.indexOf("async function videoAction"));
  assert.ok(confirm.indexOf("dialog.current?.close()") < confirm.indexOf("await requests.current?.execute(action)"));
});
