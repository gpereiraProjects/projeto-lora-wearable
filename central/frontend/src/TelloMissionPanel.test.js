import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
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
      import { TelloMissionPanel } from "./src/TelloMissionPanel.jsx";
      export function panel(props) { return renderToStaticMarkup(<TelloMissionPanel {...props}/>); }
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
after(() => rmSync(output, { force: true }));

test("console preserves nine command buttons, diagnostic, telemetry and video placeholder with safe initial controls", () => {
  const html = render({});
  const commands = [...html.matchAll(/<button[^>]*data-tello-action="([^"]+)"[^>]*>/g)];
  assert.equal(commands.length, 9);
  for (const [button] of commands) {
    assert.match(button, /disabled=""/);
    assert.match(button, /aria-haspopup="dialog"/);
  }
  for (const text of ["Testar ligação Tello", "Bateria Tello", "Última resposta", "Vídeo do Tello", "stream ao vivo", "A consultar gateway"]) assert.ok(html.includes(text), text);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /<dialog[^>]*aria-labelledby="[^"]+"[^>]*aria-describedby="[^"]+"/);
  assert.doesNotMatch(html, /<select\b|class="badge danger"/);
});

test("destination uses the labelled custom combobox, preserves numeric IDs and excludes invalid GPS destinations", () => {
  const html = render({ incidents: [
    { id: 12, createdAt: "2026-12-06T12:00:00Z", location: { latitude: 39.55, longitude: -8 } },
    { id: "invalid-destination", location: { latitude: 100, longitude: 0 } },
  ] });
  assert.match(html, /role="combobox"/);
  assert.match(html, /Alerta de destino/);
  assert.match(html, /value="12"/);
  assert.doesNotMatch(html, /invalid-destination/);
  assert.match(html, /39\.550000, -8\.000000/);
});
