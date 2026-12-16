"""Turns the hut-polygon shapefile into small files the app map can load, one per cluster.

    python tools/build-plots.py "C:\path\to\1_to_7_SRA" server/plots

Needs: pip install pyshp pyproj
Reads the .shp and .dbf, converts UTM zone 43N to longitude/latitude (WGS 84), and writes
  <out>/index.json         one line per cluster: id, slum, ward, village, taluka, district, hut count, centre, bounding box
  <out>/<cluster id>.json  that cluster's huts: [hut no, floor, use, area m2, invoice, [rings of lng,lat,...]]
Resident names in the shapefile are deliberately NOT copied.
"""
import json, os, re, sys, time
import shapefile
from pyproj import Transformer

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
t0 = time.time()
r = shapefile.Reader(src, encoding='utf-8', encodingErrors='replace')
names = [f[0] for f in r.fields[1:]]
col = {n: i for i, n in enumerate(names)}
to_ll = Transformer.from_crs(32643, 4326, always_xy=True)
safe = lambda s: re.sub(r'[^A-Za-z0-9_-]', '_', s)
txt = lambda v: ('' if v is None else str(v)).strip()

groups, meta, skipped = {}, {}, 0
for n, sr in enumerate(r.iterShapeRecords()):
    sh, rec = sr.shape, sr.record
    cid = txt(rec[col['Cluster_Id']])
    if sh.shapeType == 0 or not sh.points or not cid:
        skipped += 1
        continue
    xs, ys = zip(*[(p[0], p[1]) for p in sh.points])
    lng, lat = to_ll.transform(xs, ys)
    starts = list(sh.parts) + [len(sh.points)]
    rings = []
    for a, b in zip(starts, starts[1:]):
        flat = []
        for k in range(a, b):
            flat += [round(lng[k], 6), round(lat[k], 6)]
        rings.append(flat)
    area = rec[col['Hut_Area']]
    hut = [rec[col['Hut_Number']], txt(rec[col['FLOOR_NUMB']]), txt(rec[col['Property_T']]),
           round(area, 1) if isinstance(area, (int, float)) else None, txt(rec[col['INVOICE_NO']]), rings]
    groups.setdefault(cid, []).append(hut)
    if cid not in meta:
        meta[cid] = {k: txt(rec[col[c]]) for k, c in (('slum', 'Slum'), ('ward', 'Ward'), ('village', 'Village'), ('taluka', 'Taluka'), ('district', 'District'))}
    if n % 10000 == 0:
        print(n, 'records', round(time.time() - t0), 's', flush=True)

index = []
for cid in sorted(groups):
    huts = groups[cid]
    pts = [(f[i], f[i + 1]) for h in huts for ring in h[5] for f in [ring] for i in range(0, len(f), 2)]
    lngs, lats = [p[0] for p in pts], [p[1] for p in pts]
    bbox = [min(lngs), min(lats), max(lngs), max(lats)]
    with open(os.path.join(out, safe(cid) + '.json'), 'w', encoding='utf-8') as f:
        json.dump({'id': cid, 'huts': huts}, f, separators=(',', ':'), ensure_ascii=False)
    index.append({'id': cid, **meta[cid], 'n': len(huts), 'lat': round((bbox[1] + bbox[3]) / 2, 6), 'lng': round((bbox[0] + bbox[2]) / 2, 6), 'bbox': [round(v, 6) for v in bbox]})
with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f:
    json.dump(index, f, separators=(',', ':'), ensure_ascii=False)

total = sum(os.path.getsize(os.path.join(out, x)) for x in os.listdir(out))
print(f'{len(index)} clusters, {sum(len(g) for g in groups.values())} huts, {skipped} skipped, {total / 1e6:.1f} MB, {time.time() - t0:.0f}s')
big = sorted(index, key=lambda c: -c['n'])[:5]
print('largest:', [(c['id'], c['n']) for c in big])
print('lng/lat range:', min(c['bbox'][0] for c in index), min(c['bbox'][1] for c in index), max(c['bbox'][2] for c in index), max(c['bbox'][3] for c in index))
