// Web HMI za Beckhoff PLC (NOVI_HMI). PLC sam šalje podatke preko HTTPS-a:
//   GET /api/d?k=KLJUC&d=U1,U2,U3,I1,I2,I3,P1,P2,P3,F,FLAGS,RMSX,RMSY,RMSZ,PKX,PKY,PKZ,ISOX,ISOY,ISOZ
//     U/I/P su x100, vibracije x1000 (m/s2), F u Hz, FLAGS bitovi (vidi FLAG_BITS)
//   GET /api/push?k=KLJUC&v=230.1   (stari format, samo napon L1)
// Preglednik čita:  /api/state  (zadnje vrijednosti)  i  /api/history (graf vibracije)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUSH_KEY = process.env.PUSH_KEY || 'hj7f3k';
const STALE_MS = 10000;          // 10 s bez podataka = PLC ne šalje
const HISTORY_MAX = 1800;        // 30 min povijesti pri 1 uzorku/s

const FIELDS = ['u1', 'u2', 'u3', 'i1', 'i2', 'i3', 'p1', 'p2', 'p3', 'freq', 'flags',
  'rmsX', 'rmsY', 'rmsZ', 'pkX', 'pkY', 'pkZ', 'isoX', 'isoY', 'isoZ'];
const SCALE = { u1: 100, u2: 100, u3: 100, i1: 100, i2: 100, i3: 100, p1: 100, p2: 100, p3: 100,
  rmsX: 1000, rmsY: 1000, rmsZ: 1000, pkX: 1000, pkY: 1000, pkZ: 1000, isoX: 1000, isoY: 1000, isoZ: 1000 };
const FLAG_BITS = ['motorF', 'motorR', 'motorS', 'logging',
  'alU1', 'alU2', 'alU3', 'alI1', 'alI2', 'alI3', 'alP1', 'alP2', 'alP3'];

const state = { data: null, received: null, value: null, count: 0 };
const history = [];

function parseData(d) {
  const parts = String(d || '').split(',');
  if (parts.length < 11) return null;
  const out = {};
  FIELDS.forEach((f, idx) => {
    const n = Number(parts[idx]);
    if (parts[idx] === undefined || parts[idx] === '' || isNaN(n)) return;
    out[f] = SCALE[f] ? n / SCALE[f] : n;
  });
  const flags = out.flags | 0;
  FLAG_BITS.forEach((b, i) => { out[b] = !!(flags & (1 << i)); });
  delete out.flags;
  return out;
}

function sendJson(res, obj) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const indexHtml = path.join(__dirname, 'public', 'index.html');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;

  if (p === '/api/d' || p === '/api/push') {
    if (u.searchParams.get('k') !== PUSH_KEY) { res.writeHead(403); return res.end('forbidden'); }
    const now = new Date();
    if (p === '/api/d') {
      const data = parseData(u.searchParams.get('d'));
      if (!data) { res.writeHead(400); return res.end('bad data'); }
      state.data = data;
      state.value = data.u1;
      history.push({ t: now.getTime(), rmsX: data.rmsX, rmsY: data.rmsY, rmsZ: data.rmsZ,
        pkX: data.pkX, pkY: data.pkY, pkZ: data.pkZ });
      if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
    } else {
      const n = Number(u.searchParams.get('v'));
      state.value = isNaN(n) ? null : n;
    }
    state.received = now.toISOString();
    state.count++;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (p === '/api/state' || p === '/api/value') {
    const fresh = !!state.received && (Date.now() - Date.parse(state.received) < STALE_MS);
    return sendJson(res, { ...state, fresh });
  }
  if (p === '/api/history') {
    const since = Number(u.searchParams.get('since')) || 0;
    return sendJson(res, since ? history.filter(h => h.t > since) : history);
  }
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(indexHtml).pipe(res);
  }
  res.writeHead(404); res.end('404');
}).listen(PORT, () => console.log('[WEB] slušam na portu', PORT));
