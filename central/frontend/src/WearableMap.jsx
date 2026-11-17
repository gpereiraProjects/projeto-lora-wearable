import { useEffect, useRef } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";

export function WearableMap({ devices, events, incidents, onSelect }) {
  const element = useRef(null);
  const map = useRef(null);
  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { scrollWheelZoom: false }).setView([39.6, -8], 6);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layer = L.layerGroup().addTo(instance);
    const points = [];
    for (const d of devices) {
      const position = events.find((e) => e.deviceId === d.id);
      if (!position?.gps_valid) continue;
      const active = incidents.some((a) => a.deviceId === d.id && !a.resolvedAt);
      const point = [position.latitude, position.longitude];
      points.push(point);
      const label = document.createElement("span");
      label.textContent = `${d.name} · ${d.source === "simulated" ? "simulado" : "real"}`;
      L.circleMarker(point, {
        radius: 9, color: active ? "#ed6262" : "#40d4ad",
        fillColor: active ? "#ed6262" : "#40d4ad", fillOpacity: 0.8,
      }).bindTooltip(label).on("click", () => onSelect(d.id)).addTo(layer);
    }
    if (points.length) instance.fitBounds(L.latLngBounds(points), { padding: [35, 35], maxZoom: 12 });
    return () => layer.remove();
  }, [devices, events, incidents, onSelect]);
  return <div className="wearable-map" ref={element} role="region" aria-label="Mapa dos wearables com GPS válido" />;
}
