// Delt WebSocket-klient med automatisk gjenkobling og hjerteslag-vakt
function connect(hello, onMessage) {
  let ws, lastMsg = Date.now();
  const status = document.getElementById('conn');
  function open() {
    if (ws) { ws.onclose = ws.onmessage = ws.onopen = null; try { ws.close(); } catch {} }
    const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    lastMsg = Date.now();
    sock.onopen = () => { if (status) status.hidden = true; sock.send(JSON.stringify({ type: 'hello', ...hello() })); };
    sock.onmessage = e => {
      lastMsg = Date.now();
      const m = JSON.parse(e.data);
      if (m.type !== 'hb') onMessage(m);
    };
    sock.onclose = () => { if (status) status.hidden = false; setTimeout(() => { if (ws === sock) open(); }, 1000); };
  }
  open();
  // Serveren sender «hb» hvert 5. sekund. Stille i 15 s = døde forbindelsen uten å si fra (vanlig på mobilnett).
  setInterval(() => {
    if (Date.now() - lastMsg > 15000) { if (status) status.hidden = false; open(); }
  }, 3000);
  const wake = () => { if (!ws || ws.readyState > 1 || Date.now() - lastMsg > 15000) open(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('online', wake);
  return { send: m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m)) };
}
// Tema (classic/halloween) styres fra admin og følger state-meldingene
const applyTheme = s => { const t = s && s.settings && ['halloween', 'spark'].includes(s.settings.theme) ? s.settings.theme : 'classic'; if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
  // Spark-temaet heter «Sparkordy»: bytter navnet i logoene (originalteksten huskes så det kan byttes tilbake)
  for (const el of document.querySelectorAll('.logo')) {
    if (el.dataset.orig === undefined) el.dataset.orig = el.textContent;
    const txt = t === 'spark' ? el.dataset.orig.replace(/Jeopardy/g, 'Sparkordy') : el.dataset.orig;
    if (el.textContent !== txt) el.textContent = txt;
  }
  const ttl = document.title; if (t === 'spark') document.title = ttl.replace('Jeopardy', 'Sparkordy'); else document.title = ttl.replace('Sparkordy', 'Jeopardy'); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Skriver spørsmålet bokstav for bokstav i elementet som `sel` peker på. Klientene bygger siden på nytt ved hver state-melding,
// så fremdriften huskes per `key` og elementet slås opp på nytt for hvert tegn. `ready()` kan holde effekten igjen (f.eks. under flip).
const typer = { key: null, n: 0, timer: null, text: '', ms: 0, sel: '', ready: () => true, onProgress: () => {} };
function typeQ(sel, text, key, ready = () => true, ms = 35, onProgress = () => {}) {
  if (typer.key !== key) { typer.key = key; typer.n = 0; clearInterval(typer.timer); typer.timer = null; }
  // Nyeste verdier brukes av timeren, som ikke startes på nytt ved hver state-melding (ellers kan teksten stoppe opp
  // når tilstand kommer tettere enn tiden mellom tegn)
  Object.assign(typer, { sel, text, ready, onProgress });
  const paint = () => {
    const el = document.querySelector(typer.sel); if (!el) return;
    el.innerHTML = esc(typer.text.slice(0, typer.n)) + `<span style="visibility:hidden">${esc(typer.text.slice(typer.n))}</span>`; // skjult rest så teksten ikke hopper
  };
  if (typer.n > text.length) typer.n = text.length;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) typer.n = text.length;
  paint(); onProgress(typer.n);
  if (typer.n >= text.length) { clearInterval(typer.timer); typer.timer = null; return; }
  if (typer.timer && typer.ms === ms) return; // går allerede i riktig tempo
  clearInterval(typer.timer); typer.ms = ms;
  typer.timer = setInterval(() => {
    if (!typer.ready()) return;
    typer.n++; paint(); typer.onProgress(typer.n);
    if (typer.n >= typer.text.length) { clearInterval(typer.timer); typer.timer = null; }
  }, ms);
}

async function loadJoin() { return (await fetch('/api/join')).json(); }
const VIDEO_MIME = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const imgTag =(n, cls = 'clue-img') => n ? `<img class="${cls}" src="/uploads/${esc(n)}" alt="">` : '';
