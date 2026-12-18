const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.js': 'text/javascript', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/config') {
    const ice = [{ urls: 'stun:stun.l.google.com:19302' }];
    if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER, credential: process.env.TURN_PASS });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ iceServers: ice }));
  }
  const f = path.join(PUB, u === '/' ? 'index.html' : u);
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
    res.end(d);
  });
});

// Salas: código de 6 caracteres (sem letras/números que se confundem)
const rooms = new Map(), AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const gen = () => { let c; do { c = Array.from({ length: 6 }, () => AL[Math.random() * AL.length | 0]).join(''); } while (rooms.has(c)); return c; };
const send = (w, o) => w && w.readyState === 1 && w.send(JSON.stringify(o));

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', ws => {
  ws.room = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create' && !ws.room) {
      const code = gen(); rooms.set(code, { host: ws, guest: null, at: Date.now() });
      ws.room = code; ws.role = 'host'; send(ws, { t: 'created', code });
    } else if (m.t === 'join' && !ws.room) {
      const code = String(m.code || '').toUpperCase(), r = rooms.get(code);
      if (!r) return send(ws, { t: 'error', m: 'Sala não encontrada. Confira o código.' });
      if (r.guest) return send(ws, { t: 'error', m: 'Esta sala já tem um jogador conectado.' });
      r.guest = ws; ws.room = code; ws.role = 'guest';
      send(ws, { t: 'joined' }); send(r.host, { t: 'peer' });
    } else if (m.t === 'sig' && ws.room) {
      const r = rooms.get(ws.room); if (r) send(ws.role === 'host' ? r.guest : r.host, { t: 'sig', d: m.d });
    }
  });
  ws.on('close', () => {
    const r = rooms.get(ws.room); if (!r) return;
    if (ws.role === 'host') { send(r.guest, { t: 'left' }); rooms.delete(ws.room); }
    else { r.guest = null; send(r.host, { t: 'left' }); }
  });
});
setInterval(() => { for (const [c, r] of rooms) if (Date.now() - r.at > 6 * 3600e3) { r.host.close(); rooms.delete(c); } }, 60000);
server.listen(PORT, () => console.log('Lapa Telagem rodando na porta ' + PORT));
