<script lang="ts">
  // MIDI：钢琴卷帘 + 按通道的声部（静音 / 独奏 / 音量），用 alphaTab 的合成器回放，带节拍器和预备拍
  import { onMount, onDestroy } from 'svelte';
  import { toast } from '../../lib/ui.svelte';
  import { player } from '../../lib/player.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { PART_NAME, fmtDur, scoreType, type ScoreItem } from '../../lib/score';
  import { loadAlphaTab, readBytes } from '../../lib/scoreparse';
  import { parseMidi, toAlphaTabMidi, type MidiInfo } from '../../lib/midi';
  import { loadPrefs, savePrefs, soundFontUrl, BUILTIN_SF, SPEEDS } from '../../lib/scorereader';
  import ReaderTools from './ReaderTools.svelte';

  let { item, onclose }: { item: ScoreItem; onclose: () => void } = $props();

  type Api = import('@coderline/alphatab').AlphaTabApi;
  let api: Api | null = null;
  let hidden = $state<HTMLDivElement>();
  let wrap = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();

  let m = $state.raw<MidiInfo | null>(null);
  let err = $state('');
  let canPlay = $state(false);
  let playing = $state(false);
  let cur = $state(0);
  let end = $state(0);
  let tick = $state(0);
  let muted = $state<boolean[]>([]);
  let solo = $state<boolean[]>([]);
  let vol = $state<number[]>([]);
  let pxPerBeat = $state(60);
  let follow = $state(true);
  let scrollTick = $state(0);

  const prefs = $state(loadPrefs());
  $effect(() => savePrefs($state.snapshot(prefs)));

  const COLORS = ['#ff5d73', '#ffb02e', '#4fd1c5', '#6c8cff', '#c77dff', '#7bd88f', '#ff8a3d', '#5cc8ff', '#f472b6', '#e5e5e5', '#a3e635', '#fbbf24', '#38bdf8', '#fb7185', '#a78bfa', '#34d399'];

  onMount(async () => {
    if (player.playing) player.pause();
    try {
      const [at, bytes, sf] = await Promise.all([loadAlphaTab(), readBytes(item.path), soundFontUrl()]);
      const info = parseMidi(bytes);
      if (!info.notes.length) throw new Error('这个 MIDI 文件里没有音符');
      m = info;
      muted = info.parts.map(() => false);
      solo = info.parts.map(() => false);
      vol = info.parts.map(() => 1);
      const a = new at.AlphaTabApi(hidden!, {
        core: { useWorkers: true },
        player: { playerMode: at.PlayerMode.EnabledSynthesizer, soundFont: sf, enableCursor: false },
      });
      api = a;
      let fellBack = false;
      a.error.on(e => {
        if (!canPlay && !fellBack && !sf.endsWith(BUILTIN_SF)) {
          fellBack = true;
          toast('选择的音色读取失败，已改用自带音色');
          a.loadSoundFontFromUrl(new URL(BUILTIN_SF, document.baseURI).href, false);
          return;
        }
        toast(e?.message ?? String(e));
      });
      const p = a.player!;
      p.readyForPlayback.on(() => {
        canPlay = true;
        apply();
      });
      p.stateChanged.on(e => (playing = e.state === 1));
      p.positionChanged.on(e => {
        cur = e.currentTime / 1000;
        end = e.endTime / 1000;
        tick = e.currentTick;
      });
      p.loadMidiFile(toAlphaTabMidi(at, info));
      end = info.duration;
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
    }
  });

  onDestroy(() => {
    api?.destroy();
    api = null;
  });

  function apply() {
    const p = api?.player;
    if (!p) return;
    p.playbackSpeed = prefs.speed;
    p.metronomeVolume = prefs.metronome ? prefs.metroVol : 0;
    p.countInVolume = prefs.countIn ? prefs.metroVol : 0;
    p.isLooping = prefs.loop;
  }
  $effect(() => {
    void [prefs.speed, prefs.metronome, prefs.countIn, prefs.metroVol, prefs.loop];
    if (canPlay) apply();
  });

  function playPause() {
    if (!canPlay) return;
    if (!playing && player.playing) player.pause();
    api?.player?.playPause();
  }
  function stop() {
    api?.player?.stop();
  }
  function seekTick(t: number) {
    if (api?.player) api.player.tickPosition = Math.max(0, Math.round(t));
  }
  function toggleMute(i: number) {
    muted[i] = !muted[i];
    api?.player?.setChannelMute(m!.parts[i].ch, muted[i]);
  }
  function toggleSolo(i: number) {
    solo[i] = !solo[i];
    api?.player?.setChannelSolo(m!.parts[i].ch, solo[i]);
  }
  function setVol(i: number, v: number) {
    vol[i] = v;
    api?.player?.setChannelVolume(m!.parts[i].ch, v);
  }

  // ---------- 钢琴卷帘 ----------
  const range = $derived.by(() => {
    if (!m) return [48, 84];
    let lo = 127;
    let hi = 0;
    for (const n of m.notes) {
      lo = Math.min(lo, n.key);
      hi = Math.max(hi, n.key);
    }
    return [Math.max(0, lo - 2), Math.min(127, hi + 2)];
  });
  const pxPerTick = $derived(m ? pxPerBeat / m.division : 0.1);

  // 跟随播放：播放头保持在左边 30% 处
  $effect(() => {
    if (follow && wrap && m) scrollTick = Math.max(0, tick - (wrap.clientWidth * 0.3) / pxPerTick);
  });

  $effect(() => {
    void [tick, scrollTick, pxPerBeat, muted, solo];
    draw();
  });

  function draw() {
    if (!canvas || !wrap || !m) return;
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#121216';
    g.fillRect(0, 0, w, h);
    const [lo, hi] = range;
    const rows = hi - lo + 1;
    const rh = h / rows;
    // 黑键行底色
    for (let k = lo; k <= hi; k++) {
      if ([1, 3, 6, 8, 10].includes(k % 12)) {
        g.fillStyle = '#ffffff07';
        g.fillRect(0, h - (k - lo + 1) * rh, w, rh);
      }
      if (k % 12 === 0) {
        g.fillStyle = '#ffffff16';
        g.fillRect(0, h - (k - lo) * rh, w, 1);
      }
    }
    const t0 = scrollTick;
    const t1 = t0 + w / pxPerTick;
    // 小节线
    const sigs = m.raw.sigs.length ? m.raw.sigs : [{ tick: 0, num: 4, den: 4 }];
    for (let s = 0; s < sigs.length; s++) {
      const bar = (m.division * 4 * sigs[s].num) / sigs[s].den;
      const until = s + 1 < sigs.length ? sigs[s + 1].tick : m.endTick;
      for (let t = sigs[s].tick; t < Math.min(until, t1); t += bar) {
        if (t < t0) continue;
        g.fillStyle = '#ffffff22';
        g.fillRect((t - t0) * pxPerTick, 0, 1, h);
      }
    }
    const anySolo = solo.some(Boolean);
    const chIdx = new Map(m.parts.map((p, i) => [p.ch, i]));
    for (const n of m.notes) {
      if (n.end < t0) continue;
      if (n.start > t1) break;
      const i = chIdx.get(n.ch) ?? 0;
      const off = muted[i] || (anySolo && !solo[i]);
      const active = tick >= n.start && tick < n.end;
      g.globalAlpha = off ? 0.15 : active ? 1 : 0.75;
      g.fillStyle = active ? '#fff' : COLORS[n.ch % COLORS.length];
      const x = (n.start - t0) * pxPerTick;
      const nw = Math.max(2, (n.end - n.start) * pxPerTick - 1);
      g.fillRect(x, h - (n.key - lo + 1) * rh + 0.5, nw, Math.max(1.5, rh - 1));
    }
    g.globalAlpha = 1;
    const px = (tick - t0) * pxPerTick;
    g.fillStyle = '#ff3d6e';
    g.fillRect(px - 1, 0, 2, h);
  }

  function onWheel(e: WheelEvent) {
    if (!m) return;
    e.preventDefault();
    if (e.ctrlKey) {
      pxPerBeat = Math.min(400, Math.max(10, pxPerBeat * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      return;
    }
    follow = false;
    scrollTick = Math.max(0, Math.min(m.endTick, scrollTick + (e.deltaY + e.deltaX) / pxPerTick));
  }
  function onClick(e: MouseEvent) {
    const r = canvas!.getBoundingClientRect();
    seekTick(scrollTick + (e.clientX - r.left) / pxPerTick);
    follow = true;
  }
  function seekBar(e: MouseEvent) {
    if (!m) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    seekTick(((e.clientX - r.left) / r.width) * m.endTick);
    follow = true;
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT')) return;
    if (e.key === 'Escape') onclose();
    else if (e.key === ' ') {
      e.preventDefault();
      playPause();
    } else if (e.key === 'm' || e.key === 'M') prefs.metronome = !prefs.metronome;
    else if (e.key === 'l' || e.key === 'L') prefs.loop = !prefs.loop;
    else return;
    e.stopPropagation();
  }

  const pct = $derived(end > 0 ? Math.min(100, (cur / end) * 100) : 0);
  const kind = $derived(m ? scoreType(m.parts) : '');
  const title = $derived(m?.title || item.title);
</script>

<svelte:window onkeydown={onKey} onresize={draw} />

<div class="reader open mv">
  <div class="rtop">
    <button type="button" class="rbtn" onclick={onclose}>← 乐谱</button>
    <b class="mv-title">{title}</b>
    {#if item.artist}<span class="mv-sub">{item.artist}</span>{/if}
    <span class="mv-sub">· MIDI{kind ? ` · ${kind}` : ''}{m ? ` · ♩ = ${m.bpm}` : ''}</span>
    <span class="sp"></span>
    <ReaderTools title={item.title} artist={item.artist} metronome={false} onoriginal={() => playing && api?.player?.pause()} />
    <button type="button" class="rbtn" onclick={() => (pxPerBeat = Math.max(10, pxPerBeat / 1.25))} title="缩小（Ctrl + 滚轮）">−</button>
    <button type="button" class="rbtn" onclick={() => (pxPerBeat = Math.min(400, pxPerBeat * 1.25))} title="放大（Ctrl + 滚轮）">＋</button>
    <button type="button" class="rbtn" class:on={follow} onclick={() => (follow = !follow)}>跟随播放</button>
  </div>

  <div class="mv-body">
    <div class="mv-parts">
      <h6>声部 <small>{m?.parts.length ?? 0}</small></h6>
      {#each m?.parts ?? [] as p, i (p.ch)}
        <div class="mv-part">
          <div class="mv-pn"><i style="background:{COLORS[p.ch % COLORS.length]}"></i>{p.name}<small>{PART_NAME[p.kind]} · 通道 {p.ch + 1} · {p.notes} 个音</small></div>
          <div class="mv-pc">
            <button type="button" class="ms" class:on={muted[i]} onclick={() => toggleMute(i)} title="静音">M</button>
            <button type="button" class="ms solo" class:on={solo[i]} onclick={() => toggleSolo(i)} title="独奏">S</button>
            <input type="range" min="0" max="1.5" step="0.05" value={vol[i]} oninput={e => setVol(i, +(e.currentTarget as HTMLInputElement).value)} title="音量" />
          </div>
        </div>
      {/each}
      <p class="mv-tip">点卷帘跳到那里播放；滚轮左右移动，Ctrl + 滚轮缩放。</p>
    </div>
    <div class="mv-roll" bind:this={wrap} onwheel={onWheel}>
      {#if err}<p class="mv-msg">{err}</p>
      {:else if !m}<p class="mv-msg">正在读取…</p>{/if}
      <canvas bind:this={canvas} onclick={onClick}></canvas>
    </div>
  </div>

  <div class="mv-bar">
    <button type="button" class="mv-play" onclick={playPause} disabled={!canPlay} title="播放 / 暂停（空格）"><Icon name={playing ? 'pause' : 'play'} /></button>
    <button type="button" class="rbtn" onclick={stop} disabled={!canPlay} title="回到开头">■</button>
    <span class="mv-time">{fmtDur(cur)} / {fmtDur(end)}</span>
    <div class="mv-prog" role="slider" tabindex="-1" aria-valuenow={pct} onclick={seekBar} onkeydown={() => {}}><i style="width:{pct}%"></i></div>
    {#if !canPlay && m && !err}<span class="mv-sub">正在加载音色…</span>{/if}
    <select class="rbtn" bind:value={prefs.speed} title="速度（不变调）">
      {#each SPEEDS as s}<option value={s}>{Math.round(s * 100)}%</option>{/each}
    </select>
    <button type="button" class="rbtn" class:on={prefs.metronome} onclick={() => (prefs.metronome = !prefs.metronome)} title="节拍器（M）">节拍器</button>
    <button type="button" class="rbtn" class:on={prefs.countIn} onclick={() => (prefs.countIn = !prefs.countIn)} title="播放前先打一小节预备拍">预备拍</button>
    <button type="button" class="rbtn" class:on={prefs.loop} onclick={() => (prefs.loop = !prefs.loop)} title="循环（L）">循环</button>
  </div>
  <div class="mv-hidden" bind:this={hidden}></div>
</div>

<style>
  .mv {
    grid-template-rows: auto minmax(0, 1fr) auto;
  }
  .mv-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 36vw;
  }
  .mv-sub {
    color: #aaa;
    font-size: 12.5px;
  }
  select.rbtn {
    appearance: none;
  }
  select.rbtn option {
    color: #111;
  }
  .mv-body {
    display: grid;
    grid-template-columns: 250px minmax(0, 1fr);
    min-height: 0;
  }
  .mv-parts {
    border-right: 1px solid #ffffff14;
    overflow: auto;
    padding: 12px 10px;
  }
  .mv-parts h6 {
    margin: 0 4px 8px;
    font-size: 12px;
    color: #aaa;
    font-weight: 500;
  }
  .mv-part {
    padding: 8px;
    border-radius: 10px;
    background: #ffffff0a;
    margin-bottom: 6px;
  }
  .mv-pn {
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mv-pn i {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 2px;
    margin-right: 6px;
  }
  .mv-pn small {
    display: block;
    color: #999;
    font-size: 11px;
  }
  .mv-pc {
    display: flex;
    gap: 5px;
    align-items: center;
    margin-top: 6px;
  }
  .mv-pc input {
    flex: 1;
    min-width: 0;
  }
  .ms {
    width: 24px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid #ffffff26;
    background: #ffffff10;
    color: #ddd;
    font-size: 11px;
    padding: 0;
  }
  .ms.on {
    background: #ff5d73;
    border-color: #ff5d73;
    color: #fff;
  }
  .ms.solo.on {
    background: #ffc93d;
    border-color: #ffc93d;
    color: #111;
  }
  .mv-tip {
    font-size: 11.5px;
    color: #888;
    margin: 10px 4px 0;
    line-height: 1.5;
  }
  .mv-roll {
    position: relative;
    overflow: hidden;
  }
  .mv-roll canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }
  .mv-msg {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #aaa;
    margin: 0;
    z-index: 1;
  }
  .mv-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid #ffffff14;
    font-size: 13px;
    flex-wrap: wrap;
  }
  .mv-play {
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
  .mv-play:disabled {
    opacity: 0.4;
  }
  .mv-play :global(svg) {
    width: 18px;
    height: 18px;
  }
  .mv-time {
    font-variant-numeric: tabular-nums;
    color: #bbb;
    font-size: 12px;
    min-width: 78px;
  }
  .mv-prog {
    flex: 1;
    min-width: 120px;
    height: 6px;
    border-radius: 3px;
    background: #ffffff1c;
    cursor: pointer;
    position: relative;
    overflow: hidden;
  }
  .mv-prog i {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    background: linear-gradient(90deg, #ff3d6e, #ff8a3d);
  }
  .mv-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }
</style>
