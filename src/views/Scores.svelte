<script lang="ts">
  import Icon from '../lib/Icon.svelte';
  import { invoke, inTauri } from '../lib/api';
  import { lib } from '../lib/library.svelte';
  import { ui, toast } from '../lib/ui.svelte';
  import { openMenu } from '../lib/items.svelte';
  import { bandKey, scoreType, groupPages, fmtName, modeOf, fmtDur, PART_NAME, type PartKind, type ScoreItem } from '../lib/score';
  import { parseAndSave } from '../lib/scoreparse';
  import { metro } from '../lib/metronome.svelte';
  import MetronomePanel from '../components/score/MetronomePanel.svelte';
  import ScoreSettings from '../components/score/ScoreSettings.svelte';

  let settings = $state(false);

  let items = $state<ScoreItem[]>([]);
  let loaded = $state(false);
  let q = $state('');
  let inst = $state<'all' | PartKind | 'band'>('all');
  let parsing = $state(0);

  $effect(() => {
    void lib.version;
    void ui.scoreId;
    load();
  });

  async function load() {
    if (!inTauri) {
      loaded = true;
      return;
    }
    try {
      items = await invoke<ScoreItem[]>('score_list');
    } catch {
      items = [];
    }
    loaded = true;
    parsePending();
  }

  /** 后台逐个解析还没读过的谱子（标题、艺人、声部），一个一个来，不卡界面 */
  let running = false;
  async function parsePending() {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const it = items.find(i => i.parsed === 0);
        if (!it) break;
        parsing = items.filter(i => i.parsed === 0).length;
        const nu = await parseAndSave(it);
        items = items.map(i => (i.id === nu.id ? nu : i));
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      running = false;
      parsing = 0;
    }
  }

  /** 乐队名：同一个乐队（忽略大小写、空格、标点、开头的 The）用音乐库里的写法 */
  const libNames = $derived.by(() => {
    const m = new Map<string, string>();
    for (const t of lib.tracks) if (t.artist) m.set(bandKey(t.artist), t.artist);
    return m;
  });
  const hasSong = $derived.by(() => {
    const s = new Set<string>();
    for (const t of lib.tracks) s.add(bandKey(t.artist) + '\u0000' + bandKey(t.title));
    return s;
  });

  const INST: ['all' | PartKind | 'band', string][] = [
    ['all', '全部'],
    ['band', '乐队总谱'],
    ['guitar', '吉他'],
    ['bass', '贝斯'],
    ['drums', '鼓'],
    ['keys', '键盘'],
    ['vocals', '人声'],
  ];

  const filtered = $derived.by(() => {
    const k = q.trim().toLowerCase();
    return items.filter(i => {
      if (inst === 'band' ? scoreType(i.tracks) !== '乐队总谱' : inst !== 'all' && !i.tags.split(',').includes(inst)) return false;
      if (!k) return true;
      return [i.title, i.artist, i.album, i.path].some(s => s.toLowerCase().includes(k));
    });
  });

  interface Group {
    key: string;
    name: string;
    items: ScoreItem[];
  }
  const needMs = $derived(items.filter(i => i.parsed === -2).length);
  const groups = $derived.by<Group[]>(() => {
    const m = new Map<string, Group>();
    for (const it of filtered) {
      const key = bandKey(it.artist);
      let g = m.get(key);
      if (!g) m.set(key, (g = { key, name: it.artist ? libNames.get(key) ?? it.artist : '', items: [] }));
      g.items.push(it);
    }
    // 多页图片谱合成一份
    for (const g of m.values()) g.items = groupPages(g.items).map(x => x.main).sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    // 未知乐队放最后
    return [...m.values()].sort((a, b) => (!a.name ? 1 : !b.name ? -1 : a.name.localeCompare(b.name, 'zh-CN')));
  });

  const bands = $derived(groups.filter(g => g.name).length);
  const recent = $derived(
    items
      .filter(i => i.last_open)
      .sort((a, b) => (b.last_open ?? 0) - (a.last_open ?? 0))
      .slice(0, 6),
  );

  function open(it: ScoreItem) {
    if (it.parsed === -2) {
      toast('这个格式要借 MuseScore 打开：先安装 MuseScore，或在“乐谱设置”里指定它的位置');
      settings = true;
      return;
    }
    if (it.parsed === -1) {
      toast('这个谱子读不出来，可能文件已损坏或格式不支持');
      return;
    }
    ui.openItem(it.id, 'score');
  }

  function menu(e: MouseEvent, it: ScoreItem) {
    openMenu(e, it.title, [
      { label: '打开', run: () => open(it) },
      { label: '打开所在文件夹', run: () => invoke('show_in_folder', { path: it.path }).catch(err => toast(String(err))) },
    ]);
  }

  const partsLine = (it: ScoreItem) => {
    const mode = modeOf(it.format);
    if (mode === 'pdf') return it.bars ? `PDF 谱 · ${it.bars} 页` : 'PDF 谱';
    if (mode === 'image') return `图片谱 · ${it.bars} 页`;
    if (it.parsed === 0) return '正在读取…';
    if (it.parsed === -1) return '读取失败';
    if (it.parsed === -2) return '需要 MuseScore 才能打开';
    const kinds = it.tags ? it.tags.split(',').map(k => PART_NAME[k as PartKind] ?? k) : [];
    return [`${it.tracks.length} 个声部`, kinds.join(' · ')].filter(Boolean).join('：') + (it.duration ? ` · ${fmtDur(it.duration)}` : '');
  };
