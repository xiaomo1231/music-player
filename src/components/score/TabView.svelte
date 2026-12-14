<script lang="ts">
  // 谱子阅读：alphaTab 渲染五线谱 / 六线谱 / 简谱，内置合成器模拟乐队回放（多声部、静音 / 独奏、变速、循环、节拍器、预备拍）
  import { onMount, onDestroy } from 'svelte';
  import { toast } from '../../lib/ui.svelte';
  import { player } from '../../lib/player.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { PART_NAME, fmtDur, scoreType, tuningLabel, type PartInfo, type ScoreItem } from '../../lib/score';
  import { loadAlphaTab, readBytes, partOf, tabPath, isNoMuseScore } from '../../lib/scoreparse';
  import { loadPrefs, savePrefs, soundFontUrl, BUILTIN_SF, SPEEDS } from '../../lib/scorereader';
  import ReaderTools from './ReaderTools.svelte';

  let { item, onclose }: { item: ScoreItem; onclose: () => void } = $props();

  type AT = typeof import('@coderline/alphatab');
  type Api = import('@coderline/alphatab').AlphaTabApi;
  type Track = import('@coderline/alphatab').model.Track;

  let host = $state<HTMLDivElement>();
  let viewport = $state<HTMLDivElement>();
  let api: Api | null = null;
  let at: AT | null = null;

  let title = $state('');
  let artist = $state('');
  let tempo = $state(0);
  let parts = $state<PartInfo[]>([]);
  let tracks: Track[] = [];
  /** 每个声部：显示在谱面上 / 静音 / 独奏 / 音量（0–1.5） */
  let shown = $state<boolean[]>([]);
  let muted = $state<boolean[]>([]);
  let solo = $state<boolean[]>([]);
  let vol = $state<number[]>([]);

  let status = $state<'load' | 'ready' | 'error'>('load');
  let err = $state('');
  let rendering = $state(true);
  let sfPct = $state(0);
  let canPlay = $state(false);
  let playing = $state(false);
  let cur = $state(0);
  let end = $state(0);
  let curTick = 0;
  let endTick = 0;
  let hasRange = $state(false);
  let panel = $state(true);

  const prefs = $state(loadPrefs());
  $effect(() => savePrefs($state.snapshot(prefs)));

  let sfUrl = '';
  let sfFallback = false;

  onMount(async () => {
    // 谱子出声时音乐暂停
    if (player.playing) player.pause();
    title = item.title;
    artist = item.artist;
    try {
      const [lib, bytes, sf] = await Promise.all([loadAlphaTab(), tabPath(item).then(readBytes), soundFontUrl()]);
      at = lib;
      sfUrl = sf;
      init(bytes);
    } catch (e) {
      status = 'error';
      err = isNoMuseScore(e) ? '这个格式要借 MuseScore 打开：先安装 MuseScore，或在“乐谱设置”里指定它的位置' : e instanceof Error ? e.message : String(e);
    }
  });

  onDestroy(() => {
    api?.destroy();
    api = null;
  });

  function init(bytes: Uint8Array) {
    if (!at || !host || !viewport) return;
    const a = new at.AlphaTabApi(host, {
      core: { engine: 'svg', useWorkers: true },
      display: {
        layoutMode: prefs.layout === 'h' ? at.LayoutMode.Horizontal : at.LayoutMode.Page,
        staveProfile: prefs.notation === 4 ? 0 : prefs.notation,
        scale: prefs.scale,
      },
      player: {
        playerMode: at.PlayerMode.EnabledSynthesizer,
        soundFont: sfUrl,
        scrollElement: viewport,
        enableCursor: true,
        enableAnimatedBeatCursor: true,
        enableUserInteraction: true,
        scrollOffsetY: -30,
      },
    });
    api = a;
    a.error.on(e => {
      // 自选音色读不出来：换回自带音色，谱子照常显示
      if (status === 'ready' && !canPlay && !sfFallback && !sfUrl.endsWith(BUILTIN_SF)) {
        sfFallback = true;
        toast('选择的音色读取失败，已改用自带音色');
        a.loadSoundFontFromUrl(new URL(BUILTIN_SF, document.baseURI).href, false);
        return;
      }
      if (status === 'ready') {
        toast(e?.message ?? String(e));
        return;
      }
      status = 'error';
      err = e?.message ?? String(e);
    });
    a.scoreLoaded.on(s => {
      title = s.title?.trim() || item?.title || '';
      artist = (s.artist || s.music || '').trim() || item?.artist || '';
      tempo = Math.round(s.tempo || 0);
      tracks = s.tracks;
      parts = s.tracks.map(partOf);
      orig = s.tracks.map(t => t.staves.map(st => [st.showStandardNotation, st.showTablature, st.showNumbered] as [boolean, boolean, boolean]));
      const n = s.tracks.length;
      // 默认只显示第一个非鼓声部，全部声部一起出声
      const first = Math.max(0, parts.findIndex(p => p.kind !== 'drums'));
      shown = parts.map((_, i) => i === first);
      muted = Array(n).fill(false);
      solo = Array(n).fill(false);
      vol = Array(n).fill(1);
      status = 'ready';
      // load 之后 alphaTab 会渲染默认轨道；这里换成我们选的
      queueMicrotask(() => renderShown());
    });
    a.renderStarted.on(() => (rendering = true));
    a.renderFinished.on(() => (rendering = false));
    a.soundFontLoad.on(p => (sfPct = p.total ? Math.round((p.loaded / p.total) * 100) : 0));
    a.playerReady.on(() => {
      canPlay = true;
      applyPlayback();
    });
    a.playerStateChanged.on(e => (playing = e.state === 1));
    a.playerPositionChanged.on(e => {
      cur = e.currentTime / 1000;
      end = e.endTime / 1000;
      curTick = e.currentTick;
      endTick = e.endTick;
    });
    a.playbackRangeChanged.on(e => (hasRange = !!e.playbackRange));
    if (!a.load(bytes)) {
      status = 'error';
      err = '无法识别这个谱子的格式';
    }
  }

  function applyPlayback() {
    if (!api) return;
    api.playbackSpeed = prefs.speed;
    api.metronomeVolume = prefs.metronome ? prefs.metroVol : 0;
    api.countInVolume = prefs.countIn ? prefs.metroVol : 0;
    api.isLooping = prefs.loop;
  }
  $effect(() => {
    void prefs.speed;
    void prefs.metronome;
    void prefs.countIn;
    void prefs.metroVol;
    void prefs.loop;
    if (canPlay) applyPlayback();
  });

  /** 各声部谱表原本的显示方式，切换简谱后恢复用 */
  let orig: [boolean, boolean, boolean][][] = [];
  /** 简谱（notation = 4）：把非打击乐谱表换成简谱显示，其余恢复原样 */
  function applyNumbered() {
    tracks.forEach((t, i) =>
      t.staves.forEach((st, j) => {
        const o = orig[i]?.[j];
        if (!o) return;
        if (prefs.notation === 4 && !st.isPercussion) {
          st.showNumbered = true;
          st.showStandardNotation = false;
          st.showTablature = false;
        } else [st.showStandardNotation, st.showTablature, st.showNumbered] = o;
      }),
    );
  }

  function renderShown() {
    if (!api) return;
    applyNumbered();
    api.settings.display.staveProfile = prefs.notation === 4 ? 0 : prefs.notation;
    api.updateSettings();
    const list = tracks.filter((_, i) => shown[i]);
    api.renderTracks(list.length ? list : tracks.slice(0, 1));
  }

  function toggleShown(i: number) {
    shown[i] = !shown[i];
    if (!shown.some(Boolean)) shown[i] = true;
    renderShown();
  }
  function toggleMute(i: number) {
    muted[i] = !muted[i];
    api?.changeTrackMute([tracks[i]], muted[i]);
  }
  function toggleSolo(i: number) {
    solo[i] = !solo[i];
    api?.changeTrackSolo([tracks[i]], solo[i]);
  }
  function setVol(i: number, v: number) {
    vol[i] = v;
    api?.changeTrackVolume([tracks[i]], v);
  }
  /** 只听这一类乐器以外的声部（跟着练）：把这一类全部静音 */
  function practice(i: number) {
    const k = parts[i].kind;
    const on = !parts.every((p, j) => p.kind !== k || muted[j]);
    parts.forEach((p, j) => {
      if (p.kind === k && muted[j] !== on) toggleMute(j);
    });
    toast(on ? `已静音所有${PART_NAME[k]}声部，跟着伴奏练习` : `已恢复${PART_NAME[k]}声部`);
  }

  function relayout() {
    if (!api || !at) return;
    api.settings.display.layoutMode = prefs.layout === 'h' ? at.LayoutMode.Horizontal : at.LayoutMode.Page;
    api.settings.display.staveProfile = prefs.notation === 4 ? 0 : prefs.notation;
    api.settings.display.scale = prefs.scale;
    api.updateSettings();
    api.render();
  }
  function setNotation(v: number) {
    prefs.notation = v;
    // 切换简谱要改谱表本身，重新渲染当前声部
    renderShown();
  }
  function setLayout(v: 'page' | 'h') {
    prefs.layout = v;
    relayout();
  }
  function zoom(d: number) {
    prefs.scale = Math.round(Math.min(2, Math.max(0.5, prefs.scale + d)) * 10) / 10;
    relayout();
  }

  function playPause() {
    if (!api || !canPlay) return;
    if (!playing && player.playing) player.pause();
    api.playPause();
  }
  function stop() {
    api?.stop();
  }
  function seek(e: MouseEvent) {
    if (!api || !endTick) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    api.tickPosition = Math.round(((e.clientX - r.left) / r.width) * endTick);
  }
  function clearRange() {
    if (!api) return;
    api.playbackRange = null;
    api.clearPlaybackRangeHighlight();
    hasRange = false;
  }

  function close() {
    api?.stop();
    onclose();
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'Escape') close();
    else if (e.key === ' ') {
      e.preventDefault();
      playPause();
    } else if (e.key === 'm' || e.key === 'M') prefs.metronome = !prefs.metronome;
    else if (e.key === 'l' || e.key === 'L') prefs.loop = !prefs.loop;
    else if (e.key === '+' || e.key === '=') zoom(0.1);
    else if (e.key === '-') zoom(-0.1);
    else return;
    e.stopPropagation();
  }

  const pct = $derived(end > 0 ? Math.min(100, (cur / end) * 100) : 0);
  const kind = $derived(scoreType(parts));
  const NOTATION: [number, string][] = [
    [0, '自动'],
    [1, '五线 + 六线'],
    [2, '只看五线谱'],
    [3, '只看六线谱'],
    [4, '简谱'],
  ];
