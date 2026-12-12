import { CustomSelect } from "../../components/CustomSelect.jsx";
import { useCallback, useMemo, useState } from "react";
import { ArrowRight, BellRing, Check, Circle, ClockAlert, Copy, Diamond, MapPin, RadioTower } from "lucide-react";
import { date } from "../../services/client.js";
import { WearableMap } from "../../components/WearableMap.jsx";
import { sourceLabel } from "../../components/SourceBadge.jsx";
import { duration, elapsedSeconds, fieldHeartRate, fieldPosition, overviewIndex, overviewStatus } from "../../utils/overviewTelemetry.js";

export function Origin({ source }) {
  return <span className="lg-origin">
    {source === "simulated" ? <Diamond size={13} aria-hidden="true" /> : source === "real" ? <Circle size={13} aria-hidden="true" /> : null}
    {sourceLabel(source)}
  </span>;
}
function StatusIcon({ tone }) {
  const Icon = tone === "emergency" ? BellRing : tone === "warning" ? ClockAlert : tone === "confirmed" ? Check : RadioTower;
  return <Icon size={16} aria-hidden="true" />;
}
function DeviceIdentity({ value, source }) {
  const [copyState, setCopyState] = useState("");
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch { setCopyState("unavailable"); }
  }
  return <div className="lg-identity">
    <dt>DevEUI</dt>
    <dd>{value ? <div className="lg-identity-value">
      <code className="lg-data">{value}</code>
      <button type="button" className="lg-copy-button" onClick={copy} aria-label="Copiar DevEUI" title="Copiar DevEUI">
        {copyState === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      </button>
    </div> : source === "simulated" ? "Não atribuído ao wearable simulado" : "Não associado"}</dd>
    {copyState && <dd className="lg-inspection-note" role="status">{copyState === "copied" ? "DevEUI copiado." : "Não foi possível copiar. Seleciona o identificador para o copiares."}</dd>}
  </div>;
}

