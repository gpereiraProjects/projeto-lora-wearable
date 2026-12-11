import assert from "node:assert/strict";
import test from "node:test";
import { filterIncidentQueue, prioritizeAcknowledgedIncidents } from "./incidentTriage.js";

const alerts = [
  { id: "sos", kind: "manual_sos", source: "real", deviceId: "a", acknowledged: false },
  { id: "alarm", kind: "automatic_alarm", source: "simulated", deviceId: "b", acknowledged: true },
  { id: "late", kind: "overdue", source: "real", deviceId: "a", acknowledged: true },
];
const pick = (filters) => filterIncidentQueue(alerts, filters, (a) => a.source, (a) => a.deviceId).map((a) => a.id);

test("triage filters urgency, origin, device and state together", () => {
  assert.deepEqual(pick({ urgency: "emergency", source: "real", device: "a", status: "unacknowledged" }), ["sos"]);
  assert.deepEqual(pick({ urgency: "overdue", source: "real", device: "a", status: "acknowledged" }), ["late"]);
  assert.deepEqual(pick({ urgency: "all", source: "simulated", device: "", status: "all" }), ["alarm"]);
  assert.equal(alerts.length, 3);
});

test("triage search matches wearable and event fields without Portuguese accents", () => {
  const result = filterIncidentQueue(alerts, { urgency: "all", source: "both", device: "", status: "all", search: "SOS" },
    (alert) => alert.source, (alert) => alert.deviceId, (alert) => `${alert.kind} ${alert.deviceName ?? ""}`);
  assert.deepEqual(result.map(alert => alert.id), ["sos"]);
  const accented = filterIncidentQueue([{ ...alerts[0], technician: "Inês Carvalho" }],
    { urgency: "all", source: "both", device: "", status: "all", search: "ines" },
    alert => alert.source, alert => alert.deviceId, alert => alert.technician);
  assert.equal(accented.length, 1);
});

test("acknowledged emergencies appear first without mutating the queue", () => {
  const queue = [alerts[0], alerts[1]];
  assert.deepEqual(prioritizeAcknowledgedIncidents(queue).map(alert => alert.id), ["alarm", "sos"]);
  assert.deepEqual(queue.map(alert => alert.id), ["sos", "alarm"]);
});
