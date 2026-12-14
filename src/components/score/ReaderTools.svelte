<script lang="ts">
  // 阅读器顶栏右侧的公共按钮：对照原曲、独立节拍器
  import { lib } from '../../lib/library.svelte';
  import { player } from '../../lib/player.svelte';
  import { metro } from '../../lib/metronome.svelte';
  import { bandKey } from '../../lib/score';
  import MetronomePanel from './MetronomePanel.svelte';

  let { title, artist, bpm = 0, metronome = true, onoriginal }: { title: string; artist: string; bpm?: number; metronome?: boolean; onoriginal?: () => void } = $props();

  /** 音乐库里同名（同乐队优先）的歌 */
  const song = $derived.by(() => {
    const t = bandKey(title);
    if (!t) return null;
    const a = bandKey(artist);
    const same = lib.tracks.filter(x => !x.encrypted && bandKey(x.title) === t);
    return same.find(x => a && bandKey(x.artist) === a) ?? (a ? null : same[0]) ?? null;
  });
  const playingSong = $derived(!!song && player.playing && player.current?.id === song.id);

  function toggleSong() {
    if (!song) return;
    if (player.current?.id === song.id) player.toggle();
    else player.playList([song], 0, 'score');
    if (!playingSong) onoriginal?.();
  }

  function openMetro() {
    // 第一次打开时用谱子的速度
    if (!metro.open && !metro.running && bpm) metro.setBpm(bpm);
    metro.open = !metro.open;
  }
</script>

{#if song}
  <button type="button" class="rbtn" class:on={playingSong} onclick={toggleSong} title="播放音乐库里的原曲（{song.artist} - {song.title}），对照着听">
    {playingSong ? '暂停原曲' : '播放原曲'}
  </button>
{/if}
{#if metronome}
  <button type="button" class="rbtn" class:on={metro.open || metro.running} onclick={openMetro} title="独立节拍器">
    节拍器{metro.running ? ` ${metro.bpm}` : ''}
  </button>
{/if}
{#if metro.open}
  <div class="rt-metro"><MetronomePanel dark /></div>
{/if}

<style>
  .rt-metro {
    position: fixed;
    right: 20px;
    top: 60px;
    z-index: 720;
  }
</style>
