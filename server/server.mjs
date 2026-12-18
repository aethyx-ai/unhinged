// UNHINGED multiplayer server: room registry + host-authoritative relay.
// The host client simulates Rapier physics; this server manages lobbies,
// invite codes, ready states, and relays inputs host-ward and snapshots guest-ward.
// Run: npm run dev:server  (PORT env, default 8787)
// Also serves the production build (dist/) on the same port when present,
// so the whole game — site + multiplayer lobby — deploys as ONE service on
// Render/Railway/Fly/VPS. Static-only hosts (Netlify/Vercel) can't run this
// file; they host dist/ and the client then needs this server's URL in Settings.
import { WebSocketServer } from 'ws';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const httpServer = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html'); // SPA fallback
    if (!fs.existsSync(path.join(DIST, 'index.html'))) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('UNHINGED lobby server running. Build the client (npm run build) to serve the game here, or run: npm run dev'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  } catch { res.writeHead(500); res.end('error'); }
});
httpServer.listen(PORT, () => console.log(`[UNHINGED] HTTP game + WebSocket lobby on http://127.0.0.1:${PORT}`));
const wss = new WebSocketServer({ server: httpServer });
const rooms = new Map(); // code -> room
let nextId = 1;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeCode() {
  let code;
  do { code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(code));
  return code;
}
function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function roomList(room) {
  return {
    code: room.code, hostId: room.hostId, mode: room.mode, arena: room.arena, duration: room.duration,
    started: room.started,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, team: p.team, ready: p.ready, isHost: p.id === room.hostId })),
  };
}
function broadcast(room, obj, exceptId) {
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, obj);
}
function findRoomOf(ws) { for (const r of rooms.values()) if (r.players.has(ws.__pid)) return r; return null; }

wss.on('connection', (ws) => {
  ws.__pid = 'p' + (nextId++);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, { t: 'hello', id: ws.__pid });

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    const type = msg.t;

    if (type === 'create_room') {
      const code = makeCode();
      const room = {
        code, hostId: ws.__pid, mode: msg.mode || 'ffa', arena: msg.arena || 'construction', duration: msg.duration || 180,
        started: false, players: new Map(),
      };
      const me = { id: ws.__pid, name: (msg.name || 'Player').slice(0, 18), color: msg.color ?? 0xe63b2e, hat: msg.hat || 'crown', team: 0, ready: true, ws };
      room.players.set(ws.__pid, me);
      rooms.set(code, room);
      send(ws, { t: 'room', room: roomList(room) });
      return;
    }
    if (type === 'join_room') {
      const code = (msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) { send(ws, { t: 'error', message: 'Room not found. Check the code!' }); return; }
      if (room.players.size >= 8) { send(ws, { t: 'error', message: 'Room is full (8/8).' }); return; }
      if (room.started) { send(ws, { t: 'error', message: 'Match already started.' }); return; }
      const me = { id: ws.__pid, name: (msg.name || 'Player').slice(0, 18), color: msg.color ?? 0x2e7de6, hat: msg.hat || 'none', team: 0, ready: false, ws };
      room.players.set(ws.__pid, me);
      send(ws, { t: 'room', room: roomList(room) });
      broadcast(room, { t: 'room', room: roomList(room) }, ws.__pid);
      return;
    }
    const room = findRoomOf(ws);
    if (!room) return;
    const me = room.players.get(ws.__pid);

    if (type === 'set_ready') {
      me.ready = !!msg.ready;
      broadcast(room, { t: 'room', room: roomList(room) });
      return;
    }
    if (type === 'set_config') {
      if (ws.__pid !== room.hostId) return;
      room.mode = msg.mode || room.mode; room.arena = msg.arena || room.arena; room.duration = msg.duration || room.duration;
      broadcast(room, { t: 'room', room: roomList(room) });
      return;
    }
    if (type === 'set_team') {
      me.team = msg.team | 0;
      broadcast(room, { t: 'room', room: roomList(room) });
      return;
    }
    if (type === 'start') {
      if (ws.__pid !== room.hostId) { send(ws, { t: 'error', message: 'Only the host can start.' }); return; }
      room.started = true;
      broadcast(room, { t: 'started', room: roomList(room) });
      return;
    }
    if (type === 'input') {
      const host = room.players.get(room.hostId);
      if (host && host.id !== ws.__pid) send(host.ws, { t: 'input', from: ws.__pid, input: msg.input });
      return;
    }
    if (type === 'snapshot') {
      if (ws.__pid !== room.hostId) return;
      broadcast(room, { t: 'snapshot', snap: msg.snap }, ws.__pid);
      return;
    }
    if (type === 'leave' || type === 'rematch') {
      if (type === 'rematch') { room.started = false; broadcast(room, { t: 'room', room: roomList(room) }); }
      if (type === 'leave') {
        room.players.delete(ws.__pid);
        const wasHost = room.hostId === ws.__pid;
        if (wasHost && room.players.size) { room.hostId = [...room.players.keys()][0]; room.started = false; }
        if (!room.players.size) rooms.delete(room.code);
        else broadcast(room, { t: 'room', room: roomList(room) });
      }
    }
  });

  ws.on('close', () => {
    const room = findRoomOf(ws);
    if (!room) return;
    room.players.delete(ws.__pid);
    if (room.hostId === ws.__pid && room.players.size) { room.hostId = [...room.players.keys()][0]; room.started = false; }
    if (!room.players.size) rooms.delete(room.code);
    else broadcast(room, { t: 'room', room: roomList(room), hostChanged: true });
  });
});

const ping = setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false; ws.ping();
  });
}, 30000);
wss.on('close', () => clearInterval(ping));
console.log(`[UNHINGED] WebSocket lobby server listening on ws://127.0.0.1:${PORT}`);
setInterval(() => {
  const now = rooms.size;
  if (now) console.log(`[UNHINGED] ${now} room(s), ${[...rooms.values()].reduce((a, r) => a + r.players.size, 0)} player(s)`);
}, 60000);
