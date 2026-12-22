<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t, tn } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { basemapMissing, onOpenPalette }: { basemapMissing: boolean; onOpenPalette: () => void } = $props();
  let showFilters = $state(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const f = $derived(store.settings.filters);
  const companions = $derived([...new Set(store.visits.flatMap((v) => v.companions ?? []))].sort());

  function setFilter<K extends keyof typeof f>(k: K, v: (typeof f)[K]): void {
    void store.setSetting('filters', { ...$state.snapshot(store.settings.filters), [k]: v });
  }
  const active = $derived(!f.visited || !f.wishlist || !f.other || f.yearFrom !== null || f.yearTo !== null || !!f.companion);
</script>

<div class="toolbar">
  <button class="search-btn" onclick={onOpenPalette} data-testid="open-search"><Icon name="search" size={17} /> <span>{t('toolbar.search')}</span> <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd></button>
  <div class="seg modes" role="radiogroup" aria-label={t('toolbar.mode')}>
    <button role="radio" aria-checked={store.settings.mode === 'explore'} class:on={store.settings.mode === 'explore'} onclick={() => store.setSetting('mode', 'explore')} title="E">{t('mode.explore')}</button>
    <button role="radio" aria-checked={store.settings.mode === 'status'} class:on={store.settings.mode === 'status'} onclick={() => store.setSetting('mode', 'status')} title="S">{t('mode.status')}</button>
  </div>
  <button class="tool-btn" class:on={active} onclick={() => (showFilters = !showFilters)} aria-expanded={showFilters}><Icon name="layers" size={17} /> {t('toolbar.filters')}</button>
</div>

{#if showFilters}
  <div class="filters" role="dialog" aria-label={t('toolbar.filters')}>
    <fieldset>
      <legend>{t('filters.show')}</legend>
      <label class="check"><input type="checkbox" checked={f.visited} onchange={(e) => setFilter('visited', e.currentTarget.checked)} /> {t('status.visited')}</label>
      <label class="check"><input type="checkbox" checked={f.wishlist} onchange={(e) => setFilter('wishlist', e.currentTarget.checked)} /> {t('filters.wishPlanned')}</label>
      <label class="check"><input type="checkbox" checked={f.other} onchange={(e) => setFilter('other', e.currentTarget.checked)} /> {t('filters.otherPins')}</label>
      <label class="check"><input type="checkbox" checked={store.settings.shadeRegions} onchange={(e) => store.setSetting('shadeRegions', e.currentTarget.checked)} /> {t('filters.shadeRegions')}</label>
    </fieldset>
    <fieldset>
      <legend>{t('filters.years')}</legend>
      <div class="row2">
        <input type="number" placeholder={t('filters.from')} value={f.yearFrom ?? ''} onchange={(e) => setFilter('yearFrom', e.currentTarget.value ? Number(e.currentTarget.value) : null)} aria-label={t('filters.from')} />
        <input type="number" placeholder={t('filters.to')} value={f.yearTo ?? ''} onchange={(e) => setFilter('yearTo', e.currentTarget.value ? Number(e.currentTarget.value) : null)} aria-label={t('filters.to')} />
      </div>
    </fieldset>
    {#if companions.length}
      <fieldset>
        <legend>{t('filters.companion')}</legend>
        <select value={f.companion ?? ''} onchange={(e) => setFilter('companion', e.currentTarget.value || null)}>
          <option value="">{t('filters.anyone')}</option>
          {#each companions as c}<option value={c}>{c}</option>{/each}
        </select>
      </fieldset>
    {/if}
    <button class="link" onclick={() => store.setSetting('filters', { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null })}>{t('filters.reset')}</button>
  </div>
{/if}

{#if !store.replay.active}
<div class="legend" class:strong={store.settings.mode === 'status'} aria-label={t('legend.title')}>
  <span><i class="sw visited"></i>{t('status.visited')}</span>
  <span><i class="sw partial"></i>{t('status.partial')}</span>
  <span><i class="sw wishlist"></i>{t('status.wishlist')}</span>
  {#if store.settings.mode === 'status'}<span class="muted">{tn('legend.countries', store.stats.countries.visited + store.stats.countries.outside)} · {tn('legend.regions', store.stats.regions.visited)}</span>{/if}
</div>
{/if}

{#if basemapMissing}
  <div class="notice" role="status">{t('notice.noBasemap')}</div>
{/if}
