<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import HomePicker from './HomePicker.svelte';
  import CountryTicks from './CountryTicks.svelte';
  import { bridge } from '../data/bridge';
  let step = $state(0);
  async function finish(): Promise<void> {
    await store.setSetting('onboarded', true);
  }
</script>

<div class="overlay">
  <div class="dialog onboarding" class:tall={step === 2} role="dialog" aria-modal="true" aria-labelledby="ob-title" data-testid="onboarding">
    {#if step === 0}
      <h1 id="ob-title">{t('onboard.welcome')}</h1>
      <p>{t('onboard.lead')}</p>
      <ul class="bullets"><li>{t('onboard.b1')}</li><li>{t('onboard.b2')}</li><li>{t('onboard.b3')}</li></ul>
      <div class="actions"><button class="primary" onclick={() => (step = 1)}>{t('onboard.start')}</button><button onclick={finish} data-testid="onboard-skip">{t('onboard.skip')}</button></div>
      {#if bridge.isWeb}<p class="hint small">{t('web.note')}</p>{/if}
      {#if bridge.isTauri || bridge.isWeb}<p class="muted small">{t('demo.offer')} <button class="link" onclick={() => store.setDemo(true)}>{t('demo.try')}</button></p>{/if}
    {:else if step === 1}
      <h1 id="ob-title">{t('onboard.homeTitle')}</h1>
      <p class="muted">{t('onboard.homeLead')}</p>
      {#if store.settings.home}<p><strong>{t('settings.homeIs', { name: store.settings.home.name })}</strong></p>{/if}
      <HomePicker onDone={() => (step = 2)} />
      <div class="actions"><button class="primary" onclick={() => (step = 2)}>{store.settings.home ? t('common.next') : t('onboard.later')}</button></div>
    {:else if step === 2}
      <h1 id="ob-title">{t('ticks.title')}</h1>
      <p class="muted">{t('ticks.help')}</p>
      <CountryTicks />
      <div class="actions"><button class="primary" onclick={() => (step = 3)} data-testid="onboard-ticks">{t('common.next')}</button></div>
    {:else}
      <h1 id="ob-title">{t('onboard.prefsTitle')}</h1>
      <label>{t('settings.units')}
        <select value={store.settings.units} onchange={(e) => store.setSetting('units', e.currentTarget.value as 'metric')}><option value="metric">{t('units.metric')}</option><option value="imperial">{t('units.imperial')}</option></select>
      </label>
      <label>{t('settings.theme')}
        <select value={store.settings.theme} onchange={(e) => store.setSetting('theme', e.currentTarget.value as 'system')}>{#each ['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast'] as th}<option value={th}>{t(`theme.${th}`)}</option>{/each}</select>
      </label>
      <label>{t('stats.denominator')}
        <select value={store.settings.denominator} onchange={(e) => store.setSetting('denominator', e.currentTarget.value as 'un193')}><option value="un193">{t('stats.den193')}</option><option value="un195">{t('stats.den195')}</option><option value="all">{t('stats.denAll', { n: store.ref.countries.length })}</option></select>
      </label>
      <p class="muted small">{t('onboard.tip')}</p>
      <div class="actions"><button class="primary" onclick={finish} data-testid="onboard-done">{t('onboard.done')}</button></div>
    {/if}
  </div>
</div>
