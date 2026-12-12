import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { formatWorkEnd, revealWorkError, workErrorTarget } from "../../utils/technicianPresentation.js";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `technician-work-test-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { ActiveWork, WorkSetup } from "./src/pages/technician/TechnicianWork.jsx";
      export const active = props => renderToStaticMarkup(<ActiveWork {...props}/>);
      export const setup = props => renderToStaticMarkup(<WorkSetup {...props}/>);
    `, loader: "jsx", resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
    loader: { ".css": "empty" },
    plugins: [{ name: "technician-map", setup(builder) {
      builder.onResolve({ filter: /\/WorkMap\.jsx$/ }, () => ({ path: "map", namespace: "technician-map" }));
      builder.onLoad({ filter: /.*/, namespace: "technician-map" }, () => ({ contents: 'export const WorkMap = ({framePortugal}) => <div data-portugal={framePortugal || undefined}/>;', loader: "jsx", resolveDir: process.cwd() }));
    } }],
  });
  render = require(output);
});
after(() => rmSync(output, { force: true }));

const tasks = [{ id: "height", name: "Trabalho em altura" }];
const work = { id: "S1", task: "height", site: "Local de teste", deviceId: "A", deviceSource: "real", expectedEndAt: "2099-12-07T10:30:00Z" };
const active = (alerts = []) => render.active({ work, tasks, alerts, pending: false, onAction() {}, contactMissingMinutes: 11 });

test("technician setup keeps coordinate hints and opts into Portugal framing", () => {
  const html = render.setup({ tasks, pending: false, onStart() {} });
  assert.match(html, /placeholder="Ex\.: 40\.6140"/);
  assert.match(html, /placeholder="Ex\.: -7\.9120"/);
  assert.match(html, /data-portugal="true"/);
});

test("technician active work groups status and separates changing type from final actions", () => {
  const html = active();
  assert.match(html, /Trabalho a decorrer/);
  assert.match(html, /class="technician-work-status"><span class="badge good">Em curso<\/span><span class="badge operator-origin"/);
  assert.match(html, /Fim previsto: <time[^>]*>07\/12\/2099 às 10:30<\/time>/);
  assert.match(html, /A aguardar contacto/);
  assert.match(html, /A aguardar fix/);
  assert.match(html, /A aguardar leitura/);
  assert.match(html, /<label for="work-task-change">Mudar tipo de trabalho<\/label>/);
  assert.match(html, /class="technician-active-actions" role="group" aria-label="Ações do trabalho"/);
  assert.match(html, /class="technician-destructive"[^>]*>Terminar trabalho/);
  assert.match(html, /Sem emergências ativas neste trabalho\./);
  assert.doesNotMatch(html, /[Tt]arefa|GPS a aguardar dados|ECG a aguardar dados|role="alert"/);
});

test("active emergencies appear before the main card, without a duplicate bottom card", () => {
  const alert = { id: "E1", sessionId: "S1", deviceId: "A", kind: "manual_sos", createdAt: "2026-12-06T15:00:00Z" };
  const html = active([alert]);
  assert.ok(html.indexOf('role="alert"') < html.indexOf('class="technician-card technician-active"'));
  assert.match(html, /Emergência ativa/);
  assert.match(html, /SOS manual/);
  assert.doesNotMatch(html, /id="technician-emergencies"|Sem emergências ativas/);
  for (const other of [{ ...alert, sessionId: "S2" }, { ...alert, resolvedAt: alert.createdAt }]) {
    assert.doesNotMatch(active([other]), /role="alert"/);
  }
});

test("first invalid work field is revealed and focused, including custom dropdown, map and confirmation", () => {
  const checkbox = {}, location = { querySelector: () => checkbox };
  const combo = {}, proxy = { closest: () => ({ querySelector: () => combo }) }, input = {};
  const form = { elements: { namedItem: (name) => name === "task" ? proxy : input } };
  assert.equal(workErrorTarget(form, "task", location, false), combo);
  assert.equal(workErrorTarget(form, "site", location, false), input);
  assert.equal(workErrorTarget(form, "location", location, false), location);
  assert.equal(workErrorTarget(form, "location", location, true), checkbox);
  const calls = [];
  const target = { focus: (options) => calls.push(["focus", options]), scrollIntoView: (options) => calls.push(["scroll", options]) };
  revealWorkError(target);
  assert.deepEqual(calls, [["focus", { preventScroll: true }], ["scroll", { behavior: "smooth", block: "center", inline: "nearest" }]]);
  revealWorkError(target, true);
  assert.equal(calls.at(-1)[1].behavior, "auto");
});

test("planned end uses Portuguese grammar, minutes and Lisbon daylight saving time", () => {
  assert.equal(formatWorkEnd("2026-12-07T10:30:59Z"), "07/12/2026 às 10:30");
  assert.equal(formatWorkEnd("2026-07-07T10:30:00Z"), "07/07/2026 às 11:30");
  assert.equal(formatWorkEnd(null), "Não disponível");
});
