import { useCallback } from "react";
import { formatWorkLocation } from "../utils/work.js";
import { WorkMap } from "./WorkMap.jsx";

export function WorkLocationPicker({ coordinates, point, onChange, focusRevision, onCurrentLocation, locating, geoError, site, confirmed, confirmationError, onConfirm }) {
  const select = useCallback((position) => {
    onChange({ latitude: position.lat.toFixed(6), longitude: position.lng.toFixed(6) }, "map");
  }, [onChange]);

  return (
    <div className="work-location-picker">
      <h2>Localização do trabalho</h2>
      <p id="work-location-help">Clica ou toca no mapa, usa a localização atual ou introduz as coordenadas. Roda para cima para aproximar e para baixo para afastar.</p>
      <button type="button" className="work-use-location" disabled={locating} onClick={onCurrentLocation}>{locating ? "A obter localização…" : "Usar a minha localização atual"}</button>
      {geoError && <p className="technician-error" role="alert">{geoError} Podes marcar o ponto no mapa ou introduzir coordenadas manualmente.</p>}
      <div className="work-location-layout">
        <WorkMap point={point} onSelect={select} focusRevision={focusRevision} framePortugal label="Mapa para selecionar o local de trabalho" description="work-location-help" />
        <div className="work-location-details">
          <fieldset className="work-coordinate-entry">
            <legend>Ou introduzir coordenadas manualmente</legend>
            <div className="work-coordinate-fields">
              <label>
                Latitude
                <input className="lg-data" inputMode="decimal" placeholder="Ex.: 40.6140" value={coordinates.latitude}
                  onChange={(e) => onChange({ ...coordinates, latitude: e.target.value }, "manual")} />
              </label>
              <label>
                Longitude
                <input className="lg-data" inputMode="decimal" placeholder="Ex.: -7.9120" value={coordinates.longitude}
                  onChange={(e) => onChange({ ...coordinates, longitude: e.target.value }, "manual")} />
              </label>
            </div>
            {(coordinates.latitude || coordinates.longitude) && !point && (
              <p role="status">Indica uma latitude de -90 a 90 e uma longitude de -180 a 180.</p>
            )}
          </fieldset>
          <div className="work-point-confirmation" aria-live="polite">
            <strong>{point ? "Ponto selecionado no mapa" : "Ainda sem ponto selecionado"}</strong>
            <p>{point ? <>Coordenadas: <span className="lg-data">{formatWorkLocation(point)}</span>{site ? ` · Local indicado: ${site}` : ""}</> : "Escolhe um local antes de iniciar o trabalho."}</p>
          </div>
          <label className="work-confirm-point"><input type="checkbox" checked={confirmed} disabled={!point}
            aria-invalid={confirmationError || undefined} aria-describedby={confirmationError ? "work-location-error" : undefined}
            onChange={(event) => onConfirm(event.target.checked)} /> Confirmo que o marcador e as coordenadas correspondem ao local do trabalho.</label>
        </div>
      </div>
    </div>
  );
}