export function OperatorOverview({
  devices, events, open, openOverdue, missingCount, labels, onNavigate, onSelectDevice,
  sessions, technicians, sourceFilter, now = Date.now(), contactStatus,
}) {
  const [selection, setSelection] = useState({ id: "", revision: 0 });
  const inspect = useCallback((id) => setSelection((previous) => ({ id, revision: previous.revision + 1 })), []);
  const index = useMemo(() => overviewIndex(devices, events), [devices, events]);
  const mapEvents = useMemo(() => [...index.latest.values()], [index]);
  const devicesById = new Map(devices.map((device) => [device.id, device]));
  const selected = devicesById.get(selection.id) ?? devices[0];
  const latest = index.latest.get(selected?.id);
  const position = fieldPosition(latest, now);
  const heartRate = fieldHeartRate(selected, latest);
  const selectedIncident = open.find((incident) => incident.deviceId === selected?.id);
  const activeWork = [...sessions.values()].find((work) => work.deviceId === selected?.id && !work.endedAt);
  const work = sessions.get(selectedIncident?.sessionId) ?? activeWork;
  const technician = technicians.get(selectedIncident?.technicianId ?? work?.technicianId);
  const contactAge = elapsedSeconds(selected?.lastSeen, now);
  const metrics = [
    { label: "Emergências abertas", value: open.length, page: "Incidentes", tone: open.length ? "emergency" : "" },
    { label: "Alertas de atraso", value: openOverdue.length, page: "Incidentes", tone: openOverdue.length ? "warning" : "" },
    { label: "Wearables", value: devices.length, page: "Dispositivos", tone: "" },
    { label: "Sem contacto", value: missingCount, page: "Dispositivos", tone: missingCount ? "warning" : "" },
  ];

  return <div className="lg-overview">
    <div className="lg-metrics" aria-label="Resumo operacional da origem selecionada">
      {metrics.map(({ label, value, page, tone }) => <button key={label} type="button" className="lg-metric" data-tone={tone} onClick={() => onNavigate(page)}>
        <span>{label}</span><strong className="lg-number">{value}</strong>
      </button>)}
    </div>
    <div className="lg-operations">
      <section className="lg-map-panel" aria-labelledby="field-map-heading">
        <div className="lg-section-heading">
          <div><h2 id="field-map-heading">Posições de campo</h2><p>Última posição comunicada pelos wearables.</p></div>
          <MapPin size={20} aria-hidden="true" />
        </div>
        <WearableMap key={sourceFilter} devices={devices} events={mapEvents} incidents={open}
          selectedId={selected?.id} focusId={selection.id || null} focusRequest={selection.revision} onSelect={inspect} />
        <div className="lg-map-key">
          <span><Circle size={14} aria-hidden="true" />Real</span>
          <span><Diamond size={14} aria-hidden="true" />Simulação</span>
          <span className="lg-emergency"><BellRing size={14} aria-hidden="true" />Emergência ativa</span>
        </div>
      </section>

      <section className="lg-inspection" aria-labelledby="field-inspection-heading">
        <div className="lg-section-heading">
          <div><div className="lg-inspection-title-line"><h2 id="field-inspection-heading">Inspeção do wearable</h2>{selected && <Origin source={selected.source} />}</div>
            <p>{selected ? `${technician?.name ?? "Técnico não associado"} · ${selectedIncident?.site ?? work?.site ?? "Local de trabalho indisponível"}` : "Sem wearables nesta origem."}</p>
          </div>
          {selected && <label className="lg-inspection-selector"><span className="sr-only">Wearable</span>
            <CustomSelect value={selected.id} onChange={(event) => inspect(event.target.value)}>
              {devices.map((device) => <option key={device.id} value={device.id}>{device.name} · {sourceLabel(device.source)}</option>)}
            </CustomSelect>
          </label>}
        </div>
        {selected ? <>
          <dl className="lg-inspection-grid">
            <div><dt>Contacto</dt><dd>{contactStatus(selected)}</dd>
              {contactAge != null && <dd className="lg-inspection-note lg-number"><time dateTime={selected.lastSeen}>{date(selected.lastSeen)}</time> · há {duration(contactAge)}</dd>}
            </div>
            <div><dt>GPS</dt>
              {position.valid ? <><dd className="lg-data">{position.coordinates}</dd><dd className="lg-inspection-note">{position.fix}{position.age != null && <> · <span className="lg-number">idade do fix: {duration(position.age)}</span></>}</dd></> : <dd>{position.fix}</dd>}
            </div>
            <div><dt>Frequência cardíaca</dt>
              <dd>{heartRate.valid ? <strong className="lg-number">{heartRate.label}</strong> : heartRate.label}</dd>
              {heartRate.note && <dd className="lg-inspection-note">{heartRate.note}</dd>}
            </div>
            <DeviceIdentity key={selected.id} value={selected.devEui} source={selected.source} />
          </dl>
          <div className="lg-inspection-actions">
            <span>Seleciona um marcador ou escolhe um wearable para inspecionar.</span>
            <button type="button" className="lg-button" onClick={() => onSelectDevice(selected.id)}>Abrir monitorização<ArrowRight size={16} aria-hidden="true" /></button>
          </div>
        </> : <p className="lg-empty">O mapa mantém a vista de Portugal Continental enquanto aguardas dados.</p>}
      </section>

      <section className="lg-device-state-panel" aria-labelledby="wearable-state-heading">
        <div className="lg-section-heading"><div><h2 id="wearable-state-heading">Estado dos wearables</h2><p>{devices.length} dispositivos</p></div></div>
        <div className="lg-device-state-scroll" tabIndex={0} role="region" aria-label="Lista de estados dos wearables">
          {devices.length ? <ul className="lg-device-state-list">{devices.map((device) => {
            const incident = open.find((item) => item.deviceId === device.id);
            const status = overviewStatus(device, incident, contactStatus(device));
            return <li key={device.id}><button type="button" aria-pressed={selected?.id === device.id} onClick={() => inspect(device.id)}>
              <strong>{device.name}</strong><Origin source={device.source} />
              <span className="lg-device-state" data-tone={status.tone}><StatusIcon tone={status.tone} />{status.label}</span>
            </button></li>;
          })}</ul> : <p className="lg-empty">Sem wearables nesta origem.</p>}
        </div>
        {devices.length > 6 && <div className="lg-column-action"><button type="button" className="lg-button" onClick={() => onNavigate("Dispositivos")}>Ver todos os dispositivos</button></div>}
      </section>

      <section className="lg-activity-column" aria-labelledby="recent-activity-heading">
        <div className="lg-section-heading"><div><h2 id="recent-activity-heading">Atividade recente</h2><p>Mensagens recebidas pela central.</p></div></div>
        <div className="lg-activity-scroll" tabIndex={0} role="region" aria-label="Lista de mensagens recentes">
          {events.length ? <ul className="lg-event-list">{events.slice(0, 8).map((event) => {
            const active = ["manual_sos", "automatic_alarm"].includes(event.event_type) && open.some((incident) => incident.deviceId === event.deviceId && incident.eventId === event.event_id);
            const title = event.event_type === "automatic_alarm" && event.fall_detected ? "Queda detetada" : labels[event.event_type] ?? event.event_type;
            return <li key={event.id}><button type="button" onClick={() => onSelectDevice(event.deviceId)}>
              <span className={active ? "lg-emergency" : ""}>{title}</span>
              <small>{devicesById.get(event.deviceId)?.name ?? event.deviceId}</small>
              <time className="lg-number" dateTime={event.received_at}>{date(event.received_at)}</time>
              <Origin source={event.source ?? devicesById.get(event.deviceId)?.source} />
            </button></li>;
          })}</ul> : <p className="lg-empty">A aguardar mensagens dos wearables nesta origem.</p>}

        </div>
      </section>
    </div>
  </div>;
}
