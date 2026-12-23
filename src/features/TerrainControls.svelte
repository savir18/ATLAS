<script lang="ts">
  import { bridge } from '../data/bridge';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { covered, onPitch, onNorth }: { covered: boolean; onPitch: (p: number) => void; onNorth: () => void } = $props();
</script>

<div class="terrain-panel" role="group" aria-label={t('terrain.title')} data-testid="terrain-panel">
  <div class="terrain-head"><strong>{t('terrain.title')}</strong><button class="icon-btn" onclick={() => (store.terrain.on = false)} aria-label={t('common.close')}><Icon name="close" size={15} /></button></div>
  <label>{t('terrain.exaggeration', { x: store.terrain.exaggeration.toFixed(1) })}
    <input type="range" min="1" max="3" step="0.1" bind:value={store.terrain.exaggeration} />
  </label>
  <label>{t('terrain.pitch')}
    <input type="range" min="0" max="80" step="5" value="60" oninput={(e) => onPitch(Number(e.currentTarget.value))} />
  </label>
  <label class="check"><input type="checkbox" bind:checked={store.terrain.hillshade} /> {t('terrain.hillshade')}</label>
  {#if !bridge.isWeb}<label class="check"><input type="checkbox" bind:checked={store.terrain.contours} data-testid="contours" /> {t('terrain.contours')}</label>{/if}
  <button class="small-btn" onclick={onNorth}>{t('terrain.north')}</button>
  <p class="muted tiny">{t('terrain.howto')}</p>
  {#if !covered}<p class="hint" role="status">{t('terrain.noData')} <button class="link" onclick={() => (store.screen = 'settings')}>{t('terrain.installPack')}</button></p>{/if}
</div>
