// UNHINGED on Cloudflare Workers + Durable Objects (free plan, no card).
// Static game comes from dist/ via the ASSETS binding; the lobby relay
// (rooms, invite codes, ready states, input/snapshot forwarding) runs in a
// single Durable Object — same JSON protocol as server/server.mjs, so the
// client needs zero changes (it auto-connects to wss://<same-origin>).
// Free-tier math: incoming WS messages bill 20:1 against 100k req/day and
// outgoing messages are free, so matches cost a tiny fraction of the quota.

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeCode(rooms) {
  let code;
  do { code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(code));
  return code;
}
function send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch { /* closed */ } }

export class LobbyDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.rooms = new Map();      // code -> room
    this.connId = new Map();     // ws -> player id
    this.nextId = 1;
  }

  roomList(room) {
    return {
      code: room.code, hostId: room.hostId, mode: room.mode, arena: room.arena, duration: room.duration,
      started: room.started,
      players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, team: p.team, ready: p.ready, isHost: p.id === room.hostId })),
    };
  }
  broadcast(room, obj, exceptId) {
    for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, obj);
  }
  findRoomOf(pid) { for (const r of this.rooms.values()) if (r.players.has(pid)) return r; return null; }

  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const pid = 'p' + (this.nextId++);
    this.connId.set(server, pid);
    send(server, { t: 'hello', id: pid });
    server.addEventListener('message', (event) => {
      try { this.onMessage(server, pid, String(event.data)); } catch { /* malformed packet */ }
    });
    const cleanup = () => {
      this.connId.delete(server);
      const room = this.findRoomOf(pid);
      if (!room) return;
      room.players.delete(pid);
      if (room.hostId === pid && room.players.size) { room.hostId = [...room.players.keys()][0]; room.started = false; }
      if (!room.players.size) this.rooms.delete(room.code);
      else this.broadcast(room, { t: 'room', room: this.roomList(room), hostChanged: true });
    };
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);
    return new Response(null, { status: 101, webSocket: client });
  }

  onMessage(ws, pid, raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const type = msg.t;

    if (type === 'create_room') {
      const code = makeCode(this.rooms);
      const room = { code, hostId: pid, mode: msg.mode || 'ffa', arena: msg.arena || 'construction', duration: msg.duration || 180, started: false, players: new Map() };
      room.players.set(pid, { id: pid, name: String(msg.name || 'Player').slice(0, 18), color: msg.color ?? 0xe63b2e, hat: msg.hat || 'crown', team: 0, ready: true, ws });
      this.rooms.set(code, room);
      send(ws, { t: 'room', room: this.roomList(room) });
      return;
    }
    if (type === 'join_room') {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = this.rooms.get(code);
      if (!room) { send(ws, { t: 'error', message: 'Room not found. Check the code!' }); return; }
      if (room.players.size >= 8) { send(ws, { t: 'error', message: 'Room is full (8/8).' }); return; }
      if (room.started) { send(ws, { t: 'error', message: 'Match already started.' }); return; }
      room.players.set(pid, { id: pid, name: String(msg.name || 'Player').slice(0, 18), color: msg.color ?? 0x2e7de6, hat: msg.hat || 'none', team: 0, ready: false, ws });
      send(ws, { t: 'room', room: this.roomList(room) });
      this.broadcast(room, { t: 'room', room: this.roomList(room) }, pid);
      return;
    }

    const room = this.findRoomOf(pid);
    if (!room) return;
    const me = room.players.get(pid);
    if (!me) return;

    if (type === 'set_ready') { me.ready = !!msg.ready; this.broadcast(room, { t: 'room', room: this.roomList(room) }); }
    else if (type === 'set_config') {
      if (pid !== room.hostId) return;
      room.mode = msg.mode || room.mode; room.arena = msg.arena || room.arena; room.duration = msg.duration || room.duration;
      this.broadcast(room, { t: 'room', room: this.roomList(room) });
    }
    else if (type === 'set_team') { me.team = msg.team | 0; this.broadcast(room, { t: 'room', room: this.roomList(room) }); }
    else if (type === 'start') {
      if (pid !== room.hostId) { send(ws, { t: 'error', message: 'Only the host can start.' }); return; }
      room.started = true;
      this.broadcast(room, { t: 'started', room: this.roomList(room) });
    }
    else if (type === 'input') {
      const host = room.players.get(room.hostId);
      if (host && host.id !== pid) send(host.ws, { t: 'input', from: pid, input: msg.input });
    }
    else if (type === 'snapshot') {
      if (pid !== room.hostId) return;
      this.broadcast(room, { t: 'snapshot', snap: msg.snap }, pid);
    }
    else if (type === 'rematch') {
      room.started = false;
      this.broadcast(room, { t: 'room', room: this.roomList(room) });
    }
    else if (type === 'leave') {
      room.players.delete(pid);
      const wasHost = room.hostId === pid;
      if (wasHost && room.players.size) { room.hostId = [...room.players.keys()][0]; room.started = false; }
      if (!room.players.size) this.rooms.delete(room.code);
      else this.broadcast(room, { t: 'room', room: this.roomList(room) });
    }
  }
}

export default {
  async fetch(request, env) {
    const upgrade = request.headers.get('Upgrade');
    if (upgrade && upgrade.toLowerCase() === 'websocket') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('global-lobby'));
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
