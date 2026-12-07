export function recordWindow(records, { from = "", to = "", limit = 25 }, timestamp, page) {
  const start = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
  const end = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
  const matched = records.filter((record) => {
    const time = Date.parse(timestamp(record) ?? "");
    return Number.isFinite(time) && time >= start && time <= end;
  });
  if (page == null) return { total: matched.length, items: matched.slice(0, limit) };
  const pageSize = Number.isInteger(limit) && limit > 0 ? limit : 25;
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  const currentPage = Number.isInteger(page) ? Math.min(pages, Math.max(1, page)) : 1;
  const offset = (currentPage - 1) * pageSize;
  return { total: matched.length, items: matched.slice(offset, offset + pageSize), page: currentPage, pages };
}
