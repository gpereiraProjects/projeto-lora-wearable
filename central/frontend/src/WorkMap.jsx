import { useEffect, useRef } from "react";
import * as L from "leaflet";
import { enableMapWheelZoom } from "./mapWheelZoom.js";

export function WorkMap({ point, label, description, onSelect, candidates, focusRevision = 0, variant = "legacy" }) {
  const element = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const lastFocusRevision = useRef(0);
  const latitude = point?.latitude;
  const longitude = point?.longitude;
  const engineering = variant === "engineering";

  useEffect(() => {
    const container = element.current;
    const instance = L.map(container, { scrollWheelZoom: false }).setView([39.6, -8], 6);
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    if (onSelect) instance.on("click", ({ latlng }) => onSelect(latlng.wrap()));

    const removeWheelZoom = enableMapWheelZoom(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(container);
    return () => {
      removeWheelZoom();
      observer.disconnect();
      instance.remove();
      map.current = null;
      marker.current = null;
    };
  }, [onSelect]);

  useEffect(() => {
    if (latitude == null || longitude == null) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const position = [latitude, longitude];
    const pointStyle = { color: engineering ? "#121212" : "#fff", fillColor: engineering ? "#fff" : "#1368c4" };
    if (marker.current) {
      marker.current.setLatLng(position);
      marker.current.setStyle(pointStyle);
      if (focusRevision !== lastFocusRevision.current) map.current.setView(position, 16, { animate: false });
      else if (!onSelect) map.current.panInside(position, { padding: [28, 28], animate: false });
      lastFocusRevision.current = focusRevision;
      return;
    }
    marker.current = L.circleMarker(position, {
      radius: 8, ...pointStyle, weight: 2, fillOpacity: 1, interactive: false,
    }).addTo(map.current);
    if (!onSelect || focusRevision !== lastFocusRevision.current) map.current.setView(position, 16, { animate: false });
    lastFocusRevision.current = focusRevision;
  }, [latitude, longitude, onSelect, focusRevision, engineering]);

  useEffect(() => {
    if (!candidates?.length || !map.current) return;
    const markers = L.featureGroup().addTo(map.current);
    const bounds = L.latLngBounds([]);
    if (latitude != null && longitude != null) bounds.extend([latitude, longitude]);
    for (const candidate of candidates) {
      const { latitude, longitude } = candidate.position;
      const position = [latitude, longitude];
      const label = document.createElement("span");
      label.textContent = candidate.deviceId;
      L.circleMarker(position, { radius: 9, color: engineering ? "#b54708" : "#b36b20", weight: 3, fillOpacity: engineering ? 1 : 0.1, ...(engineering ? { fillColor: "#fff" } : {}) })
        .bindTooltip(label).addTo(markers);
      bounds.extend(position);
    }
    map.current.fitBounds(bounds, { maxZoom: 18, padding: [30, 30], animate: false });
    return () => { markers.remove(); };
  }, [candidates, latitude, longitude, engineering]);

  return <div ref={element} className={`work-location-map${onSelect ? " is-selectable" : ""}`}
    role="region" aria-label={label} aria-describedby={description} />;
}
