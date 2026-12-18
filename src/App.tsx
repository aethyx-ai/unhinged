import { useCallback, useEffect, useRef, useState } from 'react';
import { Game, botName, type HudState, type MatchResult, type ModeId, type PlayerCfg } from './game/engine';
import { ARENAS } from './game/arenas';
import { PALETTE, PALETTE_CSS } from './game/characters';
import { sfx } from './game/audio';
import { NetClient, type RoomState } from './game/net';

type Screen = 'menu' | 'customize' | 'shop' | 'leaderboards' | 'settings' | 'howto' | 'lobbyLocal' | 'lobbyOnline' | 'game' | 'results' | 'pause';
interface Profile { name: string; colorIdx: number; hat: string; coins: number; unlocked: string[]; stats: { played: number; wins: number; kos: number; bestScore: number }; muted: boolean; music: boolean; shake: boolean; quality: string; }
const DEFAULT_PROFILE: Profile = { name: 'you', colorIdx: 0, hat: 'crown', coins: 250, unlocked: ['crown', 'none'], stats: { played: 0, wins: 0, kos: 0, bestScore: 0 }, muted: false, music: true, shake: true, quality: 'auto' };
function loadProfile(): Profile {
  try { const raw = localStorage.getItem('unhinged-profile'); if (raw) return { ...DEFAULT_PROFILE, ...JSON.parse(raw) }; } catch { /* */ }
  return { ...DEFAULT_PROFILE };
}
const HATS = [
  { id: 'none', name: 'Bald & Brave', price: 0, icon: '🫥' },
  { id: 'crown', name: 'King Crown', price: 0, icon: '👑' },
  { id: 'cone', name: 'Traffic Cone', price: 100, icon: '🚧' },
  { id: 'cap', name: 'Backwards Cap', price: 150, icon: '🧢' },
  { id: 'party', name: 'Party Hat', price: 200, icon: '🎉' },
  { id: 'mohawk', name: 'Pink Mohawk', price: 250, icon: '🦔' },
  { id: 'horns', name: 'Demon Horns', price: 300, icon: '😈' },
  { id: 'halo', name: 'Angel Halo', price: 500, icon: '😇' },
];
const MODES: { id: ModeId; name: string; icon: string; desc: string }[] = [
  { id: 'ffa', name: 'Free-For-All', icon: '👊', desc: 'Every bean for themselves. KO rivals, ring them out. Most points wins. First to 12.' },
  { id: 'teams', name: 'Team Chaos', icon: '🤼', desc: '2 teams, total mayhem. Carry your buddy when they are KO\'d to heal them. Team score wins.' },
  { id: 'hill', name: 'King of the Hill', icon: '👑', desc: 'Stand in the golden ring to score. It MOVES. Shove everyone else out. First to 60.' },
  { id: 'idiot', name: 'Carry the Idiot', icon: '🏃', desc: 'One cursed player wears the crown and flops about. Grab them and carry them into the center ring!' },
  { id: 'friendship', name: 'Friendship Ender', icon: '💔', desc: 'Teams of 2... but backstabbing your own partner pays TRIPLE. Loyalty is a liability.' },
];
const WEAPON_ICONS: Record<string, string> = { pan: '🍳', hammer: '🔨', chicken: '🐔', cone: '🚧', lid: '🛎️', plank: '🪵', bat: '🏏', cart: '🛒', can: '🗑️', crate: '📦', barrel: '🛢️' };
const FAKE_LB = [
  { name: 'BroccoliBoi', score: 12480, wins: 41 }, { name: 'SigmaChad', score: 11230, wins: 38 }, { name: 'Toasty', score: 10410, wins: 33 },
  { name: 'NoScopeNana', score: 9210, wins: 29 }, { name: 'Sir Flailsalot', score: 8740, wins: 26 }, { name: 'Rizzler', score: 7905, wins: 22 },
  { name: 'PixelMan', score: 7010, wins: 19 }, { name: 'Wobbles', score: 5980, wins: 15 },
];
const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0 || new URLSearchParams(window.location.search).has('touch'));

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const netRef = useRef<NetClient | null>(null);
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const profileRef = useRef(profile); profileRef.current = profile;
  const [screen, setScreen] = useState<Screen>('menu');
  const screenRef = useRef(screen); screenRef.current = screen;
  const [hud, setHud] = useState<HudState | null>(null);
  const [banner, setBanner] = useState<{ t: string; s?: string; key: number } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [coinsEarned, setCoinsEarned] = useState(0);
  // local lobby choices
  const [mode, setMode] = useState<ModeId>('ffa');
  const [arenaId, setArenaId] = useState('construction');
  const [playerCount, setPlayerCount] = useState(6);
  const [duration, setDuration] = useState(180);
  const [joinCode, setJoinCode] = useState('');
  const [serverUrl, setServerUrl] = useState(() => {
    const saved = localStorage.getItem('unhinged-server');
    if (saved) return saved;
    // Deployed behind the bundled server (same origin): talk WebSocket to ourselves.
    if (window.location.hostname !== '127.0.0.1' && window.location.hostname !== 'localhost') {
      return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;
    }
    return 'ws://127.0.0.1:8787';
  });
  const [netError, setNetError] = useState('');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [ready, setReady] = useState(false);
  const [fillBots, setFillBots] = useState(true);
  const [lastSetup, setLastSetup] = useState<{ mode: ModeId; arenaId: string; players: PlayerCfg[]; duration: number } | null>(null);
  const [partnerNotice, setPartnerNotice] = useState('');
  const [engineError, setEngineError] = useState(false);
  const toastId = useRef(1);
  const setupRef = useRef(lastSetup); setupRef.current = lastSetup;

  const saveProfile = useCallback((p: Profile) => { setProfile(p); profileRef.current = p; try { localStorage.setItem('unhinged-profile', JSON.stringify(p)); } catch { /* */ } sfx.setMuted(p.muted); sfx.musicOn = p.music; }, []);
  const patchProfile = useCallback((patch: Partial<Profile>) => saveProfile({ ...profileRef.current, ...patch }), [saveProfile]);

  const pushToast = useCallback((text: string) => {
    const id = toastId.current++;
    setToasts(ts => [...ts.slice(-4), { id, text }]);
    window.setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 3400);
  }, []);
  const showBanner = useCallback((t: string, s?: string) => {
    setBanner({ t, s, key: Date.now() + Math.random() });
    window.setTimeout(() => setBanner(b => (b && Date.now() - b.key > 2400 ? null : b)), 2700);
  }, []);

  const startDemo = useCallback((g: Game, p: Profile) => {
    const players: PlayerCfg[] = [
      { id: 'local', name: p.name || 'you', color: PALETTE[p.colorIdx % PALETTE.length], hat: p.hat, team: 0, isBot: true },
      ...Array.from({ length: 5 }, (_, i) => ({ id: 'demo-' + i, name: botName(i), color: PALETTE[(i + 2) % PALETTE.length], hat: ['crown', 'cap', 'cone', 'mohawk', 'none'][i % 5], team: i % 2, isBot: true })),
    ];
    g.setLocalId('local');
    g.startMatch({ mode: 'ffa', arenaId: 'construction', players, duration: 9999, demo: true, localId: 'local' });
  }, []);

  // engine boot
  useEffect(() => {
    const mount = mountRef.current; if (!mount) return;
    const game = new Game(mount, {
      onHud: (h) => setHud(h),
      onBanner: (t, s) => { if (screenRef.current === 'game' || screenRef.current === 'pause') showBanner(t, s); },
      onMatchEnd: (r) => {
        setResults(r);
        const me = r.find(x => x.isLocal);
        const won = r[0]?.isLocal;
        const earned = (me ? me.kos * 25 + me.score * 10 : 0) + (won ? 100 : 15);
        setCoinsEarned(earned);
        const p = profileRef.current;
        saveProfile({
          ...p, coins: p.coins + earned,
          stats: { played: p.stats.played + 1, wins: p.stats.wins + (won ? 1 : 0), kos: p.stats.kos + (me?.kos ?? 0), bestScore: Math.max(p.stats.bestScore, me?.score ?? 0) },
        });
        setScreen('results');
      },
      onToast: (t) => { if (screenRef.current === 'game') pushToast(t); },
    });
    gameRef.current = game;
    (window as any).__unhinged = game;
    game.settings.screenShake = profileRef.current.shake;
    game.settings.quality = profileRef.current.quality;
    let cancelled = false;
    (async () => {
      try {
        await game.init();
        if (cancelled) return;
        sfx.setMuted(profileRef.current.muted); sfx.musicOn = profileRef.current.music;
        startDemo(game, profileRef.current);
      } catch (e) {
        console.error('Engine failed to start', e);
        setEngineError(true);
      }
    })();
    return () => { cancelled = true; game.destroy(); gameRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // multiplayer net wiring
  useEffect(() => {
    const net = new NetClient();
    netRef.current = net;
    net.onRoom = (r) => { setRoom(r); };
    net.onError = (m) => { setNetError(m); pushToast(m); };
    net.onStarted = (r) => {
      setRoom(r);
      const g = gameRef.current; if (!g) return;
      sfx.click();
      const isHost = r.hostId === net.myId;
      const specs = r.players.map(p => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, team: p.team }));
      if (isHost) {
        const players: PlayerCfg[] = r.players.map(p => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, team: p.team, isBot: false, isLocal: p.id === net.myId }));
        if (fillBots) {
          let idx = 0;
          while (players.length < Math.max(2, Math.min(8, r.players.length + 2))) {
            const name = botName(idx++);
            players.push({ id: 'bot-' + name + '-' + idx, name, color: PALETTE[(idx + 3) % PALETTE.length], hat: ['cap', 'cone', 'none', 'party'][idx % 4], team: (r.mode === 'teams' || r.mode === 'friendship') ? idx % 2 : 0, isBot: true });
          }
        }
        if ((r.mode === 'teams' || r.mode === 'friendship') && players.length >= 2) {
          players.forEach((pl, i) => { pl.team = i % 2; });
        }
        g.onSnapshot = (snap) => net.send({ t: 'snapshot', snap });
        g.setLocalId(net.myId);
        g.startMatch({ mode: r.mode as ModeId, arenaId: r.arena, players: players.length >= 2 ? players : [...players, { id: 'bot-fill', name: 'Toasty', color: PALETTE[2], hat: 'none', team: 1, isBot: true }], duration: r.duration, isHost: true, localId: net.myId });
        setLastSetup({ mode: r.mode as ModeId, arenaId: r.arena, players, duration: r.duration });
      } else {
        g.onSnapshot = null;
        g.setLocalId(net.myId);
        g.startMatch({ mode: r.mode as ModeId, arenaId: r.arena, players: [{ id: net.myId, name: profileRef.current.name, color: PALETTE[profileRef.current.colorIdx], hat: profileRef.current.hat, team: 0, isLocal: true }], duration: r.duration, remote: true, localId: net.myId });
        setLastSetup({ mode: r.mode as ModeId, arenaId: r.arena, players: specs.map(s => ({ ...s })), duration: r.duration });
      }
      sfx.startMusic();
      setScreen('game');
    };
    net.onSnapshot = (snap) => { gameRef.current?.applySnapshot(snap); if (snap?.state === 'ended') { /* results come via snapshot? host sends end separately below */ } };
    net.onInput = (from, input) => gameRef.current?.setRemoteInput(from, input);
    net.onClose = () => { if (screenRef.current === 'game') pushToast('⚠️ Server disconnected — you are now spectating a frozen legend.'); };
    return () => net.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillBots]);

  // guest input pump
  useEffect(() => {
    if (screen !== 'game') return;
    let alive = true;
    const id = window.setInterval(() => {
      if (!alive) return;
      const net = netRef.current, g = gameRef.current;
      if (!net || !g || !net.connected) return;
      if (room && room.hostId === net.myId) return; // host reads keyboard directly in engine
      const pkt = g.getLocalPacket();
      net.send({ t: 'input', input: pkt });
    }, 33);
    return () => { alive = false; clearInterval(id); };
  }, [screen, room?.hostId]);

  // host -> guests match-end relay detector: poll results via hud state
  useEffect(() => {
    if (screen !== 'game') return;
    const id = window.setInterval(() => {
      // guest: if engine state ended, guests were already notified by host snapshot banner; results screen handled locally from hud? 
    }, 500);
    return () => clearInterval(id);
  }, [screen]);

  const goMenu = useCallback(() => {
    sfx.click(); sfx.stopMusic();
    const g = gameRef.current;
    setScreen('menu'); setHud(null); setResults([]);
    if (g) { g.onSnapshot = null; startDemo(g, profileRef.current); }
  }, [startDemo]);

  const startLocalMatch = useCallback(() => {
    const g = gameRef.current; if (!g) return;
    sfx.ensure(); sfx.click();
    const p = profileRef.current;
    const players: PlayerCfg[] = [{ id: 'local', name: p.name || 'you', color: PALETTE[p.colorIdx], hat: p.hat, team: 0, isLocal: true }];
    for (let i = 1; i < playerCount; i++) {
      players.push({ id: 'bot-' + i, name: botName(i - 1), color: PALETTE[(i + 1) % PALETTE.length], hat: ['crown', 'cap', 'cone', 'mohawk', 'none', 'horns'][i % 6], team: (mode === 'teams' || mode === 'friendship') ? i % 2 : 0, isBot: true });
    }
    if (mode === 'teams' || mode === 'friendship') players.forEach((pl, i) => { pl.team = i % 2; });
    if (mode === 'friendship') setPartnerNotice(`Your partner is ${players[1]?.name ?? 'nobody'}... for now. 💔`);
    g.setLocalId('local');
    g.startMatch({ mode, arenaId, players, duration, localId: 'local' });
    setLastSetup({ mode, arenaId, players, duration });
    sfx.startMusic();
    setScreen('game');
  }, [mode, arenaId, playerCount, duration]);

  const createOnline = () => {
    const net = netRef.current; if (!net) return;
    sfx.ensure(); sfx.click();
    setNetError(''); localStorage.setItem('unhinged-server', serverUrl); net.url = serverUrl;
    const p = profileRef.current;
    net.connect(serverUrl);
    window.setTimeout(() => {
      net.send({ t: 'create_room', name: p.name || 'you', color: PALETTE[p.colorIdx], hat: p.hat });
      setScreen('lobbyOnline');
    }, 350);
  };
  const joinOnline = (code: string) => {
    const net = netRef.current; if (!net) return;
    sfx.ensure(); sfx.click();
    setNetError(''); localStorage.setItem('unhinged-server', serverUrl); net.url = serverUrl;
    const p = profileRef.current;
    net.connect(serverUrl);
    window.setTimeout(() => {
      net.send({ t: 'join_room', code: code.toUpperCase(), name: p.name || 'you', color: PALETTE[p.colorIdx], hat: p.hat });
      setScreen('lobbyOnline');
    }, 350);
  };

  const leaveRoom = () => {
    netRef.current?.send({ t: 'leave' });
    netRef.current?.disconnect();
    setRoom(null); setReady(false);
    goMenu();
  };

  const togglePause = useCallback((v?: boolean) => {
    const g = gameRef.current; if (!g) return;
    const next = v ?? screenRef.current !== 'pause';
    g.setPaused(next);
    if (next) setScreen('pause'); else if (screenRef.current === 'pause') setScreen('game');
    sfx.click();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (screenRef.current === 'game') togglePause(true);
        else if (screenRef.current === 'pause') togglePause(false);
      }
      if (e.code === 'Enter' && screenRef.current === 'menu') startLocalMatch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePause, startLocalMatch]);

  useEffect(() => {
    const onVis = () => { if (document.hidden && screenRef.current === 'game') togglePause(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [togglePause]);

  const fmtTime = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
  const myName = profile.name || 'you';
  const equippedHat = HATS.find(h => h.id === profile.hat) ?? HATS[1];

  const crumbBtn = (label: string, icon: string, to: Screen, cls = 'dark') => (
    <button key={label} className={`btn-brush ${cls}`} onClick={() => { sfx.ensure(); sfx.click(); setScreen(to); }}>
      <span aria-hidden>{icon}</span> {label}
    </button>
  );

  return (
    <div className="app">
      <div id="game-canvas" ref={mountRef} />
      {engineError && (
        <div className="modal-dim" style={{ zIndex: 60 }}>
          <div className="panel-dark" style={{ textAlign: 'center', maxWidth: 440 }}>
            <h1 style={{ fontFamily: 'Impact, sans-serif', fontSize: 36, margin: '4px 0' }}>⚠️ GRAPHICS UNAVAILABLE</h1>
            <p className="small-note">Your browser could not start WebGL, so UNHINGED cannot render. This usually means hardware acceleration is fully blocked. Try: enabling “Use hardware acceleration” in your browser settings, updating your graphics drivers, or using a recent Chrome/Safari/Edge/Firefox. Low-end devices without hardware acceleration are otherwise supported automatically (Settings → Quality: Auto/Low).</p>
            <button className="btn-brush yellow mt" style={{ width: 'auto' }} onClick={() => window.location.reload()}>↻ RETRY</button>
          </div>
        </div>
      )}

      {/* ---------- MENU ---------- */}
      {screen === 'menu' && (
        <div className="menu-wrap">
          <div className="menu-left">
            <div>
              <div className="title-logo"><span className="crown">👑</span>UNHINGED</div>
              <div><span className="tagline">No rules. No dignity. No survivors.</span></div>
            </div>
            <div className="menu-btns">
              <button className="btn-brush yellow" onClick={() => { sfx.ensure(); sfx.click(); setScreen('lobbyLocal'); }}>
                <span aria-hidden>▶</span> PLAY
              </button>
              {crumbBtn('Online Lobby', '🌐', 'lobbyOnline')}
              {crumbBtn('Customize', '👕', 'customize')}
              {crumbBtn('Shop', '🛒', 'shop')}
              {crumbBtn('Leaderboards', '🏆', 'leaderboards')}
              {crumbBtn('Settings', '⚙️', 'settings')}
              {crumbBtn('How to Play', '❓', 'howto')}
            </div>
            <div className="panel-dark join-box">
              <div className="kicker">👥 Join a friend</div>
              <div className="join-row">
                <input className="txt-input" placeholder="Enter invite code..." value={joinCode} maxLength={6} onChange={e => setJoinCode(e.target.value.toUpperCase())} onKeyDown={e => { if (e.key === 'Enter' && joinCode.trim()) joinOnline(joinCode.trim()); }} />
                <button className="chip on" disabled={!joinCode.trim()} onClick={() => joinOnline(joinCode.trim())}>JOIN</button>
              </div>
              <div className="row-flex mt">
                <button className="chip" onClick={createOnline}>Create private room</button>
                <span className="small-note">🪙 {profile.coins} coins · {profile.stats.wins} wins</span>
              </div>
              {netError && <div className="err mt">{netError}</div>}
            </div>
          </div>
          <div className="version-tag">UNHINGED v1.0 · local bots always available · online needs the lobby server running beside the game (npm run dev:server)<br />2–8 players · grab · yeet · betray</div>
        </div>
      )}

      {/* ---------- CUSTOMIZE ---------- */}
      {screen === 'customize' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">👕 Character</div>
            <h1>CUSTOMIZE YOUR IDIOT</h1>
            <p className="small-note">Name, color and hat save instantly and appear in every match. The chaotic legend behind you in the menu is wearing your current look.</p>
            <div className="row-flex mt">
              <div className="avatar-preview" style={{ background: PALETTE_CSS[profile.colorIdx % PALETTE_CSS.length] }}>
                <span>{equippedHat.icon}</span>
              </div>
              <div>
                <div className="kicker">Fighter name</div>
                <input className="txt-input" value={profile.name} maxLength={18} onChange={e => patchProfile({ name: e.target.value })} placeholder="you" />
                <div className="kicker mt">Suit color</div>
                <div className="slot-row">
                  {PALETTE_CSS.map((css, i) => (
                    <button key={css} className={`swatch ${profile.colorIdx === i ? 'sel' : ''}`} style={{ background: css }} aria-label={`Color ${i + 1}`} onClick={() => { patchProfile({ colorIdx: i }); sfx.ding(); }} />
                  ))}
                </div>
              </div>
            </div>
            <div className="kicker mt">Hat (owned)</div>
            <div className="slot-row mt">
              {HATS.filter(h => profile.unlocked.includes(h.id)).map(h => (
                <button key={h.id} className={`chip hat-chip ${profile.hat === h.id ? 'on' : ''}`} onClick={() => { patchProfile({ hat: h.id }); sfx.click(); }}>{h.icon} {h.name}</button>
              ))}
            </div>
            <div className="row-flex mt">
              <button className="btn-brush yellow" style={{ width: 'auto' }} onClick={() => { sfx.click(); const g = gameRef.current; if (g) startDemo(g, profileRef.current); setScreen('menu'); }}>DONE</button>
              <button className="btn-brush ghost" style={{ width: 'auto' }} onClick={() => setScreen('shop')}>🛒 Get more hats</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- SHOP ---------- */}
      {screen === 'shop' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">🛒 Shop</div>
            <h1>HAT EMPORIUM · 🪙 {profile.coins}</h1>
            <p className="small-note">Earn coins by winning matches, landing KOs and yeeting people into the void. Prices are unhinged, hats are mandatory.</p>
            <div className="card-grid">
              {HATS.map(h => {
                const owned = profile.unlocked.includes(h.id);
                const equipped = profile.hat === h.id;
                return (
                  <button key={h.id} className={`pick-card ${equipped ? 'sel' : ''}`} onClick={() => {
                    if (equipped) return;
                    if (owned) { patchProfile({ hat: h.id }); sfx.ding(); return; }
                    if (profile.coins >= h.price) { saveProfile({ ...profileRef.current, coins: profileRef.current.coins - h.price, unlocked: [...profileRef.current.unlocked, h.id], hat: h.id }); sfx.victory(); pushToast(`🎉 Unlocked ${h.name}!`); }
                    else { sfx.defeat(); pushToast(`Need ${h.price - profile.coins} more coins — go commit some friendly violence.`); }
                  }}>
                    <span className="big">{h.icon}</span><b>{h.name}</b>
                    <span>{owned ? (equipped ? 'EQUIPPED ✓' : 'Owned — tap to equip') : `🪙 ${h.price}`}</span>
                  </button>
                );
              })}
            </div>
            <button className="btn-brush dark" style={{ width: 'auto' }} onClick={() => { sfx.click(); setScreen('menu'); }}>← BACK</button>
          </div>
        </div>
      )}

      {/* ---------- LEADERBOARDS ---------- */}
      {screen === 'leaderboards' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">🏆 Hall of shame & glory</div>
            <h1>LEADERBOARDS</h1>
            <table className="lb"><thead><tr><th>#</th><th>Fighter</th><th>Wins</th><th>Score</th></tr></thead>
              <tbody>
                {[...FAKE_LB, { name: myName + ' (you)', score: profile.stats.bestScore * 90 + profile.stats.kos * 40, wins: profile.stats.wins }].sort((a, b) => b.score - a.score).map((r, i) => (
                  <tr key={r.name} className={r.name.includes('(you)') ? 'me' : ''}><td>{i === 0 ? <span className="rank-crown">👑 1</span> : i + 1}</td><td>{r.name}</td><td>{r.wins}</td><td>{r.score.toLocaleString()}</td></tr>
                ))}
              </tbody></table>
            <p className="small-note mt">Your career: {profile.stats.played} matches · {profile.stats.wins} wins · {profile.stats.kos} KOs · best score {profile.stats.bestScore}. The legends above are permanently online and permanently unhinged.</p>
            <button className="btn-brush dark mt" style={{ width: 'auto' }} onClick={() => { sfx.click(); setScreen('menu'); }}>← BACK</button>
          </div>
        </div>
      )}

      {/* ---------- SETTINGS ---------- */}
      {screen === 'settings' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">⚙️ Settings</div>
            <h1>SETTINGS</h1>
            <div className="row-flex mt">
              <button className={`chip ${!profile.muted ? 'on' : ''}`} onClick={() => { const m = !profile.muted; patchProfile({ muted: m }); sfx.setMuted(m); }}>{profile.muted ? '🔇 Sound: OFF' : '🔊 Sound: ON'}</button>
              <button className={`chip ${profile.music ? 'on' : ''}`} onClick={() => { const m = !profile.music; patchProfile({ music: m }); sfx.musicOn = m; if (m) sfx.startMusic(); else sfx.stopMusic(); }}>{profile.music ? '🎵 Music: ON' : '🎵 Music: OFF'}</button>
              <button className={`chip ${profile.shake ? 'on' : ''}`} onClick={() => { const sh = !profile.shake; patchProfile({ shake: sh }); if (gameRef.current) gameRef.current.settings.screenShake = sh; }}>{profile.shake ? '📳 Screen shake: ON' : '📳 Screen shake: OFF'}</button>
            </div>
            <div className="kicker mt">Quality</div>
            <div className="slot-row">
              {[['auto', 'Auto (recommended)'], ['low', 'Low — potato mode'], ['high', 'High — pretty']].map(([q, label]) => <button key={q} className={`chip ${profile.quality === q ? 'on' : ''}`} onClick={() => { patchProfile({ quality: q }); gameRef.current?.setQuality(q); }}>{label}</button>)}
            </div>
            <p className="small-note mt">Auto detects your device: phones, integrated graphics, and computers **without hardware acceleration** automatically get capped resolution, no MSAA, lighter shadows and adaptive scaling so the game stays smooth. Low forces that mode everywhere; High forces full effects.</p>
            <div className="kicker mt">Online server URL (for private rooms / LAN)</div>
            <div className="join-row" style={{ maxWidth: 520 }}>
              <input className="txt-input" style={{ flex: 1 }} value={serverUrl} onChange={e => setServerUrl(e.target.value)} placeholder="ws://127.0.0.1:8787" />
              <button className="chip on" onClick={() => { localStorage.setItem('unhinged-server', serverUrl); if (netRef.current) netRef.current.url = serverUrl; sfx.ding(); pushToast('Server URL saved'); }}>SAVE</button>
            </div>
            <p className="small-note mt">Default points at the bundled lobby server. To play online, run <b>npm run dev:server</b> in the game folder, then share the room code. Everyone must use the same server URL.</p>
            <div className="row-flex mt">
              <button className="btn-brush dark" style={{ width: 'auto' }} onClick={() => { sfx.click(); setScreen('menu'); }}>← BACK</button>
              <button className="chip" onClick={() => { if (confirm('Reset coins, hats and stats?')) saveProfile({ ...DEFAULT_PROFILE, name: profile.name }); }}>Reset progress</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- HOW TO ---------- */}
      {screen === 'howto' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">❓ Field manual</div>
            <h1>HOW TO BE UNHINGED</h1>
            <table className="lb"><tbody>
              <tr><td><b>W A S D</b></td><td>Move (wobbly, as nature intended)</td></tr>
              <tr><td><b>Mouse / J</b></td><td>Punch — or swing your weapon</td></tr>
              <tr><td><b>Q / K</b></td><td>Heavy kick. Launches people into next week</td></tr>
              <tr><td><b>E (hold)</b></td><td>Grab a fighter, a body part, or almost any prop. Tap near a weapon to pick it up</td></tr>
              <tr><td><b>R</b></td><td>YEET whatever you are holding (fighter, cart, trash can...)</td></tr>
              <tr><td><b>Space</b></td><td>Jump / climb back from a ledge cling</td></tr>
              <tr><td><b>Shift</b></td><td>Block (hold)</td></tr>
              <tr><td><b>F or double-tap WASD</b></td><td>Dodge dash</td></tr>
              <tr><td><b>Right-drag / wheel</b></td><td>Orbit camera / zoom</td></tr>
              <tr><td><b>E while falling at an edge</b></td><td>Cling to the ledge! Mash movement / punch to struggle free when grabbed</td></tr>
              <tr><td><b>📱 Touch</b></td><td>Left stick moves (push gently to walk, fully to run), buttons for Punch/Kick/Grab/Throw/Block/Dodge/Jump, swipe the arena to orbit the camera, pinch to zoom. Rotate to landscape for the full view.</td></tr>
            </tbody></table>
            <p className="small-note mt">When grabbed, mash buttons to break free — or counter-grab a tired holder. KOs fill the red meter; ring-outs score big. Random arena events (low gravity, earthquakes, giant hands, clones...) strike every ~30s. Friendship is optional.</p>
            <button className="btn-brush dark mt" style={{ width: 'auto' }} onClick={() => { sfx.click(); setScreen('menu'); }}>← BACK</button>
          </div>
        </div>
      )}

      {/* ---------- LOCAL LOBBY ---------- */}
      {screen === 'lobbyLocal' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">▶ Play (with bots · instant chaos)</div>
            <h1>PRE-MATCH LOBBY</h1>
            <div className="kicker">Mode</div>
            <div className="card-grid">
              {MODES.map(m => <button key={m.id} className={`pick-card ${mode === m.id ? 'sel' : ''}`} onClick={() => { setMode(m.id); sfx.click(); }}><span className="big">{m.icon}</span><b>{m.name}</b><span>{m.desc}</span></button>)}
            </div>
            <div className="kicker">Arena</div>
            <div className="card-grid">
              {ARENAS.map(a => <button key={a.id} className={`pick-card ${arenaId === a.id ? 'sel' : ''}`} onClick={() => { setArenaId(a.id); sfx.click(); }}><b>📍 {a.name}</b><span>{a.blurb}</span></button>)}
            </div>
            <div className="row-flex">
              <div><div className="kicker">Fighters (2–8)</div>
                <div className="slot-row">{[2, 3, 4, 5, 6, 7, 8].map(n => <button key={n} className={`chip ${playerCount === n ? 'on' : ''}`} onClick={() => setPlayerCount(n)}>{n}</button>)}</div></div>
              <div><div className="kicker">Match length</div>
                <div className="slot-row">{[[120, '2 min'], [180, '3 min'], [300, '5 min']].map(([v, l]) => <button key={v as number} className={`chip ${duration === v ? 'on' : ''}`} onClick={() => setDuration(v as number)}>{l}</button>)}</div></div>
            </div>
            <p className="small-note mt">You + {playerCount - 1} bots ({botName(0)}, {botName(1)}, {botName(2)}… their personalities are “violent”). Want real humans? Use <b>Online Lobby</b> from the menu — create a room, share the code.</p>
            <div className="row-flex mt">
              <button className="btn-brush yellow" style={{ width: 'auto' }} onClick={startLocalMatch}>▶ START MATCH</button>
              <button className="btn-brush ghost" style={{ width: 'auto' }} onClick={() => setScreen('menu')}>← BACK</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- ONLINE LOBBY ---------- */}
      {screen === 'lobbyOnline' && (
        <div className="screen-dim">
          <div className="screen-card panel-dark">
            <div className="kicker">🌐 Online lobby · host-authoritative physics</div>
            <h1>{room ? 'ROOM ' + room.code : 'ONLINE LOBBY'}</h1>
            {room && <div className="row-flex mb"><span className="code-big">{room.code}</span><button className="chip on" onClick={() => { navigator.clipboard?.writeText(room.code); pushToast('Invite code copied!'); sfx.ding(); }}>COPY CODE</button><span className="small-note">Friends: menu → enter this code under “Join a friend”.</span></div>}
            {!room && <>
              <p className="small-note">Needs the lobby server running (<b>npm run dev:server</b>). It relays room codes and packets; the host's browser runs the physics and streams snapshots (20 Hz, interpolated on guests) — inputs go guest → server → host every 33 ms.</p>
              <div className="join-row" style={{ maxWidth: 560 }}>
                <input className="txt-input" placeholder="Server URL" value={serverUrl} onChange={e => setServerUrl(e.target.value)} />
              </div>
              <div className="row-flex mt">
                <button className="btn-brush purple" style={{ width: 'auto' }} onClick={createOnline}>CREATE ROOM</button>
                <input className="txt-input" placeholder="CODE" value={joinCode} maxLength={6} style={{ width: 110, textTransform: 'uppercase' }} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
                <button className="btn-brush dark" style={{ width: 'auto' }} disabled={!joinCode.trim()} onClick={() => joinOnline(joinCode.trim())}>JOIN</button>
              </div>
            </>}
            {netError && <div className="err mt">{netError}</div>}
            {room && <>
              <div className="lobby-slots">
                {Array.from({ length: 8 }, (_, i) => {
                  const p = room.players[i];
                  return <div key={i} className={`slot ${p ? 'filled' : ''}`}>{p ? <>
                    <div className="nm" style={{ color: '#' + p.color.toString(16).padStart(6, '0') }}>{p.isHost ? '👑 ' : ''}{p.name}</div>
                    <div className="sub">{p.id === netRef.current?.myId ? 'YOU' : p.isHost ? 'HOST' : 'GUEST'} · Team {p.team + 1} · {p.ready ? '✅ Ready' : '…'}</div>
                  </> : <><div className="nm" style={{ opacity: .5 }}>Empty slot {i + 1}</div><div className="sub">{fillBots ? 'Bot will fill this' : 'Waiting for a human'}</div></>}</div>;
                })}
              </div>
              <div className="kicker mt">Mode (host picks)</div>
              <div className="slot-row">
                {MODES.map(m => <button key={m.id} className={`chip ${room.mode === m.id ? 'on' : ''}`} disabled={room.hostId !== netRef.current?.myId} onClick={() => { setMode(m.id); netRef.current?.send({ t: 'set_config', mode: m.id, arena: room.arena, duration: room.duration }); }}>{m.icon} {m.name}</button>)}
              </div>
              <div className="kicker mt">Arena (host picks)</div>
              <div className="slot-row">
                {ARENAS.map(a => <button key={a.id} className={`chip ${room.arena === a.id ? 'on' : ''}`} disabled={room.hostId !== netRef.current?.myId} onClick={() => { setArenaId(a.id); netRef.current?.send({ t: 'set_config', mode: room.mode, arena: a.id, duration: room.duration }); }}>{a.name}</button>)}
              </div>
              <div className="row-flex mt">
                <button className={`chip ${ready ? 'on' : ''}`} onClick={() => { const r = !ready; setReady(r); netRef.current?.send({ t: 'set_ready', ready: r }); sfx.click(); }}>{ready ? '✅ Ready!' : 'Ready up'}</button>
                <button className={`chip ${fillBots ? 'on' : ''}`} onClick={() => setFillBots(v => !v)}>{fillBots ? '🤖 Bots fill empty slots: ON' : '🤖 Bots fill: OFF'}</button>
                {room.hostId === netRef.current?.myId && <button className="btn-brush yellow" style={{ width: 'auto' }} onClick={() => { sfx.click(); netRef.current?.send({ t: 'start' }); }}>▶ START MATCH</button>}
                <button className="btn-brush ghost" style={{ width: 'auto' }} onClick={leaveRoom}>LEAVE</button>
              </div>
              <p className="small-note mt">Min 2 fighters. If you are the only human, enable bot-fill and the host will seed the arena with legends while friends trickle in. Host leaving = match over (they are the physics brain).</p>
            </>}
            {!room && <button className="btn-brush ghost mt" style={{ width: 'auto' }} onClick={() => setScreen('menu')}>← BACK</button>}
          </div>
        </div>
      )}

      {/* ---------- GAME HUD ---------- */}
      {(screen === 'game' || screen === 'pause') && hud && (
        <div className="hud">
          <div className="hud-tl">
            {hud.players.slice(0, 8).map((p, i) => (
              <div key={p.id} className={`score-row ${p.isLocal ? 'me' : ''}`}>
                <span className="num" style={{ background: p.css }}>{i + 1}</span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i === 0 ? '👑 ' : ''}{p.name}</span>
                <span>{p.score}</span>
              </div>
            ))}
          </div>
          <div className="hud-top">
            <div><span className="mode-pill">{hud.modeName}</span> {partnerNotice && screen === 'game' && mode === 'friendship' ? null : null}</div>
            <div><span className={`timer-pill ${hud.timeLeft <= 15 ? 'low' : ''}`}>{fmtTime(hud.timeLeft)}</span></div>
          </div>
          {hud.eventName && <div className="event-banner">⚡ EVENT: {hud.eventName.toUpperCase()}!<small>{hud.eventText} — embrace the chaos</small></div>}
          <div className="hud-btns">
            <button className="icon-btn" title="Pause (Esc)" onClick={() => togglePause(true)}>⏸</button>
            <button className="icon-btn" title="Toggle sound" onClick={() => { const m = !profileRef.current.muted; patchProfile({ muted: m }); sfx.setMuted(m); }}>{profile.muted ? '🔇' : '🔊'}</button>
          </div>
          <div className="hud-bl">
            <div className="portrait" style={{ background: PALETTE_CSS[profile.colorIdx % PALETTE_CSS.length] }}>
              {hud.local?.state === 'ko' ? '😵' : hud.local?.state === 'grabbed' ? '🆘' : '🥷'}
              <span className="mini-crown">👑</span>
            </div>
            <div>
              <div className="hearts">{Array.from({ length: 5 }, (_, i) => <span key={i} className={(hud.local?.hp ?? 0) > i * 20 ? '' : 'off'}>❤️</span>)}</div>
              <div className="meter stam"><div style={{ width: `${hud.local?.stamina ?? 100}%` }} /></div>
              <div className="meter ko"><div style={{ width: `${hud.local?.ko ?? 0}%` }} /></div>
              <div className="small-note" style={{ textShadow: '0 1px 3px #000' }}>{hud.local?.state === 'ko' ? '😵 KNOCKED OUT — getting up…' : hud.local?.state === 'grabbed' ? '🆘 GRABBED — MASH BUTTONS TO ESCAPE!' : (hud.local?.ko ?? 0) > 65 ? '⚠️ About to be KO\'d!' : ''}</div>
            </div>
          </div>
          <div className="hud-br">
            <div className="weapon-slot">
              <span>1</span>
              <span style={{ position: 'static', fontSize: 40 }}>{hud.local?.weapon ? WEAPON_ICONS[hud.local.weapon] ?? '✊' : '✊'}</span>
              <small>{hud.local?.weapon ? (WEAPON_ICONS[hud.local.weapon] ? hud.local.weapon.toUpperCase() : '') : ''}</small>
            </div>
            {!isTouch && <div className="ctrl-hints">
              <div>Grab <b>E</b></div><div>Punch <b>🖱️</b></div><div>Kick <b>Q</b></div><div>Throw <b>R</b></div><div>Block <b>Shift</b></div><div>Jump <b>Space</b></div>
            </div>}
          </div>
          {isTouch && <div className="rotate-hint">🔄 Rotate your phone — landscape fits the whole arena</div>}
          {banner && <div className="banner-center" key={banner.key}><div className="b1">{banner.t}</div>{banner.s && <div className="b2">{banner.s}</div>}</div>}
          <div className="toasts">{toasts.map(t => <div key={t.id} className="toast">{t.text}</div>)}</div>
          {isTouch && screen === 'game' && <TouchControls gameRef={gameRef} />}
        </div>
      )}

      {/* ---------- PAUSE ---------- */}
      {screen === 'pause' && (
        <div className="modal-dim">
          <div className="panel-dark" style={{ textAlign: 'center', minWidth: 320 }}>
            <h1 style={{ fontFamily: 'Impact, sans-serif', fontSize: 42, margin: '4px 0' }}>PAUSED</h1>
            <p className="small-note">The violence waits for no one. Except now.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', marginTop: 14 }}>
              <button className="btn-brush yellow" style={{ width: 260 }} onClick={() => togglePause(false)}>▶ RESUME</button>
              <button className="btn-brush dark" style={{ width: 260 }} onClick={() => {
                togglePause(false);
                const s = setupRef.current; const g = gameRef.current;
                if (s && g && room && room.hostId === netRef.current?.myId) { /* host rematch handled by re-start below */ }
                if (s && g) { g.startMatch({ mode: s.mode, arenaId: s.arenaId, players: s.players, duration: s.duration, localId: s.players.find(p => p.isLocal)?.id ?? 'local' }); }
                setScreen('game');
              }}>↻ RESTART MATCH</button>
              <button className="btn-brush ghost" style={{ width: 260 }} onClick={() => { sfx.stopMusic(); togglePause(false); if (room) leaveRoom(); else goMenu(); }}>🚪 QUIT TO MENU</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- RESULTS ---------- */}
      {screen === 'results' && (
        <div className="screen-dim" style={{ justifyContent: 'center' }}>
          <div className="screen-card panel-dark" style={{ textAlign: 'center' }}>
            <div className="kicker">🏁 Match over</div>
            <h1>{results[0]?.isLocal ? '👑 YOU WIN!' : `${results[0]?.name} WINS!`}</h1>
            <div className="podium">
              {[1, 0, 2].map(idx => {
                const r = results[idx]; if (!r) return <div key={idx} style={{ width: 110 }} />;
                return (
                  <div key={idx} className={`col p${idx + 1}`}>
                    {idx === 0 && <div style={{ fontSize: 30 }}>👑</div>}
                    <div className="char" style={{ background: r.css }}>{idx === 0 ? '🥷' : idx === 1 ? '🥈' : '🥉'}</div>
                    <div style={{ fontWeight: 900 }}>{r.name}</div>
                    <div className="small-note">{r.score} pts</div>
                    <div className={`base`}>{idx + 1}</div>
                  </div>
                );
              })}
            </div>
            <table className="lb"><thead><tr><th>#</th><th>Fighter</th><th>Pts</th><th>KOs</th><th>Throws</th><th>Damage</th></tr></thead>
              <tbody>{results.map((r, i) => <tr key={r.id} className={r.isLocal ? 'me' : ''}><td>{i + 1}</td><td>{r.name}{r.isLocal ? ' (you)' : ''}</td><td>{r.score}</td><td>{r.kos}</td><td>{r.throws}</td><td>{r.damage}</td></tr>)}</tbody></table>
            <p className="small-note mt">🪙 +{coinsEarned} coins banked. Balance: {profile.coins}</p>
            <div className="row-flex mt" style={{ justifyContent: 'center' }}>
              <button className="btn-brush yellow" style={{ width: 'auto' }} onClick={() => {
                sfx.click();
                const s = setupRef.current; const g = gameRef.current;
                if (s && g) {
                  if (room && room.hostId === netRef.current?.myId) netRef.current?.send({ t: 'start' });
                  else if (room) { pushToast('Waiting for host to rematch…'); setScreen('lobbyOnline'); return; }
                  else g.startMatch({ mode: s.mode, arenaId: s.arenaId, players: s.players, duration: s.duration, localId: s.players.find(p => p.isLocal)?.id ?? 'local' });
                }
                setScreen('game');
              }}>↻ REMATCH</button>
              <button className="btn-brush dark" style={{ width: 'auto' }} onClick={() => { sfx.click(); if (room) setScreen('lobbyOnline'); else setScreen('lobbyLocal'); }}>LOBBY</button>
              <button className="btn-brush ghost" style={{ width: 'auto' }} onClick={goMenu}>MENU</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TouchControls({ gameRef }: { gameRef: React.RefObject<Game | null> }) {
  const stickRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const pidRef = useRef<number | null>(null);
  const setTouch = (patch: Partial<any>) => { const g = gameRef.current; if (g) Object.assign(g.touch, patch); };
  const press = (patch: Partial<any>) => { const g = gameRef.current; if (!g) return; sfx.ensure(); Object.assign(g.touchPressed, patch); Object.assign(g.touch, patch); };
  const release = (patch: Partial<any>) => { const g = gameRef.current; if (!g) return; for (const k of Object.keys(patch)) (g.touch as any)[k] = false; };
  const onStick = (e: React.PointerEvent) => {
    const el = stickRef.current; if (!el) return;
    const rect = el.getBoundingClientRect(); const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    let dx = (e.clientX - cx) / (rect.width / 2), dy = (e.clientY - cy) / (rect.height / 2);
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    if (knobRef.current) knobRef.current.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
    // touch stick is screen-relative; engine interprets mx/mz world axes — rotate by camera yaw in engine? approximate: pass through, move feels relative when camYaw ~ host default. Better: transform here using game camYaw.
    const g = gameRef.current; const yaw = g?.camYaw ?? 0;
    const f = -dy, r = dx;
    const mx = (-Math.sin(yaw)) * f + Math.cos(yaw) * r;
    const mz = (-Math.cos(yaw)) * f - Math.sin(yaw) * r;
    setTouch({ mx, mz });
  };
  return (
    <div className="touch-ui">
      <div ref={stickRef} className="stick-zone"
        onPointerDown={e => { sfx.ensure(); pidRef.current = e.pointerId; try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ } onStick(e); }}
        onPointerMove={e => { if (pidRef.current === e.pointerId) onStick(e); }}
        onPointerUp={() => { pidRef.current = null; setTouch({ mx: 0, mz: 0 }); if (knobRef.current) knobRef.current.style.transform = ''; }}
        onPointerCancel={() => { pidRef.current = null; setTouch({ mx: 0, mz: 0 }); }}>
        <div ref={knobRef} className="stick-knob" />
      </div>
      <div className="tbtns">
        <button className="tbtn" onPointerDown={() => press({ punch: true })} onPointerUp={() => release({ punch: true })}>👊 Punch</button>
        <button className="tbtn" onPointerDown={() => press({ kick: true })} onPointerUp={() => release({ kick: true })}>🦵 Kick</button>
        <button className="tbtn" onPointerDown={() => press({ jump: true })} onPointerUp={() => release({ jump: true })}>⬆ Jump</button>
        <button className="tbtn" onPointerDown={() => press({ grab: true, grabHeld: true })} onPointerUp={() => release({ grab: true, grabHeld: true })}>✊ Grab</button>
        <button className="tbtn" onPointerDown={() => press({ toss: true })} onPointerUp={() => release({ toss: true })}>🚀 Throw</button>
        <button className="tbtn" onPointerDown={() => press({ block: true })} onPointerUp={() => release({ block: true })}>🛡️ Block</button>
        <button className="tbtn" onPointerDown={() => press({ dodge: true })} onPointerUp={() => release({ dodge: true })}>💨 Dodge</button>
      </div>
      <div className="cam-hint">Swipe screen to orbit · pinch to zoom</div>
    </div>
  );
}
