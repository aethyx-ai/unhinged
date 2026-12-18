import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ARENAS, buildArenaVisual, type ArenaDef } from './arenas';
import { buildCharacter, buildWeaponMesh, isSharedGeometry, mat, PALETTE, type CharParts } from './characters';
import { sfx } from './audio';

export type ModeId = 'ffa' | 'teams' | 'hill' | 'idiot' | 'friendship';
export interface PlayerCfg { id: string; name: string; color: number; hat: string; team: number; isBot?: boolean; isLocal?: boolean; }
export interface InputPacket { mx: number; mz: number; punch: boolean; kick: boolean; grab: boolean; grabHeld: boolean; toss: boolean; jump: boolean; block: boolean; dodge: boolean; }
const emptyInput = (): InputPacket => ({ mx: 0, mz: 0, punch: false, kick: false, grab: false, grabHeld: false, toss: false, jump: false, block: false, dodge: false });

export interface HudPlayer { id: string; name: string; css: string; color: number; score: number; hp: number; ko: number; team: number; weapon: string | null; isLocal: boolean; }
export interface HudState {
  timeLeft: number; mode: ModeId; modeName: string; arenaName: string; players: HudPlayer[];
  local: { hp: number; ko: number; weapon: string | null; stamina: number; score: number; state: string } | null;
  eventName: string; eventText: string; state: string; hillActive: boolean;
}
export interface MatchResult { id: string; name: string; css: string; score: number; kos: number; falls: number; throws: number; damage: number; grabs: number; isLocal: boolean; team: number; }

const MODE_NAMES: Record<ModeId, string> = { ffa: 'FREE-FOR-ALL', teams: 'TEAM CHAOS', hill: 'KING OF THE HILL', idiot: 'CARRY THE IDIOT', friendship: 'FRIENDSHIP ENDER' };
const WEAPON_STATS: Record<string, { dmg: number; kb: number; range: number; cd: number; dur: number; name: string }> = {
  pan: { dmg: 18, kb: 10, range: 2.4, cd: 0.42, dur: 6, name: 'Frying Pan' },
  hammer: { dmg: 30, kb: 15, range: 2.5, cd: 0.7, dur: 4, name: 'Big Hammer' },
  chicken: { dmg: 8, kb: 7, range: 2.1, cd: 0.3, dur: 12, name: 'Rubber Chicken' },
  cone: { dmg: 12, kb: 10, range: 2.2, cd: 0.4, dur: 5, name: 'Traffic Cone' },
  lid: { dmg: 14, kb: 11, range: 2.3, cd: 0.45, dur: 6, name: 'Trash Lid' },
  plank: { dmg: 16, kb: 12, range: 2.7, cd: 0.5, dur: 5, name: 'Wood Plank' },
  bat: { dmg: 20, kb: 13, range: 2.6, cd: 0.5, dur: 6, name: 'Bat' },
  cart: { dmg: 22, kb: 16, range: 2.6, cd: 0.6, dur: 99, name: 'Shopping Cart' },
  can: { dmg: 16, kb: 12, range: 2.2, cd: 0.45, dur: 99, name: 'Trash Can' },
  crate: { dmg: 14, kb: 11, range: 2.2, cd: 0.5, dur: 3, name: 'Crate' },
  barrel: { dmg: 18, kb: 13, range: 2.2, cd: 0.55, dur: 3, name: 'Barrel' },
};
const GRABBABLE_WHOLE = ['cart', 'can', 'crate', 'barrel'];
const BOT_NAMES = ['BroccoliBoi', 'SigmaChad', 'Toasty', 'PixelMan', 'Rizzler', 'NoScopeNana', 'Sir Flailsalot', 'Wobbles', 'Captain Bonk', 'Dame Drat'];
export function botName(i: number) { return BOT_NAMES[i % BOT_NAMES.length]; }

interface Ent {
  cfg: PlayerCfg; parts: CharParts; body: any; collider: any;
  pos: THREE.Vector3; vel: THREE.Vector3; yaw: number;
  hp: number; ko: number; stamina: number; state: string; stateT: number;
  grounded: boolean; attackCd: number; kickCd: number; punchT: number; kickT: number; hurtT: number;
  grabTarget: string | null; grabProp: string | null; grabbedBy: string | null;
  struggle: number; lastStrugglePress: number; weaponId: string | null; weaponDur: number;
  lastAttacker: string | null; lastHitT: number; score: number; teamScore: number;
  walkPhase: number; invulnT: number; dodgeT: number; dodgeCd: number; dodgeDir: THREE.Vector3;
  scaleMul: number; airTime: number; wasThrown: number; grabCd: number; blockHeld: boolean;
  stats: { kos: number; falls: number; throws: number; damage: number; grabs: number };
  bot: { skill: number; agg: number; nextThink: number; input: InputPacket; targetId: string | null } | null;
  remoteInput: InputPacket; nameSprite: THREE.Sprite; stars: THREE.Group; kickDone: boolean; punchDone: boolean;
  lastDirTap: { key: string; t: number }; betrayalCd: number;
  _hillAcc?: number; _idiotAcc?: number;
}
interface Prop {
  id: string; kind: string; body: any; collider: any; mesh: THREE.Group;
  hp: number; heldBy: string | null; equippedBy: string | null; active: boolean;
  lastThrower: string | null; throwT: number; hitCd: Map<string, number>; spawn: THREE.Vector3; broken: boolean; rotY: number;
}
interface Burst { group: THREE.Group; parts: { m: THREE.Mesh; v: THREE.Vector3; rv: THREE.Vector3 }[]; t: number; life: number; }
interface RingFx { mesh: THREE.Mesh; t: number; }

export class Game {
  private container: HTMLElement;
  onHud: (h: HudState) => void; onBanner: (t: string, s?: string) => void; onMatchEnd: (r: MatchResult[]) => void; onToast: (t: string) => void;
  renderer!: THREE.WebGLRenderer; scene!: THREE.Scene; camera!: THREE.PerspectiveCamera;
  world: any = null; ready = false;
  private raf = 0; private lastTs = 0; private acc = 0; private time = 0;
  private keys = new Set<string>(); private pressed = new Set<string>();
  touch = emptyInput(); touchPressed = emptyInput();
  camYaw = Math.PI * 0.75; camPitch = 0.42; camDist = 11;
  private dragging = false; private lastMouse = { x: 0, y: 0 };
  players: Ent[] = []; props: Prop[] = [];
  private arenaGroup: THREE.Group | null = null;
  private arenaDef: ArenaDef = ARENAS[0];
  mode: ModeId = 'ffa'; state = 'menu'; demo = false; paused = false; remote = false; isHost = false;
  private timeLeft = 180; private matchT = 0;
  private hillPos = new THREE.Vector3(0, 0, 0); private hillMesh: THREE.Mesh | null = null; private hillLight: THREE.PointLight | null = null;
  private idiotId: string | null = null; private idiotTimer = 0;
  private eventName = ''; private eventT = 0; private nextEventAt = 30;
  private gravityMul = 1; private slippery = false; private waterMesh: THREE.Mesh | null = null; private waterLevel = -99;
  private handGroup: THREE.Group | null = null; private handState = { mode: 'idle', t: 0, target: new THREE.Vector3() };
  private cloneIds = new Set<string>();
  private bursts: Burst[] = []; private rings: RingFx[] = [];
  private shake = 0; private hitstop = 0; private hudT = 0; private snapT = 0;
  private helicopter: THREE.Group | null = null;
  private clouds: THREE.Group[] = [];
  private localId = 'local';
  private heliT = 0;
  onSnapshot: ((s: any) => void) | null = null;
  private remoteSnaps: { t: number; s: any }[] = [];
  private remoteTargets = new Map<string, THREE.Vector3>();
  settings = { quality: 'high', screenShake: true };
  private _dirTap = { key: '', t: -9 };

  constructor(container: HTMLElement, cb: { onHud: (h: HudState) => void; onBanner: (t: string, s?: string) => void; onMatchEnd: (r: MatchResult[]) => void; onToast: (t: string) => void }) {
    this.container = container; this.onHud = cb.onHud; this.onBanner = cb.onBanner; this.onMatchEnd = cb.onMatchEnd; this.onToast = cb.onToast;
    this.bindInput();
  }

  // Effective-quality state (auto-detected in init, adjustable via setQuality)
  private _swRenderer = false;      // SwiftShader / llvmpipe / no hardware acceleration
  private _coarse = false;          // touch-first device
  private _lowFx = false;           // effective low settings right now
  private _prCap = 1.75; private _prCur = 1.75; private _emaDt = 1 / 60; private _prFrames = 0; private _prevTs = 0;
  private _fxFactor = 1;
  private _touchPointers = new Map<number, { x: number; y: number }>();
  private _pinchDist = 0;

