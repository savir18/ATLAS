<script lang="ts">
  // Browser build only: home screen, working offline, and where the data is.
  import { onMount } from 'svelte';
  import * as web from '../web/install';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { onSave, onOpen }: { onSave: () => void; onOpen: () => void } = $props();
  let offer = $state(web.canOffer());
  let offline = $state(web.worksOffline());
  onMount(() => {
    const on = () => (offer = web.canOffer());
    const ready = () => (offline = web.worksOffline());
    addEventListener('atlas-install', on);
    navigator.serviceWorker?.addEventListener('controllerchange', ready);
    return () => {
      removeEventListener('atlas-install', on);
      navigator.serviceWorker?.removeEventListener('controllerchange', ready);
    };
  });
</script>

<section id="set-device" data-testid="web-device">
  <h2>{t('device.title')}</h2>
  {#if offline}<p class="ok-line"><Icon name="check" size={16} /> {t('device.offline')}</p>{/if}
  {#if web.installed()}<p class="ok-line"><Icon name="check" size={16} /> {t('device.installed')}</p>
  {:else}
    <p class="muted small">{t('device.installHelp')}</p>
    {#if offer}<button class="primary" onclick={web.install}><Icon name="download" size={16} /> {t('device.install')}</button>
    {:else}<p class="small">{t(web.isApple() ? 'device.how.apple' : 'device.how.other')}</p>{#if web.isApple()}<p class="muted small">{t('device.why.apple')}</p>{/if}{/if}
  {/if}
  <h3>{t('device.keep')}</h3>
  <p class="muted small">{t('web.note')}</p>
  <div class="actions wrap"><button onclick={onSave}><Icon name="download" size={16} /> {t('device.save')}</button><button onclick={onOpen}>{t('device.open')}</button></div>
</section>

<style>
  .ok-line { display: flex; gap: 8px; align-items: center; }
  .ok-line :global(svg) { color: var(--map-visited); flex: none; }
  h3 { margin-top: 14px; }
</style>
