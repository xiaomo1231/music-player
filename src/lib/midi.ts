// MIDI 文件（.mid）解析：声部、速度、拍号、音符（钢琴卷帘用），以及转成 alphaTab 合成器能播的 MidiFile
import { partKind, scoreTags, type PartInfo } from './score';

export interface MidiNote {
  ch: number;
  key: number;
  vel: number;
  start: number;
  end: number;
}

export interface MidiRaw {
  /** 按出现顺序的通道事件：0x80 音符关、0x90 音符开、0xB0 控制器、0xC0 音色、0xE0 弯音 */
  events: { track: number; tick: number; type: number; ch: number; a: number; b: number }[];
  tempos: { tick: number; us: number }[];
  sigs: { tick: number; num: number; den: number }[];
}

export interface MidiPart extends PartInfo {
  ch: number;
  program: number;
  notes: number;
}

export interface MidiInfo {
  format: number;
  division: number;
  title: string;
  raw: MidiRaw;
  notes: MidiNote[];
  parts: MidiPart[];
  endTick: number;
  bpm: number;
  bars: number;
  duration: number;
}

/** GM 音色名（128 种，按 8 个一组归类即可显示个大概） */
const GM_GROUP = ['钢琴', '色彩打击乐', '风琴', '吉他', '贝斯', '弦乐', '合奏', '铜管', '簧管', '笛', '合成主音', '合成柔音', '合成效果', '民族乐器', '打击乐', '音效'];
export const gmName = (p: number) => GM_GROUP[Math.floor(p / 8)] ?? '乐器';

function vlq(d: Uint8Array, i: number): [number, number] {
  let v = 0;
  for (let n = 0; n < 4; n++) {
    const b = d[i++];
    v = (v << 7) | (b & 0x7f);
    if (!(b & 0x80)) break;
  }
  return [v, i];
}

const dec = (b: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    try {
      return new TextDecoder('gbk').decode(b);
    } catch {
      return String.fromCharCode(...b);
    }
  }
};

