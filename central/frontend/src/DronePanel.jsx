import { useEffect, useState } from "react";
import { Plane, Satellite, Battery, MapPin, Radio } from "lucide-react";
import { date } from "./client.js";
import { DroneMissionPlanner } from "./DroneMissionPlanner.jsx";
import { NearbyDroneTest } from "./NearbyDroneTest.jsx";
import { DroneExecutionPanel } from "./DroneExecutionPanel.jsx";
import { SourceBadge } from "./SourceBadge.jsx";

const number = (value, digits = 1) => Number.isFinite(value)
  ? value.toLocaleString("pt-PT", { maximumFractionDigits: digits, minimumFractionDigits: digits }) : "—";
const fixes = { 0: "Sem GPS", 1: "Sem fix", 2: "Fix 2D", 3: "Fix 3D", 4: "DGPS", 5: "RTK flutuante", 6: "RTK fixo", 7: "Estático", 8: "PPP" };

export function DronePanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let stopped = false, timer, controller;
    async function refresh() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch("/api/drone/status", { signal: controller.signal, credentials: "same-origin" });
        if (!response.ok) throw new Error(response.status === 401 ? "Sessão expirada. Volta a iniciar sessão." : response.status === 403 ? "Acesso reservado ao operador." : "Não foi possível obter a telemetria do drone.");
        const next = await response.json();
        if (!stopped) { setData(next); setError(""); }
      } catch (e) {
        if (!stopped) setError(e.name === "AbortError" ? "O servidor demorou a responder. A tentar novamente…" : e.message);
      } finally {
        clearTimeout(timeout);
        if (!stopped) timer = setTimeout(refresh, 2000);
      }
    }
    void refresh();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { stopped = true; clearTimeout(timer); clearInterval(clock); controller?.abort(); };
  }, []);
  const fresh = (value) => !error && !!value && now - value.receivedAt <= 5000;
  const online = !!data?.connected && fresh(data?.heartbeat);
  const position = data?.position, gps = data?.gps, battery = data?.battery;
  const validPosition = fresh(position) && fresh(gps) && gps.fixType >= 3 &&
    Number.isFinite(position.latitude) && Math.abs(position.latitude) <= 90 &&
    Number.isFinite(position.longitude) && Math.abs(position.longitude) <= 180;
  const status = error ? "Telemetria indisponível" : !data ? "A carregar…" : !data.enabled ? "Integração desativada" : online ? "Ligado" : "Sem ligação ao drone";
  return (
    <div className="drone-panel lg-drone-stack">
      <section className="panel lg-drone-telemetry" aria-labelledby="drone-title">
        <div className="panel-head drone-panel-heading">
          <div>
            <h2 id="drone-title"><Plane size={21} aria-hidden="true" /> Drone ArduPilot</h2>
            <p>Telemetria e GPS do ArduPilot SITL, atualizados automaticamente.</p>
            <SourceBadge source="simulated" />
          </div>
          <span className={"badge " + (online ? "good" : "drone-muted")} role="status"><Radio size={14} aria-hidden="true" /> {status}</span>
        </div>
        {error && <p className="drone-notice orange" role="alert">{error} Os últimos valores recebidos podem estar desatualizados.</p>}
        {data && !data.enabled && <p className="drone-notice">Ativa a integração do drone ao iniciar o backend para receber telemetria.</p>}
        <div className="drone-metrics">
          <article>
            <div className="drone-label"><Plane size={17} aria-hidden="true" /> Estado do drone</div>
            <strong>{fresh(data?.heartbeat) ? data.heartbeat.armed ? "Armado" : "Desarmado" : "Sem estado recente"}</strong>
            <small>Última mensagem periódica de estado (heartbeat): {date(data?.heartbeat?.receivedAt)}</small>
          </article>
          <article>
            <div className="drone-label"><Satellite size={17} aria-hidden="true" /> GPS</div>
            <strong>{fresh(gps) ? fixes[gps.fixType] ?? "Fix desconhecido" : "Sem GPS recente"}</strong>
            <small>{fresh(gps) ? `${gps.satellites ?? "—"} satélites` : "A aguardar atualização"} · Fix é uma posição calculada pelo GPS; o voo exige uma posição 3D recente.</small>
          </article>
          <article>
            <div className="drone-label"><Battery size={17} aria-hidden="true" /> Bateria</div>
            <strong>{fresh(battery) && Number.isFinite(battery.remainingPercent) ? `${number(battery.remainingPercent, 0)}%` : "—"}</strong>
            <small>{fresh(battery) ? `${number(battery.voltageV, 2)} V` : "Sem leitura recente"}</small>
          </article>
          <article>
            <div className="drone-label"><MapPin size={17} aria-hidden="true" /> Altitude relativa</div>
            <strong>{fresh(position) ? `${number(position.relativeAltitudeM, 2)} m` : "—"}</strong>
            <small>Em relação ao ponto de partida</small>
          </article>
        </div>
        <div className="drone-position">
          <div>
            <h3>Posição GPS {position && !validPosition && <span className="orange">· sem posição válida recente</span>}</h3>
            <p className="drone-coordinates">{position ? `${number(position.latitude, 6)}, ${number(position.longitude, 6)}` : "A aguardar coordenadas"}</p>
            <small>Última posição: {date(position?.receivedAt)}{position ? ` · Altitude MSL: ${number(position.altitudeMslM, 2)} m · Rumo: ${number(position.headingDeg, 1)}°` : ""}</small>
          </div>
          {validPosition && <a className="drone-map-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(position.latitude + "," + position.longitude)}`} target="_blank" rel="noopener noreferrer">Ver no Google Maps ↗</a>}
        </div>
        <div className="drone-panel-foot">
          <span>Drone simulado. Qualquer execução exige confirmação separada do operador.</span>
          <details><summary>Detalhes da ligação</summary><p className="operator-identifier">{data?.endpoint ?? "Endpoint ainda não recebido"}</p><p>Último erro: {data?.lastError ?? "Nenhum"}</p></details>
        </div>
      </section>
      <DroneMissionPlanner position={position} validPosition={validPosition} online={online} now={now} />
      <section className="panel lg-drone-operations" aria-labelledby="drone-operations-title">
        <h2 id="drone-operations-title">Execução e testes</h2>
        <DroneExecutionPanel />
        <NearbyDroneTest ready={online && validPosition && data?.heartbeat?.armed === false} />
      </section>
    </div>
  );
}
