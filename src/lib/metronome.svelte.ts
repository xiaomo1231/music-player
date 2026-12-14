// 独立节拍器：Web Audio 提前排程（约 120 ms），长时间也不漂；设置存在 localStorage

export type MetroSound = 'click' | 'wood' | 'beep';

interface Cfg {
  bpm: number;
  beats: number;
  unit: number;
  sub: number;
  accent: boolean;
  sound: MetroSound;
  volume: number;
}

const DEF: Cfg = { bpm: 100, beats: 4, unit: 4, sub: 1, accent: true, sound: 'click', volume: 0.8 };

export const clampBpm = (v: number) => Math.min(300, Math.max(20, Math.round(v)));

/** 根据最近几次点击的间隔算 BPM（间隔超过 2 秒重新开始） */
export function tapBpm(times: number[]): number | null {
  if (times.length < 2) return null;
  const iv: number[] = [];
  for (let i = 1; i < times.length; i++) iv.push(times[i] - times[i - 1]);
  const last = iv.slice(-4);
  const avg = last.reduce((a, b) => a + b, 0) / last.length;
  return avg > 0 ? clampBpm(60000 / avg) : null;
}

class Metronome {
  bpm = $state(DEF.bpm);
  beats = $state(DEF.beats);
  unit = $state(DEF.unit);
  /** 每拍细分：1 四分、2 八分、3 三连音、4 十六分 */
  sub = $state(DEF.sub);
  accent = $state(DEF.accent);
  sound = $state<MetroSound>(DEF.sound);
  volume = $state(DEF.volume);
  running = $state(false);
  /** 当前拍（0 起），界面闪烁用 */
  beat = $state(-1);
  open = $state(false);

  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private next = 0;
  private bi = 0;
  private si = 0;
  private taps: number[] = [];

  constructor() {
    try {
      const v = localStorage.getItem('mp.metro');
      if (v) Object.assign(this, { ...DEF, ...JSON.parse(v) });
    } catch {}
  }

  save() {
    const c: Cfg = { bpm: this.bpm, beats: this.beats, unit: this.unit, sub: this.sub, accent: this.accent, sound: this.sound, volume: this.volume };
    try {
      localStorage.setItem('mp.metro', JSON.stringify(c));
    } catch {}
  }

  setBpm(v: number) {
    this.bpm = clampBpm(v);
    this.save();
  }

  tap() {
    const now = performance.now();
    if (this.taps.length && now - this.taps[this.taps.length - 1] > 2000) this.taps = [];
    this.taps.push(now);
    this.taps = this.taps.slice(-6);
    const b = tapBpm(this.taps);
    if (b) this.setBpm(b);
  }

  start() {
    if (this.running) return;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.next = this.ctx.currentTime + 0.06;
    this.bi = 0;
    this.si = 0;
    this.running = true;
    this.timer = setInterval(() => this.pump(), 25);
    this.pump();
  }

  stop() {
    clearInterval(this.timer);
    this.running = false;
    this.beat = -1;
  }

  toggle() {
    this.running ? this.stop() : this.start();
  }

  private pump() {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.next < ctx.currentTime + 0.12) {
      this.click(this.next, this.bi, this.si);
      const per = 60 / this.bpm / Math.max(1, this.sub);
      this.next += per;
      if (++this.si >= Math.max(1, this.sub)) {
        this.si = 0;
        this.bi = (this.bi + 1) % Math.max(1, this.beats);
      }
    }
  }

  private click(t: number, beat: number, sub: number) {
    const ctx = this.ctx!;
    const strong = sub === 0 && beat === 0 && this.accent && this.beats > 1;
    const main = sub === 0;
    const base = { click: [1800, 1200, 800], wood: [1250, 950, 700], beep: [1760, 880, 660] }[this.sound];
    const freq = strong ? base[0] : main ? base[1] : base[2];
    const vol = this.volume * (strong ? 1 : main ? 0.75 : 0.4);
    const len = this.sound === 'beep' ? 0.09 : this.sound === 'wood' ? 0.05 : 0.025;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = this.sound === 'click' ? 'square' : 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (this.sound === 'wood') o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * (this.sound === 'click' ? 0.35 : 0.9)), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + len + 0.02);
    if (main) {
      const ms = Math.max(0, (t - ctx.currentTime) * 1000);
      setTimeout(() => {
        if (this.running) this.beat = beat;
      }, ms);
    }
  }
}

export const metro = new Metronome();
