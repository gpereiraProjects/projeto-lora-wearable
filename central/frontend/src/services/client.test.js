import { test } from "node:test";
import assert from "node:assert/strict";
import { api } from "./client.js";
import { stopSimulationAndDownloadReport } from "./enterpriseSimulation.js";

test("API envia DELETE explicitamente sem criar um POST ou corpo JSON", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(path, "/api/technicians/id");
    assert.equal(options.method, "DELETE");
    assert.equal(options.body, undefined);
    return Response.json({ ok: true });
  });
  assert.deepEqual(await api("technicians/id", undefined, { method: "DELETE" }), { ok: true });
});

test("API explica quando a rota recebe o HTML de um backend antigo", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response("<!DOCTYPE html><title>Erro</title>", { status: 404 }));
  await assert.rejects(api("simulation/start", {}), {
    status: 404, message: /backend está a correr a versão atual/,
  });
});

test("API preserva a mensagem de erro JSON da central", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "Já existe uma simulação em curso" }, { status: 409 }));
  await assert.rejects(api("simulation/start", {}), {
    status: 409, message: "Já existe uma simulação em curso",
  });
});

test("a descarga rejeita uma página HTML apresentada como resposta ao relatório", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(path, "/api/simulation/run/stop");
    assert.equal(options.method, "POST");
    return new Response("<!DOCTYPE html><title>Dashboard</title>", { headers: { "Content-Type": "text/html" } });
  });
  await assert.rejects(stopSimulationAndDownloadReport("run"), /não devolveu um relatório Excel/);
});
