// Optional: adds DEMO huts (clearly named "DEMO") around each cluster so the map can be tried.
// Stop the server first (the built-in database allows one program at a time), then: npm run seed:demo
import { q, closeDb } from './db.js';
import { CLUSTERS } from '../src/data/clusters.js';

const surveyor = await q("SELECT id FROM users WHERE role = 'surveyor' ORDER BY id LIMIT 1").get();
if (!surveyor) { console.log('No surveyor account found.'); process.exit(1); }
const STATUS = ['approved', 'submitted', 'returned', 'submitted'];
const FLOORS = ['G', 'G+1', 'G+2'];
let n = 0;
for (const c of CLUSTERS) {
  for (let i = 0; i < 12; i += 1) {
    const id = `demo${c.id.replace(/\W/g, '').toLowerCase()}${i}`;
    const len = 3 + (i % 4), wid = 3 + ((i * 2) % 4);
    // Huts in rows of four, about 10 m apart, like a cadastral layout.
    const lat = c.lat + (Math.floor(i / 4) - 1) * 0.0001;
    const lng = c.lng + ((i % 4) - 1.5) * 0.0001;
    const data = {
      clusterId: c.id, cluster: { ...c }, hut: { hutNo: String(101 + i), hutFloor: FLOORS[i % 3] },
      owner: { surname: 'DEMO', name: `Resident ${i + 1}`, father: '', family: String(2 + (i % 5)), len: String(len), wid: String(wid), mobile: '', aadhaar: '' },
      docs: { files: {} }, media: {}, gps: { lat, lng, acc: 8 },
    };
    const at = new Date().toISOString();
    await q(`INSERT INTO surveys (id, cluster_id, surveyor_id, hut_no, status, created_at, updated_at, data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`)
      .run(id, c.id, surveyor.id, data.hut.hutNo, STATUS[i % 4], at, at, JSON.stringify(data));
    n += 1;
  }
}
console.log(`Added up to ${n} DEMO huts.`);
await closeDb();
