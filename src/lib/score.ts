// 乐谱：声部识别、谱子类型、乐队名归一（纯函数，界面和后台解析共用）

/** 声部种类 */
export type PartKind = 'guitar' | 'bass' | 'drums' | 'keys' | 'vocals' | 'strings' | 'winds' | 'other';

export const PART_NAME: Record<PartKind, string> = {
  guitar: '吉他',
  bass: '贝斯',
  drums: '鼓',
  keys: '键盘',
  vocals: '人声',
  strings: '弦乐',
  winds: '管乐',
  other: '其他',
};

/** 写进数据库的声部信息 */
export interface PartInfo {
  name: string;
  kind: PartKind;
  /** 弦数（非弦乐器为 0） */
  strings: number;
  /** 调弦名，如 Standard / Drop D（alphaTab 给出的） */
  tuning: string;
  capo: number;
}

export interface ScoreItem {
  id: number;
  path: string;
  title: string;
  artist: string;
  album: string;
  format: string;
  tracks: PartInfo[];
  tags: string;
  tempo: number;
  bars: number;
  duration: number;
  parsed: number;
  last_open: number | null;
  added_at: number;
}

/** 判断声部用到的轨道信息（从 alphaTab 的 Track 取） */
export interface TrackLike {
  name: string;
  program: number;
  channel: number;
  percussion: boolean;
  /** 各弦空弦音高（MIDI 音符号），非弦乐器为空 */
  tuning: number[];
}

const KW: [RegExp, PartKind][] = [
  [/drum|perc|kit|鼓|打击/i, 'drums'],
  [/bass|贝斯|貝斯|低音/i, 'bass'],
  [/vocal|voice|vox|sing|lyric|melody|人声|人聲|主唱|和声|和聲|旋律|唱/i, 'vocals'],
  [/guitar|gtr|吉他|结他|結他/i, 'guitar'],
  [/piano|keys|keyboard|synth|organ|epiano|rhodes|钢琴|鋼琴|键盘|鍵盤|合成器|风琴|風琴/i, 'keys'],
  [/lead|rhythm|solo|distort|overdrive|clean|acoustic|主音|节奏|節奏/i, 'guitar'],
  [/violin|viola|cello|string|小提琴|中提琴|大提琴|弦乐|弦樂/i, 'strings'],
  [/sax|trumpet|trombone|horn|flute|clarinet|oboe|brass|萨克斯|薩克斯|小号|小號|长号|長號|长笛|長笛|单簧管|管乐|管樂/i, 'winds'],
];

/** 按 GM 音色号归类 */
export function kindOfProgram(p: number): PartKind {
  if (p < 24) return 'keys'; // 钢琴、色彩打击乐、风琴
  if (p < 32) return 'guitar';
  if (p < 40) return 'bass';
  if (p < 52) return 'strings';
  if (p < 55) return 'vocals'; // 合唱 / 人声
  if (p < 56) return 'strings';
  if (p < 80) return 'winds';
  if (p < 96) return 'keys'; // 合成器
  return 'other';
}

/**
 * 识别一个轨道是什么乐器：
 * 打击乐通道 → 鼓；轨道名关键词；弦乐器看最低空弦（低于 C2 是贝斯）；最后按音色号。
 */
export function partKind(t: TrackLike): PartKind {
  if (t.percussion || t.channel === 9) return 'drums';
  for (const [re, k] of KW) if (re.test(t.name)) return k;
  if (t.tuning.length) {
    const low = Math.min(...t.tuning);
    if (low < 36) return 'bass';
    if (t.tuning.length >= 6) return 'guitar';
  }
  return kindOfProgram(t.program);
}

/** 谱子的乐器标签（去重，按固定顺序） */
export function scoreTags(parts: PartInfo[]): PartKind[] {
  const order: PartKind[] = ['guitar', 'bass', 'drums', 'keys', 'vocals', 'strings', 'winds', 'other'];
  const s = new Set(parts.map(p => p.kind));
  return order.filter(k => s.has(k));
}

/** 谱子类型：单一乐器 → 吉他谱 / 贝斯谱…；有鼓、贝斯、吉他里的两种以上 → 乐队总谱；其他多声部 → 合奏谱 */
export function scoreType(parts: PartInfo[]): string {
  const tags = scoreTags(parts);
  if (!tags.length) return '';
  const band = tags.filter(k => k === 'guitar' || k === 'bass' || k === 'drums' || k === 'keys').length;
  if (band >= 2) return '乐队总谱';
  if (tags.length === 1 || (tags.length === 2 && tags.includes('vocals'))) {
    const main = tags.find(k => k !== 'vocals') ?? 'vocals';
    return ({ guitar: '吉他谱', bass: '贝斯谱', drums: '鼓谱', keys: '钢琴谱', vocals: '旋律谱', strings: '弦乐谱', winds: '管乐谱', other: '乐谱' } as const)[main];
  }
  return '合奏谱';
}

