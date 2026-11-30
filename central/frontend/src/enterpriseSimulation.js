import { useEffect, useRef } from "react";
import { api } from "./client.js";

export async function stopSimulationAndDownloadReport(id) {
  const response = await api(`simulation/${encodeURIComponent(id)}/stop`, {}, { raw: true });
  await downloadWorkbook(response, id);
}

export async function downloadSimulationReport(id) {
  const response = await api(`simulation/${encodeURIComponent(id)}/report`, undefined, { raw: true });
  await downloadWorkbook(response, id);
}

async function downloadWorkbook(response, id) {
  if (!response.headers.get("content-type")?.includes("spreadsheetml.sheet"))
    throw new Error("A central não devolveu um relatório Excel.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `lora-guardian-simulacao-${id}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useSimulationObservations(run, alerts, visible) {
  const reported = useRef({ id: null, alerts: new Set() });
  useEffect(() => {
    if (!visible || !run || run.endedAt) return;
    if (reported.current.id !== run.id) reported.current = { id: run.id, alerts: new Set() };
    const seen = reported.current.alerts;
    const alertIds = alerts.filter((alert) => alert.simulationRunId === run.id && !seen.has(alert.id)).map((alert) => alert.id);
    if (!alertIds.length) return;
    for (let offset = 0; offset < alertIds.length; offset += 200) {
      const batch = alertIds.slice(offset, offset + 200);
      batch.forEach((id) => seen.add(id));
      api(`simulation/${run.id}/observations`, { alertIds: batch }).catch(() => {
        batch.forEach((id) => seen.delete(id));
      });
    }
  }, [run, alerts, visible]);
}
