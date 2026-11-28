import { useEffect, useRef } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { sourceLabel } from "./SourceBadge.jsx";
import { enableMapWheelZoom } from "./mapWheelZoom.js";

export function WearableMap({ devices, events, incidents, onSelect }) {
  const element = useRef(null);
  const map = useRef(null);
  const fitted = useRef(false);
  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { scrollWheelZoom: false }).setView([39.6, -8], 6);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    const removeWheelZoom = enableMapWheelZoom(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => {
      removeWheelZoom();
      observer.disconnect();
      instance.remove();
      map.current = null;
      fitted.current = false;
    };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layer = L.layerGroup().addTo(instance);
    const points = [];
    const latest = new Map();
    for (const event of events) if (!latest.has(event.deviceId)) latest.set(event.deviceId, event);
    const activeIncidents = new Set(incidents.filter((alert) => !alert.resolvedAt).map((alert) => alert.deviceId));
    for (const d of devices) {
      const position = latest.get(d.id);
      if (!position?.gps_valid) continue;
      const color = activeIncidents.has(d.id) ? "#ed6262" : d.source === "simulated" ? "#a98cf6" : "#40d4ad";
      const point = [position.latitude, position.longitude];
      points.push(point);
      const label = document.createElement("span");
      label.textContent = `${d.name} · ${sourceLabel(d.source)}`;
      L.circleMarker(point, {
        radius: 9, color, fillColor: color, fillOpacity: 0.8,
      }).bindTooltip(label).on("click", () => onSelect(d.id)).addTo(layer);
    }
    if (points.length && !fitted.current) {
      instance.fitBounds(L.latLngBounds(points), { padding: [35, 35], maxZoom: 12, animate: false });
      fitted.current = true;
    }
    return () => layer.remove();
  }, [devices, events, incidents, onSelect]);
  return <div className="wearable-map" ref={element} role="region" aria-label="Mapa dos wearables com GPS válido" />;
}
