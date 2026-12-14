// 乐谱阅读器的偏好（存在 localStorage，所有谱子共用）
import { invoke, inTauri, fileUrl } from './api';

export interface ScorePrefs {
  /** alphaTab StaveProfile：0 自动、1 五线 + 六线、2 只五线、3 只六线；4 是简谱（自己处理） */
  notation: number;
  layout: 'page' | 'h';
  scale: number;
  speed: number;
  metronome: boolean;
  countIn: boolean;
  metroVol: number;
  loop: boolean;
}

export const SPEEDS = [0.25, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];

const DEF: ScorePrefs = { notation: 0, layout: 'page', scale: 1, speed: 1, metronome: false, countIn: false, metroVol: 1, loop: false };

export function loadPrefs(): ScorePrefs {
  try {
    const v = localStorage.getItem('mp.score');
    const p = { ...DEF, ...(v ? JSON.parse(v) : {}) } as ScorePrefs;
    if (!SPEEDS.includes(p.speed)) p.speed = 1;
    return p;
  } catch {
    return { ...DEF };
  }
}

export function savePrefs(p: ScorePrefs) {
  try {
    localStorage.setItem('mp.score', JSON.stringify(p));
  } catch {}
}

// ---------- 音色 ----------

export interface SoundFontPref {
  /** builtin：自带 Sonivox；gu：下载的 GeneralUser GS；custom：用户自选的 .sf2 / .sf3 */
  kind: 'builtin' | 'gu' | 'custom';
  path: string;
}

export function loadSf(): SoundFontPref {
  try {
    const v = localStorage.getItem('mp.score.sf');
    if (v) return { kind: 'builtin', path: '', ...JSON.parse(v) };
  } catch {}
  return { kind: 'builtin', path: '' };
}

export function saveSf(p: SoundFontPref) {
  try {
    localStorage.setItem('mp.score.sf', JSON.stringify(p));
  } catch {}
}

export const BUILTIN_SF = 'soundfont/sonivox.sf3';

/** 回放用的音色地址：下载的 / 自选的音色找不到时用自带的 */
export async function soundFontUrl(): Promise<string> {
  const builtin = new URL(BUILTIN_SF, document.baseURI).href;
  const p = loadSf();
  if (!inTauri || p.kind === 'builtin') return builtin;
  if (p.kind === 'gu') {
    const local = await invoke<string | null>('score_soundfont_local').catch(() => null);
    return local ? fileUrl(local) : builtin;
  }
  return p.path ? fileUrl(p.path) : builtin;
}
