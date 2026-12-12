const endFormatter = new Intl.DateTimeFormat("pt-PT", {
  timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatWorkEnd(timestamp) {
  if (!timestamp) return "Não disponível";
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "Não disponível";
  const parts = Object.fromEntries(endFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.day}/${parts.month}/${parts.year} às ${parts.hour}:${parts.minute}`;
}

export function workErrorTarget(form, name, location, hasPoint) {
  if (name === "location") return hasPoint ? location?.querySelector('input[type="checkbox"]') : location;
  const field = form.elements.namedItem(name);
  // Os selects personalizados guardam o valor num input oculto; focar o controlo visivel.
  return field?.closest?.(".lg-field")?.querySelector('[role="combobox"]') ?? field;
}

export function revealWorkError(target, reducedMotion = false) {
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center", inline: "nearest" });
}
