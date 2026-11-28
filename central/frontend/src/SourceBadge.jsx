export function sourceLabel(source) {
  if (source === "real") return "Real";
  if (source === "simulated") return "Simulação";
  return "Origem desconhecida";
}

export function SourceBadge({ source }) {
  return <span className="badge operator-origin" data-source={source}>{sourceLabel(source)}</span>;
}
