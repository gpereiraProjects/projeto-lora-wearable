export const defaultOperatorView = { page: "Visão geral", deviceId: "" };

export function readOperatorView(storage, userId, pageNames) {
  try {
    const saved = JSON.parse(storage.getItem(`guardian-operator-view-${userId}`) ?? "null");
    return {
      page: pageNames.includes(saved?.page) ? saved.page : defaultOperatorView.page,
      deviceId: typeof saved?.deviceId === "string" ? saved.deviceId : "",
    };
  } catch {
    return { ...defaultOperatorView };
  }
}

export function saveOperatorView(storage, userId, view) {
  try {
    storage.setItem(`guardian-operator-view-${userId}`, JSON.stringify(view));
  } catch {
    // Navegação continua funcional quando o armazenamento está indisponível.
  }
}
