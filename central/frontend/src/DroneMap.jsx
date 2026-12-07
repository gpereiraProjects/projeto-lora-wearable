import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";

export function DroneMap({ latitude, longitude, destination, home, destinationLabel='Destino simulado', onSelect }) {
  const container = useRef(null), map = useRef(null), marker = useRef(null);
  const selection = useRef(onSelect), destinationLayer = useRef(null), framed = useRef(false);
  const destinationKey = useRef("");
  selection.current = onSelect;
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    const instance = L.map(container.current, { scrollWheelZoom: false }).setView([latitude, longitude], 17);
    map.current = instance;
    destinationLayer.current = L.layerGroup().addTo(instance);
    instance.on("click", e => selection.current?.({ latitude: e.latlng.lat, longitude: e.latlng.lng }));
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on("tileerror", () => setTileError(true)).addTo(instance);
    marker.current = L.circleMarker([latitude, longitude], {
      radius: 10, color: "var(--lg-map-surface)", weight: 3, fillColor: "var(--lg-map-confirmed)", fillOpacity: 1,
    }).addTo(instance).bindTooltip("Drone simulado", { permanent: true, direction: "top", offset: [0, -12] });
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(container.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; marker.current = null; };
  }, []);
  useEffect(() => {
    marker.current?.setLatLng([latitude, longitude]);
    if (!framed.current) map.current?.panTo([latitude, longitude], { animate: false });
  }, [latitude, longitude]);
  useEffect(() => {
    const layer = destinationLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (!destination) {
      if (framed.current) map.current.setView([latitude, longitude], 17, { animate: false });
      framed.current = false; destinationKey.current = ""; return;
    }
    const point = [destination.latitude, destination.longitude];
    L.circleMarker(point, { radius: 9, color: "var(--lg-map-surface)", weight: 3, fillColor: "var(--lg-map-warning)", fillOpacity: 1 })
      .addTo(layer).bindTooltip(destinationLabel, { permanent: true, direction: "bottom", offset: [0, 12] });
    if(home){
      L.circleMarker([home.latitude,home.longitude],{radius:6,color:'var(--lg-map-ink)',weight:2,fillColor:'var(--lg-map-surface)',fillOpacity:1}).addTo(layer).bindTooltip('Ponto de partida');
      L.polyline([[home.latitude,home.longitude],point],{color:'var(--lg-map-secondary)',weight:2,opacity:0.7}).addTo(layer);
    }
    L.polyline([[latitude, longitude], point], { color: "var(--lg-map-warning)", weight: 2, dashArray: "6 7" }).addTo(layer);
    const key = `${destination.latitude},${destination.longitude}`;
    if (destinationKey.current !== key) {
      map.current.fitBounds([[latitude, longitude], point,...(home?[[home.latitude,home.longitude]]:[])], { padding: [45, 45], maxZoom: 17, animate: false });
      framed.current = true;
      destinationKey.current = key;
    }
  }, [destination, home, destinationLabel, latitude, longitude]);
  return <div className="drone-map">
    <div className="drone-map-canvas" ref={container} role="region" aria-label="Mapa da localização GPS do drone simulado" />
    {tileError && <p className="drone-notice orange" role="status">Não foi possível carregar algumas imagens do mapa. A posição GPS continua disponível acima.</p>}
  </div>;
}