</script>

<section class="lib on">
  <header>
    <div>
      <h2>乐谱</h2>
      <p>
        {#if items.length}共 {items.length} 份{bands ? ` · ${bands} 个乐队 / 艺人` : ''}{parsing ? ` · 正在识别 ${parsing} 份` : ''}
        {:else}Guitar Pro、MusicXML 谱子，只读和模拟乐队回放{/if}
      </p>
    </div>
    {#if items.length}<input class="tin" placeholder="搜索歌名、乐队" bind:value={q} style="width:200px" />{/if}
    <button class="mp-chip" class:on={metro.open || metro.running} onclick={() => (metro.open = !metro.open)}>节拍器{metro.running ? ` · ${metro.bpm}` : ''}</button>
    <button class="mp-chip" onclick={() => (settings = true)}>乐谱设置</button>
  </header>

  {#if needMs}
    <div class="sc-warn">
      有 {needMs} 份谱子（MuseScore、Power Tab、Overture 等格式）要借本机的 MuseScore 才能打开。
      <button class="mp-chip" onclick={() => (settings = true)}>设置 MuseScore</button>
    </div>
  {/if}

  {#if !loaded}
    <p class="empty">正在读取…</p>
  {:else if !items.length}
    <p class="empty">
      {#if inTauri}还没有谱子。把 Guitar Pro、MusicXML、MIDI、MuseScore 文件拖进窗口，或者在“扫描媒体库”里加入放谱子的文件夹（文件夹名带“谱”的，里面的 PDF 和图片也会当作谱子）。{:else}在桌面程序中查看乐谱。{/if}
    </p>
  {:else}
    <div class="chips sc-filter">
      {#each INST as [k, label]}
        <button class="mp-chip" class:on={inst === k} onclick={() => (inst = k)}>{label}</button>
      {/each}
    </div>

    {#if recent.length && !q && inst === 'all'}
      <h3 class="sc-h">最近打开</h3>
      <div class="sc-list">
        {#each recent as it (it.id)}{@render row(it)}{/each}
      </div>
    {/if}

    {#each groups as g (g.key)}
      <h3 class="sc-h">{g.name || '未知乐队'}<small>{g.items.length}</small></h3>
      <div class="sc-list">
        {#each g.items as it (it.id)}{@render row(it)}{/each}
      </div>
    {:else}
      <p class="empty">没有符合条件的谱子</p>
    {/each}
  {/if}
</section>

{#if metro.open && ui.scoreId == null}
  <div class="sc-metro"><MetronomePanel /></div>
{/if}
{#if settings}<ScoreSettings onclose={() => (settings = false)} onchanged={load} />{/if}

{#snippet row(it: ScoreItem)}
  {@const type = scoreType(it.tracks)}
  <div class="sc-row" class:bad={it.parsed === -1} role="button" tabindex="0" onclick={() => open(it)} onkeydown={e => e.key === 'Enter' && open(it)} oncontextmenu={e => menu(e, it)}>
    <span class="sc-ic"><Icon name={({ tab: 'score', midi: 'music', pdf: 'book', image: 'image' } as const)[modeOf(it.format)]} /></span>
    <div class="sc-main">
      <div class="sc-t">
        {it.title}
        {#if type}<span class="sc-tag">{type}</span>{/if}
        {#if hasSong.has(bandKey(it.artist) + '\u0000' + bandKey(it.title))}<span class="sc-tag song" title="音乐库里有这首歌">有原曲</span>{/if}
      </div>
      <div class="sc-s">{partsLine(it)}</div>
    </div>
    <div class="sc-meta">
      {#if it.tempo}<span>♩ = {it.tempo}</span>{/if}
      {#if it.bars && modeOf(it.format) !== 'pdf' && modeOf(it.format) !== 'image'}<span>{it.bars} 小节</span>{/if}
      <span class="sc-fmt">{fmtName(it.format)}</span>
    </div>
  </div>
{/snippet}

<style>
  .sc-warn {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid #ffb02e66;
    background: #ffb02e14;
    font-size: 13px;
    margin-bottom: 12px;
  }
  .sc-metro {
    position: fixed;
    right: 24px;
    bottom: 104px;
    z-index: 60;
  }
  .sc-filter {
    margin: 0 0 8px;
  }
  .sc-h {
    margin: 22px 0 8px;
    font-size: 15px;
    font-weight: 600;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .sc-h small {
    color: var(--mp-sub);
    font-weight: 400;
    font-size: 12px;
  }
  .sc-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
    gap: 8px;
  }
  .sc-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--glass);
    border: 1px solid var(--edge);
    cursor: pointer;
    min-width: 0;
  }
  .sc-row:hover {
    border-color: var(--mp-accent);
  }
  .sc-row.bad {
    opacity: 0.55;
  }
  .sc-ic {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    background: var(--mp-panel2);
    flex: none;
  }
  .sc-main {
    flex: 1;
    min-width: 0;
  }
  .sc-t {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sc-tag {
    font-size: 11px;
    font-weight: 400;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--mp-line);
    color: var(--mp-sub);
    margin-left: 6px;
  }
  .sc-tag.song {
    color: var(--mp-accent);
    border-color: var(--mp-accent);
  }
  .sc-s {
    font-size: 12px;
    color: var(--mp-sub);
    margin-top: 3px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sc-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    font-size: 11.5px;
    color: var(--mp-sub);
    flex: none;
  }
  .sc-fmt {
    opacity: 0.8;
  }
</style>
