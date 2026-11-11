import { useEffect, useState } from "react";
export const blank = {
  gpsDrones: [],
  devices: [],
  telemetry: [],
  alerts: [],
  sessions: [],
  technicians: [],
  responsibles: [],
  deviceRequests: [],
  running: false,
  storage: "memory",
};
export function useRealtime() {
  const [state, setState] = useState(blank),
    [connected, setConnected] = useState(false);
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
        if (message.type === "snapshot") setState(message.data);
      };
      socket.onclose = () => {
        setConnected(false);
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
  return { state, connected };
}
export async function api(path, body) {
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(data.error ?? "Pedido falhou"), {
      status: r.status,
    });
  return data;
}
export const date = (s) =>
  s ? new Date(s).toLocaleString("pt-PT") : "Não disponível";
