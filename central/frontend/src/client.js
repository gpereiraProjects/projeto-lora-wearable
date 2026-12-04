import { useEffect, useState } from "react";
export const blank = {
  gpsDrones: [],
  devices: [],
  telemetry: [],
  alerts: [],
  sessions: [],
  technicians: [],
  tasks: [],
  deviceRequests: [],
  running: false,
  storage: "memory",
};
export function useRealtime() {
  const [state, setState] = useState(blank),
    [connected, setConnected] = useState(false),
    [ready, setReady] = useState(false);
  useEffect(() => {
    let stopped = false,
      socket,
      timer;
    const connect = () => {
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws",
      );
      socket.onopen = () => setConnected(true);
      socket.onmessage = (e) => {
        const message = JSON.parse(e.data);
        if (message.type === "snapshot") {
          setState(message.data);
          setReady(true);
        } else if (message.type === "ttn-diagnostics") {
          setState((current) => ({ ...current, ttnDiagnostics: message.data }));
        }
      };
      socket.onclose = (event) => {
        setConnected(false);
        if (event.code === 4001) { window.dispatchEvent(new Event("guardian-session-revoked")); return; }
        if (!stopped) timer = setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  return { state, connected, ready, applySnapshot: setState };
}
export async function api(path, body, { signal, raw = false, method } = {}) {
  const r = await fetch("/api/" + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (raw && r.ok) return r;
  let data;
  try {
    data = await r.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const message = r.status === 404
      ? "A rota não está disponível. Confirma que o backend está a correr a versão atual."
      : "A central devolveu uma resposta inesperada. Confirma a ligação ao backend.";
    throw Object.assign(new Error(message), { status: r.status });
  }
  if (!r.ok)
    throw Object.assign(new Error(data.error ?? "Pedido falhou"), {
      status: r.status,
    });
  return data;
}
export const date = (s) =>
  s ? new Date(s).toLocaleString("pt-PT") : "Não disponível";