export function parseMidi(d: Uint8Array): MidiInfo {
  const str = (i: number) => String.fromCharCode(d[i], d[i + 1], d[i + 2], d[i + 3]);
  const u32 = (i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const u16 = (i: number) => (d[i] << 8) | d[i + 1];
  // 有的文件前面带 RIFF 头（.rmi），找到 MThd 开始
  let p = 0;
  while (p + 4 <= d.length && str(p) !== 'MThd') p++;
  if (p + 14 > d.length) throw new Error('不是 MIDI 文件');
  const format = u16(p + 8);
  const ntr = u16(p + 10);
  const division = u16(p + 12);
  if (division & 0x8000) throw new Error('不支持 SMPTE 时间格式的 MIDI');
  p += 8 + u32(p + 4);

  const raw: MidiRaw = { events: [], tempos: [], sigs: [] };
  const names: string[] = [];
  let title = '';
  for (let t = 0; t < ntr && p + 8 <= d.length; t++) {
    if (str(p) !== 'MTrk') break;
    const len = u32(p + 4);
    let i = p + 8;
    const endp = Math.min(d.length, i + len);
    let tick = 0;
    let run = 0;
    names[t] = '';
    while (i < endp) {
      let dt;
      [dt, i] = vlq(d, i);
      tick += dt;
      let st = d[i];
      if (st < 0x80) st = run;
      else i++;
      if (st === 0xff) {
        const type = d[i++];
        let l;
        [l, i] = vlq(d, i);
        const data = d.subarray(i, i + l);
        i += l;
        if (type === 0x51 && l >= 3) raw.tempos.push({ tick, us: (data[0] << 16) | (data[1] << 8) | data[2] });
        else if (type === 0x58 && l >= 2) raw.sigs.push({ tick, num: data[0], den: 2 ** data[1] });
        else if (type === 0x03 && !names[t]) names[t] = dec(data).trim();
        else if (type === 0x2f) break;
      } else if (st === 0xf0 || st === 0xf7) {
        let l;
        [l, i] = vlq(d, i);
        i += l;
      } else {
        run = st;
        const type = st & 0xf0;
        const ch = st & 0x0f;
        const a = d[i++];
        const b = type === 0xc0 || type === 0xd0 ? 0 : d[i++];
        if (type !== 0xd0 && type !== 0xa0) raw.events.push({ track: t, tick, type, ch, a, b });
      }
    }
    p = endp;
  }
  raw.tempos.sort((a, b) => a.tick - b.tick);
  raw.sigs.sort((a, b) => a.tick - b.tick);
  // 0 号轨道名在多轨文件里通常是曲名
  if (format === 1 && names[0] && !raw.events.some(e => e.track === 0 && e.type === 0x90)) title ||= names[0];
  if (format === 0) title ||= names[0];

  // 音符配对
  const ordered = [...raw.events].sort((a, b) => a.tick - b.tick);
  const open = new Map<number, { start: number; vel: number }[]>();
  const notes: MidiNote[] = [];
  let endTick = 0;
  for (const e of ordered) {
    endTick = Math.max(endTick, e.tick);
    const k = e.ch * 128 + e.a;
    if (e.type === 0x90 && e.b > 0) {
      const l = open.get(k) ?? [];
      l.push({ start: e.tick, vel: e.b });
      open.set(k, l);
    } else if (e.type === 0x80 || (e.type === 0x90 && e.b === 0)) {
      const s = open.get(k)?.shift();
      if (s) notes.push({ ch: e.ch, key: e.a, vel: s.vel, start: s.start, end: e.tick });
    }
  }
  for (const [k, l] of open) for (const s of l) notes.push({ ch: Math.floor(k / 128), key: k % 128, vel: s.vel, start: s.start, end: Math.max(s.start + division / 4, endTick) });
  notes.sort((a, b) => a.start - b.start);

  // 声部：按通道，名字取这个通道音符最多的轨道名
  const parts: MidiPart[] = [];
  for (let ch = 0; ch < 16; ch++) {
    const ns = notes.filter(n => n.ch === ch);
    if (!ns.length) continue;
    const prog = ordered.find(e => e.ch === ch && e.type === 0xc0)?.a ?? 0;
    const per = new Map<number, number>();
    for (const e of raw.events) if (e.ch === ch && e.type === 0x90) per.set(e.track, (per.get(e.track) ?? 0) + 1);
    const tr = [...per.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const nm = (tr != null ? names[tr] : '') || (ch === 9 ? '鼓' : gmName(prog));
    parts.push({
      ch,
      program: prog,
      notes: ns.length,
      name: nm,
      kind: partKind({ name: nm, program: prog, channel: ch, percussion: ch === 9, tuning: [] }),
      strings: 0,
      tuning: '',
      capo: 0,
    });
  }

  const tempos = raw.tempos.length ? raw.tempos : [{ tick: 0, us: 500000 }];
  const bpm = Math.round(60000000 / tempos[0].us);
  return { format, division, title, raw, notes, parts, endTick, bpm, bars: countBars(raw.sigs, division, endTick), duration: tickToSec(endTick, tempos, division) };
}

/** 按速度变化把 tick 换算成秒 */
export function tickToSec(tick: number, tempos: { tick: number; us: number }[], division: number): number {
  let sec = 0;
  let last = 0;
  let us = 500000;
  for (const t of tempos) {
    if (t.tick >= tick) break;
    sec += ((t.tick - last) * us) / division / 1e6;
    last = t.tick;
    us = t.us;
  }
  return sec + ((tick - last) * us) / division / 1e6;
}

/** 每拍的位置（节拍器用）：[tick, 拍序号, 每拍 tick 数] */
export function beatGrid(sigs: { tick: number; num: number; den: number }[], division: number, endTick: number): [number, number, number][] {
  const list = sigs.length ? sigs : [{ tick: 0, num: 4, den: 4 }];
  const out: [number, number, number][] = [];
  for (let s = 0; s < list.length; s++) {
    const sg = list[s];
    const until = s + 1 < list.length ? list[s + 1].tick : endTick;
    const step = Math.max(1, Math.round((division * 4) / sg.den));
    let n = 0;
    for (let t = sg.tick; t < until; t += step, n++) out.push([t, n % Math.max(1, sg.num), step]);
  }
  return out;
}

export function countBars(sigs: { tick: number; num: number; den: number }[], division: number, endTick: number): number {
  return beatGrid(sigs, division, endTick).filter(b => b[1] === 0).length;
}

export function midiMeta(m: MidiInfo) {
  return {
    ok: true,
    title: m.title,
    artist: '',
    album: '',
    tracks: m.parts.map(({ name, kind, strings, tuning, capo }) => ({ name, kind, strings, tuning, capo })),
    tags: scoreTags(m.parts).join(','),
    tempo: m.bpm,
    bars: m.bars,
    duration: m.duration,
  };
}

/** 转成 alphaTab 的 MidiFile（带节拍器事件），交给它的合成器播放 */
export function toAlphaTabMidi(at: typeof import('@coderline/alphatab'), m: MidiInfo) {
  const M = at.midi;
  const f = new M.MidiFile();
  f.format = 1;
  f.division = m.division;
  const tempos = m.raw.tempos.length ? m.raw.tempos : [{ tick: 0, us: 500000 }];
  for (const t of tempos) f.addEvent(new M.TempoChangeEvent(t.tick, t.us));
  for (const s of m.raw.sigs) f.addEvent(new M.TimeSignatureEvent(0, s.tick, s.num, Math.round(Math.log2(s.den)), 24, 8));
  for (const [tick, n, step] of beatGrid(m.raw.sigs, m.division, m.endTick)) f.addEvent(new M.AlphaTabMetronomeEvent(0, tick, n, step, 0));
  for (const e of m.raw.events) {
    const tr = e.track;
    if (e.type === 0x90) f.addEvent(e.b > 0 ? new M.NoteOnEvent(tr, e.tick, e.ch, e.a, e.b) : new M.NoteOffEvent(tr, e.tick, e.ch, e.a, 0));
    else if (e.type === 0x80) f.addEvent(new M.NoteOffEvent(tr, e.tick, e.ch, e.a, e.b));
    else if (e.type === 0xc0) f.addEvent(new M.ProgramChangeEvent(tr, e.tick, e.ch, e.a));
    else if (e.type === 0xb0) f.addEvent(new M.ControlChangeEvent(tr, e.tick, e.ch, e.a, e.b));
    else if (e.type === 0xe0) f.addEvent(new M.PitchBendEvent(tr, e.tick, e.ch, e.a | (e.b << 7)));
  }
  return f;
}
