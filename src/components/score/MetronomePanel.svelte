<script lang="ts">
  // 独立节拍器面板（乐谱页、PDF / 图片谱、MIDI 都能用）
  import { metro, type MetroSound } from '../../lib/metronome.svelte';

  let { dark = false }: { dark?: boolean } = $props();

  const SUBS: [number, string][] = [
    [1, '四分'],
    [2, '八分'],
    [3, '三连音'],
    [4, '十六分'],
  ];
  const SOUNDS: [MetroSound, string][] = [
    ['click', '电子'],
    ['wood', '木鱼'],
    ['beep', '蜂鸣'],
  ];
  const save = () => metro.save();
  const tempoName = $derived(
    metro.bpm < 60 ? 'Largo 广板' : metro.bpm < 76 ? 'Adagio 柔板' : metro.bpm < 108 ? 'Andante 行板' : metro.bpm < 120 ? 'Moderato 中板' : metro.bpm < 168 ? 'Allegro 快板' : 'Presto 急板',
  );

  function key(e: KeyboardEvent) {
    e.stopPropagation();
  }
</script>

<div class="mt" class:dark role="dialog" aria-label="节拍器" tabindex="-1" onkeydown={key}>
  <div class="mt-head">
    <b>节拍器</b>
    <span class="sp"></span>
    <button type="button" class="mt-x" onclick={() => (metro.open = false)} title="收起（节拍器继续响）">×</button>
  </div>
  <div class="mt-dots">
    {#each Array(metro.beats) as _, i}
      <i class:on={metro.beat === i} class:acc={i === 0 && metro.accent && metro.beats > 1}></i>
    {/each}
  </div>
  <div class="mt-bpm">
    <button type="button" onclick={() => metro.setBpm(metro.bpm - 1)}>−</button>
    <div><b>{metro.bpm}</b><small>BPM · {tempoName}</small></div>
    <button type="button" onclick={() => metro.setBpm(metro.bpm + 1)}>＋</button>
  </div>
  <input type="range" min="20" max="300" value={metro.bpm} oninput={e => metro.setBpm(+(e.currentTarget as HTMLInputElement).value)} />
  <div class="mt-row">
    <label>拍号
      <select bind:value={metro.beats} onchange={save}>
        {#each [1, 2, 3, 4, 5, 6, 7, 8, 9, 12] as n}<option value={n}>{n}</option>{/each}
      </select>
      /
      <select bind:value={metro.unit} onchange={save}>
        {#each [2, 4, 8, 16] as n}<option value={n}>{n}</option>{/each}
      </select>
    </label>
    <label>细分
      <select bind:value={metro.sub} onchange={save}>
        {#each SUBS as [v, l]}<option value={v}>{l}</option>{/each}
      </select>
    </label>
  </div>
  <div class="mt-row">
    <label>音色
      <select bind:value={metro.sound} onchange={save}>
        {#each SOUNDS as [v, l]}<option value={v}>{l}</option>{/each}
      </select>
    </label>
    <label class="ck"><input type="checkbox" bind:checked={metro.accent} onchange={save} /> 强拍重音</label>
  </div>
  <div class="mt-row">
    <label class="grow">音量 <input type="range" min="0.1" max="1" step="0.05" bind:value={metro.volume} onchange={save} /></label>
  </div>
  <div class="mt-act">
    <button type="button" class="mt-tap" onclick={() => metro.tap()} title="跟着节奏连续点几下，自动算出速度">点击测速</button>
    <button type="button" class="mt-go" class:on={metro.running} onclick={() => metro.toggle()}>{metro.running ? '停止' : '开始'}</button>
  </div>
</div>

<style>
  .mt {
    width: 290px;
    padding: 14px;
    border-radius: 16px;
    background: var(--glass, #1d1d22f0);
    backdrop-filter: blur(24px);
    border: 1px solid var(--edge, #ffffff22);
    box-shadow: 0 18px 50px #0006;
    font-size: 13px;
    color: inherit;
  }
  .mt.dark {
    background: #1c1c21f2;
    color: #eee;
    border-color: #ffffff22;
  }
  .mt-head {
    display: flex;
    align-items: center;
  }
  .mt-head .sp {
    flex: 1;
  }
  .mt-x {
    background: none;
    border: 0;
    color: inherit;
    font-size: 18px;
    line-height: 1;
    padding: 0 4px;
    opacity: 0.7;
  }
  .mt-dots {
    display: flex;
    gap: 6px;
    justify-content: center;
    margin: 12px 0 6px;
    flex-wrap: wrap;
  }
  .mt-dots i {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid #8888;
    transition: background 0.05s;
  }
  .mt-dots i.acc {
    border-color: #ff8a3d;
  }
  .mt-dots i.on {
    background: #ff3d6e;
    border-color: #ff3d6e;
  }
  .mt-bpm {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 4px 0;
  }
  .mt-bpm div {
    text-align: center;
  }
  .mt-bpm b {
    font-size: 40px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    display: block;
    line-height: 1.1;
  }
  .mt-bpm small {
    opacity: 0.6;
    font-size: 11.5px;
  }
  .mt-bpm button {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid #8886;
    background: #8881;
    color: inherit;
    font-size: 18px;
  }
  .mt input[type='range'] {
    width: 100%;
  }
  .mt-row {
    display: flex;
    gap: 12px;
    align-items: center;
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .mt-row label {
    white-space: nowrap;
    display: flex;
    gap: 5px;
    align-items: center;
  }
  .mt-row .grow {
    flex: 1;
  }
  .mt-row select {
    background: #8882;
    border: 1px solid #8885;
    border-radius: 7px;
    color: inherit;
    padding: 3px 5px;
  }
  .mt-row select option {
    color: #111;
  }
  .mt-act {
    display: flex;
    gap: 8px;
    margin-top: 12px;
  }
  .mt-act button {
    flex: 1;
    border-radius: 10px;
    padding: 9px;
    border: 1px solid #8886;
    background: #8882;
    color: inherit;
    font-weight: 600;
  }
  .mt-go {
    background: linear-gradient(90deg, #ff3d6e, #ff8a3d) !important;
    border: 0 !important;
    color: #fff !important;
  }
  .mt-go.on {
    background: #555 !important;
  }
</style>
