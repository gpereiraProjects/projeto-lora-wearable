import { useEffect, useState } from "react";
import { api, date } from "./client.js";
import { DroneMap } from "./DroneMap.jsx";
import { distanceMeters } from "./droneMission.js";
import { DroneExecutionPanel } from "./DroneExecutionPanel.jsx";

export function DroneMissionPlanner({ position, validPosition, online, now }) {
  const [latitude, setLatitude] = useState(""), [longitude, setLongitude] = useState("");
  const [altitude, setAltitude] = useState("10"), [missions, setMissions] = useState([]);
  const [review, setReview] = useState(null), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [listError, setListError] = useState("");
  useEffect(() => {
    let stopped = false, timer;
    async function refresh() {
      try { const list = await api("drone/missions"); if (!stopped) { setMissions(list); setListError(""); } }
      catch (e) { if (!stopped) setListError(e.message); }
      finally { if (!stopped) timer = setTimeout(refresh, 5000); }
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  const destination = latitude.trim() && longitude.trim() ? { latitude: Number(latitude), longitude: Number(longitude) } : null;
  const distance = distanceMeters(position, destination);
  const altitudeValid = altitude.trim() !== "" && Number.isFinite(Number(altitude)) && Number(altitude) >= 2 && Number(altitude) <= 50;
  const ready = online && validPosition;
  const canCreate = ready && distance !== null && distance <= 500 && altitudeValid;
  const currentReview = review ? missions.find(m => m.id === review.id) ?? review : null;
  const expired = currentReview && currentReview.expiresAt <= now;
  const reviewDistance = currentReview ? distanceMeters(position, currentReview.destination) : null;
  function select(point) {
    if (busy || currentReview) return;
    setLatitude(point.latitude.toFixed(7)); setLongitude(point.longitude.toFixed(7)); setError("");
  }
  async function create(e) {
    e.preventDefault();
    if (!canCreate || busy) return;
    setBusy(true); setError("");
    try {
      const mission = await api("drone/missions", { destination: { ...destination, relativeAltitudeM: Number(altitude) } });
      setMissions(list => [mission, ...list.filter(m => m.id !== mission.id)]);
      setReview(mission); setConfirmed(false);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function approve() {
    if (!confirmed || !ready || expired || busy || currentReview?.status !== "draft" || reviewDistance === null || reviewDistance > 500) return;
    setBusy(true); setError("");
    try {
      const mission = await api(`drone/missions/${currentReview.id}/approve`, { confirmation: `APROVAR SIMULACAO ${currentReview.id}` });
      setMissions(list => list.map(m => m.id === mission.id ? mission : m)); setReview(mission); setConfirmed(false);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function openReview(mission) {
    setReview(mission); setConfirmed(false); setError("");
    setLatitude(String(mission.destination.latitude)); setLongitude(String(mission.destination.longitude)); setAltitude(String(mission.destination.relativeAltitudeM));
  }
  const marker = currentReview?.destination ?? (distance !== null ? destination : null);
  return <section className="panel drone-mission" aria-labelledby="drone-planning-title">
    <div className="drone-mission-head"><h2 id="drone-planning-title">Planeamento de missão</h2><p>Escolhe o destino no mapa ou introduz as coordenadas. Limite de 500 m e altitude relativa de 2 a 50 m.</p></div>
    <p className="drone-mission-safety drone-planning-limit" role="note"><strong>Planeamento de ensaio.</strong> Os rascunhos criados aqui não podem iniciar um voo. A execução só está disponível no simulador SITL para missões associadas a um incidente, após aprovação e confirmação separada. Este painel não controla um drone real.</p>
    {validPosition ? <DroneMap latitude={position.latitude} longitude={position.longitude} destination={marker} onSelect={!currentReview && !busy ? select : undefined} /> : <p className="drone-map-empty">A aguardar uma posição GPS válida e recente para escolher o destino.</p>}
    <div className="drone-mission-body">
      {!ready && <p className="orange" role="status">É necessária ligação ao drone e GPS recente para criar ou aprovar uma missão.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!currentReview ? <form onSubmit={create} className="form-stack">
        <div className="drone-destination-fields">
          <label>Latitude do destino<input className="operator-identifier" type="number" step="any" min="-90" max="90" placeholder="Ex.: 40.6140" required value={latitude} disabled={busy} onChange={e => setLatitude(e.target.value)} /></label>
          <label>Longitude do destino<input className="operator-identifier" type="number" step="any" min="-180" max="180" placeholder="Ex.: -7.9120" required value={longitude} disabled={busy} onChange={e => setLongitude(e.target.value)} /></label>
          <label>Altitude relativa (m)<input type="number" step="0.1" min="2" max="50" required value={altitude} disabled={busy} onChange={e => setAltitude(e.target.value)} /></label>
        </div>
        <p>Distância ao drone: {distance === null ? "seleciona um destino válido" : `${Math.round(distance)} m`}{distance > 500 && <span className="orange"> · fora do limite de 500 m</span>}</p>
        <div><button className="primary" disabled={busy || !canCreate}>{busy ? "A criar…" : "Criar rascunho para revisão"}</button></div>
      </form> : <div className="form-stack drone-mission-review">
        <div className="panel-head"><h3>{currentReview.status === "approved_for_simulation" ? "Aprovada para simulação" : expired ? "Rascunho expirado" : "Rever missão"}</h3><span className="badge">{currentReview.status === "approved_for_simulation" ? "Aprovada" : expired ? "Expirada" : "Rascunho"}</span></div>
        <dl className="drone-review-values"><div><dt>Destino GPS</dt><dd className="operator-identifier">{currentReview.destination.latitude.toFixed(6)}, {currentReview.destination.longitude.toFixed(6)}</dd></div><div><dt>Altitude relativa</dt><dd>{currentReview.destination.relativeAltitudeM} m</dd></div><div><dt>Distância atual ao drone</dt><dd>{validPosition && reviewDistance !== null ? `${Math.round(reviewDistance)} m` : "Indisponível"}</dd></div><div><dt>Prazo para aprovação</dt><dd>{date(currentReview.expiresAt)}</dd></div></dl>
        <small>Missão: <span className="operator-identifier">{currentReview.id}</span></small>
        <p className="drone-mission-safety">{currentReview.incidentId
          ? "Missão associada a um incidente: a aprovação permite pedir uma execução no SITL, sujeita a confirmação e às verificações do simulador."
          : "Rascunho de ensaio sem incidente associado: pode ser aprovado para simulação, mas não pode ser executado."}</p>
        {currentReview.status === "draft" && !expired && <>
          <label className="check-row"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Revi o destino e a altitude. Quero aprovar esta missão apenas para simulação.</label>
          {reviewDistance > 500 && <p className="orange">O destino está agora fora do limite de 500 m.</p>}
          <div><button className="primary" disabled={busy || !confirmed || !ready || reviewDistance === null || reviewDistance > 500} onClick={approve}>{busy ? "A aprovar…" : "Aprovar missão simulada"}</button></div>
        </>}
        {currentReview.status === "approved_for_simulation" && <><p role="status">Aprovação registada por {currentReview.approvedBy} às {date(currentReview.approvedAt)}. A execução exige confirmação separada.</p><DroneExecutionPanel mission={currentReview} /></>}
        <div><button disabled={busy} onClick={() => { setReview(null); setConfirmed(false); setError(""); }}>Preparar outro rascunho</button></div>
      </div>}
      <p className="drone-mission-safety">A aprovação não inicia o voo. A execução no SITL exige confirmação adicional. Os rascunhos e aprovações são temporários e desaparecem ao reiniciar o backend.</p>
      <details><summary>Rascunhos e aprovações ({missions.length})</summary>
        {listError && <p className="orange" role="alert">Não foi possível atualizar a lista: {listError}</p>}
        {!missions.length && <p>Ainda não existem rascunhos nesta sessão do backend.</p>}
        {missions.map(m => <div className="drone-mission-row" key={m.id}><div><strong><span className="operator-identifier">{m.destination.latitude.toFixed(6)}, {m.destination.longitude.toFixed(6)}</span> · {m.destination.relativeAltitudeM} m</strong><small>{m.status === "approved_for_simulation" ? "Aprovada para simulação" : m.expiresAt <= now ? "Expirada" : "A aguardar aprovação"} · {date(m.createdAt)}</small></div><button disabled={busy} onClick={() => openReview(m)}>Ver missão</button></div>)}
      </details>
    </div>
  </section>;
}
