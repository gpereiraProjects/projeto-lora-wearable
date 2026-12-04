import { ArrowRight, BellRing, ClockAlert, MapPin, Radio, RadioTower } from "lucide-react";
import { date } from "./client.js";
import { WearableMap } from "./WearableMap.jsx";
import { SourceBadge } from "./SourceBadge.jsx";

export function OperatorOverview({
  devices, events, open, allOpen, openOverdue, missingCount, labels, onNavigate, onSelectDevice, onOpenIncident,
  sessions, technicians, sourceFilter,
}) {
  const metrics = [
    { label: "Emergências abertas", value: open.length, page: "Incidentes", icon: BellRing, tone: open.length ? "danger" : "" },
    { label: "Alertas de atraso", value: openOverdue.length, page: "Incidentes", icon: ClockAlert, tone: openOverdue.length ? "warning" : "" },
    { label: "Wearables", value: devices.length, page: "Dispositivos", icon: Radio },
    { label: "Wearables sem contacto", value: missingCount, page: "Dispositivos", icon: RadioTower, tone: missingCount ? "warning" : "" },
  ];
  const latestByDevice = new Map();
  for (const event of events) {
    if (!latestByDevice.has(event.deviceId)) latestByDevice.set(event.deviceId, event);
  }
  const positionedDevices = devices.filter((device) => latestByDevice.get(device.id)?.gps_valid);
  const deviceNames = new Map(devices.map((device) => [device.id, device.name]));
  const next = allOpen[0];
  const nextWork = next && sessions.get(next.sessionId);
  const nextTechnician = next && technicians.get(next.technicianId ?? nextWork?.technicianId);
  const nextName = nextTechnician?.name ?? next?.technicianId ?? deviceNames.get(next?.deviceId) ?? next?.deviceId ?? "Técnico não associado";

  return <>
    <div className="operator-metrics">
      {metrics.map(({ label, value, page, icon: Icon, tone }) => (
        <button key={label} type="button" className="operator-metric" data-tone={tone} onClick={() => onNavigate(page)}>
          <span className="operator-metric-icon"><Icon size={19} aria-hidden="true" /></span>
          <ArrowRight className="operator-metric-arrow" size={17} aria-hidden="true" />
          <strong>{value}</strong>
          <span>{label}</span>
        </button>
      ))}
    </div>
    {next && <section className="operator-overview-priority" aria-labelledby="overview-next-action">
      <div>
        <h2 id="overview-next-action">Próxima resposta</h2>
        <p><strong>{next.acknowledged ? "Avaliar e acompanhar a emergência" : "Assumir a emergência"}</strong> · {nextName}</p>
        <p>{next.site ?? nextWork?.site ?? "Local de trabalho indisponível"} · Recebida em {date(next.createdAt)}</p>
      </div>
      <SourceBadge source={next.source ?? nextWork?.deviceSource} />
      <button type="button" className="primary" onClick={() => onOpenIncident(next)}>
        Abrir incidente <ArrowRight size={16} aria-hidden="true" />
      </button>
    </section>}
    <div className="operator-overview-grid">
      <section className="panel wearable-panel">
        <div className="operator-panel-heading">
          <div>
            <h2>Posições dos wearables</h2>
            <p>Coordenadas GPS da última mensagem de cada dispositivo.</p>
          </div>
          <MapPin size={20} aria-hidden="true" />
        </div>
        {positionedDevices.length > 0 ? <>
          <WearableMap key={sourceFilter} devices={devices} events={events} incidents={open} onSelect={onSelectDevice} />
          <div className="operator-map-key"><span>Real</span><span>Simulação</span><span>Emergência aberta</span></div>
          <details className="operator-details">
            <summary>Ver lista de posições ({positionedDevices.length})</summary>
            <ul>
              {positionedDevices.map((device) => {
                const event = latestByDevice.get(device.id);
                return <li key={device.id}>
                  <button className="operator-text-button" onClick={() => onSelectDevice(device.id)}>{device.name}</button>
                  <SourceBadge source={device.source} />
                  <small>{event.latitude.toFixed(6)}, {event.longitude.toFixed(6)} · {date(event.received_at)}</small>
                </li>;
              })}
            </ul>
          </details>
        </> : <p className="operator-empty">O mapa fica disponível quando um wearable enviar uma posição GPS válida.</p>}
      </section>
      <section className="panel wearable-panel">
        <div className="operator-panel-heading"><h2>Atividade recente</h2></div>
        {events.length > 0 ? <ul className="operator-event-list">
          {events.slice(0, 8).map((event) => (
            <li key={event.id}>
              <button type="button" onClick={() => onSelectDevice(event.deviceId)}>
                <span><strong>{labels[event.event_type] ?? event.event_type}</strong><small>{deviceNames.get(event.deviceId) ?? event.deviceId} · {date(event.received_at)}</small><SourceBadge source={event.source} /></span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul> : <p className="operator-empty">A aguardar mensagens dos wearables neste modo.</p>}
      </section>
    </div>
  </>;
}
