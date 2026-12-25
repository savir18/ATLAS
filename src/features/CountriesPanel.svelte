<script lang="ts">
  import { normalize } from '../core/search/normalize';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import Flag from '../ui/Flag.svelte';

  let { onOpen }: { onOpen: (s: Selection) => void } = $props();
  let q = $state('');
  let continent = $state('');
  let status = $state('');
  let sort = $state<'name' | 'progress' | 'area'>('name');

  const continents = $derived([...new Set(store.ref.countries.map((c) => c.continent).filter(Boolean) as string[])].sort());
  const rows = $derived.by(() => {
    const nq = normalize(q);
    const list = store.ref.countries.filter((c) => {
      const s = store.status.countries.get(c.iso2)?.status ?? 'none';
      if (continent && c.continent !== continent) return false;
      if (status === 'visited' && s !== 'visited' && s !== 'partial') return false;
      if (status && status !== 'visited' && s !== status) return false;
      if (nq && !normalize(c.name).includes(nq)) return false;
      return true;
    });
    const prog = (iso: string) => { const s = store.status.countries.get(iso); return s && s.regionsTotal ? s.regionsVisited / s.regionsTotal : 0; };
    list.sort((a, b) => (sort === 'progress' ? prog(b.iso2) - prog(a.iso2) : sort === 'area' ? (b.area_km2 ?? 0) - (a.area_km2 ?? 0) : 0) || a.name.localeCompare(b.name));
    return list;
  });
</script>

<header class="panel-head">
  <h1>{t('countries.title')}</h1>
  <p class="muted">{t('countries.summary', { n: store.stats.countries.visited, d: store.stats.countries.denominator, p: store.stats.countries.percent })}</p>
  <button class="primary" onclick={() => (store.ticksOpen = true)} data-testid="tick-countries"><Icon name="check" size={17} /> {t('ticks.open')}</button>
</header>
<div class="panel-tools">
  <input type="search" bind:value={q} placeholder={t('countries.filter')} aria-label={t('countries.filter')} />
  <div class="row3">
    <select bind:value={continent} aria-label={t('facts.continent')}><option value="">{t('countries.anyContinent')}</option>{#each continents as c}<option value={c}>{c}</option>{/each}</select>
    <select bind:value={status} aria-label={t('countries.status')}>
      <option value="">{t('countries.anyStatusShort')}</option><option value="visited">{t('countries.visitedAny')}</option><option value="partial">{t('status.partial')}</option><option value="wishlist">{t('status.wishlist')}</option><option value="none">{t('status.none')}</option>
    </select>
    <select bind:value={sort} aria-label={t('places.sort')}><option value="name">{t('countries.by.name')}</option><option value="progress">{t('countries.by.progress')}</option><option value="area">{t('countries.by.area')}</option></select>
  </div>
</div>
<ul class="list">
  {#each rows as c (c.iso2)}
    {@const s = store.status.countries.get(c.iso2)}
    <li>
      <button class="row" onclick={() => onOpen({ kind: 'country', iso2: c.iso2 })}>
        <Flag iso2={c.iso2} status={s?.status ?? 'none'} />
        <span class="grow"><strong>{c.name}</strong><span class="muted small">{c.continent}{c.un_member ? '' : ` · ${t('countries.nonUn')}`}</span></span>
        {#if s && s.regionsTotal}<span class="mini-bar" title={t('area.regionsVisited', { n: s.regionsVisited, total: s.regionsTotal })}><span style="width:{(100 * s.regionsVisited) / s.regionsTotal}%"></span></span><span class="muted small tally">{s.regionsVisited}/{s.regionsTotal}</span>{/if}
      </button>
    </li>
  {/each}
</ul>
