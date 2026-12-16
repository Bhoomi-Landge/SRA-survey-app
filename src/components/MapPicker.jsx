import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const MUMBAI = [19.07, 72.87];
const valid = (lat, lng) => lat !== '' && lng !== '' && Number.isFinite(+lat) && Number.isFinite(+lng);

// A small map for choosing one position: tap to drop the pin, drag it to adjust.
// others: [{ id, slum, lat, lng }] shown as grey dots so the admin can see nearby clusters.
export default function MapPicker({ lat, lng, onPick, others = [] }) {
  const el = useRef();
  const map = useRef();
  const pin = useRef();
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false }).setView(valid(lat, lng) ? [+lat, +lng] : MUMBAI, valid(lat, lng) ? 16 : 11);
    map.current = m;
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(m);
    others.filter((c) => c.lat != null && c.lng != null).forEach((c) => {
      L.circleMarker([c.lat, c.lng], { radius: 6, color: '#6b7280', weight: 2, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(`${c.id} · ${c.slum}`).addTo(m);
    });
    m.on('click', (e) => pick.current(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)));
    return () => { map.current = null; pin.current = null; m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the pin where the form says it is (typed numbers move it too).
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!valid(lat, lng)) { pin.current?.remove(); pin.current = null; return; }
    const at = [+lat, +lng];
    if (!pin.current) {
      pin.current = L.marker(at, {
        draggable: true, icon: L.divIcon({ className: 'pick-pin', iconSize: [26, 26], iconAnchor: [13, 13] }),
      }).addTo(m);
      pin.current.on('dragend', () => {
        const p = pin.current.getLatLng();
        pick.current(+p.lat.toFixed(6), +p.lng.toFixed(6));
      });
    } else {
      pin.current.setLatLng(at);
    }
    if (!m.getBounds().contains(at)) m.setView(at, Math.max(m.getZoom(), 15), { animate: false });
  }, [lat, lng]);

  return <div className="map-pick" ref={el} />;
}
