import assert from "node:assert/strict";
import test from "node:test";
import { recordWindow } from "./recordWindow.js";

test("date range includes both local calendar days and limits results", () => {
  const rows = ["2026-12-03T23:59:59Z", "2026-12-03T12:00:00Z", "2026-12-02T12:00:00Z"].map((at) => ({ at }));
  assert.deepEqual(recordWindow(rows, { from: "2026-12-03", to: "2026-12-03", limit: 1 }, (row) => row.at),
    { total: 2, items: rows.slice(0, 1) });
});
