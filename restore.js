// Kjøres før serveren på hosting: henter brett og filer fra Supabase til data-mappen.
const path = require('path');
const sync = require('./storage-sync');
if (!sync.enabled()) { console.log('  Supabase er ikke satt opp (SUPABASE_URL/SUPABASE_KEY) – hopper over henting.'); process.exit(0); }
sync.restore(path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')))
  .catch(e => { console.error('  Kunne ikke hente data fra Supabase:', e.message); process.exit(1); });
