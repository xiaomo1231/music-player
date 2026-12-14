<script lang="ts">
  // 乐谱阅读器：按格式分给 alphaTab 谱子、MIDI、PDF / 图片谱
  import { onMount } from 'svelte';
  import { invoke, inTauri } from '../lib/api';
  import { ui } from '../lib/ui.svelte';
  import { groupPages, modeOf, type ScoreItem } from '../lib/score';
  import TabView from '../components/score/TabView.svelte';
  import MidiView from '../components/score/MidiView.svelte';
  import PageView from '../components/score/PageView.svelte';

  const id = ui.scoreId!;
  let item = $state<ScoreItem | null>(null);
  let pages = $state<ScoreItem[]>([]);
  let err = $state('');

  onMount(async () => {
    if (!inTauri) {
      err = '在桌面程序中打开乐谱';
      return;
    }
    try {
      const list = await invoke<ScoreItem[]>('score_list');
      const it = list.find(i => i.id === id);
      if (!it) throw new Error('找不到这个谱子');
      // 多页图片谱：同组的页一起打开
      const g = modeOf(it.format) === 'image' ? groupPages(list.filter(i => modeOf(i.format) === 'image')).find(x => x.pages.some(p => p.id === id)) : null;
      pages = g?.pages ?? [it];
      item = g ? g.main : it;
      invoke('score_opened', { id }).catch(() => {});
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
    }
  });

  const close = () => (ui.scoreId = null);
  const mode = $derived(item ? modeOf(item.format) : null);
</script>

{#if item && mode === 'tab'}
  <TabView {item} onclose={close} />
{:else if item && mode === 'midi'}
  <MidiView {item} onclose={close} />
{:else if item}
  <PageView {item} {pages} onclose={close} />
{:else}
  <div class="reader open">
    <div class="rtop"><button type="button" class="rbtn" onclick={close}>← 乐谱</button></div>
    <p style="display:grid;place-items:center;color:#aaa;margin:0">{err || '正在读取…'}</p>
  </div>
{/if}

<svelte:window onkeydown={e => !item && e.key === 'Escape' && close()} />
