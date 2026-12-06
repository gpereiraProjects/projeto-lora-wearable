import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { date } from "./client.js";
import { gpsDroneView } from "./gpsDrone.js";
import { SourceBadge } from "./SourceBadge.jsx";

function GpsMap({ position, fresh }) {
  const container = useRef(null), map = useRef(null), marker = useRef(null);
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    const point = [position.latitude, position.longitude];
    const instance = L.map(container.current, { scrollWheelZoom: false }).setView(point, 17);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on("tileerror", () => setTileError(true)).addTo(instance);
    marker.current = L.circleMarker(point, { radius: 9, weight: 3, fillOpacity: 1 }).addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(container.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; marker.current = null; };
  }, []);
  useEffect(() => {
    const point = [position.latitude, position.longitude];
    marker.current?.setLatLng(point).setStyle({ color: fresh ? "var(--lg-map-confirmed)" : "var(--lg-map-warning)" })
      .bindTooltip(fresh ? "GPS do módulo ESP32" : "Última posição do ESP32 — desatualizada");
    map.current?.panTo(point, { animate: false });
  }, [position.latitude, position.longitude, fresh]);
  return <div className="drone-map">
    <div ref={container} className="drone-map-canvas" role="region" aria-label="Posição GPS do módulo ESP32 RoboMaster TT" />
    {tileError && <p role="status">Mapa indisponível; as coordenadas continuam visíveis.</p>}
  </div>;
}

export function GpsDronePanel({ drones = [], connected }) {
  const [elapsed, setElapsed] = useState(0);
  const serverTime = drones[0]?.serverTime;
  useEffect(() => {
    const start = performance.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(performance.now() - start), 1000);
    return () => clearInterval(timer);
  }, [serverTime]);
  const d = drones[0] ?? { deviceId: "drone-tt-01", lastSeen: null, latest: null, lastPosition: null };
  const view = drones[0] ? gpsDroneView(d, elapsed, connected) : { state: connected ? "offline" : "unknown", fresh: false };
  const p = d.lastPosition, report = d.latest;
  const value = (n, unit = "") => n === null || n === undefined ? "—" : `${n}${unit}`;
  return <section className="panel gps-tt-panel" aria-label="GPS real do ESP32 RoboMaster TT">
    <div className="panel-head"><div><h2>GPS do ESP32 RoboMaster TT</h2><p><span className="operator-identifier">{d.deviceId}</span> · GPS NEO-M8N</p><SourceBadge source="real" /></div>
      <span role="status" className={"badge " + (view.state === "online" ? "good" : "work-badge-warning")}>
        {view.state === "unknown" ? "Ligação à central perdida" : view.state === "online" ? "Online" : "Offline"}
      </span>
    </div>
    {!report && <p className="drone-notice">À espera de dados do ESP32. A ligação por USB permite alimentar e programar o módulo; as leituras chegam ao dashboard quando o envio por Wi-Fi estiver configurado.</p>}
    <p className="drone-notice">Posição do módulo ESP32. Estado de voo desconhecido; esta medição não confirma que o drone está ligado ou a voar.</p>
    <dl className="gps-tt-values">
      <div><dt>GPS</dt><dd>{view.fresh ? "Fix recente" : !report ? "À espera de telemetria" : !report.fix ? "Sem fix atual" : "Posição desatualizada"}<small className="operator-term-help">Fix: posição calculada pelo GPS a partir dos satélites.</small></dd></div>
      <div><dt>Última receção na central</dt><dd>{(d.lastSeen ? date(d.lastSeen) : "—")}</dd></div>
      <div><dt>Última latitude / longitude</dt><dd className={p ? "operator-identifier" : undefined}>{p ? `${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}` : "—"}</dd></div>
      <div><dt>Altitude GPS (nível médio do mar)</dt><dd>{value(p?.altitude, " m")}</dd></div>
      <div><dt>Velocidade GPS</dt><dd>{value(p?.speed, " m/s")}</dd></div>
      <div><dt>Satélites / HDOP atuais</dt><dd>{report?.satellites == null && report?.hdop == null ? "—" : `${value(report?.satellites)} / ${value(report?.hdop)}`}<small className="operator-term-help">HDOP indica o efeito da geometria dos satélites na precisão horizontal; valores menores são melhores.</small></dd></div>
      <div><dt>Receção da última posição válida</dt><dd>{(p?.timestamp ? date(p.timestamp) : "—")}</dd></div>
      <div><dt>Hora GNSS da última posição</dt><dd>{(p?.gpsTimestamp ? date(p.gpsTimestamp) : "—")}</dd></div>
    </dl>
    {p && !view.fresh && <p className="drone-notice orange">Última posição conhecida — não representa uma posição atual confirmada.</p>}
    {p ? <GpsMap position={p} fresh={view.fresh} /> : <p className="drone-map-empty">O mapa será apresentado quando chegar o primeiro fix GPS válido.</p>}
  </section>;
}
