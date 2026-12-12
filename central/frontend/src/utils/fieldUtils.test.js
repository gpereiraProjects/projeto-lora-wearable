import test from "node:test";
import assert from "node:assert/strict";
import { clampDay, dateValidity, dateValue, dayAllowed, displayDate, filterOptionsBySearch, matchingOption, monthGrid, monthLabel, nextEnabledOption, popoverPosition, shiftDay, shiftMonth, todayKey, validDay } from "./fieldUtils.js";

test("dropdown navigation skips disabled choices, wraps and tolerates empty lists", () => {
  const options = [{ value: "", text: "Seleciona", disabled: true }, { value: "A", text: "Ana" }, { value: "B", text: "Bruno", disabled: true }, { value: "C", text: "Carla" }];
  assert.equal(nextEnabledOption(options, -1, 1), 1);
  assert.equal(nextEnabledOption(options, 1, 1), 3);
  assert.equal(nextEnabledOption(options, 3, 1), 1);
  assert.equal(nextEnabledOption(options, 1, -1), 3);
  assert.equal(nextEnabledOption([], 0, 1), -1);
  assert.equal(nextEnabledOption([{ disabled: true }], 0, 1), -1);
});

test("dropdown typeahead finds Portuguese names without accents and skips disabled matches", () => {
  const options = [{ text: "Álvaro", disabled: true }, { text: "Ângela" }, { text: "André" }, { text: "Bruno" }];
  assert.equal(matchingOption(options, "an"), 1);
  assert.equal(matchingOption(options, "AN", 1), 2);
  assert.equal(matchingOption(options, "zzz"), -1);
});

test("searchable dropdown filters option labels by technician or incident without accents", () => {
  const options = [{ value: "a", text: "Inês Carvalho · Queda detetada" }, { value: "b", text: "Miguel Santos · SOS manual" }];
  assert.deepEqual(filterOptionsBySearch(options, "ines carvalho").map(option => option.value), ["a"]);
  assert.deepEqual(filterOptionsBySearch(options, "sos").map(option => option.value), ["b"]);
  assert.equal(filterOptionsBySearch(options, "sem resultado").length, 0);
});

test("floating menus open upwards near the bottom and stay inside narrow or shifted viewports", () => {
  const rect = { left: 250, top: 500, bottom: 544, width: 140 };
  const up = popoverPosition(rect, { width: 390, height: 600 }, 320, 300);
  assert.equal(up.placement, "top");
  assert.ok(up.left >= 8 && up.left + up.width <= 382);
  assert.ok(up.top >= 8 && up.top + up.maxHeight < rect.top);
  const down = popoverPosition({ left: 10, top: 20, bottom: 64, width: 150 }, { width: 800, height: 600 }, 240, 300, true);
  assert.equal(down.placement, "bottom");
  assert.equal(down.width, 150);
  const small = popoverPosition(rect, { left: 12, top: 30, width: 260, height: 180 }, 320, 410);
  assert.ok(small.width <= 244 && small.left >= 20);
  assert.ok(small.top + small.maxHeight <= 202);
});

test("dates reject impossible days, accept leap years and keep ISO values separate from the display", () => {
  assert.equal(validDay("2024-02-29"), true);
  for (const day of ["2026-02-29", "2026-04-31", "2026-13-01", "06/12/2026", "0000-01-01"]) assert.equal(validDay(day), false);
  assert.equal(displayDate("2026-12-06"), "06/12/2026");
  assert.equal(displayDate("2026-12-06T09:05", true), "06/12/2026 09:05");
  assert.equal(displayDate(""), "");
  assert.equal(todayKey(new Date(2026, 11, 6, 23, 59)), "2026-12-06");
});

test("calendar grids start on Monday and include six complete weeks across year boundaries", () => {
  const december = monthGrid("2026-12");
  assert.equal(december.length, 42);
  assert.equal(december[0], "2026-11-30");
  assert.equal(december.at(-1), "2027-01-10");
  assert.equal(new Set(december).size, 42);
  assert.equal(monthGrid("2026-11")[0], "2026-10-26");
  assert.match(monthLabel("2026-12"), /dezembro.*2026/);
});

test("day/week/month keyboard movement crosses years and clamps end-of-month dates", () => {
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDay("2026-03-01", -7), "2026-02-22");
  assert.equal(shiftMonth("2026-01-31", 1), "2026-02-28");
  assert.equal(shiftMonth("2024-01-31", 1), "2024-02-29");
  assert.equal(shiftMonth("2024-02-29", 12), "2025-02-28");
});

test("date intervals are inclusive and calendar focus stays within the permitted days", () => {
  assert.equal(dayAllowed("2026-12-06", "2026-12-06", "2026-12-08"), true);
  assert.equal(dayAllowed("2026-12-08", "2026-12-06", "2026-12-08"), true);
  assert.equal(dayAllowed("2026-12-05", "2026-12-06", "2026-12-08"), false);
  assert.equal(clampDay("2026-12-01", "2026-12-06", "2026-12-08"), "2026-12-06");
  assert.equal(clampDay("2026-12-10", "2026-12-06", "2026-12-08"), "2026-12-08");
  assert.equal(dateValue("2026-12-10", "", "2026-12-06", "2026-12-08"), null);
  assert.equal(dateValidity("2026-12-05", "2026-12-06"), "Seleciona uma data dentro do intervalo permitido.");
  assert.equal(dateValidity("2026-12-06extra"), "Indica uma data válida.");
});

test("datetime-local values preserve local minutes and respect time bounds on boundary days", () => {
  const min = "2026-12-06T09:30", max = "2026-12-08T17:00";
  assert.equal(dateValue("2026-12-06", "08:00", min, max, true), min);
  assert.equal(dateValue("2026-12-08", "19:00", min, max, true), max);
  assert.equal(dateValue("2026-12-07", "12:45", min, max, true), "2026-12-07T12:45");
  assert.equal(dateValue("2026-12-07", "25:00", min, max, true), null);
  assert.equal(dateValidity("2026-12-07T12:45", min, max, true), "");
  assert.equal(dateValidity("2026-12-06T08:00", min, max, true), "Seleciona uma data dentro do intervalo permitido.");
  assert.equal(dateValidity("", min, max, true), "");
});
