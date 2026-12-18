// Procedural WebAudio SFX — no assets needed, everything synthesized.
export class SoundBank {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  musicOn = true;
  private musicTimer: number | null = null;
  private step = 0;

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.55, this.ctx.currentTime);
  }
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t);
  }
  click() { this.ensure(); this.tone(700, 0.07, 'square', 0.12, 500); }
  punch(heavy = false) { this.noise(0.12, heavy ? 0.7 : 0.45, heavy ? 900 : 1400); this.tone(heavy ? 110 : 160, 0.12, 'sine', heavy ? 0.6 : 0.35, 50); }
  whoosh() { this.noise(0.18, 0.18, 2600); }
  thud() { this.tone(80, 0.18, 'sine', 0.5, 40); this.noise(0.1, 0.25, 500); }
  boing() { this.tone(180, 0.35, 'sine', 0.35, 620); }
  squeak() { this.ensure(); const base = 900 + Math.random() * 400; this.tone(base, 0.09, 'sine', 0.3, base * 1.8); this.tone(base * 1.4, 0.1, 'sine', 0.22, base * 0.8, 0.08); }
  grab() { this.noise(0.08, 0.3, 1800); this.tone(300, 0.09, 'triangle', 0.25, 180); }
  throwWhoosh() { this.tone(400, 0.3, 'sawtooth', 0.1, 900); this.noise(0.25, 0.2, 3000); }
  ko() { this.tone(600, 0.5, 'sawtooth', 0.3, 60); this.noise(0.3, 0.4, 700); }
  splat() { this.noise(0.25, 0.4, 600); this.tone(200, 0.2, 'sine', 0.3, 50); }
  breakThing() { this.noise(0.3, 0.5, 2000); this.tone(500, 0.2, 'square', 0.15, 90); }
  ding() { this.tone(1200, 0.25, 'sine', 0.25, 1800); }
  quackSqueak() { this.squeak(); }
  victory() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.3, undefined, i * 0.14)); }
  defeat() { [400, 350, 300, 200].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.25, f * 0.8, i * 0.18)); }
  eventAlarm() { [880, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'square', 0.18, undefined, i * 0.13)); }

  startMusic() {
    this.ensure();
    if (this.musicTimer !== null || !this.musicOn) return;
    const bass = [55, 55, 82.4, 55, 65.4, 55, 98, 73.4];
    const tick = () => {
      if (!this.musicOn) return;
      const i = this.step++ % 16;
      if (i % 2 === 0) this.tone(bass[(i / 2) | 0], 0.18, 'triangle', 0.10);
      if (i % 4 === 2) this.noise(0.05, 0.10, 6000);
      if (i % 8 === 4) this.punch(false);
      if (i % 16 === 12) this.tone(440 + (this.step % 3) * 110, 0.2, 'square', 0.05);
    };
    this.musicTimer = window.setInterval(tick, 190);
  }
  stopMusic() { if (this.musicTimer !== null) { clearInterval(this.musicTimer); this.musicTimer = null; } }
}
export const sfx = new SoundBank();
