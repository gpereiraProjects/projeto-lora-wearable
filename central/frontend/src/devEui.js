export function normalizeDevEui(value) {
  const normalized = String(value ?? "").replace(/[\s-]/g, "").toUpperCase();
  return /^[0-9A-F]{16}$/.test(normalized)
    ? { value: normalized, error: "" }
    : { value: "", error: "O DevEUI deve conter exatamente 16 dígitos hexadecimais (0–9, A–F). Podes usar espaços ou hífens." };
}
