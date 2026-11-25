import { useEffect, useState } from "react";
import { MapPin, ExternalLink } from "lucide-react";
import { selectPosition } from "./domain.js";
import { date } from "./client.js";
export function PositionDetails({
  position,
  label = "Posição disponível",
  referenceTime,
}) {
  if (!position)
    return (
      <div className="position-details">
        <span>{label}</span>
        <small>Sem coordenadas — consultar o local escrito do trabalho.</small>
      </div>
    );
  const { latitude, longitude } = position;
  const map =
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(latitude + "," + longitude);
  return (
    <div className="position-details">
      <span>
        <MapPin size={14} />
        {label} · GPS do dispositivo
      </span>
      <strong>
        {latitude.toFixed(6)}, {longitude.toFixed(6)}
      </strong>
      <small>
        {position.historical
          ? "Última posição conhecida · histórica"
          : referenceTime
            ? "Leitura válida recente no momento do registo"
            : "Última leitura válida · recente (até 5 min)"}
      </small>
      {referenceTime && (
        <small>Estado avaliado em: {date(referenceTime)}</small>
      )}
      <small>Obtida: {date(position.capturedAt)}</small>
      <small>
        {position.accuracy == null
          ? "Precisão não indicada"
          : "Precisão indicada: " + Math.round(position.accuracy) + " m"}
        {position.altitude != null
          ? " · Altitude GPS: " + position.altitude.toFixed(1) + " m"
          : ""}
      </small>
      <a
        className="map-link"
        href={map}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
      >
        Abrir no Google Maps <ExternalLink size={12} />
      </a>
    </div>
  );
}
export function DeviceLocation({ device }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  if (device?.latest?.event_type) {
    const latest = device.latest;
    return (
      <div className="device-location">
        <p>Última mensagem: {date(latest.received_at)} · GPS: {latest.gps_valid ? "fix válido" : "localização indisponível"}</p>
        {latest.gps_valid && <p>{latest.latitude.toFixed(6)}, {latest.longitude.toFixed(6)} · idade do fix {latest.gps_age_s} s</p>}
        <small>Hora GPS do evento: {date(latest.event_time_utc)}</small>
      </div>
    );
  }
  const report = device?.gpsReport ?? device?.latest?.gps;
  const offline =
    !device?.lastSeen || now - Date.parse(device.lastSeen) > 60000;
  return (
    <div className="device-location">
      <p className={report?.fix === false ? "orange" : ""}>
        {device?.source === "simulated" ? "GPS simulado · " : ""}Último estado
        GPS:{" "}
        {report
          ? report.fix
            ? "posição válida"
            : "sem posição válida"
          : "a aguardar dados"}
        {report ? " · " + date(report.capturedAt) : ""}
        {report?.satellites != null
          ? " · " + report.satellites + " satélites"
          : ""}
      </p>
      {offline && (
        <small className="orange">
          Comunicação sem dados recentes — a posição não está confirmada neste
          momento.
        </small>
      )}
      <PositionDetails position={selectPosition(device, now)} />
    </div>
  );
}
