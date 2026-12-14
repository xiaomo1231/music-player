// 乐谱阅读器的偏好（存在 localStorage，所有谱子共用）

export interface ScorePrefs {
  /** alphaTab StaveProfile：0 自动、1 五线 + 六线、2 只五线、3 只六线 */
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
