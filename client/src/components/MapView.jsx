import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Lightweight Leaflet map. `markers`: [{ id, lat, lng, label, active, accuracy }].
 * `path`: optional [[lat,lng],...] to draw a track. Uses circle markers (no icon assets).
 * Tiles load from OpenStreetMap at runtime; if offline the map stays blank but markers show.
 */
export default function MapView({ markers = [], path = null, height = 420, focus }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    if (mapRef.current || !elRef.current) return;
    const map = L.map(elRef.current, { attributionControl: false, zoomControl: true }).setView([20.5937, 78.9629], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const pts = [];
    if (path && path.length) {
      L.polyline(path, { color: '#16a34a', weight: 3, opacity: 0.8 }).addTo(layer);
      path.forEach((p) => pts.push(p));
    }
    markers.forEach((m) => {
      if (m.lat == null || m.lng == null) return;
      const color = m.active ? '#16a34a' : '#8b8b8b';
      if (m.accuracy) L.circle([m.lat, m.lng], { radius: Math.min(m.accuracy, 500), color, weight: 1, fillColor: color, fillOpacity: 0.08 }).addTo(layer);
      const marker = L.circleMarker([m.lat, m.lng], { radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).addTo(layer);
      if (m.label) marker.bindPopup(m.label);
      pts.push([m.lat, m.lng]);
    });
    if (focus && focus.lat != null) map.setView([focus.lat, focus.lng], 16);
    else if (pts.length === 1) map.setView(pts[0], 16);
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.2));
    setTimeout(() => map.invalidateSize(), 50);
  }, [markers, path, focus]);

  return <div ref={elRef} style={{ height, width: '100%', borderRadius: 12, overflow: 'hidden', zIndex: 0 }} />;
}
