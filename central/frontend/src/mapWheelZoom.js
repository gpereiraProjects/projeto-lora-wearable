export function enableMapWheelZoom(map) {
  const container = map.getContainer();
  let previousZoom = -Infinity;
  let previousDirection;

  const zoomWithWheel = (event) => {
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    const direction = -Math.sign(event.deltaY);
    const now = performance.now();
    if (direction === previousDirection && now - previousZoom < 110) return;
    previousDirection = direction;
    previousZoom = now;
    map.setZoomAround(map.mouseEventToContainerPoint(event), map.getZoom() + direction, { animate: false });
  };

  container.addEventListener("wheel", zoomWithWheel, { passive: false });
  return () => container.removeEventListener("wheel", zoomWithWheel);
}
