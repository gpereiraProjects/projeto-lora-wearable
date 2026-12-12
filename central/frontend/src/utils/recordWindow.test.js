import assert from "node:assert/strict";
import test from "node:test";
import { recordWindow } from "./recordWindow.js";

test("date range includes both local calendar days and limits results", () => {
  const rows = ["2026-12-03T23:59:59Z", "2026-12-03T12:00:00Z", "2026-12-02T12:00:00Z"].map((at) => ({ at }));
  assert.deepEqual(recordWindow(rows, { from: "2026-12-03", to: "2026-12-03", limit: 1 }, (row) => row.at),
    { total: 2, items: rows.slice(0, 1) });
});

test("paginated windows cover the filtered records without gaps, duplicates or input mutation", () => {
  const rows = Array.from({ length: 5 }, (_, id) => ({ id, at: "2026-12-03T12:00:00Z" }));
  const before = [...rows];
  const windows = [1, 2, 3].map((page) => recordWindow(rows, { limit: 2 }, (row) => row.at, page));
  assert.deepEqual(windows.map(({ page, pages, total }) => ({ page, pages, total })),
    [{ page: 1, pages: 3, total: 5 }, { page: 2, pages: 3, total: 5 }, { page: 3, pages: 3, total: 5 }]);
  assert.deepEqual(windows.flatMap((window) => window.items), rows);
  assert.deepEqual(rows, before);
});

test("filtering happens before pagination and a shrinking live list clamps to its last page", () => {
  const rows = ["2026-12-04T12:00:00Z", "2026-12-03T23:59:59Z", "2026-12-03T12:00:00Z", "2026-12-02T12:00:00Z"].map((at) => ({ at }));
  assert.deepEqual(recordWindow(rows, { from: "2026-12-03", to: "2026-12-03", limit: 1 }, (row) => row.at, 2),
    { total: 2, items: [rows[2]], page: 2, pages: 2 });
  assert.deepEqual(recordWindow(rows.slice(0, 1), { limit: 2 }, (row) => row.at, 4),
    { total: 1, items: [rows[0]], page: 1, pages: 1 });
  assert.deepEqual(recordWindow([], { limit: 2 }, (row) => row.at, 4),
    { total: 0, items: [], page: 1, pages: 1 });
});
