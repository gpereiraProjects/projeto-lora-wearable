import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { eventLabels, mqttEventLabel } from "../../utils/eventLabels.js";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `wearable-inspection-test-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { OperatorOverview } from "./src/pages/operator/OperatorOverview.jsx";
      import { TtnMqttLog } from "./src/components/TtnDiagnostics.jsx";
      export const overview = props => renderToStaticMarkup(<OperatorOverview {...props}/>);
      export const mqtt = props => renderToStaticMarkup(<TtnMqttLog {...props}/>);
    `, loader: "jsx", resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
    // Test the real inspection/log markup without initializing Leaflet in Node.
    plugins: [{ name: "inspection-map", setup(builder) {
      builder.onResolve({ filter: /\/WearableMap\.jsx$/ }, () => ({ path: "map", namespace: "inspection-map" }));
      builder.onLoad({ filter: /.*/, namespace: "inspection-map" }, () => ({ contents: "export const WearableMap = () => null;" }));
    } }],
  });
  render = require(output);
});
after(() => rmSync(output, { force: true }));

const at = "2026-12-06T15:00:00Z";
function inspection(latest, lastSeen = latest?.received_at) {
  const html = render.overview({
    devices: [{ id: "A", name: "Wearable A", source: "real", lastSeen, latest }],
    events: [], open: [], openOverdue: [], missingCount: 0, labels: eventLabels,
    sessions: new Map(), technicians: new Map(), sourceFilter: "real", now: Date.parse(at),
    contactStatus: () => lastSeen ? "Contacto recebido" : "A aguardar primeiro contacto",
  });
  return html.match(/<dl class="lg-inspection-grid">(.*?)<\/dl>/s)[1];
}

test("inspection renders valid BPM and reference as message telemetry", () => {
  const html = inspection({ deviceId: "A", received_at: at, bpm_valid: true, bpm_mean: 74, bpm_reference: 72 });
  assert.match(html, /<dt>Frequência cardíaca<\/dt><dd><strong class="lg-number">74 BPM<\/strong><\/dd>/);
  assert.match(html, /class="lg-inspection-note">Ref\. 72 BPM · válido na mensagem/);
  assert.doesNotMatch(html, /Sem leitura válida|A aguardar dados/);
});

test("inspection renders no valid reading after contact, never zero BPM", () => {
  for (const fields of [
    { bpm_valid: false, bpm_mean: null, bpm_reference: null },
    { bpm_valid: false, bpm_mean: 0, bpm_reference: 0 },
    { bpm_valid: true, bpm_mean: null },
  ]) {
    const html = inspection({ deviceId: "A", received_at: at, ...fields });
    assert.match(html, /<dt>Frequência cardíaca<\/dt><dd>Sem leitura válida<\/dd>/);
    assert.doesNotMatch(html, /0 BPM|Ref\.|válido na mensagem/);
  }
  assert.match(inspection(null, at), /Sem leitura válida/);
});

test("inspection waits for data before first contact", () => {
  const html = inspection(null, null);
  assert.match(html, /<dt>Frequência cardíaca<\/dt><dd>A aguardar dados<\/dd>/);
  assert.doesNotMatch(html, /\d+ BPM|Sem leitura válida/);
});

test("MQTT event column follows FPort and renders all shared names, IDs and undecoded placeholders", () => {
  const log = Object.keys(eventLabels).map((event_type, index) => ({
    sequence: index + 1, at, fPort: 3, status: index === 1 ? "duplicate" : "accepted",
    event_type, event_id: event_type === "heartbeat" ? null : 101 + index,
  }));
  log.push({ sequence: 6, at, fPort: 3, status: "rejected", reason: "invalid-payload", event_type: null, event_id: null });
  const html = render.mqtt({ diagnostics: { log, logLimit: 200,
    counts: { received: 6, accepted: 4, duplicate: 1, rejected: 1 } } });
  const headings = [...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(headings, ["Receção", "Dispositivo TTN", "DevEUI", "FPort", "Evento", "Resultado", "Motivo"]);
  const events = [...html.matchAll(/<td class="operator-mqtt-event">(.*?)<\/td>/g)].map((match) => match[1]);
  assert.deepEqual(events, ["SOS manual · #101", "Alarme automático · #102", "Cancelado · #103", "Heartbeat", "Confirmação RESET_NORMAL · #105", "—"]);
  assert.match(html, /class="operator-mqtt-table" role="region" aria-label="Mensagens MQTT" tabindex="0"/);
  assert.equal(mqttEventLabel({ event_type: "unknown", event_id: 1 }), "—");
});