  private detectSoftwareRenderer(): boolean {
    try {
      const c = document.createElement('canvas');
      const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* */ }
      return /swiftshader|llvmpipe|basic render|software/i.test(name);
    } catch { return true; }
  }
  setQuality(q: string) {
    this.settings.quality = q;
    const auto = q === 'auto';
    this._lowFx = q === 'low' || (auto && (this._coarse || this._swRenderer));
    this._prCap = this._swRenderer ? 1 : this._lowFx ? 1.5 : 1.75;
    this._fxFactor = this._swRenderer ? 0.35 : this._lowFx ? 0.55 : 1;
    if (this.renderer) {
      this._prCur = Math.min(this._prCur, this._prCap);
      this.renderer.setPixelRatio(this._prCur);
      const wantShadows = !this._swRenderer;
      if (this.renderer.shadowMap.enabled !== wantShadows) {
        this.renderer.shadowMap.enabled = wantShadows;
        this.scene?.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach(mt => { mt.needsUpdate = true; }); } });
      }
      const sun = this.scene?.getObjectByName('sun') as THREE.DirectionalLight | undefined;
      if (sun) {
        sun.castShadow = wantShadows;
        const size = this._lowFx ? 1024 : 2048;
        if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      }
    }
  }

  async init() {
    await RAPIER.init();
    // ONE persistent world for the engine's lifetime. Creating a replacement
    // World while the old one is abandoned corrupts Rapier body handles
    // (wasm memory out of bounds) — matches swap bodies, never worlds.
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this._swRenderer = this.detectSoftwareRenderer();
    this._coarse = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window || new URLSearchParams(location.search).has('touch');
    this.setQuality(this.settings.quality || 'auto');
    this.renderer = new THREE.WebGLRenderer({ antialias: !this._swRenderer, powerPreference: this._swRenderer ? 'default' : 'high-performance' });
    this._prCur = Math.min(window.devicePixelRatio || 1, this._prCap);
    this.renderer.setPixelRatio(this._prCur);
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = !this._swRenderer; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    const startAspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(startAspect < 0.75 ? 76 : startAspect < 1.1 ? 68 : 58, startAspect, 0.1, 400);
    const onResize = () => {
      if (!this.renderer) return;
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.renderer.setSize(w, h); this.camera.aspect = w / Math.max(1, h);
      // Portrait phones get a wider vertical FOV so the arena fits horizontally
      this.camera.fov = this.camera.aspect < 0.75 ? 76 : this.camera.aspect < 1.1 ? 68 : 58;
      this.camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);
    this.ready = true;
    this.lastTs = performance.now();
    const loop = (ts: number) => { this.raf = requestAnimationFrame(loop); this._lastFrameTs = ts; this.frame(ts); };
    this.raf = requestAnimationFrame(loop);
    // Watchdog: RAF is throttled to zero in occluded/background tabs, which would
    // freeze physics entirely. If no frame arrived for 140ms, drive frames manually.
    this._watchdog = window.setInterval(() => {
      const now = performance.now();
      if (now - this._lastFrameTs > 140) {
        // catch up in <=16.7ms slices so game time tracks real time even when
        // the browser throttles timers/RAF in occluded tabs
        let steps = Math.min(24, Math.floor((now - this._lastFrameTs) / 16.7));
        try {
          while (steps-- > 0) { this._lastFrameTs += 16.7; this.frame(this._lastFrameTs); }
          if (steps < 0) this._lastFrameTs = now;
        } catch (e) { console.error('[unhinged] frame error', e); this._lastFrameTs = now; }
      }
    }, 50);
  }

  private bindInput() {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); });
    const el = this.container;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.state === 'playing') this.pressed.add('MouseL');
      if (e.button === 2) { this.dragging = true; this.lastMouse = { x: e.clientX, y: e.clientY }; }
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 2) this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastMouse.x, dy = e.clientY - this.lastMouse.y;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      this.camYaw -= dx * 0.005; this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004, 0.12, 1.25);
    });
    el.addEventListener('wheel', (e) => { this.camDist = THREE.MathUtils.clamp(this.camDist + Math.sign(e.deltaY) * 1.2, 6, 20); }, { passive: true });
    // Touch camera: 1-finger swipe orbits, 2-finger pinch zooms (canvas only —
    // stick/buttons live in the HUD overlay and never reach this element).
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this._touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._touchPointers.size === 2) {
        const [a, b] = [...this._touchPointers.values()];
        this._pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' || !this._touchPointers.has(e.pointerId)) return;
      const prev = this._touchPointers.get(e.pointerId)!;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      this._touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._touchPointers.size === 1) {
        this.camYaw -= dx * 0.006;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004, 0.12, 1.25);
      } else if (this._touchPointers.size === 2 && this._pinchDist > 0) {
        const [a, b] = [...this._touchPointers.values()];
        const nd = Math.hypot(a.x - b.x, a.y - b.y);
        if (nd > 0) this.camDist = THREE.MathUtils.clamp(this.camDist * (this._pinchDist / nd), 6, 22);
        this._pinchDist = nd;
      }
    });
    const endPointer = (e: PointerEvent) => { this._touchPointers.delete(e.pointerId); if (this._touchPointers.size < 2) this._pinchDist = 0; };
    el.addEventListener('pointerup', endPointer);
    el.addEventListener('pointercancel', endPointer);
  }

  // ---------- match setup ----------
  startMatch(opts: { mode: ModeId; arenaId: string; players: PlayerCfg[]; duration?: number; demo?: boolean; remote?: boolean; isHost?: boolean; localId?: string }) {
    if (!this.ready) return;
    this.teardown();
    this.remote = !!opts.remote; this.isHost = !!opts.isHost; this.demo = !!opts.demo;
    this.localId = opts.localId ?? 'local';
    this.mode = opts.mode; this.state = 'playing'; this.paused = false;
    this.timeLeft = opts.duration ?? 180; this.matchT = 0; this.eventName = ''; this.eventT = 0; this.nextEventAt = this.time + 26 + Math.random() * 10;
    this.gravityMul = 1; this.slippery = false; this.waterLevel = -99;
    this.arenaDef = ARENAS.find(a => a.id === opts.arenaId) ?? ARENAS[0];
    this.scene.background = new THREE.Color(this.arenaDef.sky);
    this.scene.fog = new THREE.Fog(this.arenaDef.fog, 45, 130);
    this.setupLights();
    const group = new THREE.Group(); this.scene.add(group); this.arenaGroup = group;
    const addBox: any = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, o: any = {}) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o.rough ?? 0.75));
      m.position.set(x, y, z); if (o.rotY) m.rotation.y = o.rotY;
      m.castShadow = true; m.receiveShadow = true; group.add(m);
      if (!this.remote && this.world) {
        const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
        if (o.rotY) body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rotY));
        const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(this.arenaDef.id === 'supermarket' ? 0.5 : 0.9), body);
        (body as any).__col = col;
        this._fixedBodies.push(body);
      }
      return m;
    };
    buildArenaVisual(this.arenaDef, { group, addBox } as any);
    this.buildCloudsAndSky();
    // water plane (rises during events)
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(this.arenaDef.groundHalf * 2 + 8, this.arenaDef.groundHalf * 2 + 8), new THREE.MeshStandardMaterial({ color: 0x2196d6, transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.1 }));
    this.waterMesh.rotation.x = -Math.PI / 2; this.waterMesh.position.y = -60; group.add(this.waterMesh);

    // hill zone
    if (this.mode === 'hill') {
      this.hillPos.set(0, 1, 0);
      this.hillMesh = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 6, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
      this.hillMesh.position.copy(this.hillPos); group.add(this.hillMesh);
      this.hillLight = new THREE.PointLight(0xffc400, 18, 12); this.hillLight.position.set(0, 2.5, 0); group.add(this.hillLight);
    } else { this.hillMesh = null; this.hillLight = null; }

    // players
    opts.players.forEach((cfg, i) => this.spawnPlayer(cfg, i, group));
    // props
    this.arenaDef.props.forEach((ps, i) => this.spawnProp(ps.kind, ps.pos, ps.rotY ?? i, group));
    this.idiotId = this.mode === 'idiot' && this.players[0] ? this.players[0].cfg.id : null;
    this.idiotTimer = 0;
    this.onBanner(MODE_NAMES[this.mode], `${this.arenaDef.name} — ${opts.players.length} fighters`);
    this.pushHud(true);
    sfx.ensure();
  }

  private setupLights() {
    this.scene.children.filter(c => (c as any).isLight).forEach(c => this.scene.remove(c));
    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8a7a5f, 1.05); this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2d9, 2.4);
    sun.position.set(18, 30, 12); sun.castShadow = true;
    sun.castShadow = !this._swRenderer;
    sun.shadow.mapSize.set(this._lowFx ? 1024 : 2048, this._lowFx ? 1024 : 2048);
    sun.shadow.camera.left = -22; sun.shadow.camera.right = 22; sun.shadow.camera.top = 22; sun.shadow.camera.bottom = -22;
    sun.shadow.camera.far = 80; sun.shadow.bias = -0.0004;
    sun.name = 'sun'; this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xbfd9ff, 0.5); fill.position.set(-14, 10, -16); this.scene.add(fill);
  }

  private buildCloudsAndSky() {
    if (!this.arenaGroup) return;
    for (let i = 0; i < 7; i++) {
      const c = new THREE.Group();
      const cm = mat(0xffffff, 1);
      for (let j = 0; j < 4; j++) { const s = new THREE.Mesh(new THREE.SphereGeometry(1.4 + j * 0.5, 10, 8), cm); s.position.set(j * 1.8 - 2.5, (j % 2) * 0.5, (j % 3) * 0.6); s.scale.y = 0.55; c.add(s); }
      const a = (i / 7) * Math.PI * 2;
      c.position.set(Math.cos(a) * 38, 16 + (i % 3) * 3, Math.sin(a) * 38);
      this.arenaGroup.add(c); this.clouds.push(c);
    }
    if (this.arenaDef.id === 'construction') {
      const heli = new THREE.Group();
      const bodyM = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 10), mat(0x35c759, 0.4, 0.3)); bodyM.scale.set(1.6, 1, 1); heli.add(bodyM);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 3.4, 8), mat(0x35c759, 0.4)); tail.rotation.z = Math.PI / 2; tail.position.x = -2.4; heli.add(tail);
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.06, 0.3), mat(0x222222, 0.5)); rotor.position.y = 1.1; rotor.name = 'rotor'; heli.add(rotor);
      const rotor2 = rotor.clone(); rotor2.rotation.y = Math.PI / 2; heli.add(rotor2);
      heli.position.set(14, 15, -10); this.arenaGroup.add(heli); this.helicopter = heli;
    }
    // giant hand (hidden until event)
    const hand = new THREE.Group();
    const skin = mat(0xd9a066, 0.55);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 3.8), skin); palm.castShadow = true; hand.add(palm);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.6, 4, 10), skin);
      f.position.set(-1.3 + i * 0.85, -0.3, 2.6); f.rotation.x = Math.PI / 2.4; f.castShadow = true; hand.add(f);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), skin); tip.position.set(-1.3 + i * 0.85, -1.1, 3.5); hand.add(tip);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1.4, 4, 10), skin);
    thumb.position.set(2.1, -0.2, 0.7); thumb.rotation.z = 1.1; hand.add(thumb);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 3, 12), mat(0xe63b2e, 0.6));
    cuff.position.y = 2.2; hand.add(cuff);
    hand.visible = false; hand.position.y = 40; this.arenaGroup.add(hand); this.handGroup = hand;
  }

  private nameTexture(name: string, css: string) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 72;
    const g = cv.getContext('2d')!;
    g.fillStyle = 'rgba(12,14,20,0.72)';
    g.beginPath(); (g as any).roundRect(28, 14, 200, 44, 12); g.fill();
    g.fillStyle = css; g.fillRect(28, 50, 200, 6);
    g.font = 'bold 26px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.fillText(name.slice(0, 16), 128, 36);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  private spawnPlayer(cfg: PlayerCfg, index: number, group: THREE.Group) {
    const parts = buildCharacter(cfg.color, cfg.hat);
    const sp = this.arenaDef.spawnPoints[index % this.arenaDef.spawnPoints.length];
    let body: any = null, collider: any = null;
    if (!this.remote && this.world) {
      body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(sp[0], sp[1] + 0.6, sp[2]).setLinearDamping(0.15).setAngularDamping(0.6));
      try { body.lockRotations(true); } catch { try { body.setEnabledRotations(false, false, false, true); } catch { /* rotations free */ } }
      collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(0.48, 0.36).setFriction(0.9).setDensity(1.1), body);
    }
    group.add(parts.group);
    const css = '#' + cfg.color.toString(16).padStart(6, '0');
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.nameTexture(cfg.name, css), depthTest: false, transparent: true }));
    spr.scale.set(2.0, 0.56, 1); spr.position.y = 2.25; spr.renderOrder = 10; parts.group.add(spr);
    const stars = new THREE.Group(); stars.visible = false;
    for (let i = 0; i < 3; i++) {
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), mat(0xffd23f, 0.3));
      const a = (i / 3) * Math.PI * 2; st.position.set(Math.cos(a) * 0.3, 0.15, Math.sin(a) * 0.3); stars.add(st);
    }
    stars.position.y = 2.0; parts.group.add(stars);
    const ent: Ent = {
      cfg, parts, body, collider, pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2, hp: 100, ko: 0, stamina: 100, state: 'active', stateT: 0, grounded: false,
      attackCd: 0, kickCd: 0, punchT: 0, kickT: 0, hurtT: 0, grabTarget: null, grabProp: null, grabbedBy: null,
      struggle: 0, lastStrugglePress: -9, weaponId: null, weaponDur: 0, lastAttacker: null, lastHitT: -9,
      score: 0, teamScore: 0, walkPhase: Math.random() * 6, invulnT: 0, dodgeT: 0, dodgeCd: 0, dodgeDir: new THREE.Vector3(),
      scaleMul: 1, airTime: 0, wasThrown: 0, grabCd: 0, blockHeld: false,
      stats: { kos: 0, falls: 0, throws: 0, damage: 0, grabs: 0 },
      bot: cfg.isBot ? { skill: 0.55 + Math.random() * 0.4, agg: 0.5 + Math.random() * 0.5, nextThink: 0, input: emptyInput(), targetId: null } : null,
      remoteInput: emptyInput(), nameSprite: spr, stars, kickDone: false, punchDone: false, lastDirTap: { key: '', t: -9 }, betrayalCd: 0,
    };
    this.players.push(ent);
    parts.group.position.set(sp[0], sp[1] - 0.5, sp[2]);
    return ent;
  }

  private spawnProp(kind: string, pos: [number, number, number] | THREE.Vector3, seed: number, group: THREE.Group) {
    const mesh = buildWeaponMesh(kind);
    const p = Array.isArray(pos) ? new THREE.Vector3(pos[0], pos[1] + 0.4, pos[2]) : pos.clone();
    mesh.position.copy(p); mesh.rotation.y = seed; group.add(mesh);
    let body: any = null, collider: any = null;
    if (!this.remote && this.world) {
      const dens = kind === 'cart' ? 0.7 : kind === 'barrel' || kind === 'can' ? 0.8 : 1.2;
      body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setLinearDamping(0.25).setAngularDamping(0.5).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), seed)));
      let desc: any;
      if (kind === 'cart') desc = RAPIER.ColliderDesc.cuboid(0.38, 0.45, 0.5).setDensity(dens);
      else if (kind === 'crate' || kind === 'barrel' || kind === 'can') desc = RAPIER.ColliderDesc.cuboid(0.36, 0.36, 0.36).setDensity(dens);
      else if (kind === 'chicken') desc = RAPIER.ColliderDesc.ball(0.2).setDensity(dens).setRestitution(0.7);
      else if (kind === 'cone') desc = RAPIER.ColliderDesc.cylinder(0.26, 0.2).setDensity(dens).setRestitution(0.4);
      else desc = RAPIER.ColliderDesc.cuboid(0.28, 0.12, 0.34).setDensity(dens);
      collider = this.world.createCollider(desc.setFriction(0.7), body);
    }
    const prop: Prop = {
      id: `prop-${kind}-${seed}-${this.props.length}`, kind, body, collider, mesh, hp: kind === 'crate' ? 2 : kind === 'barrel' ? 3 : 999,
      heldBy: null, equippedBy: null, active: true, lastThrower: null, throwT: 0, hitCd: new Map(), spawn: p.clone(), broken: false, rotY: seed,
    };
    if (kind === 'crate') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), mat(0xb08348, 0.75));
      box.castShadow = true; mesh.add(box);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.12, 0.79), mat(0x8a5a2b, 0.7)); mesh.add(edge);
      const edge2 = edge.clone(); edge2.position.y = 0; mesh.add(edge2);
    } else if (kind === 'barrel') {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.78, 14), mat(0x2e7de6, 0.5, 0.3)); b.castShadow = true; mesh.add(b);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 8, 18), mat(0x2244aa, 0.4)); rim.rotation.x = Math.PI / 2; rim.position.y = 0.39; mesh.add(rim);
      const rim2 = rim.clone(); rim2.position.y = -0.39; mesh.add(rim2);
    }
    this.props.push(prop);
    return prop;
  }

  private _fixedBodies: any[] = [];
  private teardown() {
    if (this.world) {
      const rm = (b: any) => { try { this.world.removeRigidBody(b); } catch { /* already gone */ } };
      this.players.forEach(p => { if (p.body) rm(p.body); });
      this.props.forEach(p => { if (p.body) rm(p.body); });
      this._fixedBodies.forEach(rm);
      this._fixedBodies = [];
      this.world.gravity = { x: 0, y: -9.81, z: 0 };
    }
    if (this.arenaGroup) {
      // dispose arena/prop GPU resources (shared character geometries are cached & kept)
      this.arenaGroup.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          if (!isSharedGeometry(m.geometry)) { try { m.geometry.dispose(); } catch { /* */ } }
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach(mt => { try { (mt as THREE.MeshStandardMaterial).map?.dispose(); mt.dispose(); } catch { /* */ } });
        } else if ((o as THREE.Sprite).isSprite) {
          const sm = (o as THREE.Sprite).material; try { sm.map?.dispose(); sm.dispose(); } catch { /* */ }
        }
      });
      this.scene.remove(this.arenaGroup);
    }
    this.arenaGroup = null; this.players = []; this.props = []; this.bursts = []; this.rings = [];
    this.clouds = []; this.helicopter = null; this.handGroup = null; this.cloneIds.clear();
    this.remoteSnaps = []; this.remoteTargets.clear();
    this._results = null; (this as any)._remoteEndedFired = false;
  }
  destroy() { cancelAnimationFrame(this.raf); if (this._watchdog !== null) clearInterval(this._watchdog); try { this.world?.free?.(); } catch { /* */ } this.world = null; this.renderer?.dispose(); this.container.innerHTML = ''; }

  setPaused(p: boolean) { this.paused = p; }
  setLocalId(id: string) { this.localId = id; }

  private byId(id: string | null) { return this.players.find(p => p.cfg.id === id) ?? null; }
  private cssOf(color: number) { return '#' + color.toString(16).padStart(6, '0'); }

  private localInput(): InputPacket {
    const k = this.keys, inp = emptyInput();
    let mx = 0, mz = 0;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    if (f || r) {
      const len = Math.hypot(f, r) || 1;
      const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
      // camera looks toward -forward from yaw; map input to world: forward = (-sy? ) define cam behind player
      mx = ((-sy) * f + cy * r) / len; mz = ((-cy) * f - sy * r) / len;
    }
    // touch joystick merges
    if (this.touch.mx || this.touch.mz) { mx = this.touch.mx; mz = this.touch.mz; }
    const arrowF = k.has('ArrowUp') ? 1 : 0;
    if (arrowF && !mx && !mz) { mx = -Math.sin(this.camYaw); mz = -Math.cos(this.camYaw); }
    inp.mx = mx; inp.mz = mz;
    inp.punch = this.pressed.has('MouseL') || this.pressed.has('KeyJ') || this.touchPressed.punch;
    inp.kick = this.pressed.has('KeyQ') || this.pressed.has('KeyK') || this.touchPressed.kick;
    inp.grab = this.pressed.has('KeyE') || this.touchPressed.grab;
    inp.grabHeld = k.has('KeyE') || this.touch.grabHeld;
    inp.toss = this.pressed.has('KeyR') || this.pressed.has('KeyF') && false || this.touchPressed.toss;
    if (this.pressed.has('KeyR')) inp.toss = true;
    inp.jump = this.pressed.has('Space');
    inp.block = k.has('ShiftLeft') || k.has('ShiftRight') || this.touch.block;
    inp.dodge = this.pressed.has('KeyF') || this.touchPressed.dodge;
    // double-tap WASD dodge
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) {
      if (this.pressed.has(code)) {
        const now = this.time;
        if (this._dirTap.key === code && now - this._dirTap.t < 0.28) inp.dodge = true;
        this._dirTap = { key: code, t: now };
      }
    }
    this.touchPressed = emptyInput();
    return inp;
  }
  getLocalPacket(): InputPacket { return this.localInput(); }
  setRemoteInput(playerId: string, inp: InputPacket) {
    const p = this.byId(playerId); if (p) p.remoteInput = { ...inp };
  }

  // ---------- bots ----------
  private botThink(ent: Ent, dt: number) {
    const b = ent.bot!; const inp = emptyInput();
    if (ent.state === 'ko' || ent.state === 'dead') { ent.bot!.input = inp; return inp; }
    b.nextThink -= dt;
    // grabbed: struggle hard
    if (ent.state === 'grabbed') {
      if (Math.random() < 0.8) inp.punch = true;
      if (Math.random() < 0.6) inp.grab = true;
      inp.mx = (Math.random() - 0.5) * 2; inp.mz = (Math.random() - 0.5) * 2;
      b.input = inp; return inp;
    }
    // choose target periodically
    if (b.nextThink <= 0) {
      b.nextThink = 0.25 + Math.random() * 0.3;
      let best: Ent | null = null; let bd = 1e9;
      for (const o of this.players) {
        if (o === ent || this.cloneIds.has(o.cfg.id) && Math.random() < 0.5) continue;
        if (this.mode === 'teams' || this.mode === 'friendship') { if (o.cfg.team === ent.cfg.team && o.state !== 'grabbed') continue; }
        const d = ent.pos.distanceTo(o.pos);
        if (d < bd) { bd = d; best = o; }
      }
      b.targetId = best?.cfg.id ?? null;
      // sometimes go for weapon
      if (!ent.weaponId && Math.random() < 0.35) {
        const wp = this.props.filter(p => p.active && !p.equippedBy && !p.heldBy && !GRABBABLE_WHOLE.includes(p.kind) && !p.broken)
          .sort((a, b2) => ent.pos.distanceTo(a.mesh.position) - ent.pos.distanceTo(b2.mesh.position))[0];
        if (wp) b.targetId = 'prop:' + wp.id;
      }
    }
    let tx = 0, tz = 0, hasTarget = false;
    if (b.targetId?.startsWith('prop:')) {
      const wp = this.props.find(p => p.id === b.targetId!.slice(5));
      if (wp) { tx = wp.mesh.position.x; tz = wp.mesh.position.z; hasTarget = true; if (ent.pos.distanceTo(wp.mesh.position) < 1.6) inp.grab = true; }
    } else {
      const t = this.byId(b.targetId);
      if (t) {
        tx = t.pos.x; tz = t.pos.z; hasTarget = true;
        const d = Math.hypot(tx - ent.pos.x, tz - ent.pos.z);
        const reach = ent.weaponId ? (WEAPON_STATS[this.props.find(p => p.id === ent.weaponId)?.kind ?? 'pan']?.range ?? 2.2) : 1.9;
        // edge play: if near edge and holding grab, walk outward
        if (ent.grabTarget) {
          const gp = this.grabbedPos(ent);
          const edge = this.arenaDef.groundHalf - 1.5;
          const dirx = gp.x, dirz = gp.z; const dl = Math.hypot(dirx, dirz) || 1;
          tx = (dirx / dl) * edge; tz = (dirz / dl) * edge;
          if (d < 3.2 && Math.random() < b.skill * dt * 3) inp.toss = true;
        } else if (d < reach) {
          if (Math.random() < b.agg * dt * 6) inp.punch = true;
          if (Math.random() < b.agg * dt * 1.6 && ent.kickCd <= 0) inp.kick = true;
          if (Math.random() < 0.5 * dt * b.agg && !ent.grabTarget) inp.grab = true;
          // block incoming
          if (t.punchT > 0 && Math.random() < b.skill * 0.7) inp.block = true;
        } else if (d < 3.4 && Math.random() < dt * 1.2) {
          inp.grab = true; inp.grabHeld = true;
        }
        // jump gaps / avoid falling: if near edge and moving outward, jump back in
        const radial = Math.hypot(ent.pos.x, ent.pos.z);
        const velOut = (ent.pos.x * ent.vel.x + ent.pos.z * ent.vel.z) / (radial || 1);
        if (radial > this.arenaDef.groundHalf - 1.2 && velOut > 2 && ent.grounded) { tx = ent.pos.x * 0.3; tz = ent.pos.z * 0.3; }
        if (!ent.grounded && ent.vel.y < -3 && Math.random() < dt * 2) inp.grab = true;
      }
    }
    if (this.mode === 'idiot' && this.idiotId === ent.cfg.id) {
      // the idiot flops toward danger hilariously — just wander
      tx = ent.pos.x + Math.sin(this.time * 0.7) * 4; tz = ent.pos.z + Math.cos(this.time * 0.5) * 4; hasTarget = true;
    }
    if (this.mode === 'idiot' && this.idiotId && this.idiotId !== ent.cfg.id) {
      const id = this.byId(this.idiotId);
      if (id && !ent.grabTarget && Math.random() < 0.6) { tx = id.pos.x; tz = id.pos.z; hasTarget = true; if (ent.pos.distanceTo(id.pos) < 1.7) { inp.grab = true; inp.grabHeld = true; } }
    }
    if (hasTarget) {
      let dx = tx - ent.pos.x, dz = tz - ent.pos.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.4) { dx /= l; dz /= l;
        // slight wobble / mistake factor scales with skill
        const wob = (1 - b.skill) * 0.5;
        inp.mx = dx + (Math.random() - 0.5) * wob - ent.pos.x / (this.arenaDef.groundHalf * 4);
        inp.mz = dz + (Math.random() - 0.5) * wob - ent.pos.z / (this.arenaDef.groundHalf * 4);
      }
      if (!ent.grounded && Math.random() < dt * 3) inp.jump = true;
    }
    if (ent.grabTarget || ent.grabProp) inp.grabHeld = true;
    if (ent.state === 'carrying') inp.grabHeld = true;
    b.input = inp;
    return inp;
  }

  // ---------- physics helpers ----------
  private grabbedPos(holder: Ent) {
    const f = new THREE.Vector3(Math.sin(holder.yaw), 0, Math.cos(holder.yaw));
    return holder.pos.clone().add(f.multiplyScalar(0.95)).add(new THREE.Vector3(0, 0.55, 0));
  }
  private handPos(holder: Ent) {
    const f = new THREE.Vector3(Math.sin(holder.yaw), 0, Math.cos(holder.yaw));
    return holder.pos.clone().add(f.multiplyScalar(0.75)).add(new THREE.Vector3(0, 0.75, 0));
  }
  private groundCheck(ent: Ent) {
    if (!ent.body) { ent.grounded = ent.pos.y <= 1.2; return; }
    const origin = { x: ent.pos.x, y: ent.pos.y + 0.4, z: ent.pos.z };
    const ray = new RAPIER.Ray(origin, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 1.35, true, undefined, undefined, ent.collider, ent.body);
    const wasGrounded = ent.grounded;
    ent.grounded = !!hit;
    if (ent.grounded && !wasGrounded && ent.vel.y < -7) { sfx.thud(); this.burst(ent.pos.clone().add(new THREE.Vector3(0, -0.7, 0)), 0xb8b0a0, 6, 2); }
  }
  private isAlly(a: Ent, b: Ent) {
    if (this.mode === 'teams' || this.mode === 'friendship') return a.cfg.team === b.cfg.team;
    if (this.mode === 'idiot') return false;
    return false;
  }

  private dealDamage(source: Ent | null, victim: Ent, dmg: number, kb: number, dir: THREE.Vector3, kind: string) {
    if (victim.invulnT > 0 || victim.state === 'dead') return;
    const beingCarried = victim.state === 'carrying';
    if (beingCarried && !this.isAlly(source as Ent, victim)) { /* strangers can't hurt carried idiot much */ dmg *= 0.4; }
    let finalDmg = dmg, finalKb = kb;
    if (victim.blockHeld && victim.state === 'active') { finalDmg *= 0.25; finalKb *= 0.3; victim.stamina = Math.max(0, victim.stamina - 18); }
    if (victim.dodgeT > 0) { finalDmg = 0; finalKb = 0; }
    victim.hp = Math.max(0, victim.hp - finalDmg);
    victim.ko = Math.min(100, victim.ko + finalDmg * 1.15 + (kind === 'kick' ? 14 : 0));
    victim.hurtT = 0.35; victim.lastHitT = this.time;
    if (source) { victim.lastAttacker = source.cfg.id; source.stats.damage += finalDmg; }
    const imp = dir.clone().normalize().multiplyScalar(finalKb * 2.2);
    imp.y = Math.max(finalKb * 0.55, 2.2);
    if (victim.body && victim.state !== 'grabbed' && victim.state !== 'carrying') {
      victim.body.wakeUp?.();
      victim.body.setLinvel({ x: victim.vel.x * 0.3 + imp.x, y: imp.y + Math.max(0, victim.vel.y * 0.3), z: victim.vel.z * 0.3 + imp.z }, true);
    }
    victim.wasThrown = this.time;
    this.burst(victim.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), kind === 'chicken' ? 0xffd23f : 0xffc400, kind === 'kick' || kind === 'hammer' ? 14 : 9, kind === 'kick' ? 4 : 2.5);
    this.ring(victim.pos.clone().add(new THREE.Vector3(0, 0.4, 0)));
    if (kind === 'chicken') sfx.squeak(); else if (kind === 'hammer' || kind === 'kick') sfx.punch(true); else sfx.punch(false);
    if (source?.cfg.id === this.localId || victim.cfg.id === this.localId) {
      this.shake = Math.max(this.shake, kind === 'hammer' ? 0.5 : 0.22);
      if (kind === 'hammer' || kind === 'kick') this.hitstop = Math.max(this.hitstop, 0.05);
    }
    // friendship ender betrayal bonus
    if (source && this.mode === 'friendship' && this.isAlly(source, victim) && source.betrayalCd <= 0) {
      source.score += 3; source.betrayalCd = 6;
      this.onToast(`💔 ${source.cfg.name} BACKSTABBED ${victim.cfg.name}! +3`);
      sfx.ding();
    }
    this.checkKO(victim, source);
  }
  private checkKO(victim: Ent, source: Ent | null) {
    if (victim.state === 'ko' || victim.state === 'dead') return;
    if (victim.ko >= 100 || victim.hp <= 0) {
      this.knockOut(victim, source, false);
    }
  }
  private knockOut(victim: Ent, source: Ent | null, ringOut: boolean) {
    victim.state = 'ko'; victim.stateT = 2.6; victim.ko = Math.max(victim.ko, 100);
    this.dropGrab(victim, true); this.dropWeapon(victim, false);
    if (victim.body) victim.body.setLinvel({ x: victim.vel.x * 0.4, y: Math.max(1.5, victim.vel.y * 0.3), z: victim.vel.z * 0.4 }, true);
    const credit = source ?? this.byId(victim.lastAttacker);
    if (credit && credit !== victim) {
      credit.stats.kos++;
      const pts = ringOut ? 2 : (this.isAlly(credit, victim) ? 0 : 2);
      if (this.mode === 'ffa' || this.mode === 'idiot') credit.score += pts;
      else if (this.mode === 'teams' || this.mode === 'friendship') { if (!this.isAlly(credit, victim)) credit.score += pts; }
      else if (this.mode === 'hill') credit.score += 1;
      if (!this.isAlly(credit, victim) || ringOut) this.onToast(`💥 ${credit.cfg.name} KO'd ${victim.cfg.name}${ringOut ? ' — RING OUT!' : '!'}`);
    }
    sfx.ko();
    this.burst(victim.pos.clone(), 0xff3355, 18, 4);
  }

  private dropGrab(holder: Ent, impulse = false) {
    if (holder.grabTarget) {
      const v = this.byId(holder.grabTarget);
      if (v && v.grabbedBy === holder.cfg.id) { v.grabbedBy = null; if (v.state === 'grabbed' || v.state === 'carrying') v.state = 'active'; if (impulse && v.body) { const f = new THREE.Vector3(Math.sin(holder.yaw), 0, Math.cos(holder.yaw)); v.body.setLinvel({ x: f.x * 7, y: 5.5, z: f.z * 7 }, true); } }
      holder.grabTarget = null;
    }
    if (holder.grabProp) {
      const p = this.props.find(x => x.id === holder.grabProp);
      if (p) { p.heldBy = null; if (p.body) p.body.wakeUp?.(); }
      holder.grabProp = null;
    }
  }
  private dropWeapon(ent: Ent, tossIt: boolean) {
    if (!ent.weaponId) return;
    const p = this.props.find(x => x.id === ent.weaponId);
    if (p) {
      p.equippedBy = null;
      if (p.mesh.parent && p.mesh.parent !== this.arenaGroup) { this.arenaGroup?.add(p.mesh); }
      p.mesh.position.copy(this.handPos(ent)); p.mesh.rotation.set(0, ent.yaw, 0);
      if (p.body) { try { p.body.setEnabled(true); } catch { /* */ } p.body.wakeUp?.();
        if (tossIt) { const f = new THREE.Vector3(Math.sin(ent.yaw), 0.55, Math.cos(ent.yaw)).normalize(); p.body.setLinvel({ x: f.x * 13, y: f.y * 13 + 3, z: f.z * 13 }, true); p.body.setAngvel({ x: 6, y: 2, z: 4 }, true); p.lastThrower = ent.cfg.id; p.throwT = this.time; }
        else p.body.setLinvel({ x: ent.vel.x, y: 1, z: ent.vel.z }, true);
      }
    }
    ent.weaponId = null; ent.weaponDur = 0;
  }
  private breakProp(p: Prop, by: Ent | null) {
    if (p.broken) return; p.broken = true; p.active = false;
    sfx.breakThing();
    this.burst(p.mesh.position.clone(), p.kind === 'barrel' ? 0x2e7de6 : 0xb08348, 20, 4);
    if (by && by.cfg.id === this.localId) this.onToast('🪵 SMASHED IT!');
    if (p.body && p.collider) { try { p.body.setEnabled(false); } catch { /* */ } }
    p.mesh.visible = false;
    if (by) by.score += this.mode === 'ffa' ? 1 : 0;
    // respawn later
    window.setTimeout(() => { if (this.state === 'playing' && this.props.includes(p) && p.mesh.parent) { p.broken = false; p.active = true; p.hp = p.kind === 'crate' ? 2 : 3; p.mesh.visible = true; p.mesh.position.copy(p.spawn); p.mesh.rotation.set(0, p.rotY, 0); if (p.body) { try { p.body.setEnabled(true); } catch { /* */ } p.body.setTranslation({ x: p.spawn.x, y: p.spawn.y, z: p.spawn.z }, true); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); p.body.setAngvel({ x: 0, y: 0, z: 0 }, true); } } }, 9000);
  }

  private tryGrab(ent: Ent, inp: InputPacket) {
    if (ent.state === 'ko' || ent.state === 'grabbed' || ent.state === 'carrying' || ent.grabTarget || ent.grabProp) return;
    // pickup weapon first
    if (!ent.weaponId) {
      const cand = this.props.filter(p => p.active && !p.broken && !p.equippedBy && !p.heldBy && !GRABBABLE_WHOLE.includes(p.kind))
        .sort((a, b) => ent.pos.distanceTo(a.mesh.position) - ent.pos.distanceTo(b.mesh.position))[0];
      if (cand && ent.pos.distanceTo(cand.mesh.position) < 1.8) {
        ent.weaponId = cand.id; cand.equippedBy = ent.cfg.id; ent.weaponDur = WEAPON_STATS[cand.kind]?.dur ?? 6;
        if (cand.body) { try { cand.body.setEnabled(false); } catch { /* */ } }
        ent.parts.foreR.add(cand.mesh); cand.mesh.position.set(0, -0.38, 0.08); cand.mesh.rotation.set(Math.PI / 2.3, 0, 0); cand.mesh.scale.setScalar(1.15);
        if (cand.kind === 'chicken') sfx.squeak(); else sfx.grab();
        if (ent.cfg.id === this.localId) this.onToast(`🍗 Grabbed the ${WEAPON_STATS[cand.kind]?.name ?? cand.kind}!`);
        return;
      }
    }
    // grab prop (whole objects) or player
    const f = new THREE.Vector3(Math.sin(ent.yaw), 0, Math.cos(ent.yaw));
    let bestP: Prop | null = null; let bd = 2.6;
    for (const p of this.props) {
      if (!p.active || p.broken || p.equippedBy || p.heldBy) continue;
      const d = ent.pos.distanceTo(p.mesh.position);
      const wp = p.mesh.position.clone().sub(ent.pos); wp.y = 0;
      if (d < bd && wp.normalize().dot(f) > -0.2) { bd = d; bestP = p; }
    }
    let bestE: Ent | null = null; bd = 2.4;
    for (const o of this.players) {
      if (o === ent || o.state === 'dead' || o.state === 'ko') continue;
      if (this.cloneIds.has(o.cfg.id) && this.cloneIds.has(ent.cfg.id) && o.cfg.team === ent.cfg.team) continue;
      const d = ent.pos.distanceTo(o.pos);
      const wp = o.pos.clone().sub(ent.pos); wp.y = 0;
      const ally = this.isAlly(ent, o);
      const isIdiot = this.mode === 'idiot' && this.idiotId === o.cfg.id;
      if (!ally || isIdiot || this.mode === 'friendship') {
        if (d < bd && (wp.length() < 0.01 || wp.normalize().dot(f) > -0.35)) { bd = d; bestE = o; }
      }
    }
    if (bestE) {
      ent.grabTarget = bestE.cfg.id;
      const allyCarry = this.isAlly(ent, bestE) && this.mode !== 'friendship';
      bestE.grabbedBy = ent.cfg.id; bestE.state = allyCarry ? 'carrying' : 'grabbed'; bestE.struggle = 0;
      ent.stats.grabs++; sfx.grab();
      if (ent.cfg.id === this.localId) this.onToast(allyCarry ? `🤝 Rescued ${bestE.cfg.name}! Carry them to safety` : `✊ GRABBED ${bestE.cfg.name}! R to yeet them!`);
    } else if (bestP) {
      ent.grabProp = bestP.id; bestP.heldBy = ent.cfg.id; sfx.grab();
    }
  }

  private doThrow(ent: Ent) {
    const f = new THREE.Vector3(Math.sin(ent.yaw), 0, Math.cos(ent.yaw));
    if (ent.grabTarget) {
      const v = this.byId(ent.grabTarget); const gp = this.grabbedPos(ent);
      ent.grabTarget = null; ent.stats.throws++;
      if (v) {
        v.grabbedBy = null; v.state = 'active'; v.wasThrown = this.time; v.lastAttacker = ent.cfg.id;
        const power = 11 + Math.abs(ent.vel.length()) * 0.4;
        if (v.body) v.body.setLinvel({ x: f.x * power, y: 6.2, z: f.z * power }, true);
        v.vel.set(f.x * power, 6.2, f.z * power);
        sfx.throwWhoosh();
        if (ent.cfg.id === this.localId) this.onToast('🚀 YEETED!');
      }
      void gp;
      return;
    }
    if (ent.grabProp) {
      const p = this.props.find(x => x.id === ent.grabProp); ent.grabProp = null;
      if (p) {
        p.heldBy = null; p.lastThrower = ent.cfg.id; p.throwT = this.time; ent.stats.throws++;
        if (p.body) { p.body.wakeUp?.(); p.body.setLinvel({ x: f.x * 15, y: 7, z: f.z * 15 }, true); p.body.setAngvel({ x: 5, y: 3, z: 6 }, true); }
        sfx.throwWhoosh();
      }
      return;
    }
    if (ent.weaponId) { this.dropWeapon(ent, true); ent.stats.throws++; }
  }

  private strike(ent: Ent, inp: InputPacket) {
    const f = new THREE.Vector3(Math.sin(ent.yaw), 0, Math.cos(ent.yaw));
    const wKind = ent.weaponId ? this.props.find(p => p.id === ent.weaponId)?.kind : null;
    const ws = wKind ? WEAPON_STATS[wKind] : null;
    // PUNCH
    if (inp.punch && ent.attackCd <= 0 && ent.state !== 'ko' && ent.state !== 'grabbed') {
      ent.attackCd = ws ? ws.cd : 0.32; ent.punchT = 0.24; ent.punchDone = false;
      sfx.whoosh();
      if (wKind === 'chicken' && Math.random() < 0.5) sfx.squeak();
      if (ws) {
        ent.weaponDur--;
        if (ent.weaponDur <= 0) { const wid = ent.weaponId; this.dropWeapon(ent, false); const bp = this.props.find(p => p.id === wid); if (bp) this.breakProp(bp, ent); }
      }
      this.meleeHit(ent, f, ws ? ws.range : 1.95, ws ? ws.dmg : 11, ws ? ws.kb : 6.5, wKind ?? 'fist');
    }
    // KICK (heavy, long reach, big launch)
    if (inp.kick && ent.kickCd <= 0 && ent.state !== 'ko' && ent.state !== 'grabbed' && !ent.grabTarget && !ent.weaponId) {
      ent.kickCd = 0.85; ent.kickT = 0.4; ent.kickDone = false;
      sfx.whoosh();
      this.meleeHit(ent, f, 2.35, 17, 12.5, 'kick');
    }
  }
  private meleeHit(ent: Ent, f: THREE.Vector3, range: number, dmg: number, kb: number, kind: string) {
    let hitSomething = false;
    for (const o of this.players) {
      if (o === ent || o.state === 'dead' || o.state === 'carrying') continue;
      const to = o.pos.clone().sub(ent.pos); const d = to.length(); to.y = 0;
      if (d > range + o.scaleMul * 0.4) continue;
      if (to.lengthSq() > 0.01 && to.normalize().dot(f) < 0.15) continue;
      this.dealDamage(ent, o, dmg, kb, f, kind); hitSomething = true;
      if (o.state === 'grabbed' && o.grabbedBy === ent.cfg.id) { /* punching own grab? no */ }
    }
    // hit destructibles
    for (const p of this.props) {
      if (!p.active || p.broken || p.equippedBy === ent.cfg.id) continue;
      if ((p.kind !== 'crate' && p.kind !== 'barrel')) continue;
      if (ent.pos.distanceTo(p.mesh.position) < range + 0.4) {
        p.hp -= kind === 'hammer' ? 2 : 1;
        if (p.body) { const dir = p.mesh.position.clone().sub(ent.pos).setY(0).normalize(); p.body.setLinvel({ x: dir.x * 8, y: 5, z: dir.z * 8 }, true); }
        sfx.thud(); hitSomething = true;
        if (p.hp <= 0) this.breakProp(p, ent);
      }
    }
    void hitSomething;
  }

  private respawn(ent: Ent) {
    const idx = this.players.indexOf(ent);
    const sp = this.arenaDef.spawnPoints[idx % this.arenaDef.spawnPoints.length];
    if (ent.body) {
      ent.body.setTranslation({ x: sp[0], y: sp[1] + 4, z: sp[2] }, true);
      ent.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    ent.pos.set(sp[0], sp[1] + 4, sp[2]); ent.vel.set(0, 0, 0);
    ent.hp = 100; ent.ko = 0; ent.state = 'active'; ent.invulnT = 1.2; ent.struggle = 0;
    this.dropGrab(ent, false); this.dropWeapon(ent, false);
    this.burst(ent.pos.clone(), 0xffffff, 12, 3);
  }

  // ---------- events ----------
  private triggerEvent(name: string) {
    this.eventName = name; this.eventT = 16;
    const labels: Record<string, [string, string]> = {
      lowgrav: ['🌙 LOW GRAVITY!', 'Everyone is floaty. Jump forever.'],
      quake: ['🌋 EARTHQUAKE!', 'Hold on to your dignity.'],
      slippery: ['🧊 SLIPPERY FLOOR!', 'Physics has betrayed you.'],
      water: ['🌊 RISING WATER!', 'Swim or sink, champion.'],
      shrink: ['🤏 EVERYONE SHRINKS!', 'Tiny terrors incoming.'],
      hand: ['🖐️ GIANT HAND!', 'It wants a hug. A violent hug.'],
      clones: ['👥 CLONES!', 'Your worst enemy is you. Again.'],
    };
    const [t, s] = labels[name] ?? [name, ''];
    this.onBanner(t, s); sfx.eventAlarm();
    if (name === 'lowgrav') { this.gravityMul = 0.32; if (this.world) this.world.gravity = { x: 0, y: -9.81 * this.gravityMul, z: 0 }; }
    if (name === 'slippery') this.slippery = true;
    if (name === 'shrink') this.players.forEach(p => { p.scaleMul = 0.55; });
    if (name === 'clones') this.spawnClones();
    if (name === 'hand') { this.handState = { mode: 'target', t: 0.8, target: new THREE.Vector3() }; this.pickHandTarget(); }
    this.pushHud(true);
  }
  private endEvent() {
    const was = this.eventName; this.eventName = ''; this.eventT = 0;
    this.gravityMul = 1; this.slippery = false; this.waterLevel = -99;
    if (this.world) this.world.gravity = { x: 0, y: -9.81, z: 0 };
    this.players.forEach(p => { p.scaleMul = 1; });
    if (this.handGroup) { this.handGroup.visible = false; this.handState.mode = 'idle'; }
    if (was === 'clones') {
      for (const id of [...this.cloneIds]) {
        const c = this.byId(id);
        if (c) {
          this.burst(c.pos.clone(), 0xb44ae0, 16, 3);
          if (c.body) { try { c.body.setEnabled(false); } catch { /* */ } }
          c.parts.group.visible = false; this.players = this.players.filter(p => p !== c);
          if (this.arenaGroup) this.arenaGroup.remove(c.parts.group);
        }
      }
      this.cloneIds.clear();
    }
    this.nextEventAt = this.time + 26 + Math.random() * 14;
    this.pushHud(true);
  }
  private pickHandTarget() {
    if (!this.handGroup) return;
    const live = this.players.filter(p => p.state !== 'ko' && p.state !== 'dead');
    const t = live[Math.floor(Math.random() * live.length)] ?? this.players[0];
    if (!t) return;
    this.handState.target.copy(t.pos); this.handState.target.y = 0;
    this.handGroup.visible = true; this.handGroup.position.set(t.pos.x, 16, t.pos.z);
    this.handState.mode = 'wait'; this.handState.t = 0.9;
  }
  private spawnClones() {
    const sources = [...this.players].filter(p => !this.cloneIds.has(p.cfg.id));
    for (const src of sources) {
      if (this.players.length >= 14) break;
      const cfg: PlayerCfg = { ...src.cfg, id: src.cfg.id + '-clone-' + Math.floor(Math.random() * 99999), name: src.cfg.name + '?', isBot: true };
      const ent = this.spawnPlayer(cfg, this.players.length, this.arenaGroup!);
      ent.pos.copy(src.pos).add(new THREE.Vector3(1.5, 0.5, 0));
      if (ent.body) ent.body.setTranslation({ x: ent.pos.x, y: ent.pos.y, z: ent.pos.z }, true);
      ent.parts.group.traverse(o => { if ((o as THREE.Mesh).isMesh) { const m = o as THREE.Mesh; m.material = (m.material as THREE.Material).clone(); (m.material as any).transparent = true; (m.material as any).opacity = 0.75; } });
      this.cloneIds.add(cfg.id);
    }
    this.onToast('👥 Clones deployed — betrayal is now structural');
  }

  private burst(at: THREE.Vector3, color: number, n: number, speed: number) {
    if (!this.arenaGroup) return;
    n = Math.max(3, Math.round(n * this._fxFactor)); // fewer particles on low-end/software renderers
    const g = new THREE.Group(); g.position.copy(at); this.arenaGroup.add(g);
    const parts: Burst['parts'] = [];
    const geo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat(color, 0.4));
      m.position.set(0, 0, 0);
      const v = new THREE.Vector3((Math.random() - 0.5) * speed * 2, Math.random() * speed + 1.5, (Math.random() - 0.5) * speed * 2);
      parts.push({ m, v, rv: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8) });
      g.add(m);
    }
    this.bursts.push({ group: g, parts, t: 0, life: 0.7 });
  }
  private ring(at: THREE.Vector3) {
    if (!this.arenaGroup) return;
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 22), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
    m.position.copy(at); m.rotation.x = Math.PI / 2.4; this.arenaGroup.add(m);
    this.rings.push({ mesh: m, t: 0 });
  }

  // ---------- per-tick player update ----------
  private tickPlayer(ent: Ent, inp: InputPacket, dt: number) {
    ent.attackCd -= dt; ent.kickCd -= dt; ent.invulnT -= dt; ent.dodgeT -= dt; ent.dodgeCd -= dt; ent.grabCd -= dt; ent.betrayalCd -= dt;
    ent.punchT -= dt; ent.kickT -= dt; ent.hurtT -= dt; ent.wasThrown = Math.max(0, ent.wasThrown - dt);
    if (ent.body) {
      const t = ent.body.translation(); ent.pos.set(t.x, t.y, t.z);
      const v = ent.body.linvel(); ent.vel.set(v.x, v.y, v.z);
    }
    this.groundCheck(ent);
    const moveLen = Math.hypot(inp.mx, inp.mz);
    const hasMove = moveLen > 0.05;
    ent.blockHeld = inp.block && ent.state === 'active' && ent.stamina > 5;

    // state timers
    if (ent.state === 'ko') {
      ent.stateT -= dt;
      ent.ko = Math.max(0, ent.ko - dt * 18);
      if (ent.stateT <= 0) { ent.state = 'active'; ent.hp = Math.max(ent.hp, 55); ent.ko = 0; if (ent.body) ent.body.setLinvel({ x: ent.vel.x * 0.3, y: 2, z: ent.vel.z * 0.3 }, true); }
      if (ent.body) ent.body.setLinvel({ x: ent.vel.x * (1 - dt * 2.2), y: ent.vel.y * (1 - dt * 0.6), z: ent.vel.z * (1 - dt * 2.2) }, true);
      return;
    }
    if (ent.state === 'hanging') {
      ent.stateT -= dt;
      if (ent.body) ent.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      if (inp.jump) {
        ent.state = 'active';
        const inward = ent.pos.clone(); inward.y = 0; inward.normalize().multiplyScalar(-1);
        if (ent.body) { ent.body.setTranslation({ x: ent.pos.x + inward.x * 1.2, y: ent.pos.y + 1.6, z: ent.pos.z + inward.z * 1.2 }, true); ent.body.setLinvel({ x: inward.x * 4, y: 5, z: inward.z * 4 }, true); ent.pos.add(new THREE.Vector3(inward.x * 1.2, 1.6, inward.z * 1.2)); }
      } else if (ent.stateT <= 0 || inp.punch) { ent.state = 'active'; }
      return;
    }

    const grabbed = ent.state === 'grabbed' || ent.state === 'carrying';
    if (grabbed) {
      const holder = this.byId(ent.grabbedBy);
      // struggle: any frantic input
      const frantic = inp.punch || inp.kick || inp.grab || inp.jump || hasMove || inp.dodge;
      if (frantic && this.time - ent.lastStrugglePress > 0.08) { ent.struggle += 1; ent.lastStrugglePress = this.time; }
      ent.struggle = Math.max(0, ent.struggle - dt * 2.2);
      if (ent.state === 'carrying') ent.struggle = 0;
      if (holder) {
        const target = this.grabbedPos(holder);
        if (ent.body) {
          const to = target.clone().sub(ent.pos);
          ent.body.setLinvel({ x: to.x * 9, y: to.y * 9, z: to.z * 9 }, true);
          // counter-grab: punch out when holder is tired
          if (inp.punch && holder.stamina < 28 && ent.state === 'grabbed') {
            ent.struggle += 4;
          }
          if (ent.struggle >= 5) {
            // BREAK FREE!
            ent.grabbedBy = null; ent.state = 'active'; ent.struggle = 0;
            this.dropGrab(holder, false);
            const away = ent.pos.clone().sub(holder.pos).setY(0).normalize();
            if (ent.body) ent.body.setLinvel({ x: away.x * 6, y: 4.5, z: away.z * 6 }, true);
            sfx.boing(); ent.invulnT = Math.max(ent.invulnT, 0.5);
            this.onToast(`💨 ${ent.cfg.name} BROKE FREE!`);
            return;
          }
        }
      }
      return;
    }

    // ---- active control ----
    if (ent.body) {
      let speed = 6.4 * (0.35 + 0.65 * THREE.MathUtils.clamp(moveLen, 0, 1)); // analog stick magnitude (keyboard = full)
      if (ent.blockHeld) speed = 2.6;
      if (ent.grabTarget || ent.grabProp) speed = 4.6;
      if (this.eventName === 'water' && ent.pos.y < this.waterLevel + 0.4) speed *= 0.55;
      if (ent.scaleMul < 1) speed *= 0.85;
      // dodge dash
      if (inp.dodge && ent.dodgeCd <= 0 && ent.stamina > 18) {
        ent.dodgeT = 0.32; ent.dodgeCd = 0.9; ent.stamina -= 18;
        const dir = hasMove ? new THREE.Vector3(inp.mx, 0, inp.mz).normalize() : new THREE.Vector3(Math.sin(ent.yaw), 0, Math.cos(ent.yaw));
        ent.dodgeDir.copy(dir);
        if (ent.cfg.id === this.localId) sfx.whoosh();
      }
      const accel = this.slippery ? 3.2 : 14;
      let tx = 0, tz = 0;
      if (hasMove) {
        const n = new THREE.Vector3(inp.mx, 0, inp.mz).normalize();
        tx = n.x * speed; tz = n.z * speed;
        const targetYaw = Math.atan2(n.x, n.z);
        let dy = targetYaw - ent.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        ent.yaw += dy * Math.min(1, dt * (ent.grabTarget ? 6 : 11));
      }
      if (ent.dodgeT > 0) { tx = ent.dodgeDir.x * 13; tz = ent.dodgeDir.z * 13; }
      let vx = ent.vel.x, vz = ent.vel.z;
      if (ent.grounded || ent.dodgeT > 0) {
        const k = Math.min(1, accel * dt / (this.slippery ? 6 : 1));
        vx += (tx - vx) * k; vz += (tz - vz) * k;
      } else {
        vx += (tx - vx) * Math.min(1, dt * 1.6 * (this.slippery ? 0.4 : 1));
        vz += (tz - vz) * Math.min(1, dt * 1.6 * (this.slippery ? 0.4 : 1));
      }
      // jump
      if (inp.jump && ent.grounded) {
        const jumpV = 8.6 / Math.max(0.45, this.gravityMul);
        ent.body.setLinvel({ x: vx, y: jumpV, z: vz }, true);
        ent.grounded = false;
      } else {
        ent.body.setLinvel({ x: vx, y: ent.vel.y, z: vz }, true);
      }
      // ledge cling: falling near edge + grab
      const radial = Math.hypot(ent.pos.x, ent.pos.z);
      if (!ent.grounded && ent.vel.y < -1.5 && radial > this.arenaDef.groundHalf - 1.6 && radial < this.arenaDef.groundHalf + 2.5 && ent.pos.y > -1.5 && ent.pos.y < 2.2 && inp.grab) {
        ent.state = 'hanging'; ent.stateT = 2.2;
        const dirIn = ent.pos.clone(); dirIn.y = 0; dirIn.normalize().multiplyScalar(-1);
        ent.body.setTranslation({ x: ent.pos.x + dirIn.x * 0.5, y: ent.pos.y, z: ent.pos.z + dirIn.z * 0.5 }, true);
        ent.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        if (ent.cfg.id === this.localId) this.onToast('🧗 LEDGE CLING! SPACE to climb!');
        return;
      }
    }

    // stamina regen
    if (!ent.grabTarget && ent.state === 'active') ent.stamina = Math.min(100, ent.stamina + dt * 22);
    if (ent.grabTarget || ent.grabProp) {
      ent.stamina -= dt * 14;
      if (ent.stamina <= 0) { this.dropGrab(ent, false); if (ent.cfg.id === this.localId) this.onToast('🥵 Arms gave out!'); }
    }

    // actions
    if (inp.toss && (ent.grabTarget || ent.grabProp || ent.weaponId)) this.doThrow(ent);
    else if (inp.grab && !ent.grabTarget && !ent.grabProp) this.tryGrab(ent, inp);
    if (inp.grab && !inp.grabHeld && (ent.grabTarget || ent.grabProp) && !(ent.grabTarget && this.byId(ent.grabTarget)?.state === 'carrying')) {
      // tap-grab then release quickly = drop (but give bots greedy hold); local: E tap toggles off only if thrown intent? keep hold-to-hold:
      // we intentionally do NOT drop on release for players holding E via grabHeld from bots; for human, releasing E gently drops.
      if (ent.cfg.id === this.localId && !this.keys.has('KeyE')) { /* handled below */ }
    }
    // human releasing grab key drops gently (not throw)
    if ((ent.grabTarget || ent.grabProp) && !inp.grabHeld && !inp.toss && ent.cfg.id === this.localId && !ent.bot) {
      this._releaseTimer = (this._releaseTimer ?? 0) + dt;
      if (this._releaseTimer > 0.35) { this.dropGrab(ent, false); this._releaseTimer = 0; }
    } else if (ent.grabTarget || ent.grabProp) this._releaseTimer = 0;

    this.strike(ent, inp);

    // carrying ally heals over time (rescue)
    if (ent.state === 'carrying' || (ent.grabTarget && this.byId(ent.grabTarget)?.state === 'carrying')) {
      const v = this.byId(ent.grabTarget);
      if (v) { v.hp = Math.min(100, v.hp + dt * 12); v.invulnT = Math.max(v.invulnT, 0.1); }
    }
    // swim buoyancy
    if (this.eventName === 'water' && ent.pos.y < this.waterLevel && ent.body && ent.state !== 'ko') {
      ent.body.setLinvel({ x: ent.vel.x, y: Math.min(ent.vel.y + dt * 14, 2.2), z: ent.vel.z }, true);
    }
    // ko meter decay when untouched
    if (this.time - ent.lastHitT > 4) ent.ko = Math.max(0, ent.ko - dt * 7);
    ent.hp = Math.min(100, ent.hp + dt * 0.9); // slow regen keeps rounds flowing
    if (ent.hp <= 0 && ent.state !== 'ko') this.checkKO(ent, this.byId(ent.lastAttacker));
  }
  private _releaseTimer = 0;

  private updateProps(dt: number) {
    for (const p of this.props) {
      if (p.broken || !p.body || p.equippedBy) continue;
      if (p.heldBy) {
        const holder = this.byId(p.heldBy);
        if (!holder) { p.heldBy = null; continue; }
        const target = this.handPos(holder).add(new THREE.Vector3(0, 0.25, 0));
        const pos = p.mesh.position;
        const to = target.clone().sub(pos);
        p.body.wakeUp?.();
        p.body.setLinvel({ x: to.x * 10, y: to.y * 10, z: to.z * 10 }, true);
        p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        continue;
      }
      // thrown prop hitting players
      if (this.time - p.throwT < 2.2) {
        const v = p.body.linvel(); const speed = Math.hypot(v.x, v.y, v.z);
        if (speed > 4.5) {
          for (const ent of this.players) {
            if (ent.state === 'ko' || ent.state === 'dead' || ent.state === 'carrying') continue;
            const cd = p.hitCd.get(ent.cfg.id) ?? -9;
            if (this.time - cd < 0.6) continue;
            if (ent.pos.distanceTo(p.mesh.position) < 1.0) {
              p.hitCd.set(ent.cfg.id, this.time);
              const dir = new THREE.Vector3(v.x, 0, v.z);
              if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
              const st = WEAPON_STATS[p.kind] ?? { dmg: 12, kb: 10 };
              const src = this.byId(p.lastThrower);
              this.dealDamage(src, ent, st.dmg * 1.3, st.kb * 1.3, dir.normalize(), p.kind);
              if ((p.kind === 'crate' || p.kind === 'barrel')) { p.hp -= 2; if (p.hp <= 0) this.breakProp(p, src); }
              if (p.kind === 'chicken') sfx.squeak();
              p.throwT = this.time - 1.4; // one big hit then normal
            }
          }
        }
      }
      // fallen props respawn if lost
      const pos = p.mesh.position;
      if (pos.y < this.arenaDef.killY - 4) {
        p.body.setTranslation({ x: p.spawn.x, y: p.spawn.y + 2, z: p.spawn.z }, true);
        p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
    // body-body chaos: thrown players hitting others
    for (const a of this.players) {
      if (a.state === 'ko' && a.vel.length() < 5) continue;
      const flying = a.vel.length() > 6.5 && !a.grounded;
      if (!flying && a.state !== 'ko') continue;
      for (const b of this.players) {
        if (b === a || b.state === 'carrying' || b.state === 'grabbed' || b.state === 'hanging') continue;
        if (a.pos.distanceTo(b.pos) < 1.05) {
          const dir = b.pos.clone().sub(a.pos).setY(0);
          if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
          const src = this.byId(a.lastAttacker);
          this.dealDamage(src && src !== b ? src : this.entWorker(a), b, 13, 9, dir.normalize(), 'body');
          if (src && src.cfg.id === this.localId) this.onToast('🎳 DOUBLE DECKER! Human bowling!');
          sfx.boing();
        }
      }
    }
  }
  private entWorker(ent: Ent) { return ent; }

  private updateMode(dt: number) {
    if (this.demo) return;
    if (this.mode === 'hill' && this.hillMesh) {
      // zone wanders every ~14s
      this.matchT += 0; // no-op keep
      if (!this._hillT) this._hillT = 0;
      this._hillT -= dt;
      if (this._hillT <= 0) { this._hillT = 14; this.hillPos.set((Math.random() - 0.5) * this.arenaDef.groundHalf, 1, (Math.random() - 0.5) * this.arenaDef.groundHalf); this.onBanner('👑 HILL MOVED!', 'Get in the ring!'); sfx.ding(); }
      this.hillMesh.position.x += (this.hillPos.x - this.hillMesh.position.x) * dt * 3;
      this.hillMesh.position.z += (this.hillPos.z - this.hillMesh.position.z) * dt * 3;
      if (this.hillLight) this.hillLight.position.set(this.hillMesh.position.x, 2.5, this.hillMesh.position.z);
      const inside = this.players.filter(p => p.state !== 'ko' && p.state !== 'dead' && Math.hypot(p.pos.x - this.hillMesh!.position.x, p.pos.z - this.hillMesh!.position.z) < 3.3);
      for (const p of inside) { p.score += dt * 1.4; p._hillAcc = (p._hillAcc ?? 0) + dt; }
    }
    if (this.mode === 'idiot' && this.idiotId) {
      this.idiotTimer += dt;
      const idiot = this.byId(this.idiotId);
      if (idiot) {
        const carrier = this.byId(idiot.grabbedBy);
        if (idiot.state !== 'carrying' && idiot.state !== 'grabbed') { /* free idiot stands */ }
        // scoring: carrier holding idiot inside center ring scores
        if (carrier && idiot.state === 'carrying') {
          const d = Math.hypot(carrier.pos.x, carrier.pos.z);
          if (d < 3.4) {
            carrier.score += dt * 2;
            carrier._idiotAcc = (carrier._idiotAcc ?? 0) + dt;
            if ((carrier._idiotAcc ?? 0) >= 2) { carrier._idiotAcc = 0; this.onToast(`👑 ${carrier.cfg.name} is carrying the Idiot to glory!`); }
          }
        }
        if (this.idiotTimer > 28 || (idiot.state === 'ko')) {
          this.idiotTimer = 0;
          const others = this.players.filter(p => p.cfg.id !== this.idiotId && !this.cloneIds.has(p.cfg.id));
          const pick = others[Math.floor(Math.random() * others.length)];
          if (pick) { this.idiotId = pick.cfg.id; this.onBanner('👑 NEW IDIOT!', `${pick.cfg.name} — carry them to the center ring!`); sfx.ding(); }
        }
      }
    }
    if (this.mode === 'friendship') {
      // last 30s betrayal frenzy hint
      if (this.timeLeft < 30 && !this._frenzy) { this._frenzy = true; this.onBanner('💔 FINAL BETRAYAL FRENZY!', 'Backstab ANYONE for triple points'); sfx.eventAlarm(); }
    }
  }
  private _hillT = 0; private _frenzy = false;

  private checkWin() {
    if (this.demo || this.state !== 'playing') return;
    const target = this.mode === 'hill' ? 60 : this.mode === 'idiot' ? 18 : 12;
    const leader = [...this.players].filter(p => !this.cloneIds.has(p.cfg.id)).sort((a, b) => b.score - a.score)[0];
    if (leader && leader.score >= target) { this.endMatch(); return; }
    if (this.timeLeft <= 0) this.endMatch();
  }
  private endMatch() {
    this.state = 'ended';
    const results: MatchResult[] = [...this.players].filter(p => !this.cloneIds.has(p.cfg.id))
      .map(p => ({ id: p.cfg.id, name: p.cfg.name, css: this.cssOf(p.cfg.color), score: Math.floor(p.score), kos: p.stats.kos, falls: p.stats.falls, throws: p.stats.throws, damage: Math.round(p.stats.damage), grabs: p.stats.grabs, isLocal: p.cfg.id === this.localId, team: p.cfg.team }))
      .sort((a, b) => b.score - a.score || b.kos - a.kos);
    this._results = results;
    this.onMatchEnd(results);
    const localWin = results[0]?.isLocal;
    if (localWin) sfx.victory(); else sfx.defeat();
    // confetti bursts over winner
    const w = this.byId(results[0]?.id ?? null);
    if (w) for (let i = 0; i < 5; i++) this.burst(w.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 2 + i * 0.5, (Math.random() - 0.5) * 4)), PALETTE[i % PALETTE.length], 16, 4);
    this.onBanner(localWin ? '👑 YOU WIN!' : `👑 ${results[0]?.name} WINS!`, 'Rematch? You know you want to.');
  }

  // ---------- pose / rendering ----------
  private poseEnt(ent: Ent, dt: number) {
    const P = ent.parts;
    const speedH = Math.hypot(ent.vel.x, ent.vel.z);
    ent.walkPhase += dt * (2 + speedH * 1.6) * (ent.grounded ? 1 : 0.4);
    const wp = ent.walkPhase;
    const t = this.time;
    // base reset targets
    let aLx = 0.15, aRx = 0.15, aLz = 0.18, aRz = -0.18, fLx = -0.25, fRx = -0.25;
    let lLx = 0, lRx = 0, sLx = 0.1, sRx = 0.1;
    let bodyRX = 0, bodyRY = 0, bodyY = 0;
    P.head.rotation.set(0, 0, 0);
    if (ent.state === 'ko') {
      bodyRX = -1.35; bodyY = -0.55;
      aLx = -0.6 + Math.sin(wp * 0.7) * 0.3; aRx = -1.2; aLz = 0.9; aRz = -0.7;
      lLx = 0.4; lRx = -0.3; sLx = 0.7; sRx = 0.2;
      P.head.rotation.z = 0.5; P.head.rotation.x = 0.3;
      ent.stars.visible = true;
    } else if (ent.state === 'grabbed' || ent.state === 'carrying') {
      ent.stars.visible = ent.state === 'grabbed';
      const flail = ent.state === 'carrying' ? 0.7 : 1.5;
      aLx = -1.4 + Math.sin(t * 17 + wp) * flail; aRx = -1.4 + Math.cos(t * 19 + wp) * flail;
      aLz = 0.7 + Math.sin(t * 13) * 0.5; aRz = -0.7 - Math.cos(t * 15) * 0.5;
      fLx = -0.6 + Math.sin(t * 21) * 0.8; fRx = -0.6 + Math.cos(t * 23) * 0.8;
      lLx = Math.sin(t * 15 + wp) * 0.9; lRx = Math.cos(t * 16 + wp) * 0.9; sLx = 0.6; sRx = 0.6;
      bodyRX = ent.state === 'carrying' ? -0.5 : 0.25 + Math.sin(t * 9) * 0.2;
      P.head.rotation.z = Math.sin(t * 11) * 0.4;
    } else if (ent.state === 'hanging') {
      ent.stars.visible = false;
      aLx = -2.9; aRx = -2.9; aLz = 0.25; aRz = -0.25; fLx = -0.7; fRx = -0.7;
      lLx = 0.3; lRx = -0.2; bodyRX = 0.15;
    } else {
      ent.stars.visible = false;
      const swing = Math.min(1, speedH / 5) * (ent.grounded ? 0.75 : 0.25);
      if (!ent.grounded) { aLx = -0.5; aRx = -0.5; lLx = 0.5; lRx = -0.35; sLx = 0.5; sRx = 0.3; bodyRX = 0.12; }
      else {
        aLx += Math.sin(wp) * swing; aRx += -Math.sin(wp) * swing;
        lLx = Math.sin(wp) * swing * 1.1; lRx = -Math.sin(wp) * swing * 1.1;
        sLx = Math.max(0, -Math.cos(wp)) * swing + 0.12; sRx = Math.max(0, Math.cos(wp)) * swing + 0.12;
      }
      // breathing / idle bounce
      bodyY = Math.sin(t * 2.4 + wp * 0.2) * 0.03;
      bodyRX = speedH * 0.012;
      if (ent.blockHeld) { aLx = -1.15; aRx = -1.15; fLx = -1.5; fRx = -1.5; aLz = 0.55; aRz = -0.55; bodyRX = -0.12; }
      if (ent.grabTarget || ent.grabProp) {
        const carriedAlly = ent.grabTarget && this.byId(ent.grabTarget)?.state === 'carrying';
        aLx = carriedAlly ? -2.4 : -1.25; aRx = carriedAlly ? -2.4 : -1.25;
        aLz = 0.35; aRz = -0.35; fLx = -0.5; fRx = -0.5;
        bodyRX = carriedAlly ? -0.18 : 0.22;
      }
      if (ent.punchT > 0) {
        const k = ent.punchT / 0.24;
        const ext = Math.sin((1 - k) * Math.PI);
        aRx = -1.55 * ext - 0.1; fRx = -0.05 * ext;
        bodyRY = -0.35 * ext; bodyRX += 0.18 * ext;
      }
      if (ent.kickT > 0) {
        const k = ent.kickT / 0.4; const ext = Math.sin((1 - k) * Math.PI);
        lRx = -1.7 * ext; sRx = 0.08 * ext; aLx = -0.9 * ext; aRx = -0.3; bodyRX -= 0.25 * ext;
      }
      if (ent.hurtT > 0) { bodyRX += -0.3 * (ent.hurtT / 0.35); P.head.rotation.x = -0.35 * (ent.hurtT / 0.35); }
      if (ent.dodgeT > 0) { bodyRX = 0.7; aLx = -2.2; aRx = -2.2; }
      if (this.state === 'ended') {
        const res = this._results;
        const rank = res ? res.findIndex(r2 => r2.id === ent.cfg.id) : -1;
        if (rank === 0) { aLx = -3.0; aRx = -3.0; bodyY = Math.abs(Math.sin(t * 7)) * 0.35; lLx = Math.sin(t * 7) * 0.4; lRx = -lLx; }
        else if (rank > 0) { bodyRX = -1.2; aLx = -0.4; aRx = -0.9; }
      }
    }
    const L = (o: THREE.Object3D, x: number, y: number, z: number) => { o.rotation.x += (x - o.rotation.x) * Math.min(1, dt * 16); o.rotation.y += (y - o.rotation.y) * Math.min(1, dt * 16); o.rotation.z += (z - o.rotation.z) * Math.min(1, dt * 16); };
    L(P.armL, aLx, 0, aLz); L(P.armR, aRx, 0, aRz); L(P.foreL, fLx, 0, 0); L(P.foreR, fRx, 0, 0);
    L(P.legL, lLx, 0, 0.04); L(P.legR, lRx, 0, -0.04); L(P.shinL, sLx, 0, 0); L(P.shinR, sRx, 0, 0);
    P.body.rotation.x += (bodyRX - P.body.rotation.x) * Math.min(1, dt * 12);
    P.body.rotation.y += (bodyRY - P.body.rotation.y) * Math.min(1, dt * 12);
    P.body.position.y += (((ent.scaleMul < 1 ? 0.1 : 0) + bodyY) - P.body.position.y) * Math.min(1, dt * 10);
    // sync pos
    const g = P.group;
    if (this.remote) {
      const tp = this.remoteTargets.get(ent.cfg.id);
      if (tp) ent.pos.lerp(tp, Math.min(1, dt * 14));
    }
    g.position.set(ent.pos.x, ent.pos.y - 0.82 * ent.scaleMul, ent.pos.z);
    g.rotation.y = ent.yaw;
    g.scale.setScalar(ent.scaleMul * (this.cloneIds.has(ent.cfg.id) ? 1 : 1));
    P.body.scale.setScalar(1);
    // stars spin
    if (ent.stars.visible) ent.stars.rotation.y = t * 4;
    // hat bounce
    if (P.hat) P.hat.rotation.z = Math.sin(t * 3 + wp) * 0.06 * (speedH > 0.5 ? 1 : 0.3);
  }
  private _results: MatchResult[] | null = null;

  private syncPropMeshes() {
    for (const p of this.props) {
      if (p.broken) continue;
      if (p.equippedBy) continue; // attached to fore arm
      if (!p.body) continue;
      const t = p.body.translation(); const r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      if (p.kind === 'chicken' && p.heldBy === null && Math.random() < 0.002) sfx.squeak();
    }
  }

  private updateCamera(dt: number) {
    const local = this.byId(this.localId) ?? this.players[0];
    let target: THREE.Vector3;
    if (this.demo || !local) {
      const a = this.time * 0.07;
      target = new THREE.Vector3(0, 1, 0);
      this.camera.position.set(Math.cos(a) * 19, 9 + Math.sin(this.time * 0.11) * 2, Math.sin(a) * 19);
      this.camera.lookAt(0, 1, 0);
      return;
    }
    target = local.pos.clone();
    // smooth follow stored
    this._camPos.lerp(target.clone().add(new THREE.Vector3(0, 1.2, 0)), Math.min(1, dt * 5));
    const off = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), Math.cos(this.camYaw) * Math.cos(this.camPitch)).multiplyScalar(this.camDist);
    const desired = this._camPos.clone().add(off);
    // keep camera above ground-ish
    desired.y = Math.max(desired.y, 1.2);
    const shakeAmp = this.settings.screenShake ? this.shake : 0;
    if (shakeAmp > 0.005) {
      desired.x += (Math.random() - 0.5) * shakeAmp * 1.4;
      desired.y += (Math.random() - 0.5) * shakeAmp * 1.1;
    }
    this.camera.position.lerp(desired, Math.min(1, dt * 8));
    this.camera.lookAt(this._camPos.x, this._camPos.y + 0.4, this._camPos.z);
  }
  private _camPos = new THREE.Vector3(0, 2, 0);
  private _lastFrameTs = 0; private _watchdog: number | null = null;

  private pushHud(force = false) {
    const now = performance.now(); void now;
    const local = this.byId(this.localId);
    const hud: HudState = {
      timeLeft: Math.max(0, Math.ceil(this.timeLeft)), mode: this.mode, modeName: MODE_NAMES[this.mode], arenaName: this.arenaDef.name,
      players: [...this.players].filter(p => !this.cloneIds.has(p.cfg.id)).sort((a, b) => b.score - a.score)
        .map(p => ({ id: p.cfg.id, name: p.cfg.name, css: this.cssOf(p.cfg.color), color: p.cfg.color, score: Math.floor(p.score), hp: Math.round(p.hp), ko: Math.round(p.ko), team: p.cfg.team, weapon: p.weaponId ? (this.props.find(x => x.id === p.weaponId)?.kind ?? null) : null, isLocal: p.cfg.id === this.localId })),
      local: local ? { hp: Math.round(local.hp), ko: Math.round(local.ko), weapon: local.weaponId ? (this.props.find(x => x.id === local.weaponId)?.kind ?? null) : null, stamina: Math.round(local.stamina), score: Math.floor(local.score), state: local.state } : null,
      eventName: this.eventName, eventText: this.eventName ? this.eventT.toFixed(0) + 's' : '', state: this.state, hillActive: this.mode === 'hill',
    };
    this.onHud(hud);
  }

  // ---------- multiplayer snapshots ----------
  getSnapshot(): any {
    return {
      t: this.time, timeLeft: this.timeLeft, state: this.state, mode: this.mode, eventName: this.eventName,
      players: this.players.map(p => ({
        id: p.cfg.id, name: p.cfg.name, color: p.cfg.color, hat: p.cfg.hat, team: p.cfg.team,
        x: +p.pos.x.toFixed(3), y: +p.pos.y.toFixed(3), z: +p.pos.z.toFixed(3),
        vx: +p.vel.x.toFixed(2), vy: +p.vel.y.toFixed(2), vz: +p.vel.z.toFixed(2),
        yaw: +p.yaw.toFixed(3), hp: Math.round(p.hp), ko: Math.round(p.ko), score: +p.score.toFixed(1),
        state: p.state, punchT: +Math.max(0, p.punchT).toFixed(2), kickT: +Math.max(0, p.kickT).toFixed(2),
        weaponKind: p.weaponId ? (this.props.find(x => x.id === p.weaponId)?.kind ?? null) : null,
        grabT: p.grabTarget, grabbedBy: p.grabbedBy, block: p.blockHeld, scale: p.scaleMul,
      })),
      props: this.props.filter(p => !p.broken).map(p => ({
        id: p.id, kind: p.kind, x: +p.mesh.position.x.toFixed(3), y: +p.mesh.position.y.toFixed(3), z: +p.mesh.position.z.toFixed(3),
        q: [+p.mesh.quaternion.x.toFixed(3), +p.mesh.quaternion.y.toFixed(3), +p.mesh.quaternion.z.toFixed(3), +p.mesh.quaternion.w.toFixed(3)],
        equippedBy: p.equippedBy, heldBy: p.heldBy,
      })),
      hill: this.hillMesh ? { x: this.hillMesh.position.x, z: this.hillMesh.position.z } : null,
      idiotId: this.idiotId,
      results: this.state === 'ended' ? this._results : null,
    };
  }
  applySnapshot(snap: any) {
    this.remoteSnaps.push({ t: performance.now(), s: snap });
    if (this.remoteSnaps.length > 24) this.remoteSnaps.shift();
    this.mode = snap.mode ?? this.mode; this.state = snap.state ?? this.state; this.timeLeft = snap.timeLeft ?? this.timeLeft;
    this.eventName = snap.eventName ?? '';
    // delayed interpolation: use snapshot ~100ms old
    const now = performance.now();
    let use = snap;
    for (const e of this.remoteSnaps) { if (now - e.t > 90) use = e.s; }
    if (use?.players) {
      // create missing players
      for (const rp of use.players) {
        if (!this.byId(rp.id)) {
          const cfg: PlayerCfg = { id: rp.id, name: rp.name, color: rp.color, hat: rp.hat, team: rp.team };
          const before = this.players.length;
          this.spawnPlayer(cfg, before, (this.arenaGroup ?? this.scene) as THREE.Group);
          void before;
        }
      }
      // remove stale
      this.players = this.players.filter(p => use.players.some((rp: any) => rp.id === p.cfg.id) || !this.remote);
      for (const rp of use.players) {
        const ent = this.byId(rp.id); if (!ent) continue;
        this.remoteTargets.set(rp.id, new THREE.Vector3(rp.x, rp.y, rp.z));
        ent.yaw = rp.yaw; ent.hp = rp.hp; ent.ko = rp.ko; ent.score = rp.score; ent.state = rp.state;
        ent.vel.set(rp.vx, rp.vy, rp.vz); ent.punchT = rp.punchT; ent.kickT = rp.kickT; ent.blockHeld = !!rp.block;
        ent.scaleMul = rp.scale ?? 1;
        if (rp.weaponKind && !ent.weaponId) {
          // find or create weapon visual attached
          let p = this.props.find(x => x.id === 'snap-' + rp.id);
          if (!p) {
            const mesh = buildWeaponMesh(rp.weaponKind);
            ent.parts.foreR.add(mesh); mesh.position.set(0, -0.38, 0.08); mesh.rotation.set(Math.PI / 2.3, 0, 0); mesh.scale.setScalar(1.15);
            p = { id: 'snap-' + rp.id, kind: rp.weaponKind, body: null, collider: null, mesh, hp: 99, heldBy: null, equippedBy: rp.id, active: true, lastThrower: null, throwT: 0, hitCd: new Map(), spawn: mesh.position.clone(), broken: false, rotY: 0 };
            this.props.push(p); ent.weaponId = p.id;
          }
        } else if (!rp.weaponKind && ent.weaponId) {
          const p = this.props.find(x => x.id === ent.weaponId);
          if (p) { if (p.mesh.parent) p.mesh.parent.remove(p.mesh); p.mesh.removeFromParent(); this.props = this.props.filter(x => x !== p); }
          ent.weaponId = null;
        }
      }
      // props from snapshot
      if (use.props) {
        for (const rpr of use.props) {
          if (rpr.equippedBy) continue;
          let p = this.props.find(x => x.id === rpr.id);
          if (!p) {
            const mesh = buildWeaponMesh(rpr.kind);
            if (rpr.kind === 'crate') { const b = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), mat(0xb08348, 0.75)); b.castShadow = true; mesh.add(b); }
            if (rpr.kind === 'barrel') { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.78, 14), mat(0x2e7de6, 0.5)); b.castShadow = true; mesh.add(b); }
            (this.arenaGroup ?? this.scene).add(mesh);
            p = { id: rpr.id, kind: rpr.kind, body: null, collider: null, mesh, hp: 99, heldBy: null, equippedBy: null, active: true, lastThrower: null, throwT: 0, hitCd: new Map(), spawn: new THREE.Vector3(), broken: false, rotY: 0 };
            this.props.push(p);
          }
          p.mesh.position.set(rpr.x, rpr.y, rpr.z);
          if (rpr.q) p.mesh.quaternion.set(rpr.q[0], rpr.q[1], rpr.q[2], rpr.q[3]);
        }
      }
    }
    if (use?.state === 'ended' && use?.results && !(this as any)._remoteEndedFired) {
      (this as any)._remoteEndedFired = true;
      this._results = use.results;
      this.onMatchEnd(use.results);
    }
    this.pushHud(true);
  }

  // ---------- main loop ----------
  private frame(ts: number) {
    if (!this.ready) return;
    // Adaptive resolution: hold frame pacing by scaling pixel ratio down/up.
    // This is what keeps software-rendered (no hardware acceleration) devices smooth.
    if (this._prevTs > 0) {
      const raw = (ts - this._prevTs) / 1000;
      if (raw > 0 && raw < 0.25) {
        this._emaDt = this._emaDt * 0.95 + raw * 0.05;
        if (++this._prFrames >= 90) {
          this._prFrames = 0;
          const minPr = this._swRenderer ? 0.55 : 0.75;
          let next = this._prCur;
          if (this._emaDt > 0.026 && next > minPr) next = Math.max(minPr, next - 0.25);
          else if (this._emaDt < 0.0155 && next < this._prCap) next = Math.min(this._prCap, next + 0.25);
          if (next !== this._prCur) { this._prCur = next; this.renderer.setPixelRatio(next); }
        }
      }
    }
    this._prevTs = ts;
    let dt = Math.min(0.05, (ts - this.lastTs) / 1000); this.lastTs = ts;
    if (this.hitstop > 0) { this.hitstop -= dt; dt *= 0.12; }
    this.time += dt * (this.paused ? 0 : 1);
    const t = this.time;
    // clouds drift, heli
    for (const c of this.clouds) { c.position.x += dt * 0.7; if (c.position.x > 55) c.position.x = -55; }
    if (this.helicopter) {
      this.heliT += dt;
      const a = this.heliT * 0.12;
      this.helicopter.position.set(Math.cos(a) * 24, 15 + Math.sin(this.heliT * 0.7) * 1.2, Math.sin(a) * 24);
      this.helicopter.rotation.y = -a;
      const rotor = this.helicopter.getObjectByName('rotor'); if (rotor) rotor.rotation.y += dt * 28;
    }
    // particles
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]; b.t += dt;
      for (const pt of b.parts) { pt.v.y -= 9.8 * dt * 0.6; pt.m.position.addScaledVector(pt.v, dt); pt.m.rotation.x += pt.rv.x * dt; pt.m.rotation.y += pt.rv.y * dt; const s = Math.max(0, 1 - b.t / b.life); pt.m.scale.setScalar(s); }
      if (b.t > b.life) { this.arenaGroup?.remove(b.group); this.bursts.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; const s = 1 + r.t * 9; r.mesh.scale.setScalar(s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - r.t * 2.2);
      if (r.t > 0.42) { this.arenaGroup?.remove(r.mesh); this.rings.splice(i, 1); }
    }
    if (this.hillMesh) this.hillMesh.rotation.y = t * 0.8;

    if (!this.remote && this.world && this.state !== 'menu' && !this.paused) {
      this.acc += dt;
      const STEP = 1 / 60;
      let steps = 0;
      while (this.acc >= STEP && steps < 4) {
        this.acc -= STEP; steps++;
        this.fixedStep(STEP);
      }
      if (steps === 4) this.acc = 0;
    } else if (this.remote) {
      // remote: drain local pressed so guest input packet fresh
      this.localInput();
      // still pose with snapshot data
      for (const p of this.players) {
        // yaw from snapshot handled; walk phase from vel
        this.poseEnt(p, dt);
        if (p.state === 'ended' as any) { /* noop */ }
      }
      // water / event visuals from eventName
      if (this.waterMesh) this.waterMesh.position.y = this.eventName === 'water' ? -0.6 : -60;
    } else {
      // menu idle: still step world lightly if players exist (demo handled by fixedStep via state playing/demo)
      this.acc += dt;
      if (this.acc >= 1 / 60 && this.state === 'playing') { this.acc = 0; this.fixedStep(1 / 60); }
    }

    if (!this.remote) for (const p of this.players) this.poseEnt(p, dt);
    if (!this.remote) this.syncPropMeshes();
    this.updateCamera(dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    // scale shrink visual already in pose; water rise visual
    if (this.eventName === 'water' && this.waterMesh) {
      this.waterLevel = Math.min(0.4, this.waterLevel + dt * 0.12);
      this.waterMesh.position.y = this.waterLevel;
    }
    if (this.eventName === 'quake') {
      for (const p of this.players) { if (p.body && Math.random() < dt * 6) p.body.setLinvel({ x: p.vel.x + (Math.random() - 0.5) * 2.4, y: p.vel.y, z: p.vel.z + (Math.random() - 0.5) * 2.4 }, true); }
      if (Math.random() < dt * 8) { const p = this.players[0]; if (p) this.burst(p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 10, -0.7, (Math.random() - 0.5) * 10)), 0xb8a888, 5, 2); }
      this.shake = Math.max(this.shake, 0.16);
    }
    // giant hand animation
    if (this.handGroup && this.handGroup.visible && this.eventName === 'hand') {
      const h = this.handState;
      if (h.mode === 'wait') {
        h.t -= dt;
        this.handGroup.position.y = Math.max(3.2, this.handGroup.position.y - dt * 9);
        this.handGroup.position.x += (h.target.x - this.handGroup.position.x) * dt * 3;
        this.handGroup.position.z += (h.target.z - this.handGroup.position.z) * dt * 3;
        if (h.t <= 0) { h.mode = 'slam'; h.t = 0.12; }
      } else if (h.mode === 'slam') {
        this.handGroup.position.y = Math.max(0.4, this.handGroup.position.y - dt * 46);
        if (this.handGroup.position.y <= 0.6) {
          h.mode = 'rise'; h.t = 1.0; sfx.thud(); this.shake = Math.max(this.shake, 0.65);
          for (const p of this.players) {
            const d = Math.hypot(p.pos.x - h.target.x, p.pos.z - h.target.z);
            if (d < 2.7 && p.state !== 'ko') {
              const dir = p.pos.clone().sub(h.target).setY(0); if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
              this.dealDamage(null, p, 22, 13, dir.normalize(), 'hand');
              if (p.cfg.id === this.localId) this.onToast('🖐️ HIGH-FIVE OF DOOM!');
            }
          }
          this.ring(this.handGroup.position.clone().setY(0.3));
          this.burst(this.handGroup.position.clone().setY(0.4), 0xcbb490, 14, 3.5);
        }
      } else if (h.mode === 'rise') {
        h.t -= dt; this.handGroup.position.y += dt * 11;
        if (h.t <= 0) this.pickHandTarget();
      }
    }

    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.12; if (this.state === 'playing' || this.state === 'ended') this.pushHud(); }
    // host snapshot broadcast
    if (this.isHost && this.onSnapshot) {
      this.snapT -= dt;
      if (this.snapT <= 0) { this.snapT = 0.1; this.onSnapshot(this.getSnapshot()); }
    }
    this.pressed.clear();
    this.renderer.render(this.scene, this.camera);
  }

  private fixedStep(dt: number) {
    // match timers
    if (!this.demo && this.state === 'playing') {
      this.timeLeft -= dt;
      this.matchT += dt;
      if (this.eventName) { this.eventT -= dt; if (this.eventT <= 0) this.endEvent(); }
      else if (this.time > this.nextEventAt && this.matchT > 12) {
        const pool = ['lowgrav', 'quake', 'slippery', 'water', 'shrink', 'hand', 'clones'];
        this.triggerEvent(pool[Math.floor(Math.random() * pool.length)]);
      }
    }
    // inputs
    const localEnt = this.byId(this.localId);
    for (const ent of this.players) {
      let inp: InputPacket;
      if (ent.bot) inp = this.botThink(ent, dt);
      else if (ent.cfg.id === this.localId) inp = this.localInput();
      else inp = { ...ent.remoteInput };
      // clear one-shot after read
      if (!ent.bot && ent.cfg.id !== this.localId) ent.remoteInput = emptyInput();
      this.tickPlayer(ent, inp, dt);
    }
    this.updateProps(dt);
    this.updateMode(dt);
    // ring-outs
    for (const ent of [...this.players]) {
      if (ent.pos.y < this.arenaDef.killY) {
        const wasClone = this.cloneIds.has(ent.cfg.id);
        ent.stats.falls++;
        const src = this.byId(ent.lastAttacker);
        if (!wasClone) {
          if (src && src !== ent && this.time - ent.lastHitT < 6) {
            const pts = 2;
            if (this.mode === 'ffa' || this.mode === 'idiot') src.score += pts;
            else if (this.mode === 'teams' || this.mode === 'friendship') { if (!this.isAlly(src, ent)) src.score += pts; }
            else if (this.mode === 'hill') src.score += 1;
            if (!this.isAlly(src, ent)) { src.stats.kos++; this.onToast(`🕳️ ${src.cfg.name} sent ${ent.cfg.name} to the void!`); }
          } else this.onToast(`🕳️ ${ent.cfg.name} took the scenic route down`);
        }
        sfx.splat();
        if (wasClone) { this.burst(ent.pos.clone().setY(2), 0xb44ae0, 14, 3); if (ent.body) { try { ent.body.setEnabled(false); } catch { /* */ } } ent.parts.group.visible = false; this.players = this.players.filter(p => p !== ent); this.cloneIds.delete(ent.cfg.id); }
        else this.respawn(ent);
      }
    }
    if (this.world) this.world.step();
    // after step, poses read fresh positions next tickPlayer; also update stored pos immediately for camera smooth
    for (const ent of this.players) {
      if (ent.body) { const t = ent.body.translation(); ent.pos.set(t.x, t.y, t.z); const v = ent.body.linvel(); ent.vel.set(v.x, v.y, v.z); }
    }
    this.checkWin();
    void localEnt;
  }

  setResults(r: MatchResult[]) { this._results = r; }
}
