// Web aplikacija: pretplati se na MQTT temu (koju šalje PLC) i prikaži vrijednost.
// Postavke idu kroz varijable okruženja (na Renderu: Environment):
//   MQTT_URL    npr. mqtt://broker.hivemq.com:1883
//   MQTT_USER   korisnik (prazno za javni broker)
//   MQTT_PASS   lozinka
//   MQTT_TOPIC  npr. npoo/hj-7f3k/napon-l1
//   PORT        (Render postavlja sam)
const http = require('http');
const fs = require('fs');
const path = require('path');
const mqtt = require('mqtt');

const MQTT_URL = process.env.MQTT_URL || 'mqtt://broker.hivemq.com:1883';
const TOPIC = process.env.MQTT_TOPIC || 'npoo/hj-7f3k/napon-l1';
const PORT = process.env.PORT || 3000;
const STALE_MS = 10000; // ako 10 s nema poruke, PLC vjerojatno ne šalje

const state = { value: null, received: null, mqtt: false, error: 'Spajanje na broker...', topic: TOPIC };

const client = mqtt.connect(MQTT_URL, {
  username: process.env.MQTT_USER || undefined,
  password: process.env.MQTT_PASS || undefined,
  clientId: 'npoo-web-' + Math.random().toString(16).slice(2, 8),
  reconnectPeriod: 3000,
});

client.on('connect', () => {
  state.mqtt = true; state.error = null;
  console.log('[MQTT] spojeno na', MQTT_URL);
  client.subscribe(TOPIC, (err) => {
    if (err) { state.error = 'Pretplata nije uspjela: ' + err.message; console.error(state.error); }
    else console.log('[MQTT] pretplaćen na', TOPIC);
  });
});
client.on('message', (topic, buf) => {
  const txt = buf.toString().trim();
  let v;
  try { const j = JSON.parse(txt); v = (j && typeof j === 'object' && 'value' in j) ? j.value : j; }
  catch { v = isNaN(Number(txt)) ? txt : Number(txt); }
  state.value = v;
  state.received = new Date().toISOString();
});
client.on('error', (e) => { state.error = 'MQTT greška: ' + e.message; console.error('[MQTT]', e.message); });
client.on('close', () => { state.mqtt = false; if (!state.error) state.error = 'Veza s brokerom prekinuta'; });

// HTTP ulaz za PLC (kad je MQTT port blokiran): GET /api/push?k=KLJUC&v=230.1
const PUSH_KEY = process.env.PUSH_KEY || 'hj7f3k';

const indexHtml = path.join(__dirname, 'public', 'index.html');
http.createServer((req, res) => {
  if (req.url.startsWith('/api/push')) {
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.get('k') !== PUSH_KEY) { res.writeHead(403); return res.end('forbidden'); }
    const raw = u.searchParams.get('v');
    const num = Number(raw);
    state.value = isNaN(num) ? raw : num;
    state.received = new Date().toISOString();
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (req.url.startsWith('/api/value')) {
    const fresh = state.received && (Date.now() - Date.parse(state.received) < STALE_MS);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ...state, fresh }));
  }
  if (req.url === '/' || req.url.startsWith('/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(indexHtml).pipe(res);
  }
  res.writeHead(404); res.end('404');
}).listen(PORT, () => console.log('[WEB] slušam na portu', PORT));
