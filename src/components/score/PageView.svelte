<script lang="ts">
  // PDF / 图片谱：原样显示（PDF 交给 WebView2 自带的阅读器），配节拍器、原曲和自动滚动
  import { fileUrl } from '../../lib/api';
  import { modeOf, type ScoreItem } from '../../lib/score';
  import ReaderTools from './ReaderTools.svelte';

  let { item, pages, onclose }: { item: ScoreItem; pages: ScoreItem[]; onclose: () => void } = $props();

  const pdf = $derived(modeOf(item.format) === 'pdf');
  let fit = $state<'width' | 'height'>(load('fit', 'width') as 'width' | 'height');
  let zoom = $state(+load('zoom', '1'));
  let auto = $state(false);
  let speed = $state(+load('speed', '30'));
  let view = $state<HTMLDivElement>();

  function load(k: string, d: string) {
    try {
      return localStorage.getItem('mp.scorepage.' + k) ?? d;
    } catch {
      return d;
    }
  }
  function save(k: string, v: string | number) {
    try {
      localStorage.setItem('mp.scorepage.' + k, String(v));
    } catch {}
  }
  $effect(() => save('fit', fit));
  $effect(() => save('zoom', zoom));
  $effect(() => save('speed', speed));

  // 自动滚动：每秒 speed 像素，练琴时不用腾手翻页
  $effect(() => {
    if (!auto || !view) return;
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const step = (t: number) => {
      acc += ((t - last) / 1000) * speed;
      last = t;
      if (acc >= 1 && view) {
        const n = Math.floor(acc);
        acc -= n;
        view.scrollTop += n;
        if (view.scrollTop + view.clientHeight >= view.scrollHeight - 1) auto = false;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose();
    else if (e.key === ' ' && !pdf) {
      e.preventDefault();
      auto = !auto;
    } else if ((e.key === '+' || e.key === '=') && !pdf) zoom = Math.min(3, +(zoom + 0.1).toFixed(1));
    else if (e.key === '-' && !pdf) zoom = Math.max(0.3, +(zoom - 0.1).toFixed(1));
    else return;
    e.stopPropagation();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="reader open pv">
  <div class="rtop">
    <button type="button" class="rbtn" onclick={onclose}>← 乐谱</button>
    <b class="pv-title">{item.title}</b>
    {#if item.artist}<span class="pv-sub">{item.artist}</span>{/if}
    <span class="pv-sub">· {pdf ? 'PDF 谱' : `图片谱 · ${pages.length} 页`}</span>
    <span class="sp"></span>
    <ReaderTools title={item.title} artist={item.artist} />
    {#if !pdf}
      <button type="button" class="rbtn" class:on={auto} onclick={() => (auto = !auto)} title="自动往下滚（空格）">自动滚动</button>
      <input type="range" min="5" max="150" bind:value={speed} title="滚动速度" class="pv-speed" />
      <select class="rbtn" bind:value={fit} title="页面大小">
        <option value="width">适应宽度</option>
        <option value="height">整页显示</option>
      </select>
      <button type="button" class="rbtn" onclick={() => (zoom = Math.max(0.3, +(zoom - 0.1).toFixed(1)))}>−</button>
      <span class="pv-sub">{Math.round(zoom * 100)}%</span>
      <button type="button" class="rbtn" onclick={() => (zoom = Math.min(3, +(zoom + 0.1).toFixed(1)))}>＋</button>
    {/if}
  </div>
  {#if pdf}
    <iframe class="pv-pdf" src={fileUrl(item.path)} title={item.title}></iframe>
  {:else}
    <div class="pv-view" bind:this={view}>
      {#each pages as p (p.id)}
        <img
          src={fileUrl(p.path)}
          alt={p.title}
          style={fit === 'width' ? `width:${Math.round(zoom * 100)}%` : `height:calc(${Math.round(zoom * 100)}vh - ${Math.round(zoom * 110)}px)`}
        />
      {/each}
    </div>
  {/if}
</div>

<style>
  .pv-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 36vw;
  }
  .pv-sub {
    color: #aaa;
    font-size: 12.5px;
  }
  .pv-speed {
    width: 80px;
  }
  select.rbtn {
    appearance: none;
  }
  select.rbtn option {
    color: #111;
  }
  .pv-pdf {
    width: 100%;
    height: 100%;
    border: 0;
    background: #fff;
  }
  .pv-view {
    overflow: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 16px;
  }
  .pv-view img {
    max-width: none;
    background: #fff;
    border-radius: 4px;
    object-fit: contain;
  }
</style>
