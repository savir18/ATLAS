<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from './Icon.svelte';
  let { onUndo }: { onUndo: () => void } = $props();
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each store.toasts.slice(-3) as toast (toast.id)}
    <div class="toast" class:error={toast.kind === 'error'}>
      {#if toast.icon}<span class="ico"><Icon name={toast.icon} size={18} /></span>{/if}
      <span class="txt">{toast.text}</span>
      {#if toast.action}<button class="link" onclick={() => { store.dismiss(toast.id); toast.action!.run(); }}>{toast.action.label}</button>{/if}
      {#if toast.undo}<button class="link" onclick={() => { store.dismiss(toast.id); onUndo(); }}>{t('common.undo')}</button>{/if}
    </div>
  {/each}
</div>
