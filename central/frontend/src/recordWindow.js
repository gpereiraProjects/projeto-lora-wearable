export function recordWindow(records, { from = "", to = "", limit = 25 }, timestamp) {
  const start = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
  const end = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
  const matched = records.filter((record) => {
    const time = Date.parse(timestamp(record) ?? "");
    return Number.isFinite(time) && time >= start && time <= end;
  });
  return { total: matched.length, items: matched.slice(0, limit) };
}
