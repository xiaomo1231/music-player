<script lang="ts">
  // 乐谱设置：回放音色、MuseScore（打开 .mscz / Power Tab / Overture 等格式用）
  import { onMount } from 'svelte';
  import Modal from '../Modal.svelte';
  import { invoke, listen, inTauri } from '../../lib/api';
  import { toast } from '../../lib/ui.svelte';
  import { loadSf, saveSf, type SoundFontPref } from '../../lib/scorereader';

  let { onclose, onchanged }: { onclose: () => void; onchanged?: () => void } = $props();

  let sf = $state<SoundFontPref>(loadSf());
  let guPath = $state<string | null>(null);
  let dl = $state<{ got: number; total: number } | null>(null);
  let ms = $state<string | null>(null);
  let msChecked = $state(false);

  onMount(() => {
    let un: (() => void) | undefined;
    if (inTauri) {
      invoke<string | null>('score_soundfont_local').then(p => (guPath = p));
      invoke<{ path: string | null }>('score_musescore_find').then(r => ((ms = r.path), (msChecked = true)));
      listen<{ got: number; total: number }>('score://soundfont', p => (dl = p)).then(u => (un = u));
    }
    return () => un?.();
  });

  function pick(kind: SoundFontPref['kind'], path = '') {
    sf = { kind, path };
    saveSf(sf);
    onchanged?.();
  }

  async function download() {
    dl = { got: 0, total: 0 };
    try {
      guPath = await invoke<string>('score_soundfont_download');
      pick('gu', guPath);
      toast('GeneralUser GS 音色已下载，下次打开谱子生效');
    } catch (e) {
      toast(String(e));
    }
    dl = null;
  }

  async function chooseSf() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const p = await open({ filters: [{ name: 'SoundFont 音色', extensions: ['sf2', 'sf3'] }] });
    if (typeof p === 'string') pick('custom', p);
  }

  async function chooseMs() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const p = await open({ filters: [{ name: 'MuseScore 程序', extensions: ['exe'] }] });
    if (typeof p === 'string') await setMs(p);
  }
  async function setMs(path: string | null) {
    try {
      const r = await invoke<{ path: string | null }>('score_musescore_set', { path });
      ms = r.path;
      toast(ms ? '已找到 MuseScore，需要它的谱子会重新识别' : '没有找到 MuseScore');
      onchanged?.();
    } catch (e) {
      toast(String(e));
    }
  }

  const mb = (n: number) => (n / 1048576).toFixed(1);
  const name = (p: string) => p.split(/[\\/]/).pop();
</script>

<Modal title="乐谱设置" {onclose}>
  <h4 class="ss-h">回放音色</h4>
  <label class="ss-opt"><input type="radio" checked={sf.kind === 'builtin'} onchange={() => pick('builtin')} /> 自带音色（Sonivox，约 1 MB，离线可用）</label>
  <label class="ss-opt">
    <input type="radio" checked={sf.kind === 'gu'} disabled={!guPath} onchange={() => guPath && pick('gu', guPath)} />
    GeneralUser GS（约 30 MB，音质更好）
    {#if !guPath}
      {#if dl}<span class="ss-sub">正在下载 {mb(dl.got)}{dl.total ? ` / ${mb(dl.total)}` : ''} MB</span>
      {:else}<button class="mp-chip" onclick={download}>下载</button>{/if}
    {/if}
  </label>
  <label class="ss-opt">
    <input type="radio" checked={sf.kind === 'custom'} disabled={!sf.path || sf.kind !== 'custom'} onchange={() => {}} />
    自选 SoundFont{#if sf.kind === 'custom'}：<span class="ss-sub">{name(sf.path)}</span>{/if}
    <button class="mp-chip" onclick={chooseSf}>选择文件…</button>
  </label>
  <p class="ss-note">换音色后重新打开谱子生效。MIDI 和所有谱子共用这个音色。</p>

  <h4 class="ss-h">MuseScore</h4>
  <p class="ss-note">MuseScore（.mscz）、Power Tab（.ptb）、Overture（.ove）等格式要借本机安装的 MuseScore 转换后打开，只读，不改原文件。</p>
  <div class="frow">
    {#if !msChecked}<span>正在查找…</span>
    {:else if ms}<span class="ss-ok">已找到：{ms}</span>
    {:else}<span>没有找到 MuseScore。可以到 musescore.org 免费下载安装。</span>{/if}
  </div>
  <div class="frow" style="margin-top:8px">
    <button class="mp-chip" onclick={() => setMs(null)}>重新自动查找</button>
    <button class="mp-chip" onclick={chooseMs}>手动选择程序…</button>
  </div>
</Modal>

<style>
  .ss-h {
    margin: 6px 0 8px;
    font-size: 14px;
  }
  .ss-h + .ss-opt {
    margin-top: 0;
  }
  .ss-opt {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 8px 0;
    font-size: 13px;
    flex-wrap: wrap;
  }
  .ss-sub {
    color: var(--mp-sub);
    font-size: 12px;
  }
  .ss-note {
    color: var(--mp-sub);
    font-size: 12px;
    margin: 6px 0 14px;
    line-height: 1.55;
  }
  .ss-ok {
    color: var(--mp-accent);
    word-break: break-all;
  }
</style>
