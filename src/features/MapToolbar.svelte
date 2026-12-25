<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t, tn } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { basemapMissing, onOpenPalette, onSurprise }: { basemapMissing: boolean; onOpenPalette: () => void; onSurprise: () => void } = $props();
  let showFilters = $state(false);
  let filtersLeft = $state(12);
  let layersBtn: HTMLButtonElement;
  const FILTERS_W = 272;
  /** Opens the menu right below its button, kept inside the map. */
  function toggleFilters(): void {
    showFilters = !showFilters;
    const map = layersBtn.closest('.map-wrap')?.getBoundingClientRect();
    const b = layersBtn.getBoundingClientRect();
    if (map) filtersLeft = Math.max(12, Math.min(b.left - map.left, map.width - FILTERS_W * Math.max(1, store.screenScale)));
  }
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const f = $derived(store.settings.filters);
  const companions = $derived([...new Set(store.visits.flatMap((v) => v.companions ?? []))].sort());

  function setFilter<K extends keyof typeof f>(k: K, v: (typeof f)[K]): void {
    void store.setSetting('filters', { ...$state.snapshot(store.settings.filters), [k]: v });
  }
  const active = $derived(!f.visited || !f.wishlist || !f.other || f.yearFrom !== null || f.yearTo !== null || !!f.companion);
</script>

<div class="toolbar">
  <button class="search-btn" onclick={onOpenPalette} title={t('toolbar.search')} data-testid="open-search"><Icon name="search" size={17} /> <span>{t('toolbar.search')}</span> <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd></button>
  <div class="seg modes" role="radiogroup" aria-label={t('toolbar.mode')}>
    {#each [['explore', 'E'], ['status', 'S'], ['scratch', 'C'], ['heatmap', 'H']] as const as [m, key]}
      <button role="radio" aria-checked={store.settings.mode === m} class:on={store.settings.mode === m} onclick={() => store.setSetting('mode', m)} title="{t(`mode.${m}`)} ({key})">{t(`mode.${m}`)}</button>
    {/each}
  </div>
  <button class="tool-btn t-globe" class:on={store.settings.globe} onclick={() => store.setSetting('globe', !store.settings.globe)} aria-pressed={store.settings.globe} title="{t('toolbar.globe')} (G)"><Icon name="globe" size={17} /> <span class="lbl">{t('toolbar.globe')}</span></button>
  <button class="tool-btn" class:on={store.terrain.on} disabled={!store.packs.length} onclick={() => (store.terrain.on = !store.terrain.on)} aria-pressed={store.terrain.on} title={store.packs.length ? `${t('toolbar.terrain')} (T)` : t('terrain.noPacks')}><Icon name="mountain" size={17} /> <span class="lbl">3D</span></button>
  <button class="tool-btn" onclick={onSurprise} title="{t('toolbar.surprise')} (R)" aria-label={t('toolbar.surprise')} data-testid="surprise"><Icon name="dice" size={17} /></button>
  <button class="tool-btn t-poster" onclick={() => (store.poster = true)} title="{t('toolbar.poster')} (P)" aria-label={t('toolbar.poster')}><Icon name="frame" size={17} /></button>
  <button bind:this={layersBtn} class="tool-btn t-layers" class:on={active || showFilters} onclick={toggleFilters} aria-expanded={showFilters} aria-label={t('toolbar.filters')} title={t('toolbar.filters')}><Icon name="layers" size={17} /> <span class="lbl keep">{t('toolbar.filters')}</span></button>
</div>

{#if showFilters}
  <div class="filters" style="left:{filtersLeft}px" role="dialog" aria-label={t('toolbar.filters')}>
    <fieldset>
      <legend>{t('filters.show')}</legend>
      <label class="check"><input type="checkbox" checked={f.visited} onchange={(e) => setFilter('visited', e.currentTarget.checked)} /> {t('status.visited')}</label>
      <label class="check"><input type="checkbox" checked={f.wishlist} onchange={(e) => setFilter('wishlist', e.currentTarget.checked)} /> {t('filters.wishPlanned')}</label>
      <label class="check"><input type="checkbox" checked={f.other} onchange={(e) => setFilter('other', e.currentTarget.checked)} /> {t('filters.otherPins')}</label>
      <label class="check"><input type="checkbox" checked={store.settings.shadeRegions} onchange={(e) => store.setSetting('shadeRegions', e.currentTarget.checked)} /> {t('filters.shadeRegions')}</label>
      {#if store.districtTotals}<label class="check"><input type="checkbox" checked={store.settings.districts} onchange={(e) => store.setSetting('districts', e.currentTarget.checked)} data-testid="districts-on" /> {t('filters.districts')}</label>
        <p class="muted small">{t('filters.districtsHelp')}</p>{/if}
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
    {#if store.settings.mode === 'heatmap'}
      <fieldset>
        <legend>{t('filters.heatBy')}</legend>
        <div class="seg small"><button class:on={store.settings.heatBy === 'visits'} onclick={() => store.setSetting('heatBy', 'visits')}>{t('filters.heatVisits')}</button><button class:on={store.settings.heatBy === 'days'} onclick={() => store.setSetting('heatBy', 'days')}>{t('filters.heatDays')}</button></div>
      </fieldset>
    {/if}
    <button class="link" onclick={() => store.setSetting('filters', { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null })}>{t('filters.reset')}</button>
  </div>
{/if}

{#if !store.replay.active}
<div class="legend" class:strong={store.settings.mode !== 'explore'} aria-label={t('legend.title')}>
  {#if store.settings.mode === 'heatmap'}
    <span>{t(store.settings.heatBy === 'days' ? 'legend.fewerDays' : 'legend.fewer')}</span><i class="ramp"></i><span>{t(store.settings.heatBy === 'days' ? 'legend.moreDays' : 'legend.more')}</span>
  {:else}
  <span><i class="sw visited"></i>{t('status.visited')}</span>
  {#if store.settings.mode !== 'scratch'}<span><i class="sw partial"></i>{t('status.partial')}</span>{/if}
  <span><i class="sw wishlist"></i>{t('status.wishlist')}</span>
  {/if}
  {#if store.settings.mode === 'status'}<span class="muted">{tn('legend.countries', store.stats.countries.visited + store.stats.countries.outside)} · {tn('legend.regions', store.stats.regions.visited)}</span>{/if}
</div>
{/if}

{#if basemapMissing}
  <div class="notice" role="status">{t('notice.noBasemap')}</div>
{/if}
