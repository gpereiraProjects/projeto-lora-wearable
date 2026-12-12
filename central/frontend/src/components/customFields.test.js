import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const output = join(process.cwd(), "node_modules", ".cache", `custom-fields-test-${process.pid}.cjs`);
let render;
before(async () => {
  mkdirSync(join(process.cwd(), "node_modules", ".cache"), { recursive: true });
  await build({
    stdin: { contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { CustomSelect } from "./src/components/CustomSelect.jsx";
      import { DatePickerField } from "./src/components/DatePickerField.jsx";
      import { TaskSelect } from "./src/components/WorkSelect.jsx";
      export function select(props) { return renderToStaticMarkup(<CustomSelect {...props}><option value="" disabled>Seleciona</option><option value="A">Primeira opção</option><option value="50">Cinquenta</option></CustomSelect>); }
      export function date(props) { return renderToStaticMarkup(<DatePickerField {...props}/>); }
      export function task() { return renderToStaticMarkup(<TaskSelect id="work-task" tasks={[{id:"inspection", name:"Inspeção"}]} required/>); }
    `, loader: "jsx", resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
  });
  render = require(output);
});
after(() => rmSync(output, { force: true }));

test("custom select exposes one labelled combobox and retains numeric values for FormData", () => {
  const html = render.select({ id: "limit", label: "Limite", name: "limit", value: 50, required: true });
  assert.match(html, /role="combobox"/);
  assert.match(html, /for="limit"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-required="true"/);
  assert.match(html, /Cinquenta/);
  const proxy = html.match(/<input[^>]*>/)[0];
  assert.match(proxy, /name="limit"/);
  assert.match(proxy, /value="50"/);
  assert.match(proxy, /required=""/);
  assert.match(proxy, /aria-hidden="true"/);
  assert.doesNotMatch(proxy, /readonly|type="hidden"/);
  assert.doesNotMatch(html, /<select|<option/);
});

test("uncontrolled choices and the technician task placeholder keep their original form contract", () => {
  assert.match(render.select({ name: "deviceId", defaultValue: "A" }), /name="deviceId"[^>]*value="A"/);
  const task = render.task();
  assert.match(task, /id="work-task"/);
  assert.match(task, /Seleciona um tipo de trabalho/);
  const proxy = task.match(/<input[^>]*>/)[0];
  assert.match(proxy, /name="task"/);
  assert.match(proxy, /required=""/);
  assert.match(proxy, /value=""/);
});

test("date fields display Portuguese dates while submitting the unchanged ISO date", () => {
  const html = render.date({ id: "from", label: "Desde", name: "from", value: "2026-12-06", required: true });
  assert.match(html, /06\/12\/2026/);
  const proxy = html.match(/<input[^>]*>/)[0];
  assert.match(proxy, /name="from"/);
  assert.match(proxy, /required=""/);
  assert.match(proxy, /value="2026-12-06"/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /aria-labelledby="from-label from-display"/);
  assert.doesNotMatch(html, /type="date"|type="datetime-local"/);
});

test("datetime-local, empty dates, descriptions and disabled states survive the custom control", () => {
  const html = render.date({ type: "datetime-local", name: "at", value: "2026-12-06T09:45", disabled: true, "aria-describedby": "hint" });
  assert.match(html, /06\/12\/2026 09:45/);
  const proxy = html.match(/<input[^>]*>/)[0];
  assert.match(proxy, /name="at"/);
  assert.match(proxy, /disabled=""/);
  assert.match(proxy, /value="2026-12-06T09:45"/);
  assert.match(html, /aria-describedby="hint /);
  assert.match(render.date({ label: "Até", value: "" }), /dd\/mm\/aaaa/);
  assert.match(render.select({ value: "A", disabled: true }), /disabled=""/);
});

test("the visible trigger cannot shadow the named form field when id and name are equal", () => {
  const html = render.select({ id: "task", name: "task", form: "work-form", defaultValue: "A" });
  const trigger = html.match(/<button[^>]*>/)[0], proxy = html.match(/<input[^>]*>/)[0];
  assert.match(trigger, /id="task"/);
  assert.doesNotMatch(trigger, /form="work-form"/);
  assert.match(trigger, /form="task-trigger-only-/);
  assert.match(proxy, /form="work-form"/);
  assert.match(proxy, /name="task"/);
});
