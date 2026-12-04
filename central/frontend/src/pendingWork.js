export function pendingWorkLabel(item, tasks = []) {
  if (!item) return "Alteração desconhecida";
  const task = (id) => tasks.find((option) => option.id === id)?.name ?? id ?? "tipo não identificado";
  if (item.path === "work/start") {
    const site = item.body?.site || "local não identificado";
    return `Iniciar trabalho em ${site} (${task(item.body?.task)}, ${item.body?.durationMinutes ?? "?"} min)`;
  }
  switch (item.body?.action) {
    case "finish": return "Terminar o trabalho";
    case "extend": return `Prolongar o trabalho por ${item.body.minutes ?? "?"} minutos`;
    case "task": return `Mudar o tipo de trabalho para ${task(item.body.task)}`;
    case "location": return "Alterar a localização do trabalho (ação de uma versão anterior)";
    default: return "Alteração do trabalho";
  }
}

export function pendingWorkState(item, sessions = []) {
  const operationId = item?.body?.operationId;
  const applied = operationId && sessions.find((session) => session.events?.some((event) => event.id === operationId));
  const targetId = item?.path?.match(/^work\/([^/]+)\/action$/)?.[1];
  const target = targetId ? sessions.find((session) => String(session.id) === targetId) : null;
  const active = sessions.find((session) => !session.endedAt) ?? null;
  return { applied: applied ?? null, target: target ?? null, active };
}
