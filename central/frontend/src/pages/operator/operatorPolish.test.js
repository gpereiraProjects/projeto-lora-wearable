import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `operator-polish-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { WearableDashboard } from "./src/pages/operator/WearableDashboard.jsx";
      export function dashboard(page, state, mode="simulated") {
        globalThis.__operatorPolishState = state;
        globalThis.localStorage = {getItem:()=>mode};
        globalThis.window = {sessionStorage:{getItem:()=>JSON.stringify({page,deviceId:""})}};
        try { return renderToStaticMarkup(<WearableDashboard user={{id:"operator",name:"Operador"}}/>); }
        finally { delete globalThis.window; delete globalThis.localStorage; delete globalThis.__operatorPolishState; }
      }
    `, loader: "jsx", resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
    loader: { ".css": "empty" },
    define: { "import.meta.env": '{"BASE_URL":"/"}' },
    plugins: [{ name: "operator-fixture", setup(builder) {
      builder.onResolve({ filter: /\/client\.js$/ }, () => ({ path: "client", namespace: "operator-fixture" }));
      builder.onLoad({ filter: /^client$/, namespace: "operator-fixture" }, () => ({ contents: `
        export const api=async()=>{throw new Error("Unexpected API call in static rendering")};
        export const date=value=>value?new Date(value).toLocaleString("pt-PT"):"Não disponível";
        export const useRealtime=()=>({state:globalThis.__operatorPolishState,connected:true,ready:true,applySnapshot(){}});
      ` }));
      builder.onResolve({ filter: /^leaflet$/ }, () => ({ path: "leaflet", namespace: "operator-fixture" }));
      builder.onLoad({ filter: /^leaflet$/, namespace: "operator-fixture" }, () => ({ contents: "export const map=()=>{}; export const tileLayer=()=>{}; export const layerGroup=()=>{}; export const circleMarker=()=>{}; export const latLngBounds=()=>{}; export const divIcon=()=>{}; export const marker=()=>{};" }));
    } }],
  });
  render = require(output);
});
after(() => rmSync(output, { force: true }));

const at = "2026-12-06T22:33:00Z";
const uuid = "12345678-1234-4321-8123-123456789abc";
const deviceId = (i) => `SIM-${uuid}-${i}`;
function fixture(count = 1) {
  const devices = Array.from({ length: count }, (_, i) => ({ id: deviceId(i), name: `Wearable de Leonor ${i}`, source: "simulated", simulationRunId: "run", lastSeen: at }));
  const technicians = devices.map((device, i) => ({ id: `t${i}`, name: `Leonor Martins ${i}`, simulationRunId: "run" }));
  const sessions = devices.map((device, i) => ({ id: `w${i}`, deviceId: device.id, technicianId: `t${i}`, deviceSource: "simulated", site: "Ponte de Lima", task: "inspection", startedAt: at, expectedEndAt: "2026-12-06T22:48:00Z", endedAt: null }));
  return { devices, technicians, sessions, alerts: [], telemetry: [], tasks: [{ id: "inspection", name: "Inspeção" }], gpsDrones: [], enterpriseSimulation: { id: "run", jobs: count, endedAt: null } };
}
const occurrences = (html, pattern) => [...html.matchAll(pattern)].length;

test("active simulation renders one compact banner on all five affected views", () => {
  for (const page of ["Visão geral", "Trabalhos", "Monitorização", "Histórico", "Dispositivos"]) {
    const html = render.dashboard(page, fixture());
    assert.equal(occurrences(html, /Simulação em curso/g), 1, page);
    assert.doesNotMatch(html, /Os valores e as ocorrências deste modo são simulados/);
    assert.match(html, /valores e ocorrências do ensaio simulados/);
  }
});

test("global emergency banner uses the event label and plural-aware action", () => {
  const state = fixture();
  const alert = { id: "alert", kind: "automatic_alarm", source: "simulated", createdAt: at, sessionId: "w0", deviceId: deviceId(0) };
  state.alerts = [alert];
  let html = render.dashboard("Visão geral", state);
  assert.match(html, /Emergência aberta · Alarme automático/);
  assert.match(html, />Abrir incidente</);
  state.alerts.push({ ...alert, id: "alert2" });
  html = render.dashboard("Visão geral", state);
  assert.match(html, /2 emergências abertas/);
  assert.match(html, />Ver incidentes</);
  assert.doesNotMatch(html, /Emergência automática/);
});

test("incident page puts acknowledged emergencies first and provides search", () => {
  const state = fixture();
  state.alerts = [
    { id: "waiting", kind: "manual_sos", source: "simulated", createdAt: at, sessionId: "w0", deviceId: deviceId(0), acknowledged: false },
    { id: "owned", kind: "automatic_alarm", source: "simulated", createdAt: at, sessionId: "w0", deviceId: deviceId(0), acknowledged: true },
  ];
  const html = render.dashboard("Incidentes", state);
  assert.ok(html.indexOf("Em acompanhamento") < html.indexOf("Por assumir"));
  assert.ok(html.indexOf('id="operator-incident-owned"') < html.indexOf('id="operator-incident-waiting"'));
  assert.match(html, /Pesquisar emergências por técnico, wearable, alerta ou localização/);
});

