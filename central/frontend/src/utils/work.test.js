import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorkLocation, remainingTime, wearableAssociation, wearableContact, wearableEcg, workPosition } from "./work.js";

test("o local de trabalho preserva zero e aceita coordenadas decimais portuguesas", () => {
  assert.deepEqual(parseWorkLocation({ latitude: "0", longitude: "  -9,1393 " }), {
    latitude: 0,
    longitude: -9.1393,
  });
});

test("o relógio segue o prazo da sessão e fica a zero quando este termina", () => {
  const end = "2026-11-27T20:00:00.000Z";
  const deadline = Date.parse(end);
  assert.equal(remainingTime(end, deadline - 3_601_000), "01:00:01");
  assert.equal(remainingTime(end, deadline - 100), "00:00:01");
  assert.equal(remainingTime(end, deadline + 10_000), "00:00:00");
});

test("a posição do wearable substitui o ponto de partida e identifica localização simulada ou antiga", () => {
  const plannedLocation = { latitude: 40, longitude: -8 };
  const position = { ...plannedLocation, longitude: -8.1, received_at: "2026-11-27T20:00:00.000Z" };
  const now = Date.parse(position.received_at);
  assert.deepEqual(workPosition({ plannedLocation }), { point: plannedLocation, label: "Localização introduzida" });
  assert.equal(workPosition({ plannedLocation, associationPosition: position, deviceSource: "real" }, null, now).label, "Localização real");
  const simulated = workPosition({ plannedLocation }, { lastGpsFix: position, source: "simulated" }, now + 600_000);
  assert.equal(simulated.label, "Localização simulada");
  assert.equal(simulated.point, position);
  assert.equal(simulated.lastKnown, true);
});

test("a seleção incompleta ou fora dos limites não produz um local de trabalho", () => {
  for (const [latitude, longitude] of [["", "0"], ["90,1", "0"], ["0", "-181"], ["0x10", "0"]]) {
    assert.equal(parseWorkLocation({ latitude, longitude }), null);
  }
});

test("a interface distingue associação em espera, ambiguidade e wearable associado", () => {
  assert.equal(wearableAssociation({ associationStatus: "pending" }).label, "Wearable não associado");
  assert.match(wearableAssociation({ associationStatus: "ambiguous" }).detail, /ambígua/);
  assert.deepEqual(wearableAssociation({ deviceId: "W-01" }, { name: "Wearable 1" }), {
    label: "Wearable associado",
    detail: "Wearable 1",
  });
});

test("o contacto do wearable usa o prazo configurado e distingue o primeiro contacto", () => {
  const received = "2026-11-27T20:00:00.000Z";
  const deadline = Date.parse(received) + 11 * 60_000;
  assert.equal(wearableContact(null, 11, deadline), "waiting");
  assert.equal(wearableContact(received, 11, deadline), "recent");
  assert.equal(wearableContact(received, 11, deadline + 1), "missing");
  assert.equal(wearableContact(received, 20, deadline + 1), "recent");
});

test("o ECG mostra apenas leituras do wearable e do trabalho atuais, sem contar cancelamentos", () => {
  const start = "2026-11-27T20:00:00.000Z";
  const now = Date.parse(start) + 60_000;
  const work = { deviceId: "W-01", deviceAssociatedAt: start };
  const reading = (deviceId, offset, event_type, bpm_valid, bpm_mean = null) => ({
    deviceId, event_type, bpm_valid, bpm_mean,
    received_at: new Date(Date.parse(start) + offset).toISOString(),
  });
  const events = [
    reading("W-01", -1, "heartbeat", true, 75),
    reading("W-02", 50_000, "heartbeat", true, 90),
    reading("W-01", 10_000, "heartbeat", false),
    reading("W-01", 20_000, "cancelled", false),
  ];
  assert.deepEqual(wearableEcg({ deviceId: null }, events, 11, now), { status: "waiting" });
  assert.deepEqual(wearableEcg(work, events.slice(0, 2), 11, now), { status: "waiting" });
  assert.equal(wearableEcg(work, events, 11, now).status, "invalid");
  events.push(reading("W-01", 30_000, "heartbeat", true, 72));
  assert.equal(wearableEcg(work, events, 11, now).bpm, 72);
  assert.equal(wearableEcg(work, events, 11, now).status, "valid");
  assert.equal(wearableEcg(work, events, 11, now + 12 * 60_000).status, "stale");
});
