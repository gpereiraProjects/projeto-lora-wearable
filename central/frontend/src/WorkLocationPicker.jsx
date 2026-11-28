import { useCallback } from "react";
import { formatWorkLocation } from "./work.js";
import { WorkMap } from "./WorkMap.jsx";

export function WorkLocationPicker({ coordinates, point, onChange }) {
  const select = useCallback((position) => {
    onChange({ latitude: position.lat.toFixed(6), longitude: position.lng.toFixed(6) });
  }, [onChange]);

  return (
    <div className="work-location-picker">
      <strong>Localização do trabalho no mapa</strong>
      <p id="work-location-help">Clica ou toca para marcar o local. Roda para cima para aproximar e para baixo para afastar.</p>
      <WorkMap point={point} onSelect={select} label="Mapa para selecionar o local de trabalho" description="work-location-help" />
      <p aria-live="polite">{point ? `Ponto marcado · ${formatWorkLocation(point)}` : "Seleciona um ponto para iniciar o trabalho."}</p>
      <details>
        <summary>Introduzir coordenadas manualmente</summary>
        <div className="work-coordinate-fields">
          <label>
            Latitude
            <input inputMode="decimal" value={coordinates.latitude}
              onChange={(e) => onChange({ ...coordinates, latitude: e.target.value })} />
          </label>
          <label>
            Longitude
            <input inputMode="decimal" value={coordinates.longitude}
              onChange={(e) => onChange({ ...coordinates, longitude: e.target.value })} />
          </label>
        </div>
        {(coordinates.latitude || coordinates.longitude) && !point && (
          <p>Indica uma latitude de −90 a 90 e uma longitude de −180 a 180.</p>
        )}
      </details>
    </div>
  );
}
