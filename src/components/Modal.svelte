<script lang="ts">
  import type { Snippet } from 'svelte';
  let { title, onclose, wide = false, top = false, children }: { title: string; onclose: () => void; wide?: boolean; top?: boolean; children: Snippet } = $props();
  let open = $state(false);
  $effect(() => {
    requestAnimationFrame(() => (open = true));
  });
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onclose();
    }
  }
  // 挪到 body 下：放在带 backdrop-filter / transform 的面板（比如下载列表）里时，
  // position:fixed 会以那个面板为准，对话框被面板宽度截断
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }
</script>

<svelte:window onkeydown={key} />
<div class="mp-modal-anchor" hidden>
  <div class="mp-modal" class:open class:top role="presentation" use:portal onpointerdown={e => e.target === e.currentTarget && onclose()}>
    <div class="mp-sheet" class:wide>
      <h3>{title}<button class="mp-x" onclick={onclose}>✕</button></h3>
      {@render children()}
    </div>
  </div>
</div>
