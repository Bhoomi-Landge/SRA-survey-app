import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useT } from '../i18n';
import { api } from '../api';

const MUMBAI = [19.07, 72.87];
const COLORS = { submitted: '#3b82f6', draft: '#f59e0b' };

// Google Maps links: no key needed, they open the Google Maps app (or site) at the place.
export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
export function RoadLinks({ lat, lng }) {
  const { t } = useT();
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  return (
    <div className="inline-actions road-links">
      <a className="link" href={directionsUrl(lat, lng)} target="_blank" rel="noopener noreferrer">{t('directions')}</a>
    </div>
  );
}

function roadLinks(t, lat, lng) {
  const row = document.createElement('div');
  row.className = 'popup-links';
  const a = document.createElement('a');
  a.className = 'link';
  a.textContent = t('directions');
  a.href = directionsUrl(lat, lng);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  row.append(a);
  return row;
}

const kilo = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : n);

// Map of clusters and surveyed huts, shared by the surveyor and admin map screens.
// surveys: [{ id, clusterId, hutNo, hutFloor, name, status, gps }]
export default function HutMap({ clusters, surveys, onOpen, onCluster }) {
  const { t } = useT();
  const el = useRef();
  const located = surveys.filter((s) => s.gps);
  const [show, setShow] = useState({ clusters: true, huts: true, plots: true });
  const [focus, setFocus] = useState(''); // one cluster, or '' for all
  const [plotIndex, setPlotIndex] = useState(null); // clusters that have hut outlines (from the shapefile)
  const plotCache = useRef(new Map());
  useEffect(() => { api.get('/api/plots').then(setPlotIndex).catch(() => setPlotIndex([])); }, []);
  const slums = new Map((plotIndex || []).map((c) => [c.id, c.slum]));
  const ids = [...new Set([...clusters.map((c) => c.id), ...located.map((s) => s.clusterId), ...(plotIndex || []).map((c) => c.id)])].sort();
  useEffect(() => {
    const map = L.map(el.current, { zoomControl: false, preferCanvas: true }).setView(MUMBAI, 11);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, opacity: 0.6,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const points = [];
    if (show.clusters) {
      clusters.filter((c) => c.lat != null && c.lng != null).forEach((c) => {
        const n = surveys.filter((s) => s.clusterId === c.id).length;
        const m = L.circleMarker([c.lat, c.lng], { radius: 9, color: '#1c1c1c', weight: 2, fillColor: '#fff', fillOpacity: 1 })
          .bindTooltip(`${c.id} · ${c.slum}${n ? ` (${n})` : ''}`);
        const box = document.createElement('div');
        const title = document.createElement('b');
        title.textContent = `${c.id} · ${c.slum}`;
        box.append(title, roadLinks(t, c.lat, c.lng));
        if (onCluster) {
          const btn = document.createElement('button');
          btn.className = 'link';
          btn.textContent = t('open');
          btn.onclick = () => onCluster(c);
          box.append(btn);
        }
        m.bindPopup(box).addTo(map);
        points.push([c.lat, c.lng]);
      });
    }
    if (show.huts) {
      const plots = L.layerGroup().addTo(map);   // to-scale hut outlines, drawn like plots on a cadastral map
      const dots = L.layerGroup().addTo(map);    // small markers while zoomed out, where plots are too small to see
      const rects = []; // { rect, lat, lng, hl, hw } so plots can be redrawn at the right size for each zoom
      const sync = () => {
        const z = map.getZoom();
        const mpp = (156543.03 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** z; // metres per pixel
        const minHalf = 7 * mpp; // never smaller than ~14 px, so plots stay visible and tappable
        rects.forEach(({ rect, lat, lng, hl, hw }) => {
          const h = Math.max(hl, minHalf), w = Math.max(hw, minHalf);
          const dLat = h / 111320, dLng = w / (111320 * Math.cos((lat * Math.PI) / 180));
          rect.setBounds([[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]]);
        });
        map.getContainer().classList.toggle('show-plot-no', z >= 16);
        if (z >= 14) { map.removeLayer(dots); map.addLayer(plots); } else { map.removeLayer(plots); map.addLayer(dots); }
      };
      map.on('zoomend', sync);
      located.forEach((s) => {
        // Built as DOM nodes (not HTML strings) so typed names can never inject markup.
        // A function, so the plot outline and the zoomed-out dot each get their own working copy.
        const build = () => {
        const box = document.createElement('div');
        const title = document.createElement('b');
        title.textContent = `${s.clusterId} · ${s.hutNo} (${s.hutFloor})`;
        const name = document.createElement('div');
        name.textContent = `${s.name || '—'} · ${t(`status_${s.status}`)}`;
        const more = document.createElement('div');
        more.className = 'popup-more';
        const L1 = parseFloat(s.len), W1 = parseFloat(s.wid);
        more.textContent = [
          L1 > 0 && W1 > 0 ? `${t('hutArea')}: ${(L1 * W1).toFixed(1)} ${t('sqm')}` : '',
          s.family ? `${t('familyCount')}: ${s.family}` : '',
          s.surveyor ? `${t('surveyor')}: ${s.surveyor}` : '',
        ].filter(Boolean).join(' · ');
        const btn = document.createElement('button');
        btn.className = 'link';
        btn.textContent = t('open');
        btn.onclick = () => onOpen(s.id);
        box.append(title, name, more, roadLinks(t, s.gps.lat, s.gps.lng), btn);
        return box;
        };
        const col = COLORS[s.status] || COLORS.draft;
        // Hut length x width (metres) around the GPS point; at least 4 m so a plot is always tappable.
        const lat = +s.gps.lat, lng = +s.gps.lng;
        const hl = Math.max(2, (parseFloat(s.len) || 0) / 2), hw = Math.max(2, (parseFloat(s.wid) || 0) / 2);
        const rect = L.rectangle([[lat, lng], [lat, lng]], {
          color: col, weight: 2, fillColor: '#f4a9a8', fillOpacity: 0.75,
        }).bindPopup(build).bindTooltip(String(s.hutNo), { permanent: true, direction: 'center', className: 'plot-no' })
          .addTo(plots);
        rects.push({ rect, lat, lng, hl, hw });
        L.circleMarker([lat, lng], {
          radius: 7, color: '#fff', weight: 2, fillOpacity: 1, fillColor: col,
        }).on('click', () => map.setView([lat, lng], 18)).addTo(dots); // tap a dot to zoom in to the plot layout
        points.push([s.gps.lat, s.gps.lng]);
      });
    }
    map.fire('zoomend');

    // Hut outlines from the shapefile: loaded for the chosen cluster, or for the clusters in view once zoomed in.
    const idx = plotIndex || [];
    const byId = new Map(idx.map((c) => [c.id, c]));
    const shapes = L.layerGroup();
    const pins = L.layerGroup();
    const drawn = new Set();
    // [pale colour for close-ups, stronger colour so tiny huts still show when zoomed out]
    const useColor = (u) => (/^res/i.test(u) ? ['#f4a9a8', '#d9465e'] : /^comm/i.test(u) ? ['#f2c57c', '#e0891a'] : /^soc/i.test(u) ? ['#9ec5e8', '#2f75c0'] : ['#d8d2c8', '#8a8178']);
    const popup = (cid, h, ll) => {
      const box = document.createElement('div');
      const title = document.createElement('b');
      title.textContent = `${cid} · ${t('hutNo')} ${h[0]} (${h[1] || '—'})`;
      const more = document.createElement('div');
      more.className = 'popup-more';
      more.textContent = [h[2], h[3] != null ? `${t('hutArea')}: ${h[3]} ${t('sqm')}` : '', h[4] ? `${t('invoiceNo')}: ${h[4]}` : ''].filter(Boolean).join(' · ');
      const cl = byId.get(cid);
      const place = document.createElement('div');
      place.className = 'popup-more';
      place.textContent = cl ? [cl.slum, `${t('wardNo')} ${cl.ward}`, cl.village, cl.taluka, cl.district].filter(Boolean).join(' · ') : '';
      box.append(title, more, place, roadLinks(t, ll.lat.toFixed(6), ll.lng.toFixed(6)));
      return box;
    };
    const draw = (d) => {
      if (drawn.has(d.id)) return;
      drawn.add(d.id);
      d.huts.forEach((h) => h[5].forEach((flat) => {
        const ring = [];
        for (let i = 0; i < flat.length; i += 2) ring.push([flat[i + 1], flat[i]]);
        const near = map.getZoom() >= 17, col = useColor(h[2]);
        const poly = L.polygon(ring, { color: '#7a1f2b', weight: 0.7, stroke: near, fillColor: col[near ? 0 : 1], fillOpacity: 0.85 });
        poly._cols = col;
        poly
          .on('click', (e) => L.popup().setLatLng(e.latlng).setContent(popup(d.id, h, e.latlng)).openOn(map))
          .addTo(shapes);
      }));
    };
    const load = (id) => {
      if (!plotCache.current.has(id)) {
        plotCache.current.set(id, api.get(`/api/plots/${encodeURIComponent(id)}`).catch(() => { plotCache.current.delete(id); return null; }));
      }
      return plotCache.current.get(id);
    };
    let alive = true;
    const refresh = () => {
      if (!show.plots || !idx.length) return;
      const b = map.getBounds();
      const want = focus && byId.has(focus) ? [focus] : map.getZoom() < 16 ? []
        : idx.filter((c) => c.bbox[0] <= b.getEast() && c.bbox[2] >= b.getWest() && c.bbox[1] <= b.getNorth() && c.bbox[3] >= b.getSouth())
          .slice(0, 6).map((c) => c.id);
      if (drawn.size > 12 && !want.every((id) => drawn.has(id))) { shapes.clearLayers(); drawn.clear(); }
      want.forEach((id) => load(id).then((d) => { if (alive && d) draw(d); }));
    };
    if (show.plots) shapes.addTo(map);
    if (show.clusters) {
      idx.filter((c) => c.id !== focus).forEach((c) => {
        L.circleMarker([(c.bbox[1] + c.bbox[3]) / 2, (c.bbox[0] + c.bbox[2]) / 2], {
          radius: 4 + Math.min(5, Math.log10(c.n) * 1.8), color: '#7a1f2b', weight: 1.5, fillColor: '#fff', fillOpacity: 0.9,
        }).bindTooltip(`${c.id} · ${c.slum} (${c.n})`).on('click', () => setFocus(c.id)).addTo(pins);
      });
      pins.addTo(map);
    }
    map.on('zoomend', () => {
      const z = map.getZoom();
      if (z >= 16) map.removeLayer(pins); else if (show.clusters) map.addLayer(pins);
      shapes.eachLayer((l) => l.setStyle({ stroke: z >= 17, fillColor: l._cols[z >= 17 ? 0 : 1] })); // close-up: outlines and pale fill; far: strong fill
    });
    map.on('moveend', refresh);
    const f = focus && byId.get(focus);
    const mine = focus ? [
      ...located.filter((s) => s.clusterId === focus).map((s) => [s.gps.lat, s.gps.lng]),
      ...clusters.filter((c) => c.id === focus && c.lat != null && c.lng != null).map((c) => [c.lat, c.lng]),
    ] : [];
    if (f) map.fitBounds([[f.bbox[1], f.bbox[0]], [f.bbox[3], f.bbox[2]]], { padding: [40, 40], maxZoom: 19, animate: false });
    else if (mine.length) map.fitBounds(mine, { padding: [60, 60], maxZoom: 19, animate: false });
    else if (points.length) map.fitBounds(points, { padding: [40, 40], maxZoom: 19, animate: false });
    else if (idx.length) map.fitBounds([[Math.min(...idx.map((c) => c.bbox[1])), Math.min(...idx.map((c) => c.bbox[0]))], [Math.max(...idx.map((c) => c.bbox[3])), Math.max(...idx.map((c) => c.bbox[2]))]], { padding: [30, 30], animate: false });
    refresh();
    return () => { alive = false; map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusters, surveys, show, focus, plotIndex]);

  const chip = (k, label, n) => (
    <button className={`chip${show[k] ? ' on' : ''}`} aria-pressed={show[k]}
      onClick={() => setShow((p) => ({ ...p, [k]: !p[k] }))}>{label} <b>{n}</b></button>
  );

  return (
    <>
      <div className="map" ref={el} />
      <div className="map-bar">
        {chip('huts', t('huts'), located.length)}
        {(plotIndex?.length || clusters.some((c) => c.lat != null)) && chip('clusters', t('clusters'), plotIndex?.length || clusters.filter((c) => c.lat != null).length)}
        {plotIndex?.length > 0 && chip('plots', t('plots'), kilo(plotIndex.reduce((a, c) => a + c.n, 0)))}
        <select value={focus} aria-label={t('cluster')} onChange={(e) => setFocus(e.target.value)}>
          <option value="">{t('allClustersOpt')}</option>
          {ids.map((id) => <option key={id} value={id}>{slums.get(id) ? `${id} · ${slums.get(id)}` : id}</option>)}
        </select>
      </div>
      {!located.length && <div className="map-note">{t('mapNoGps')}</div>}
    </>
  );
}