test("inspection moves source out of the four-cell readings grid", () => {
  const html = render.dashboard("Visão geral", fixture());
  const grid = html.match(/<dl class="lg-inspection-grid">(.*?)<\/dl>/s)[1];
  assert.equal(occurrences(grid, /<dt>/g), 4);
  assert.doesNotMatch(grid, /<dt>Origem/);
  assert.match(html, /lg-inspection-title-line.*?lg-origin/s);
});

test("active work and device lists render bounded pages with total counts and full IDs only in tooltips", () => {
  const state = fixture(127);
  let html = render.dashboard("Trabalhos", state);
  assert.equal(occurrences(html, /class="wearable-card operator-work-card"/g), 12);
  assert.match(html, /Trabalhos em curso \(127\)/);
  assert.match(html, /Página 1 de 11/);
  assert.match(html, /Por técnico, local ou wearable/);
  html = render.dashboard("Dispositivos", state);
  assert.equal(occurrences(html, /class="wearable-card operator-device-card"/g), 18);
  assert.match(html, /127 de 127 wearables/);
  assert.match(html, /Página 1 de 8/);
  assert.ok(html.includes(`title="${deviceId(0)}">SIM-…-0</span>`));
});

test("simulator renders twenty controls and page navigation instead of mounting all 127 forms", () => {
  const html = render.dashboard("Simulador", fixture(127));
  assert.equal(occurrences(html, /class="panel operator-details lg-simulation-wearable"/g), 20);
  assert.match(html, /Página 1 de 7/);
  assert.match(html, /placeholder="Ex\.: Leonor Costa ou SIM-…"/);
});

test("monitoring repeats inspection's three BPM states and includes valid BPM on received events", () => {
  const state = fixture();
  let html = render.dashboard("Monitorização", state);
  assert.match(html, /monitor-heart-title">Frequência cardíaca<\/h2><p class="lg-monitor-value lg-number">Sem leitura válida/);
  state.devices[0].lastSeen = null;
  html = render.dashboard("Monitorização", state);
  assert.match(html, /monitor-heart-title">Frequência cardíaca<\/h2><p class="lg-monitor-value lg-number">A aguardar dados/);
  const event = { id: "event", deviceId: deviceId(0), received_at: at, source: "simulated", event_type: "heartbeat", bpm_valid: true, bpm_mean: 74, bpm_reference: 72 };
  state.telemetry = [event];
  html = render.dashboard("Monitorização", state);
  assert.match(html, /monitor-heart-title">Frequência cardíaca<\/h2><p class="lg-monitor-value lg-number">74 BPM/);
  assert.match(html, /BPM: 74 · referência 72/);
  assert.match(html, /Registos por página/);
  assert.doesNotMatch(html, /Registos por lista/);
});

test("history shows joined causes, closure date/state and past-tense unassociated work", () => {
  const state = fixture();
  state.alerts = [{ id: "closed", kind: "automatic_alarm", source: "simulated", sessionId: "w0", deviceId: deviceId(0), createdAt: "2026-11-01T10:00:00Z", resolvedAt: at }];
  state.sessions[0] = { ...state.sessions[0], endedAt: at, deviceId: null };
  state.telemetry = [{ id: "event", deviceId: deviceId(0), source: "simulated", received_at: at, event_type: "automatic_alarm", cardiac_change_detected: true }];
  const html = render.dashboard("Histórico", state);
  assert.match(html, /<small>Possível alteração cardíaca<\/small>/);
  assert.match(html, /<strong>Estado<\/strong>Encerrado/);
  assert.match(html, /<strong>Encerrado em<\/strong>/);
  assert.doesNotMatch(html, /<strong>Tempo decorrido<\/strong>|Prioridade<\/strong>Encerrado|A aguardar um heartbeat/);
  assert.match(html, /Sem wearable associado durante o trabalho\./);
});

test("operator technicians use Eliminar consistently and preserve irreversible confirmation", () => {
  const html = render.dashboard("Técnicos", { ...fixture(), technicians: [{ id: "real-tech", name: "Leonor", email: "l@example.test" }] });
  assert.match(html, /class="operator-technician-delete operator-destruction"/);
  assert.match(html, />Eliminar</);
  assert.match(html, /Esta ação é irreversível/);
  assert.doesNotMatch(html, />Apagar</);
});

test("drone page renders only the manual Tello console", () => {
  const html = render.dashboard("Drone", fixture());
  assert.match(html, /aria-label="Consola manual do Tello"/);
  assert.match(html, /Controlo manual do Tello com vídeo ao vivo e posição GPS do módulo ESP32\./);
  for (const removed of ["ArduPilot", "SITL", "Planeamento de missão", "Execução e testes", "Alerta de destino", "Satélites / HDOP atuais"]) assert.ok(!html.includes(removed), removed);
  for (const kept of ["Vídeo do Tello", "Testar ligação", "Keepalive supervisionado", "Voo e Segurança", "Deslocação", "Altitude (30 cm) e Rotação", "Diagnóstico técnico"]) assert.ok(html.includes(kept), kept);
  const operation = html.match(/aria-labelledby="operator-nav-Operação">(.*?)<\/div>/s)[1];
  const rehearsal = html.match(/aria-labelledby="operator-nav-Ensaio">(.*?)<\/nav>/s)[1];
  assert.match(operation, /<span>Drone<\/span>/);
  assert.doesNotMatch(rehearsal, /<span>Drone<\/span>/);
  assert.match(rehearsal, /<span>Simulador<\/span>/);
});
