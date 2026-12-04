export function RecordWindowControls({ value, onChange, counts }) {
  const update = (field, next) => onChange((current) => ({ ...current, [field]: next }));
  return <div className="operator-record-controls">
    <label>Desde <input type="date" value={value.from} max={value.to || undefined} onChange={(event) => update("from", event.target.value)} /></label>
    <label>Até <input type="date" value={value.to} min={value.from || undefined} onChange={(event) => update("to", event.target.value)} /></label>
    <label>Registos por lista
      <select value={value.limit} onChange={(event) => update("limit", Number(event.target.value))}>
        {[25, 50, 100].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
      </select>
    </label>
    <small role="status">{counts.join(" · ")}</small>
  </div>;
}
