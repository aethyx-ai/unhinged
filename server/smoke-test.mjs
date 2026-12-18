// Smoke test for the lobby server: host creates a room, guest joins with the
// code, guest input reaches host, host snapshot reaches guest.
// Usage: npm run dev:server (terminal A) · node server/smoke-test.mjs (terminal B)
import WebSocket from 'ws';

const URL = process.env.UNHINGED_WS || 'ws://127.0.0.1:8787';
const results = [];
function check(name, ok) { results.push([name, ok]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); }
function client() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const handlers = {};
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      (handlers[m.t] || []).forEach(f => f(m));
    });
    ws.on('open', () => resolve({ ws, on: (t, f) => (handlers[t] = [...(handlers[t] || []), f]), send: o => ws.send(JSON.stringify(o)) }));
    ws.on('error', reject);
  });
}
const waitMsg = (c, t, ms = 4000) => new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error('timeout waiting ' + t)), ms);
  c.on(t, m => { clearTimeout(to); res(m); });
});

const host = await client();
const hello = await waitMsg(host, 'hello');
check('host connected + hello id', !!hello.id);

host.send({ t: 'create_room', name: 'HostHero', color: 0xe63b2e, hat: 'crown' });
const room1 = await waitMsg(host, 'room');
check('host creates room with 5-char code', room1.room.code.length === 5 && room1.room.players.length === 1);
const code = room1.room.code;

const guest = await client();
await waitMsg(guest, 'hello');
guest.send({ t: 'join_room', code, name: 'GuestGoblin', color: 0x2e7de6, hat: 'cap' });
const room2 = await waitMsg(guest, 'room');
check('guest joins via code (2 players)', room2.room.players.length === 2);

guest.send({ t: 'set_ready', ready: true });
const room3 = await waitMsg(host, 'room');
check('ready state propagates', room3.room.players.some(p => p.ready));

const inputP = waitMsg(host, 'input');
guest.send({ t: 'input', input: { mx: 1, mz: 0, punch: true } });
const inp = await inputP;
check('guest input reaches host', inp.input.mx === 1 && inp.input.punch === true);

host.send({ t: 'start' });
const started = await waitMsg(guest, 'started');
check('host start broadcasts to guest', started.room.started === true);

const snapP = waitMsg(guest, 'snapshot');
host.send({ t: 'snapshot', snap: { players: [{ id: 'x', x: 1 }] } });
const snap = await snapP;
check('host snapshot reaches guest', snap.snap.players[0].x === 1);

const bad = await client();
await waitMsg(bad, 'hello');
const errP = waitMsg(bad, 'error');
bad.send({ t: 'join_room', code: 'ZZZZZ', name: 'Nobody' });
const err = await errP;
check('bad code rejected', /not found/i.test(err.message));

host.ws.close(); guest.ws.close(); bad.ws.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(failed ? `\n${failed} FAILURES` : '\nALL MULTIPLAYER RELAY CHECKS PASSED');
process.exit(failed ? 1 : 0);
