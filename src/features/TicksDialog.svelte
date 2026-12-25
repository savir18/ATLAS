<script lang="ts">
  import { t } from '../i18n';
  import CountryTicks from './CountryTicks.svelte';
  let { onClose }: { onClose: () => void } = $props();
  function key(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onClose();
  }
</script>

<svelte:window onkeydowncapture={key} />
<div class="overlay" role="presentation" onclick={onClose}>
  <div class="dialog tall" role="dialog" aria-modal="true" aria-labelledby="ticks-title" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <h1 id="ticks-title">{t('ticks.title')}</h1>
    <p class="muted">{t('ticks.help')}</p>
    <CountryTicks />
    <div class="actions"><button class="primary" onclick={onClose} data-testid="ticks-done">{t('ticks.done')}</button></div>
  </div>
</div>