</script>

<svelte:window onkeydown={onKey} />

<div class="reader open sr">
  <div class="rtop">
    <button type="button" class="rbtn" onclick={close}>← 乐谱</button>
    <b class="sr-title">{title || item.title || '乐谱'}</b>
    {#if artist}<span class="sr-sub">{artist}</span>{/if}
    {#if kind}<span class="sr-sub">· {kind}</span>{/if}
    {#if tempo}<span class="sr-sub">· ♩ = {tempo}</span>{/if}
    <span class="sp"></span>
    <ReaderTools {title} {artist} bpm={tempo} metronome={false} onoriginal={() => playing && api?.pause()} />
    <button type="button" class="rbtn" class:on={panel} onclick={() => (panel = !panel)} title="声部">声部</button>
    <select class="rbtn" value={prefs.notation} onchange={e => setNotation(+(e.currentTarget as HTMLSelectElement).value)} title="谱面">
      {#each NOTATION as [v, l]}<option value={v}>{l}</option>{/each}
    </select>
    <select class="rbtn" value={prefs.layout} onchange={e => setLayout((e.currentTarget as HTMLSelectElement).value as 'page' | 'h')} title="排版">
      <option value="page">分页</option>
      <option value="h">横向滚动</option>
    </select>
    <button type="button" class="rbtn" onclick={() => zoom(-0.1)} title="缩小（-）">−</button>
    <span class="sr-zoom">{Math.round(prefs.scale * 100)}%</span>
    <button type="button" class="rbtn" onclick={() => zoom(0.1)} title="放大（+）">＋</button>
  </div>

  <div class="sr-body" class:nopanel={!panel}>
    {#if panel && parts.length}
      <div class="sr-parts">
        <h6>声部 <small>{parts.length}</small></h6>
        {#each parts as p, i (i)}
          <div class="sr-part" class:off={!shown[i]}>
            <div class="sr-pt">
              <button type="button" class="sr-eye" class:on={shown[i]} onclick={() => toggleShown(i)} title={shown[i] ? '在谱面上隐藏' : '在谱面上显示'}>
                <Icon name={shown[i] ? 'check' : 'plus'} />
              </button>
              <div class="sr-pn" title={p.name}>
                {p.name}
                <small>{PART_NAME[p.kind]}{p.strings ? ` · ${tuningLabel(p.tuning, p.strings)}` : ''}{p.capo ? ` · 变调夹 ${p.capo}` : ''}</small>
              </div>
            </div>
            <div class="sr-pc">
              <button type="button" class="sr-ms" class:on={muted[i]} onclick={() => toggleMute(i)} title="静音">M</button>
              <button type="button" class="sr-ms solo" class:on={solo[i]} onclick={() => toggleSolo(i)} title="独奏">S</button>
              <input type="range" min="0" max="1.5" step="0.05" value={vol[i]} oninput={e => setVol(i, +(e.currentTarget as HTMLInputElement).value)} title="音量" />
              <button type="button" class="sr-prac" onclick={() => practice(i)} title="静音所有{PART_NAME[p.kind]}声部，只放伴奏">练</button>
            </div>
          </div>
        {/each}
        <p class="sr-tip">点谱面上的音符从那里开始播放，按住拖动选出一段可以循环练习。</p>
      </div>
    {/if}

    <div class="sr-view" bind:this={viewport}>
      {#if status === 'error'}
        <p class="sr-msg">{err || '打开失败'}</p>
      {:else if status === 'load'}
        <p class="sr-msg">正在读取谱子…</p>
      {/if}
      <div class="sr-paper" class:hidden={status !== 'ready'}>
        <div bind:this={host}></div>
      </div>
      {#if status === 'ready' && rendering}<div class="sr-rend">正在排版…</div>{/if}
    </div>
  </div>

  <div class="sr-bar">
    <button type="button" class="sr-play" onclick={playPause} disabled={!canPlay} title="播放 / 暂停（空格）">
      <Icon name={playing ? 'pause' : 'play'} />
    </button>
    <button type="button" class="rbtn" onclick={stop} disabled={!canPlay} title="回到开头">■</button>
    <span class="sr-time">{fmtDur(cur)} / {fmtDur(end)}</span>
    <div class="sr-prog" role="slider" tabindex="-1" aria-valuenow={pct} onclick={seek} onkeydown={() => {}}>
      <i style="width:{pct}%"></i>
    </div>
    {#if !canPlay && status === 'ready'}<span class="sr-sub">正在加载音色 {sfPct}%</span>{/if}
    <select class="rbtn" bind:value={prefs.speed} title="速度（不变调）">
      {#each SPEEDS as s}<option value={s}>{Math.round(s * 100)}%</option>{/each}
    </select>
    <button type="button" class="rbtn" class:on={prefs.metronome} onclick={() => (prefs.metronome = !prefs.metronome)} title="节拍器（M）">节拍器</button>
    <button type="button" class="rbtn" class:on={prefs.countIn} onclick={() => (prefs.countIn = !prefs.countIn)} title="播放前先打一小节预备拍">预备拍</button>
    <input class="sr-mv" type="range" min="0.2" max="2" step="0.1" bind:value={prefs.metroVol} title="节拍器音量" />
    <button type="button" class="rbtn" class:on={prefs.loop} onclick={() => (prefs.loop = !prefs.loop)} title="循环（L）；拖选一段后只循环这一段">循环</button>
    {#if hasRange}<button type="button" class="rbtn" onclick={clearRange}>清除选段</button>{/if}
  </div>
</div>

<style>
  .sr {
    grid-template-rows: auto minmax(0, 1fr) auto;
  }
  .sr-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 40vw;
  }
  .sr-sub {
    color: #aaa;
    font-size: 12.5px;
  }
  .sr-zoom {
    font-size: 12px;
    color: #bbb;
    min-width: 38px;
    text-align: center;
  }
  select.rbtn {
    appearance: none;
    cursor: pointer;
  }
  select.rbtn option {
    color: #111;
  }
  .sr-body {
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr);
    min-height: 0;
  }
  .sr-body.nopanel {
    grid-template-columns: minmax(0, 1fr);
  }
  .sr-parts {
    border-right: 1px solid #ffffff14;
    overflow: auto;
    padding: 12px 10px;
  }
  .sr-parts h6 {
    margin: 0 4px 8px;
    font-size: 12px;
    color: #aaa;
    font-weight: 500;
  }
  .sr-part {
    padding: 8px;
    border-radius: 10px;
    background: #ffffff0a;
    margin-bottom: 6px;
  }
  .sr-part.off .sr-pn {
    opacity: 0.6;
  }
  .sr-pt {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .sr-eye {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid #ffffff30;
    background: none;
    color: #eee;
    display: grid;
    place-items: center;
    padding: 0;
    flex: none;
  }
  .sr-eye :global(svg) {
    width: 14px;
    height: 14px;
  }
  .sr-eye.on {
    background: #fff;
    color: #111;
  }
  .sr-pn {
    font-size: 13px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sr-pn small {
    display: block;
    color: #999;
    font-size: 11px;
  }
  .sr-pc {
    display: flex;
    gap: 5px;
    align-items: center;
    margin-top: 6px;
  }
  .sr-pc input {
    flex: 1;
    min-width: 0;
  }
  .sr-ms,
  .sr-prac {
    width: 24px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid #ffffff26;
    background: #ffffff10;
    color: #ddd;
    font-size: 11px;
    padding: 0;
    flex: none;
  }
  .sr-ms.on {
    background: #ff5d73;
    border-color: #ff5d73;
    color: #fff;
  }
  .sr-ms.solo.on {
    background: #ffc93d;
    border-color: #ffc93d;
    color: #111;
  }
  .sr-tip {
    font-size: 11.5px;
    color: #888;
    margin: 10px 4px 0;
    line-height: 1.5;
  }
  .sr-view {
    position: relative;
    overflow: auto;
    padding: 18px;
  }
  .sr-paper {
    background: #fff;
    color: #111;
    border-radius: 6px;
    min-height: 100%;
    max-width: 1300px;
    margin: 0 auto;
  }
  .sr-paper.hidden {
    visibility: hidden;
  }
  /* 播放光标和选段 */
  .sr-paper :global(.at-cursor-bar) {
    background: rgba(255, 61, 110, 0.12);
  }
  .sr-paper :global(.at-cursor-beat) {
    background: rgba(255, 61, 110, 0.75);
    width: 3px;
  }
  .sr-paper :global(.at-selection div) {
    background: rgba(64, 145, 255, 0.18);
  }
  .sr-paper :global(.at-highlight *) {
    fill: #ff3d6e;
    stroke: #ff3d6e;
  }
  .sr-msg {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #aaa;
    margin: 0;
  }
  .sr-rend {
    position: absolute;
    top: 24px;
    right: 30px;
    background: #000a;
    color: #eee;
    padding: 4px 10px;
    border-radius: 8px;
    font-size: 12px;
  }
  .sr-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid #ffffff14;
    font-size: 13px;
    flex-wrap: wrap;
  }
  .sr-play {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: 0;
    background: linear-gradient(90deg, #ff3d6e, #ff8a3d);
    color: #fff;
    display: grid;
    place-items: center;
    padding: 0;
  }
  .sr-play:disabled {
    opacity: 0.4;
  }
  .sr-play :global(svg) {
    width: 18px;
    height: 18px;
  }
  .sr-time {
    font-variant-numeric: tabular-nums;
    color: #bbb;
    font-size: 12px;
    min-width: 78px;
  }
  .sr-prog {
    flex: 1;
    min-width: 120px;
    height: 6px;
    border-radius: 3px;
    background: #ffffff1c;
    cursor: pointer;
    position: relative;
    overflow: hidden;
  }
  .sr-prog i {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    background: linear-gradient(90deg, #ff3d6e, #ff8a3d);
  }
  .sr-mv {
    width: 70px;
  }
</style>
