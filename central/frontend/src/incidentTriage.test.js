import assert from "node:assert/strict";
import test from "node:test";
import { filterIncidentQueue } from "./incidentTriage.js";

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