/** 乐队名比较用的键：全角转半角、去空格和标点、小写，“The Beatles” 和 “Beatles” 算同一个 */
export function bandKey(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

/** 标准调弦的英文名换成中文 */
export function tuningLabel(name: string, strings: number): string {
  if (!name) return '';
  // alphaTab 给的名字像 “Guitar Standard Tuning”“Bass Drop D Tuning”
  const n = name.replace(/\b(guitar|bass|tuning)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return '';
  const map: Record<string, string> = {
    standard: '标准',
    'drop d': '降 D',
    'drop c': '降 C',
    'drop b': '降 B',
    'drop a': '降 A',
    'eb standard': '降半音',
    'd standard': '降全音',
    'open g': '开放 G',
    'open d': '开放 D',
    'open e': '开放 E',
    dadgad: 'DADGAD',
  };
  const zh = map[n.toLowerCase()] ?? n;
  return strings && strings !== 6 && strings !== 4 ? `${strings} 弦 ${zh}` : zh;
}

export const fmtDur = (s: number) => {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- 格式 ----------

/** alphaTab 能直接打开的 */
export const ALPHATAB_FMT = ['gp3', 'gp4', 'gp5', 'gpx', 'gp', 'musicxml', 'mxl', 'xml', 'capx'];
/** 要借本机 MuseScore 转成 MusicXML 的 */
export const MUSESCORE_FMT = ['mscz', 'mscx', 'ptb', 'ove', 'scw', 'bww', 'gtp'];
export const MIDI_FMT = ['mid', 'midi'];
export const IMAGE_FMT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'];

export type ScoreMode = 'tab' | 'midi' | 'pdf' | 'image';
export function modeOf(format: string): ScoreMode {
  if (MIDI_FMT.includes(format)) return 'midi';
  if (format === 'pdf') return 'pdf';
  if (IMAGE_FMT.includes(format)) return 'image';
  return 'tab';
}

export const FMT_NAME: Record<string, string> = {
  gp3: 'GP3', gp4: 'GP4', gp5: 'GP5', gpx: 'GP6', gp: 'GP7/8', gtp: 'GP', musicxml: 'MusicXML', mxl: 'MusicXML', xml: 'MusicXML', capx: 'Capella',
  mid: 'MIDI', midi: 'MIDI', mscz: 'MuseScore', mscx: 'MuseScore', ptb: 'Power Tab', ove: 'Overture', scw: 'Overture', bww: 'Bagpipe', pdf: 'PDF',
};
export const fmtName = (f: string) => FMT_NAME[f] ?? (IMAGE_FMT.includes(f) ? '图片' : f.toUpperCase());

/** 多页图片谱：同一文件夹里“歌名1.jpg / 歌名 (2).png / 歌名_p3.jpg”算同一份 */
export function pageKey(path: string): { key: string; name: string; page: number } {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const dir = path.slice(0, i + 1);
  const file = path.slice(i + 1);
  const { name, page } = splitPage(file.replace(/\.[^.]+$/, ''));
  return { key: (dir + name).toLowerCase(), name, page };
}

/** “海阔天空 (2)” → { name: 海阔天空, page: 2 } */
export function splitPage(stem: string): { name: string; page: number } {
  const m = stem.match(/^(.*?)[\s_\-.·（(]*(?:第\s*)?(?:p|page|pg)?\s*(\d{1,3})\s*(?:页|頁|p)?[)）]?$/i);
  return m && m[1].trim() ? { name: m[1].trim(), page: +m[2] } : { name: stem, page: 0 };
}

/** 把图片谱按 pageKey 合并；其他谱子各自一份。返回 [代表条目, 所有页] */
export function groupPages(items: ScoreItem[]): { main: ScoreItem; pages: ScoreItem[] }[] {
  const out: { main: ScoreItem; pages: ScoreItem[] }[] = [];
  const m = new Map<string, { main: ScoreItem; pages: ScoreItem[] }>();
  for (const it of items) {
    if (modeOf(it.format) !== 'image') {
      out.push({ main: it, pages: [it] });
      continue;
    }
    const k = pageKey(it.path);
    let g = m.get(k.key);
    if (!g) {
      g = { main: { ...it, title: splitPage(it.title).name }, pages: [] };
      m.set(k.key, g);
      out.push(g);
    }
    g.pages.push(it);
  }
  for (const g of m.values()) {
    g.pages.sort((a, b) => pageKey(a.path).page - pageKey(b.path).page || a.path.localeCompare(b.path, 'zh-CN', { numeric: true }));
    g.main = { ...g.pages[0], title: g.main.title, bars: g.pages.length };
  }
  return out;
}
