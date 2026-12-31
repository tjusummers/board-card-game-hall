import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms } from './rooms.js';

const file = (path, type) => ({ body: readFileSync(new URL(path, import.meta.url)), type });
const page = file('../public/index.html', 'text/html; charset=utf-8');
const js = 'text/javascript; charset=utf-8';
const FILES = {
  '/app.js': file('../public/app.js', js),
  '/icons.js': file('../public/icons.js', js),
  '/werewolf.js': file('../public/werewolf.js', js),
  '/style.css': file('../public/style.css', 'text/css; charset=utf-8'),
  '/qrcode.js': { body: readFileSync(createRequire(import.meta.url).resolve('qrcode-generator')), type: js },
};

export const lanAddress = () => Object.values(networkInterfaces()).flat()
  .find((n) => n.family === 'IPv4' && !n.internal)?.address;

export function startServer({ port = 3000, speed = 1 } = {}) {
  const rooms = new Rooms({ speed });

  const http = createServer((req, res) => {
    const path = req.url.split('?')[0];
    const found = FILES[path] || (path === '/' || /^\/r\/[A-Za-z]{4}$/.test(path) ? page : null);
    if (path === '/healthz') return res.end('ok');
    if (!found) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': found.type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer' });
    res.end(found.body);
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws) => {
    let room = null;
    let person = null;
    const send = (data) => { if (ws.readyState === 1) ws.send(data); };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => { if (room) room.leave(person, send); });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (room) return room.handle(person, msg);
      if (msg.t !== 'create' && msg.t !== 'join') return;
      const target = msg.t === 'create' ? rooms.create() : rooms.get(msg.code);
      if (!target) return send(JSON.stringify({ t: 'error', error: msg.t === 'create' ? 'busy' : 'missing' }));
      person = target.join(msg.token, send);
      if (!person) return send(JSON.stringify({ t: 'error', error: 'full' }));
      room = target;
      send(JSON.stringify({ t: 'joined', code: room.code, token: person.token, lan: lanAddress(), port }));
      room.broadcast();
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
    rooms.sweep();
  }, 25000);
  http.on('close', () => clearInterval(beat));
  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, () => {
      port = http.address().port;
      resolve({ port, rooms, close: () => { for (const c of wss.clients) c.terminate(); http.close(); } });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startServer({ port: Number(process.env.PORT) || 3000, speed: Number(process.env.GAME_SPEED) || 1 });
  console.log(`Game hall is open.\n  This computer: http://localhost:${port}`);
  const lan = lanAddress();
  if (lan) console.log(`  Phones on the same Wi-Fi: http://${lan}:${port}`);
}
