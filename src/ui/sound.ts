import type { Settings } from './settings.ts';

export type SoundId = 'card' | 'decide' | 'war' | 'fall' | 'alarm' | 'news' | 'goal';

/** WebAudio で合成する効果音。作れない環境では黙って無音 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private failed = false;
  private readonly last = new Map<SoundId, number>();
  private readonly settings: Settings;

  constructor(settings: Settings) { this.settings = settings; }

  /** 最初の操作で呼ぶ */
  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
        this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.apply();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { /* 無音のまま */ });
    } catch { this.failed = true; this.ctx = null; }
  }

  /** 音量・消音を反映する */
  apply(): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.settings.mute ? 0 : this.settings.volume * 0.5, this.ctx.currentTime, 0.02);
  }

  play(id: SoundId): void {
    const ctx = this.ctx;
    if (!ctx || this.settings.mute || ctx.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last.get(id) ?? -1e9) < 120) return;
    this.last.set(id, now);
    const t = ctx.currentTime + 0.005;
    switch (id) {
      // 紙をめくる
      case 'card': this.hiss(t, 0.09, 2600, 0.35); this.hiss(t + 0.05, 0.07, 4200, 0.2); break;
      // 判子
      case 'decide': this.tone(t, 150, 60, 0.16, 0.9, 'sine'); this.hiss(t, 0.04, 900, 0.5); break;
      case 'war': this.tone(t, 98, 92, 0.55, 0.5, 'sawtooth', 420); this.tone(t + 0.38, 73, 69, 0.95, 0.6, 'sawtooth', 360); break;
      // 遠い太鼓
      case 'fall': for (const [d, g] of [[0, 0.8], [0.26, 0.5], [0.42, 0.9]] as const) { this.tone(t + d, 92, 44, 0.42, g, 'sine'); this.hiss(t + d, 0.09, 260, g * 0.5); } break;
      // 電鈴
      case 'alarm': for (let i = 0; i < 6; i++) this.tone(t + i * 0.05, i % 2 ? 1180 : 940, i % 2 ? 1180 : 940, 0.05, 0.16, 'square', 2600); break;
      // テレタイプ
      case 'news': for (let i = 0; i < 3; i++) this.hiss(t + i * 0.075, 0.028, 1900, 0.4); break;
      case 'goal': [262, 330, 392, 523].forEach((f, i) => this.tone(t + i * 0.09, f, f, 1.1, 0.24, 'triangle')); break;
    }
  }

  private tone(t: number, f0: number, f1: number, dur: number, gain: number, type: OscillatorType, lowpass?: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = o;
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      out = o.connect(f);
    }
    out.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(t: number, dur: number, freq: number, gain: number): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.8;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, Math.random() * 0.5, dur + 0.02);
  }
}
