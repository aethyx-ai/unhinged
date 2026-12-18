# UNHINGED — progress log

## Intent
Gang Beasts ragdoll chaos × God of War hit weight × TABS party madness.
2–8 players, grab/throw/52-pickup combat, 5 modes, 6 arenas, random events,
bots offline + host-authoritative online rooms, React shell UI.

## Design brief (one-liner)
Player promise: "every match produces a clip you'd send a friend."
Core loop: brawl → build KO meter → launch rivals off the arena / into props →
score → events escalate chaos → podium + coins → rematch.

## Done
- [x] Engine: persistent Rapier world, capsule fighters + articulated procedural
      posing, punch/kick/block/dodge, grab-hold-struggle-countergrab-throw,
      weapon equip/throw/durability, destructible crates/barrels, ledge cling,
      carry-heal rescue, thrown-body bowling collisions
- [x] Bots with personalities (edge-play throws, weapon seeking, blocking, mistakes by skill)
- [x] 5 modes, 6 arenas with hazards/backgrounds, 7 random events, clones, giant hand
- [x] Menu attract match (bots fighting behind UI), lobby, customize, shop,
      leaderboards, settings, how-to, HUD (scoreboard/hearts/stamina/KO meter/
      weapon slot/event banner/kill toasts), pause, results podium, touch controls
- [x] Persistence: profile/coins/hats/stats in localStorage; synthesized audio
- [x] Online: ws lobby server (rooms/codes/ready/teams), host-authoritative
      simulation, guest input pump 30 Hz, snapshots 10 Hz + interpolation,
      bot fill, guest results relay

## Verified (browser, live)
- Menu boots, zero console errors; demo bots move/fight (hp loss observed)
- Full match via UI: WASD movement, grab + break-free toast, timer/scoreboard live
- All 6 arenas + 5 modes run error-free; all 7 events trigger/restore correctly
- Match end → results podium; coins banked
- Canvas pixels: non-blank, ~13k tris, ~88 calls
- Online: two tabs — room KBZYN, guest joined, host start, guest streamed
  snapshots with moving players + synced timer, zero errors on both tabs
- `node server/smoke-test.mjs`: 8/8 relay checks pass

## Bugs found & fixed
1. Second Rapier World corrupted handles (wasm OOB every tick) → one persistent world, body swaps.
2. RAF throttled to zero in occluded tabs froze physics → watchdog catch-up frames.
3. Event timer used absolute time → immediate events in later matches; now relative.
4. Rapier 0.14 Ray constructor arity; settings field name mismatch (TS caught).

## Remaining / known limits
- Host-authoritative online (host exit ends match); guest interp delay ~100 ms.
- No accounts/matchmaking; invite-code rooms only. Leaderboard mixes local career + house legends.
- Screenshots unavailable in agent browser (needs visible desktop window) — verified via canvas pixel sampling instead.
