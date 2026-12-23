<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  let { onUndo }: { onUndo: () => void } = $props();
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each store.toasts.slice(-3) as toast (toast.id)}
    <div class="toast" class:error={toast.kind === 'error'}>
      <span>{toast.text}</span>
      {#if toast.undo}<button class="link" onclick={() => { store.dismiss(toast.id); onUndo(); }}>{t('common.undo')}</button>{/if}
    </div>
  {/each}
</div>
