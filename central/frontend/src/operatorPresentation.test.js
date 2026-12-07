import assert from "node:assert/strict";
import test from "node:test";
import { compactFieldMarkers, compactSimId, eventCauses, eventHeartRateLine, operatorListPage, shortDateTime, telloDestinationLabel, workDateRange } from "./operatorPresentation.js";

const id = "SIM-12345678-1234-4321-8123-123456789abc-73";
test("simulated IDs are compacted for presentation only, retaining the suffix and leaving real/custom IDs unchanged", () => {
  assert.equal(compactSimId(id), "SIM-…-73");
  assert.equal(compactSimId(id.replace("-73", "-T73")), "SIM-…-T73");
  assert.equal(compactSimId("wearable-real-01"), "wearable-real-01");
  assert.equal(compactSimId("SIM-custom"), "SIM-custom");
  assert.equal(id, "SIM-12345678-1234-4321-8123-123456789abc-73");
});

test("bounded lists cover 127 records without gaps at each requested page size and clamp after deletions", () => {
  const records = Array.from({ length: 127 }, (_, i) => ({ id: i, name: `Técnico ${i}` }));
  for (const limit of [12, 18, 20]) {
    const first = operatorListPage(records, { limit }, (record) => record.name);
    assert.equal(first.items.length, limit);
    assert.equal(first.total, 127);
    const pages = Array.from({ length: first.pages }, (_, page) => operatorListPage(records, { limit, page: page + 1 }, (record) => record.name).items);
    assert.deepEqual(pages.flat().map((record) => record.id), records.map((record) => record.id));
    const shrunk = operatorListPage(records.slice(0, 3), { limit, page: first.pages }, (record) => record.name);
    assert.equal(shrunk.page, 1);
    assert.equal(shrunk.items.length, 3);
  }
});

test("quick search matches accent-insensitive terms before pagination and tolerates empty results", () => {
  const records = [{ id, technician: "João Silva", site: "Viseu", wearable: "Wearable 73" }, { id: "B", technician: "Leonor Costa", site: "Ponte de Lima", wearable: "Wearable 74" }];
  const text = (row) => `${row.technician} ${row.site} ${row.wearable} ${row.id} ${compactSimId(row.id)}`;
  assert.deepEqual(operatorListPage(records, { query: "JOAO Viseu", limit: 12 }, text).items, [records[0]]);
  assert.deepEqual(operatorListPage(records, { query: "SIM-…-73", limit: 18 }, text).items, [records[0]]);
  assert.equal(operatorListPage(records, { query: "inexistente", page: 8, limit: 20 }, text).page, 1);
  assert.equal(operatorListPage([], { limit: 20 }, text).total, 0);
});

test("work date ranges omit seconds, collapse only the same local calendar day and preserve midnight boundaries", () => {
  const a = new Date(2026, 11, 6, 22, 32, 48).toISOString();
  const b = new Date(2026, 11, 6, 22, 47, 59).toISOString();
  const c = new Date(2026, 11, 7, 0, 10, 0).toISOString();
  assert.equal(workDateRange(a, b), "06/12/2026 · 22:32 → 22:47");
  assert.equal(workDateRange(b, c), "06/12/2026, 22:47 → 07/12/2026, 00:10");
  assert.equal(shortDateTime(null), "—");
  assert.equal(workDateRange(a, null), "06/12/2026, 22:32 → —");
});

test("single/multiple causes and cancellation never leave a dangling separator", () => {
  assert.equal(eventCauses({ cardiac_change_detected: true }), "Possível alteração cardíaca");
  assert.equal(eventCauses({ fall_detected: true }), "Possível queda");
  assert.equal(eventCauses({ fall_detected: true, cardiac_change_detected: true }), "Possível queda · Possível alteração cardíaca");
  assert.equal(eventCauses({ event_type: "cancelled", cancel_elapsed_s: 0, cardiac_change_detected: true }), "Possível alteração cardíaca · Cancelado após 0 s");
  assert.equal(eventCauses({}), "");
});

test("event BPM follows the same validity model as inspection without inventing a reference", () => {
  const event = { received_at: "2026-12-06T22:00:00Z", bpm_valid: true, bpm_mean: 74, bpm_reference: 72 };
  assert.equal(eventHeartRateLine(event), "BPM: 74 · referência 72");
  assert.equal(eventHeartRateLine({ ...event, bpm_reference: 0 }), "BPM: 74");
  for (const bpm_mean of [0, null, 251]) assert.equal(eventHeartRateLine({ ...event, bpm_mean }), null);
  assert.equal(eventHeartRateLine({ ...event, bpm_valid: false }), null);
});

test("Tello destinations resolve readable work context without exposing raw alert UUIDs", () => {
  const incident = { id: "raw-alert-uuid", kind: "automatic_alarm", sessionId: "work", createdAt: new Date(2026, 11, 6, 22, 33).toISOString() };
  const label = telloDestinationLabel(incident, { sessions: new Map([["work", { technicianId: "t1", site: "Ponte de Lima" }]]), technicians: new Map([["t1", { name: "Leonor Martins" }]]) });
  assert.equal(label, "Leonor Martins · Ponte de Lima · Alarme automático (22:33)");
  assert.doesNotMatch(telloDestinationLabel({}), /undefined|null/);
});

test("dense field maps reduce only ordinary symbols at distant zoom levels", () => {
  assert.equal(compactFieldMarkers(31, 8), true);
  assert.equal(compactFieldMarkers(30, 8), false);
  assert.equal(compactFieldMarkers(127, 10), false);
});
