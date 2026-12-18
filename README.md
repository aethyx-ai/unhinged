# 👑 UNHINGED — No rules. No dignity. No survivors.

A chaotic multiplayer physics brawler for 2–8 players: Gang Beasts-style ragdoll
flailing, God-of-War-flavoured heavy hits, and TABS-grade party nonsense.
Grab fighters, body parts and almost anything in the arena; punch, kick, block,
dodge, grapple, carry teammates, yeet rivals off ledges, and weaponise frying
pans, rubber chickens, shopping carts and trash cans.

## Run it

```bash
npm install
npm run dev            # game -> http://127.0.0.1:5173
npm run dev:server     # lobby WebSocket server -> ws://127.0.0.1:8787 (second terminal)
```

- **Play instantly (no server needed):** menu → **PLAY** → pick mode/arena →
  fight 1–7 bots locally with full Rapier physics.
- **Online:** keep `dev:server` running. One player clicks **Create private
  room** and shares the 5-letter code; friends use **Join a friend** on the
  menu. Host picks mode/arena, everyone readies up, host starts. Empty slots
  can be bot-filled.
- **Production build:** `npm run build` (serves from `dist/` via any static host;
  point the client's server URL in Settings at wherever `server/server.mjs` runs).

Server smoke test (verifies the room/input/snapshot relay end to end):

```bash
node server/smoke-test.mjs
```

## Controls

| Input | Action |
|---|---|
| `W A S D` | Move (wobbly) |
| Mouse click / `J` | Punch (swings equipped weapon) |
| `Q` / `K` | Heavy kick |
| `E` (hold) | Grab fighter / prop · tap near a weapon to equip it |
| `R` | Throw whatever you're holding — fighter, cart, can… |
| `Space` | Jump · climb from a ledge cling |
| `Shift` | Block (hold) |
| `F` or double-tap `WASD` | Dodge dash |
| Right-drag / wheel | Orbit camera / zoom |
| `Esc` / `P` | Pause |
| `E` while falling at an edge | **Ledge cling** — `Space` to climb back |

Grabbed? **Mash buttons to struggle free**, or punch out when your holder is
spent (counter-grab). Carrying a teammate heals them and can rescue them from
danger. On touch devices: virtual stick + Punch/Kick/Jump/Grab/Throw/Block.

## What's inside

- **5 modes:** Free-For-All · Team Chaos · King of the Hill (moving ring) ·
  Carry the Idiot · Friendship Ender (backstab your partner for triple points)
- **6 arenas:** Crane Chaos (construction rooftop) · Aisle of Pain
  (supermarket) · Giant Kitchen (hot stove!) · Pirate Plank · Sky-High
  Showdown · Toy Room Tantrum — destructible crates/barrels, movable props,
  hazards (ice, hot burner, bounce pad)
- **Random events every ~30s:** low gravity, earthquake, slippery floors,
  rising water, shrink-everyone, giant hand slams, player clones
- **Weapons/props:** frying pan, big hammer, rubber chicken (it squeaks),
  traffic cone, trash lid, plank, bat — plus grabbable/throwable shopping
  carts, trash cans, crates and barrels
- **Combat feel:** hitstop, screen shake, impact bursts/rings, KO stars,
  procedural flail/walk/punch/kick/grab animations, synthesized WebAudio SFX
  and a funky little music loop (no audio assets)
- **Meta:** character customisation (name/colour/hats), coin shop, career
  stats, local + global-style leaderboards, settings (sound/music/shake/quality)
- **Multiplayer:** Node `ws` lobby server (rooms, invite codes, ready states,
  team config) + **host-authoritative** Rapier simulation. Guests send inputs
  at ~30 Hz, host streams snapshots at 10 Hz (`getSnapshot`), guests
  interpolate with a ~100 ms delay buffer. Host also simulates bots filling
  empty slots and remote humans through the same physics path as local play.

## Tech / architecture

- `src/game/engine.ts` — game engine: match state machine, Rapier world
  (one persistent world, bodies swapped per match), combat/grab/throw rules,
  bots, modes, events, snapshots/interpolation, procedural posing, particles
- `src/game/characters.ts` — stylised character + weapon factories (cached geometry)
- `src/game/arenas.ts` — six themed arena builders + prop/hazard placement
- `src/game/audio.ts` — fully synthesized SFX/music via WebAudio
- `src/game/net.ts` — WebSocket room client
- `src/App.tsx` — React shell: menu (live bot attract match behind it), lobby,
  customise/shop/leaderboards/settings, HUD, pause, results podium, touch controls
- `server/server.mjs` — room registry + input/snapshot relay (stateless physics-free relay)
- `server/smoke-test.mjs` — automated multiplayer relay checks

Perf notes: one directional shadow light, cached/shared geometries, ~90 draw
calls / ~13k triangles in a live match, pixel-ratio capped at 1.75. A frame
watchdog keeps physics advancing in background/occluded tabs where RAF is
throttled to zero.

## Honest limitations

- Multiplayer is host-authoritative: the host needs a decent connection/CPU,
  and if the host leaves the match ends (the server promotes a new host for
  the lobby). Guests render interpolated snapshots rather than running their
  own prediction physics — standard for physics party games at this scale.
- No account system / matchmaking queue: private rooms via invite codes,
  plus the bundled `ws://127.0.0.1:8787` server URL is configurable in Settings
  for LAN/VPS play. Leaderboards mix your local career stats with house legends.
- Ragdoll is a hybrid: capsule physics bodies + procedurally posed articulated
  meshes (flail, sprawl, struggle), rather than per-limb joint chains — chosen
  for stability and laptop performance. Grabbing is part-targeted (torso) with
  full struggle/counter-grab/throw rules.

## Development notes (bugs that bit, fixed)

- *Second Rapier `World` corrupts body handles* (“memory access out of
  bounds” every tick): the engine now creates **one** persistent world and
  removes/recreates bodies per match.
- *RAF never fires in occluded tabs* → frozen physics: watchdog drives
  catch-up frames when RAF stalls.
- *Events firing instantly in later matches* (absolute vs relative timers):
  event scheduling is now relative to match start.
