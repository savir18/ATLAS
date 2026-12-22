<script lang="ts">
  import { formatNumber } from '../core/format';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';

  let { onDone }: { onDone?: () => void } = $props();
  let q = $state('');
  let results = $state<repo.CityRow[]>([]);
  let seq = 0;
  $effect(() => {
    const query = q;
    const my = ++seq;
    if (query.trim().length < 2) {
      results = [];
      return;
    }
    void repo.searchCities(query, 6).then((r) => {
      if (my === seq) results = r;
    });
  });
  async function pick(c: repo.CityRow): Promise<void> {
    await store.setSetting('home', { lat: c.lat, lon: c.lon, name: c.name });
    q = '';
    results = [];
    store.toast(t('toast.homeSet', { name: c.name }));
    onDone?.();
  }
</script>

<div class="home-picker">
  <input type="search" bind:value={q} placeholder={t('settings.homeSearch')} aria-label={t('settings.homeSearch')} data-testid="home-search" />
  {#if results.length}
    <ul class="list compact">
      {#each results as c (c.geonameid)}
        <li><button class="row" onclick={() => pick(c)}><span class="grow">{c.name}</span><span class="muted small">{store.countryName(c.country_iso2)}{c.population ? ` · ${formatNumber(c.population)}` : ''}</span></button></li>
      {/each}
    </ul>
  {/if}
</div>
