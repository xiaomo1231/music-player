// 用 alphaTab 解析谱子（只读不渲染），取出标题、艺人、声部等写回媒体库。
// alphaTab 体积较大，按需动态加载，不进主包。
import { invoke, fileUrl } from './api';
import { partKind, scoreTags, MUSESCORE_FMT, modeOf, type PartInfo, type ScoreItem } from './score';
import { parseMidi, midiMeta } from './midi';

type AT = typeof import('@coderline/alphatab');
let atP: Promise<AT> | null = null;
export const loadAlphaTab = () => (atP ??= import('@coderline/alphatab'));

/** 读文件字节（Tauri 的 asset 协议） */
export async function readBytes(path: string): Promise<Uint8Array> {
  const r = await fetch(fileUrl(path));
  if (!r.ok) throw new Error(`读取失败（${r.status}）`);
  return new Uint8Array(await r.arrayBuffer());
}

type Score = import('@coderline/alphatab').model.Score;
type Track = import('@coderline/alphatab').model.Track;

export function partOf(t: Track): PartInfo {
  const st = t.staves[0];
  const percussion = t.staves.some(s => s.isPercussion);
  const tuning = st && st.isStringed && !percussion ? st.tuning : [];
  return {
    name: t.name || t.shortName || `轨道 ${t.index + 1}`,
    kind: partKind({
      name: `${t.name} ${t.shortName}`,
      program: t.playbackInfo.program,
      channel: t.playbackInfo.primaryChannel,
      percussion,
      tuning,
    }),
    strings: tuning.length,
    tuning: tuning.length ? st.tuningName : '',
    capo: st?.capo ?? 0,
  };
}

export interface ParsedMeta {
  ok: boolean;
  title: string;
  artist: string;
  album: string;
  tracks: PartInfo[];
  tags: string;
  tempo: number;
  bars: number;
  duration: number;
}

export function metaOf(s: Score): ParsedMeta {
  const tracks = s.tracks.map(partOf);
  return {
    ok: true,
    title: s.title?.trim() ?? '',
    artist: (s.artist || s.music || '').trim(),
    album: s.album?.trim() ?? '',
    tracks,
    tags: scoreTags(tracks).join(','),
    tempo: Math.round(s.tempo || 0),
    bars: s.masterBars.length,
    duration: 0,
  };
}

export async function parseBytes(bytes: Uint8Array): Promise<Score> {
  const at = await loadAlphaTab();
  return at.importer.ScoreLoader.loadScoreFromBytes(bytes, new at.Settings());
}

/** MuseScore 等格式先转成 MusicXML；返回 alphaTab 能打开的文件路径。没装 MuseScore 时抛出 NO_MUSESCORE */
export async function tabPath(it: { path: string; format: string }): Promise<string> {
  if (!MUSESCORE_FMT.includes(it.format)) return it.path;
  return invoke<string>('score_musescore_convert', { path: it.path });
}

export const isNoMuseScore = (e: unknown) => String(e).includes('NO_MUSESCORE');

/** 解析一个还没解析过的谱子并写回；返回更新后的条目 */
export async function parseAndSave(it: ScoreItem): Promise<ScoreItem> {
  let meta: ParsedMeta;
  try {
    if (modeOf(it.format) === 'midi') meta = midiMeta(parseMidi(await readBytes(it.path)));
    else meta = metaOf(await parseBytes(await readBytes(await tabPath(it))));
  } catch (e) {
    const need = isNoMuseScore(e);
    await invoke('score_save_meta', { id: it.id, meta: { ok: false, need_musescore: need } }).catch(() => {});
    return { ...it, parsed: need ? -2 : -1 };
  }
  await invoke('score_save_meta', { id: it.id, meta });
  return {
    ...it,
    title: meta.title || it.title,
    artist: meta.artist || it.artist,
    album: meta.album,
    tracks: meta.tracks,
    tags: meta.tags,
    tempo: meta.tempo,
    bars: meta.bars,
    duration: meta.duration,
    parsed: 1,
  };
}
