import assert from "node:assert/strict";
import test from "node:test";
import { operatorActionLabel, operatorEntityKey } from "./operatorActions.js";

test("locks the same entity across actions while leaving other entities independent", () => {
  assert.equal(operatorEntityKey("alerts/a/ack"), operatorEntityKey("alerts/a/reset-normal"));
  assert.notEqual(operatorEntityKey("alerts/a/ack"), operatorEntityKey("alerts/b/ack"));
  assert.notEqual(operatorEntityKey("devices/a/identity"), operatorEntityKey("devices"));
  assert.equal(operatorActionLabel("simulator/a/event", { event_type: "heartbeat" }), "enviar heartbeat de simulação");
});
