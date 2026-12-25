<script lang="ts">
  import type { Screen } from '../data/store.svelte';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  /** Phones: every section that has no place in the bar. */
  let { items, onGo, onClose }: { items: readonly { id: Screen; icon: string; label: string }[]; onGo: (id: Screen) => void; onClose: () => void } = $props();
  let first: HTMLElement;
  $effect(() => first?.querySelector('button')?.focus());
</script>

<div class="veil" role="presentation" onclick={onClose}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label={t('nav.more')} data-testid="more-sheet">
  <ul bind:this={first}>
    {#each items as s (s.id)}<li><button class:on={store.screen === s.id} onclick={() => onGo(s.id)}><Icon name={s.icon} size={24} /><span>{t(s.label)}</span></button></li>{/each}
  </ul>
</div>

<style>
  .veil { grid-column: 1; grid-row: 1; z-index: 8; background: rgba(10, 16, 20, 0.45); transition: opacity 0.18s ease-out; }
  .sheet { grid-column: 1; grid-row: 1; align-self: end; z-index: 9; background: var(--panel); border-radius: 18px 18px 0 0; padding: 16px 12px 14px; box-shadow: 0 -10px 34px rgba(0, 0, 0, 0.3); transition: transform 0.24s cubic-bezier(0.32, 0.72, 0, 1); }
  @starting-style { .veil { opacity: 0; } .sheet { transform: translateY(100%); } }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  button { width: 100%; flex-direction: column; justify-content: center; gap: 7px; min-height: 5.1rem; padding: 8px 2px; border: 0; border-radius: 14px; background: var(--panelAlt); font-size: 0.86rem; }
  button :global(svg) { color: var(--accent); }
  button.on { box-shadow: inset 0 0 0 2px var(--accent); }
  @container app (max-height: 31rem) and (min-width: 44rem) {
    .veil, .sheet { grid-column: 2 / -1; }
    ul { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  }
</style>
