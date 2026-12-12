import { useEffect, useMemo, useRef } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { sourceLabel } from "./SourceBadge.jsx";
import { compactFieldMarkers } from "../utils/operatorPresentation.js";
import { enableMapWheelZoom } from "../utils/mapWheelZoom.js";
import { mapPositions, mapViewPlan, PORTUGAL_BOUNDS } from "../utils/mapViewport.js";

function framePortugal(instance) {
  instance.fitBounds(PORTUGAL_BOUNDS, { padding: [16, 16], animate: false });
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

export function WearableMap({ devices, events, incidents, onSelect, selectedId, focusId = selectedId, focusRequest = 0 }) {
  const element = useRef(null);
  const map = useRef(null);
  const markers = useRef(new Map());
  const viewport = useRef(null);
  const countryView = useRef(true);
  const positions = useMemo(() => mapPositions(devices, events), [devices, events]);

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { scrollWheelZoom: false, zoomSnap: .1 });
    framePortugal(instance);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    const removeWheelZoom = enableMapWheelZoom(instance);
    const observer = new ResizeObserver(() => {
      instance.invalidateSize({ pan: false });
      if (countryView.current) {
        framePortugal(instance);
        countryView.current = true;
      }
    });
    observer.observe(element.current);
    const manualMove = () => { countryView.current = false; };
    instance.on("dragstart zoomstart", manualMove);
    return () => {
      observer.disconnect(); removeWheelZoom(); instance.off("dragstart zoomstart", manualMove);
      instance.remove(); map.current = null; viewport.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layer = L.layerGroup().addTo(instance);
    const updateDensity = () => element.current?.classList.toggle("is-dense", compactFieldMarkers(positions.length, instance.getZoom()));
    updateDensity();
    instance.on("zoomend", updateDensity);
    const active = new Set(incidents.filter((alert) => !alert.resolvedAt).map((alert) => alert.deviceId));
    for (const { device, point } of positions) {
      const emergency = active.has(device.id);
      const label = document.createElement("span");
      label.textContent = `${device.name} · ${sourceLabel(device.source)}`;
      const icon = L.divIcon({
        className: `lg-field-marker${device.source === "simulated" ? " is-simulated" : ""}${emergency ? " is-emergency" : ""}`,
        html: `<span class="lg-field-marker-shape">${emergency ? '<span aria-hidden="true">!</span>' : ""}</span>`,
        iconSize: [44, 44], iconAnchor: [22, 22],
      });
      const marker = L.marker(point, { icon, keyboard: true, title: `${device.name} · ${sourceLabel(device.source)}${emergency ? " · Emergência ativa" : ""}`, alt: `Inspecionar ${device.name}` })
        .bindTooltip(label).on("click", () => onSelect(device.id)).addTo(layer);
      markers.current.set(device.id, marker);

    }
    return () => { instance.off("zoomend", updateDensity); layer.remove(); markers.current.clear(); };
  }, [positions, incidents, onSelect]);

  useEffect(() => {
    for (const [id, marker] of markers.current) marker.getElement()?.classList.toggle("is-selected", id === selectedId);
  }, [selectedId, positions, incidents, onSelect]);

  useEffect(() => {
    if (!map.current) return;
    const next = mapViewPlan(viewport.current, positions, focusId, focusRequest);
    viewport.current = next.state;
    if (next.target) {
      moveCamera(map.current, next.target);
      countryView.current = next.target.kind === "portugal";
    }
  }, [positions, focusId, focusRequest]);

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
  const mapElement = <div className="wearable-map lg-field-map" ref={element} role="region" aria-label="Mapa OpenStreetMap dos wearables" />;
  return <div className="lg-map-frame">
    {mapElement}
    <div className="lg-map-controls" role="group" aria-label="Enquadramento do mapa">
      <button type="button" onClick={showCountry}>Ver Portugal</button>
      <button type="button" onClick={showActive} disabled={!positions.length}>Recentrar</button>
    </div>
    {!positions.length && <p className="lg-map-status" role="status">Sem fix GPS válido — vista Portugal Continental</p>}
  </div>;
}
