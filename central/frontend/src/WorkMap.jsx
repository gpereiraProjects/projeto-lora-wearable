import { useEffect, useRef } from "react";
import * as L from "leaflet";
import { enableMapWheelZoom } from "./mapWheelZoom.js";

export function WorkMap({ point, label, description, onSelect }) {
  const element = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const latitude = point?.latitude;
  const longitude = point?.longitude;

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
    if (marker.current) {
      marker.current.setLatLng(position);
      if (!onSelect) map.current.panInside(position, { padding: [28, 28], animate: false });
      return;
    }
    marker.current = L.circleMarker(position, {
      radius: 8, color: "#fff", weight: 2, fillColor: "#1368c4", fillOpacity: 1, interactive: false,
    }).addTo(map.current);
    if (!onSelect) map.current.setView(position, 16, { animate: false });
  }, [latitude, longitude, onSelect]);

  return <div ref={element} className={`work-location-map${onSelect ? " is-selectable" : ""}`}
    role="region" aria-label={label} aria-describedby={description} />;
}
