import { useEffect, useMemo, useRef } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { sourceLabel } from "./SourceBadge.jsx";
import { enableMapWheelZoom } from "./mapWheelZoom.js";
import { mapPositions, mapViewPlan, PORTUGAL_BOUNDS } from "./mapViewport.js";

function framePortugal(instance) {
  // Fractional zoom fits the mainland closely without the extra span of a whole zoom step.
  const zoom = instance.getBoundsZoom(PORTUGAL_BOUNDS, false, [36, 48]);
  instance.setView([39.55, -8.0], zoom, { animate: false });
}

function moveCamera(instance, target, animate = true) {
  const motion = animate && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  instance.stop();
  if (target.kind === "portugal") framePortugal(instance);
  else if (target.kind === "point") {
    if (motion) instance.flyTo(target.point, 15, { duration: .8 });
    else instance.setView(target.point, 15, { animate: false });
  } else {
    const options = { padding: [35, 35], maxZoom: 16, animate: motion, duration: .8 };
    if (motion) instance.flyToBounds(target.points, options);
    else instance.fitBounds(target.points, options);
  }
}

export function WearableMap({ devices, events, incidents, onSelect, variant = "legacy", selectedId, focusId = selectedId, focusRequest = 0 }) {
  const element = useRef(null);
  const map = useRef(null);
  const fitted = useRef(false);
  const markers = useRef(new Map());
  const viewport = useRef(null);
  const countryView = useRef(true);
  const positions = useMemo(() => mapPositions(devices, events), [devices, events]);
  const engineering = variant === "engineering";

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { scrollWheelZoom: false, ...(engineering ? { zoomSnap: .25 } : {}) });
    if (engineering) framePortugal(instance);
    else instance.setView([39.6, -8], 6);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    const removeWheelZoom = enableMapWheelZoom(instance);
    const observer = new ResizeObserver(() => {
      instance.invalidateSize({ pan: false });
      if (engineering && countryView.current) {
        framePortugal(instance);
        countryView.current = true;
      }
    });
    observer.observe(element.current);
    const manualMove = () => { countryView.current = false; };
    instance.on("dragstart zoomstart", manualMove);
    return () => {
      observer.disconnect(); removeWheelZoom(); instance.off("dragstart zoomstart", manualMove);
      instance.remove(); map.current = null; fitted.current = false; viewport.current = null;
    };
  }, [engineering]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layer = L.layerGroup().addTo(instance);
    const active = new Set(incidents.filter((alert) => !alert.resolvedAt).map((alert) => alert.deviceId));
    for (const { device, point } of positions) {
      const emergency = active.has(device.id);
      const label = document.createElement("span");
      label.textContent = `${device.name} · ${sourceLabel(device.source)}`;
      if (engineering) {
        const icon = L.divIcon({
          className: `lg-field-marker${device.source === "simulated" ? " is-simulated" : ""}${emergency ? " is-emergency" : ""}`,
          html: `<span class="lg-field-marker-shape">${emergency ? '<span aria-hidden="true">!</span>' : ""}</span>`,
          iconSize: [44, 44], iconAnchor: [22, 22],
        });
        const marker = L.marker(point, { icon, keyboard: true, title: `${device.name} · ${sourceLabel(device.source)}${emergency ? " · Emergência ativa" : ""}`, alt: `Inspecionar ${device.name}` })
          .bindTooltip(label).on("click", () => onSelect(device.id)).addTo(layer);
        markers.current.set(device.id, marker);
      } else {
        const color = emergency ? "#ed6262" : device.source === "simulated" ? "#a98cf6" : "#40d4ad";
        L.circleMarker(point, { radius: 9, color, fillColor: color, fillOpacity: .8 }).bindTooltip(label).on("click", () => onSelect(device.id)).addTo(layer);
      }
    }
    if (!engineering && positions.length && !fitted.current) {
      instance.fitBounds(positions.map(({ point }) => point), { padding: [35, 35], maxZoom: 12, animate: false });
      fitted.current = true;
    }
    return () => { layer.remove(); markers.current.clear(); };
  }, [positions, incidents, onSelect, engineering]);

  useEffect(() => {
    for (const [id, marker] of markers.current) marker.getElement()?.classList.toggle("is-selected", id === selectedId);
  }, [selectedId, positions, incidents, onSelect, engineering]);

  useEffect(() => {
    if (!engineering || !map.current) return;
    const next = mapViewPlan(viewport.current, positions, focusId, focusRequest);
    viewport.current = next.state;
    if (next.target) {
      moveCamera(map.current, next.target);
      countryView.current = next.target.kind === "portugal";
    }
  }, [engineering, positions, focusId, focusRequest]);

  const showCountry = () => {
    if (!map.current) return;
    moveCamera(map.current, { kind: "portugal" });
    countryView.current = true;
  };
  const showActive = () => {
    if (!map.current || !positions.length) return;
    moveCamera(map.current, positions.length === 1 ? { kind: "point", point: positions[0].point } : { kind: "bounds", points: positions.map(({ point }) => point) });
    countryView.current = false;
  };
  const mapElement = <div className={`wearable-map${engineering ? " lg-field-map" : ""}`} ref={element} role="region" aria-label="Mapa OpenStreetMap dos wearables" />;
  if (!engineering) return mapElement;
  return <div className="lg-map-frame">
    {mapElement}
    <div className="lg-map-controls" role="group" aria-label="Enquadramento do mapa">
      <button type="button" onClick={showCountry}>Ver Portugal</button>
      <button type="button" onClick={showActive} disabled={!positions.length}>Recentrar</button>
    </div>
    {!positions.length && <p className="lg-map-status" role="status">Sem fix GPS válido — vista Portugal Continental</p>}
  </div>;
}
