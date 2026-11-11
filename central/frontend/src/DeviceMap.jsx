import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { selectPosition } from "./domain.js";
import { date } from "./client.js";
export function DeviceMap({ state, deviceId, onSelect }) {
  const container = useRef(null),
    map = useRef(null),
    markers = useRef(null),
    framing = useRef(""),
    opened = useRef(null);
  const [now, setNow] = useState(Date.now()),
    [tileError, setTileError] = useState(false);
  const devices = deviceId
    ? state.devices.filter((d) => d.id === deviceId)
    : state.devices;
  const entries = devices.map((device) => ({
    device,
    position: selectPosition(device, now),
  }));
  const located = entries.filter((entry) => entry.position !== null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!container.current) return;
    framing.current = "";
    const instance = L.map(container.current, {
      scrollWheelZoom: false,
    }).setView([39.7, -8], 6);
    map.current = instance;
    markers.current = L.layerGroup().addTo(instance);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    })
      .on("tileerror", () => setTileError(true))
      .addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      markers.current = null;
    };
  }, []);
  useEffect(() => {
    const instance = map.current,
      layer = markers.current;
    if (!instance || !layer) return;
    const openedId = opened.current;
    layer.clearLayers();
    const priority = (id) =>
      state.alerts.some(
        (a) => a.deviceId === id && !a.resolvedAt && a.status === "emergency",
      )
        ? 2
        : state.alerts.some((a) => a.deviceId === id && !a.resolvedAt)
          ? 1
          : 0;
    for (const { device, position } of [...located].sort(
      (a, b) => priority(a.device.id) - priority(b.device.id),
    )) {
      if (!position) continue;
      const incidents = state.alerts.filter(
        (a) => a.deviceId === device.id && !a.resolvedAt,
      );
      const emergency = incidents.some((a) => a.status === "emergency");
      const offline =
        !device.lastSeen || now - Date.parse(device.lastSeen) > 60000;
      const stale = position.historical || offline;
      const color = emergency
        ? "#ed6262"
        : incidents.length
          ? "#e9a544"
          : stale
            ? "#8794a8"
            : "#149b7b";
      const technician = state.technicians.find(
        (t) => t.deviceId === device.id,
      );
      const popup = document.createElement("div");
      popup.className = "device-map-popup";
      const title = document.createElement("strong");
      title.textContent = technician?.name ?? device.name;
      popup.append(title);
      for (const text of [
        device.id +
          " · " +
          (device.source === "simulated" ? "Simulado" : "Real"),
        incidents.length
          ? incidents.length + " incidente(s) aberto(s)"
          : "Sem incidentes abertos",
        stale
          ? "Última posição conhecida · não confirmada agora"
          : "Posição GPS recente",
        "Obtida: " + date(position.capturedAt),
      ]) {
        const line = document.createElement("p");
        line.textContent = text;
        popup.append(line);
      }
      const link = document.createElement("a");
      link.textContent = "Abrir no Google Maps";
      link.href =
        "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(position.latitude + "," + position.longitude);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      popup.append(link);
      if (onSelect) {
        const button = document.createElement("button");
        button.textContent = "Monitorizar dispositivo";
        button.onclick = () => onSelect(device.id);
        popup.append(button);
      }
      const marker = L.circleMarker([position.latitude, position.longitude], {
        radius: 10,
        color,
        fillColor: color,
        fillOpacity: stale ? 0.35 : 0.85,
        weight: 3,
        dashArray: stale ? "4 3" : undefined,
      })
        .addTo(layer)
        .bindTooltip(
          (() => {
            const label = document.createElement("span");
            label.textContent = technician?.name ?? device.id;
            return label;
          })(),
          { direction: "top" },
        )
        .bindPopup(popup, { autoPan: false });
      marker.on("popupopen", () => {
        opened.current = device.id;
      });
      marker.on("popupclose", () => {
        if (opened.current === device.id) opened.current = null;
      });
      if (openedId === device.id) marker.openPopup();
    }
    const key = located
      .map((e) => e.device.id)
      .sort()
      .join("|");
    if (key !== framing.current) {
      framing.current = key;
      if (located.length)
        instance.fitBounds(
          L.latLngBounds(
            located.map((e) => [e.position.latitude, e.position.longitude]),
          ),
          { padding: [45, 45], maxZoom: 16 },
        );
    }
  }, [state, now, deviceId, onSelect]);
  function recenter() {
    if (located.length)
      map.current?.fitBounds(
        L.latLngBounds(
          located.map((e) => [e.position.latitude, e.position.longitude]),
        ),
        { padding: [45, 45], maxZoom: 16 },
      );
  }
  return (
    <section className="panel device-map-panel">
      <div className="panel-head">
        <div>
          <h2>
            {deviceId
              ? "Localização do dispositivo"
              : "Dispositivos no terreno"}
          </h2>
          <p>
            {located.length} de {devices.length} com posição disponível · GPS do
            dispositivo
          </p>
        </div>
        <button onClick={recenter} disabled={!located.length}>
          Centrar {deviceId ? "dispositivo" : "todos"}
        </button>
      </div>
      <div className="device-map-layout">
        <div
          className="device-map-canvas"
          ref={container}
          role="region"
          aria-label={
            deviceId ? "Mapa do dispositivo" : "Mapa de todos os dispositivos"
          }
        />
        <div className="device-map-directory">
          {entries.map(({ device, position }) => {
            const technician = state.technicians.find(
              (t) => t.deviceId === device.id,
            );
            const incidents = state.alerts.filter(
              (a) => a.deviceId === device.id && !a.resolvedAt,
            );
            const stale =
              position?.historical ||
              !device.lastSeen ||
              now - Date.parse(device.lastSeen) > 60000;
            return (
              <button
                className="device-map-row"
                key={device.id}
                onClick={() => {
                  if (position) {
                    map.current?.setView(
                      [position.latitude, position.longitude],
                      16,
                    );
                  }
                  onSelect?.(device.id);
                }}
              >
                <span
                  className={
                    "map-status " +
                    (incidents.some((a) => a.status === "emergency")
                      ? "emergency"
                      : incidents.length
                        ? "warning"
                        : !position || stale
                          ? "stale"
                          : "recent")
                  }
                />
                <span>
                  <strong>{technician?.name ?? device.name}</strong>
                  <small>
                    {device.id} ·{" "}
                    {device.source === "simulated" ? "Simulado" : "Real"}
                  </small>
                  <small>
                    {!position
                      ? "Sem coordenadas GPS"
                      : stale
                        ? "Última posição conhecida"
                        : "Posição recente"}
                    {incidents.length
                      ? " · " + incidents.length + " alerta(s)"
                      : ""}
                  </small>
                  {position && <small>{date(position.capturedAt)}</small>}
                </span>
              </button>
            );
          })}
          {!devices.length && <p className="empty">A aguardar dispositivos.</p>}
        </div>
      </div>
      <div className="device-map-legend">
        <span>
          <i className="map-status recent" />
          Recente
        </span>
        <span>
          <i className="map-status warning" />
          Alerta
        </span>
        <span>
          <i className="map-status emergency" />
          Emergência
        </span>
        <span>
          <i className="map-status stale" />
          Histórica / sem comunicação
        </span>
      </div>
      {!located.length && (
        <p className="map-notice">
          Sem posições disponíveis. Os dispositivos aparecem no mapa quando
          receberem uma leitura GPS válida.
        </p>
      )}
      {tileError && (
        <p className="map-notice">
          Não foi possível carregar parte do mapa. As coordenadas e a lista de
          dispositivos continuam disponíveis.
        </p>
      )}
    </section>
  );
}
