import { DatePickerField } from "./DatePickerField.jsx";
import { CustomSelect } from "./CustomSelect.jsx";
export function RecordWindowControls({ value, onChange, counts, paginated = false }) {
  const update = (field, next) => onChange((current) => ({ ...current, [field]: next }));
  return <div className="operator-record-controls">
    <DatePickerField label="Desde" value={value.from} max={value.to || undefined} onChange={(event) => update("from", event.target.value)} />
    <DatePickerField label="Até" value={value.to} min={value.from || undefined} onChange={(event) => update("to", event.target.value)} />
    <label>{paginated ? "Registos por página" : "Registos por lista"}
      <CustomSelect value={value.limit} onChange={(event) => update("limit", Number(event.target.value))}>
        {[25, 50, 100].map((limit) => <option key={limit} value={limit}>{limit}</option>)}
      </CustomSelect>
    </label>
    <small role="status">{counts.join(" · ")}</small>
  </div>;
}

export function RecordPagination({ value, onChange, label }) {
  if (value.pages <= 1) return null;
  return <nav className="operator-record-pagination" aria-label={`Paginação de ${label}`}>
    <p role="status">Página {value.page} de {value.pages} · {value.total} registos</p>
    <div className="operator-buttons">
      <button type="button" disabled={value.page <= 1} onClick={() => onChange(value.page - 1)}>Anterior</button>
      <button type="button" disabled={value.page >= value.pages} onClick={() => onChange(value.page + 1)}>Seguinte</button>
    </div>
  </nav>;
}
