import { WebSocketServer, WebSocket } from "ws";

export function createRealtime({ server, auth, origins, snapshotForUser, getDiagnostics }) {
  const wss = new WebSocketServer({ noServer: true });
  const sockets = new Map();
  function publish(type = "snapshot") {
    for (const [c, meta] of sockets) {
      const u = auth.resolve(meta.cookie);
      if (!u) {
        c.close(auth.revokedIds.has(meta.userId) ? 4001 : 1008, "Sessão expirada ou revogada");
        continue;
      }
      if (c.readyState === WebSocket.OPEN && (type !== "ttn-diagnostics" || u.role === "operator"))
        c.send(
          JSON.stringify({
            type,
            data: type === "ttn-diagnostics" ? getDiagnostics() : snapshotForUser(u),
          }),
        );
    }
  }
  server.on("upgrade", (q, socket, head) => {
    if (
      q.url !== "/ws" ||
      !auth.resolve(q.headers.cookie) ||
      (q.headers.origin && !origins.includes(q.headers.origin))
    ) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(q, socket, head, (c) => {
      sockets.set(c, { cookie: q.headers.cookie, userId: auth.resolve(q.headers.cookie)?.id });
      c.on("close", () => sockets.delete(c));
      const u = auth.resolve(q.headers.cookie);
      c.send(
        JSON.stringify({
          type: "snapshot",
          data: snapshotForUser(u),
        }),
      );
    });
  });
  return { wss, publish, close: () => {
    for (const c of sockets.keys()) c.close();
    wss.close();
  } };
}
