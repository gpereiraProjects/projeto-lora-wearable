import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorkLocation, remainingTime, wearableAssociation, workPosition } from "./work.js";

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
