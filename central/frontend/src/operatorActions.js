export function operatorEntityKey(path) {
  const match = /^(alerts|simulator|devices|work)\/([^/]+)/.exec(path);
  return match ? `${match[1]}:${match[2]}` : path;
}

export function operatorActionLabel(path, body = {}) {
  if (path.endsWith("/ack")) return "assumir o incidente";
  if (path.endsWith("/reset-normal")) return "enviar RESET_NORMAL";
  if (path.endsWith("/close")) return "encerrar o incidente";
  if (path.endsWith("/assign-wearable")) return "confirmar a atribuição";
  if (path.endsWith("/identity")) return "guardar a identidade";
  if (path.endsWith("/configure")) return "guardar o estado do wearable";
  if (path.endsWith("/restart")) return "reiniciar o wearable";
  if (path.endsWith("/event")) return `enviar ${body.event_type ?? "evento"} de simulação`;
  if (path === "devices") return "registar o dispositivo";
  if (path === "tasks") return "adicionar o tipo de trabalho";
  if (path === "settings/contact") return "guardar o prazo de contacto";
  if (path === "simulation") return "controlar a simulação";
  if (path === "simulation-report") return "descarregar o relatório";
  return "concluir o pedido";
}
