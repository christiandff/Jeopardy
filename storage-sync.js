// Speiler data-mappen (brett, spillstatus, bilder, video, lyd) mot Supabase Storage.
// Brukes bare når SUPABASE_URL og SUPABASE_KEY er satt (f.eks. på Render, der disken nullstilles).
//   restore()      – laster ned alt fra Supabase til data-mappen ved oppstart (node restore.js)
//   startUploader  – laster opp endrede filer og sletter fjernede, jevnlig mens serveren kjører
const fs = require('fs');
const path = require('path');

const URL_BASE = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'jeopardy';
const MAX_FILE = 50 * 1024 * 1024; // gratisgrensen i Supabase per fil
const FOLDERS = ['', 'uploads', 'audio']; // «' '» = rotmappen (board.json, state.json)
const ROOT_FILES = new Set(['board.json', 'state.json']);
const TYPES = { '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };

const enabled = () => !!(URL_BASE && KEY);
const headers = extra => ({ apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}), ...extra });
const objUrl = p => `${URL_BASE}/storage/v1/object/${BUCKET}/${p.split('/').map(encodeURIComponent).join('/')}`;

async function check(res, what) {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return res;
}

// Liste over filer i én mappe: navn -> størrelse
async function listFolder(prefix) {
  const out = new Map();
  for (let offset = 0; ; offset += 1000) {
    const res = await check(await fetch(`${URL_BASE}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST', headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ prefix, limit: 1000, offset }),
    }), 'list ' + (prefix || '/'));
    const items = await res.json();
    for (const it of items) if (it.id && it.metadata) out.set(prefix ? `${prefix}/${it.name}` : it.name, it.metadata.size);
    if (items.length < 1000) break;
  }
  return out;
}
async function listRemote() {
  const all = new Map();
  for (const f of FOLDERS) for (const [k, v] of await listFolder(f)) if (f || ROOT_FILES.has(k)) all.set(k, v);
  return all;
}

async function restore(dataDir) {
  const remote = await listRemote();
  let n = 0;
  for (const [rel] of remote) {
    const dest = path.join(dataDir, rel);
    if (fs.existsSync(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const res = await check(await fetch(objUrl(rel), { headers: headers() }), 'last ned ' + rel);
    fs.writeFileSync(dest + '.tmp', Buffer.from(await res.arrayBuffer()));
    fs.renameSync(dest + '.tmp', dest);
    n++;
  }
  console.log(`  Supabase: hentet ${n} fil(er), ${remote.size} totalt i lagringen`);
}

function localFiles(dataDir) {
  const out = new Map();
  for (const f of FOLDERS) {
    const dir = path.join(dataDir, f);
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (name.endsWith('.tmp')) continue;
      if (!f && !ROOT_FILES.has(name)) continue;
      let st; try { st = fs.statSync(path.join(dir, name)); } catch { continue; }
      if (st.isFile()) out.set(f ? `${f}/${name}` : name, st.size);
    }
  }
  return out;
}

function startUploader(dataDir, everyMs = 10000) {
  let known = null, busy = false;
  const warned = new Set();
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (!known) known = await listRemote();
      const local = localFiles(dataDir);
      for (const [rel, size] of local) {
        if (known.get(rel) === size && !(ROOT_FILES.has(rel))) continue;
        if (size > MAX_FILE) { if (!warned.has(rel)) { warned.add(rel); console.warn(`  Supabase: ${rel} er over 50 MB og lagres ikke i skyen`); } continue; }
        const body = fs.readFileSync(path.join(dataDir, rel));
        // JSON-filer (brett/status) kan endre innhold uten å endre størrelse, så de lastes opp når innholdet er nytt
        if (ROOT_FILES.has(rel) && known.get(rel) === size && known['_h_' + rel] === body.toString('latin1')) continue;
        await check(await fetch(objUrl(rel), { method: 'POST', headers: headers({ 'x-upsert': 'true', 'content-type': TYPES[path.extname(rel).toLowerCase()] || 'application/octet-stream' }), body }), 'last opp ' + rel);
        known.set(rel, size); known['_h_' + rel] = body.toString('latin1');
      }
      const gone = [...known.keys()].filter(k => !local.has(k) && !k.startsWith('_h_'));
      if (gone.length) {
        await check(await fetch(`${URL_BASE}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify({ prefixes: gone }) }), 'slett');
        gone.forEach(k => known.delete(k));
      }
    } catch (e) {
      console.error('  Supabase-synk feilet:', e.message);
      known = null; // les lista på nytt neste gang
    } finally { busy = false; }
  }
  setInterval(tick, everyMs).unref();
  tick();
}

module.exports = { enabled, restore, startUploader };
