// One Web Audio mixer for the game. All sounds are synthesized (no recordings bundled).
export type Sfx =
  | "rifle" | "pistol" | "shotgun" | "marksman" | "empty" | "reload" | "hit" | "headshot" | "kill"
  | "hurt" | "explosion" | "pickup" | "levelup" | "banner" | "jump" | "land" | "throw" | "death";

const SHOT: Record<string, { dur: number; freq: number; thump: number; gain: number }> = {
  rifle: { dur: 0.11, freq: 2400, thump: 150, gain: 0.5 },
  pistol: { dur: 0.13, freq: 1800, thump: 190, gain: 0.55 },
  shotgun: { dur: 0.28, freq: 1100, thump: 90, gain: 0.8 },
  marksman: { dur: 0.4, freq: 1500, thump: 70, gain: 0.85 },
};

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = 0;
  volume = 0.7;

  /** Call from a user gesture. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        const master = ctx.createGain();
        master.gain.value = this.volume;
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -10;
        limiter.ratio.value = 12;
        master.connect(limiter).connect(ctx.destination);
        const n = ctx.sampleRate;
        const buf = ctx.createBuffer(1, n, n);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.master = master;
        this.noise = buf;
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }

  private burst(dur: number, freq: number, gain: number, type: BiquadFilterType = "lowpass"): void {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.25), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5, dur + 0.02);
    this.track(src);
  }

  private tone(f0: number, f1: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0): void {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
    this.track(o);
  }

  private track(n: AudioScheduledSourceNode): void {
    this.voices++;
    n.onended = () => {
      this.voices--;
    };
  }

  /** Play a sound. `dist` in meters attenuates it (0 = at the listener). */
  play(name: Sfx, dist = 0): void {
    if (!this.ctx || this.voices > 28 || document.hidden) return;
    const att = 1 / (1 + dist * dist * 0.004);
    if (att < 0.03) return;
    const shot = SHOT[name];
    if (shot) {
      this.burst(shot.dur, shot.freq, shot.gain * att, "lowpass");
      this.tone(shot.thump, shot.thump * 0.4, shot.dur * 0.9, 0.5 * shot.gain * att, "triangle");
      return;
    }
    switch (name) {
      case "empty": this.tone(900, 700, 0.04, 0.12, "square"); break;
      case "reload": this.tone(520, 300, 0.05, 0.14, "square"); this.tone(760, 420, 0.06, 0.16, "square", 0.16); break;
      case "hit": this.tone(1500, 1100, 0.05, 0.16, "square"); break;
      case "headshot": this.tone(2100, 1500, 0.07, 0.2, "square"); this.tone(2900, 2300, 0.08, 0.14, "sine", 0.03); break;
      case "kill": this.tone(660, 660, 0.09, 0.2, "triangle"); this.tone(990, 990, 0.16, 0.2, "triangle", 0.08); break;
      case "hurt": this.burst(0.12, 500, 0.35 * att); this.tone(140, 70, 0.15, 0.3, "sine"); break;
      case "death": this.tone(300, 50, 0.7, 0.35, "sawtooth"); break;
      case "explosion": this.burst(0.9, 700, 1.0 * att); this.tone(90, 28, 0.8, 0.9 * att, "sine"); break;
      case "pickup": this.tone(520, 780, 0.09, 0.18, "triangle"); this.tone(780, 1170, 0.12, 0.18, "triangle", 0.08); break;
      case "levelup": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.22, 0.2, "triangle", i * 0.1)); break;
      case "banner": this.tone(196, 196, 0.35, 0.22, "sawtooth"); this.tone(294, 294, 0.45, 0.2, "sawtooth", 0.12); break;
      case "jump": this.burst(0.08, 600, 0.08); break;
      case "land": this.burst(0.1, 300, 0.16); break;
      case "throw": this.burst(0.16, 1200, 0.1, "bandpass"); break;
    }
  }
}
