export function nextEnabledOption(options, index, direction) {
  for (let step = 1; step <= options.length; step += 1) {
    const next = (index + direction * step + options.length * 2) % options.length;
    if (!options[next].disabled) return next;
  }
  return -1;
}

export function matchingOption(options, text, from = -1) {
  const normalize = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-PT");
  const query = normalize(text);
  for (let step = 1; step <= options.length; step += 1) {
    const index = (from + step + options.length) % options.length;
    if (!options[index].disabled && normalize(options[index].text).startsWith(query)) return index;
  }
  return -1;
}

export function filterOptionsBySearch(options, text) {
  const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-PT");
  const query = normalize(text.trim());
  return options.map((option, index) => ({ ...option, index }))
    .filter(option => !query || normalize(option.text).includes(query));
}

export function popoverPosition(rect, viewport, desiredWidth, desiredHeight, matchWidth = false) {
  const margin = 8, gap = 6;
  const leftEdge = viewport.left ?? 0, topEdge = viewport.top ?? 0;
  const bottom = topEdge + viewport.height;
  const width = Math.max(0, Math.min(matchWidth ? rect.width : desiredWidth, viewport.width - margin * 2));
  const below = Math.max(0, bottom - rect.bottom - margin - gap);
  const above = Math.max(0, rect.top - topEdge - margin - gap);
  const up = below < desiredHeight && above > below;
  const maxHeight = Math.max(0, Math.min(desiredHeight, up ? above : below, viewport.height - margin * 2));
  const top = up ? rect.top - gap - maxHeight : rect.bottom + gap;
  return {
    left: Math.max(leftEdge + margin, Math.min(rect.left, leftEdge + viewport.width - width - margin)),
    top: Math.max(topEdge + margin, Math.min(top, bottom - maxHeight - margin)),
    width, maxHeight, placement: up ? "top" : "bottom",
  };
}

const pad = (value) => String(value).padStart(2, "0");
const dateObject = (day) => new Date(`${day}T12:00:00Z`);
export function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) return false;
  const date = dateObject(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}
export function todayKey(date = new Date()) {
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function displayDate(value, dateTime = false) {
  const day = String(value ?? "").slice(0, 10);
  if (!validDay(day)) return "";
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}${dateTime ? ` ${String(value).slice(11, 16)}` : ""}`;
}
export function shiftDay(day, amount) {
  const date = dateObject(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export function shiftMonth(day, amount) {
  const date = dateObject(day), wanted = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + amount);
  const last = new Date(date.getTime());
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(wanted, last.getUTCDate()));
  return date.toISOString().slice(0, 10);
}
export function monthGrid(month) {
  const first = `${month.slice(0, 7)}-01`;
  const start = shiftDay(first, -((dateObject(first).getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, index) => shiftDay(start, index));
}
export function dayAllowed(day, min, max) {
  return validDay(day) && (!min || day >= min.slice(0, 10)) && (!max || day <= max.slice(0, 10));
}
export function clampDay(day, min, max) {
  if (min && day < min.slice(0, 10)) return min.slice(0, 10);
  if (max && day > max.slice(0, 10)) return max.slice(0, 10);
  return day;
}
export function dateValue(day, time, min, max, dateTime = false) {
  if (!dayAllowed(day, min, max)) return null;
  if (!dateTime) return day;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  let value = `${day}T${time}`;
  if (min && value < min) value = min.slice(0, 16);
  if (max && value > max) value = max.slice(0, 16);
  return value;
}
export function dateValidity(value, min, max, dateTime = false) {
  if (!value) return ""; // Required is handled by the form's validation proxy.
  const day = value.slice(0, 10);
  if (!validDay(day) || (!dateTime && !validDay(value)) || (dateTime && !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value))) return "Indica uma data válida.";
  if ((min && value < min) || (max && value > max)) return "Seleciona uma data dentro do intervalo permitido.";
  return "";
}

export const monthLabel = (month) => new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric", timeZone: "UTC" }).format(dateObject(`${month.slice(0, 7)}-01`));
export const dayLabel = (day) => new Intl.DateTimeFormat("pt-PT", { dateStyle: "full", timeZone: "UTC" }).format(dateObject(day));
