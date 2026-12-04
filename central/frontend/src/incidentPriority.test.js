import assert from "node:assert/strict";
import test from "node:test";
import { elapsedSince, sortOpenEmergencies } from "./incidentPriority.js";

test("open emergencies prioritize unacknowledged, real, then oldest, without mutating input", () => {
  const alerts = [
    { id: "closed", kind: "manual_sos", createdAt: "2026-12-04T10:00:00Z", resolvedAt: "2026-12-04T10:02:00Z", source: "real" },
    { id: "sim", kind: "automatic_alarm", createdAt: "2026-12-04T10:00:00Z", source: "simulated" },
    { id: "ack", kind: "manual_sos", createdAt: "2026-12-04T09:00:00Z", source: "real", acknowledged: true },
    { id: "new", kind: "manual_sos", createdAt: "2026-12-04T10:05:00Z", source: "real" },
    { id: "old", kind: "automatic_alarm", createdAt: "2026-12-04T10:01:00Z", source: "real" },
    { id: "late", kind: "overdue", createdAt: "2026-12-04T08:00:00Z", source: "real" },
  ];
  assert.deepEqual(sortOpenEmergencies(alerts, (alert) => alert.source).map((alert) => alert.id), ["old", "new", "sim", "ack"]);
  assert.equal(alerts[0].id, "closed");
});

test("elapsed time is readable and never negative", () => {
  const now = Date.parse("2026-12-04T12:01:00Z");
  assert.equal(elapsedSince("2026-12-04T10:00:00Z", now), "Há 2 h 1 min");
  assert.equal(elapsedSince("2026-12-04T12:02:00Z", now), "Há menos de 1 min");
});
