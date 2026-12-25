<script lang="ts">
  import { formatArea, formatDistance, formatNumber } from '../core/format';
  import { INHABITED_CONTINENTS, type Denominator } from '../core/stats';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Flag from '../ui/Flag.svelte';
  import BarChart from '../ui/BarChart.svelte';
  import { formatHeight } from '../core/format';
  import { peakStats } from '../core/peaks';

  let { onOpen }: { onOpen: (s: Selection) => void } = $props();
  const s = $derived(store.stats);
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  let showMethod = $state<string | null>(null);
  let drill = $state(false);
  const hUnit = $derived(store.settings.units === 'imperial' ? ('ft' as const) : ('m' as const));
  const treks = $derived(store.liveTreks);
  const pk = $derived(peakStats(store.ascents, store.ascentPeaks));
  const trekKm = $derived(treks.reduce((a, x) => a + (x.distance_km ?? 0), 0));
  const trekUp = $derived(treks.reduce((a, x) => a + (x.ascent_m ?? 0), 0));
  const longest = $derived(treks.reduce<(typeof treks)[number] | null>((b, x) => (!b || (x.distance_km ?? 0) > (b.distance_km ?? 0) ? x : b), null));
  const highestAlt = $derived(Math.max(0, ...treks.map((x) => x.max_elev_m ?? 0), pk.highest?.elevation_m ?? 0));
  const treksPerYear = $derived.by(() => {
    const m = new Map<number, number>();
    for (const x of treks) if (x.start_date) m.set(Number(x.start_date.slice(0, 4)), (m.get(Number(x.start_date.slice(0, 4))) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([y, n]) => ({ x: String(y), y: n }));
  });

  function setDen(d: Denominator): void {
    void store.setSetting('denominator', d);
  }
  function lat(v: number): string {
    return `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'N' : 'S'}`;
  }
  function lon(v: number): string {
    return `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'E' : 'W'}`;
  }
</script>

<header class="panel-head"><h1>{t('stats.title')}</h1></header>
<div class="stats" data-testid="stats">
  <section class="big">
    <div class="kpi" data-testid="kpi-countries">
      <span class="num">{s.countries.visited}<small>/{s.countries.denominator}</small></span>
      <span class="lbl">{t('stats.countries')}</span>
      <span class="pct">{s.countries.percent}%</span>
    </div>
    <div class="kpi"><span class="num">{s.continents.covered.length}<small>/6</small></span><span class="lbl">{t('stats.continents')}</span></div>
    <div class="kpi"><span class="num">{s.regions.visited}</span><span class="lbl">{t('stats.regions')}</span></div>
    <div class="kpi"><span class="num">{s.land.percent}%</span><span class="lbl">{t('stats.land')} <button class="info" onclick={() => (showMethod = showMethod === 'land' ? null : 'land')} aria-label={t('stats.method')}>i</button></span></div>
  </section>
  {#if showMethod === 'land'}<p class="method">{t('stats.landMethod')}</p>{/if}

  <div class="seg small" role="radiogroup" aria-label={t('stats.denominator')}>
    {#each [['un193', 'stats.short193'], ['un195', 'stats.short195'], ['all', 'stats.shortAll']] as [d, k]}
      <button role="radio" aria-checked={store.settings.denominator === d} class:on={store.settings.denominator === d} onclick={() => setDen(d as Denominator)}>{t(k, { n: d === 'all' ? store.ref.countries.length : 0 })}</button>
    {/each}
  </div>
  {#if s.countries.outside > 0}<p class="muted small">{t('stats.outside', { n: s.countries.outside })}</p>{/if}

  <section>
    <h2>{t('stats.continentsTitle')}</h2>
    <div class="continents">
      {#each INHABITED_CONTINENTS as c}
        {@const n = s.continents.byContinent.find((b) => b.continent === c)?.countries ?? 0}
        <span class="cont" class:on={n > 0}>{c}<b>{n}</b></span>
      {/each}
      <span class="cont" class:on={s.continents.antarctica}>{t('stats.antarctica')}</span>
    </div>
  </section>

  <section>
    <h2>{t('stats.regionsTitle')}</h2>
    {#if !s.regions.perCountry.length}<p class="muted">{t('stats.noData')}</p>{/if}
    <ul class="bars">
      {#each s.regions.perCountry.slice(0, drill ? 999 : 8) as c (c.iso2)}
        <li>
          <button class="row" onclick={() => onOpen({ kind: 'country', iso2: c.iso2 })}>
            <Flag iso2={c.iso2} size={1.6} /><span class="grow">{c.name}</span>
            <span class="mini-bar"><span style="width:{c.total ? (100 * c.visited) / c.total : 100}%"></span></span>
            <span class="muted small tally">{c.total ? t('stats.ofRegions', { n: c.visited, total: c.total }) : '—'}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if s.regions.perCountry.length > 8}<button class="link" onclick={() => (drill = !drill)}>{drill ? t('stats.showLess') : t('stats.showAll', { n: s.regions.perCountry.length })}</button>{/if}
  </section>

  <section class="grid2">
    {#if store.districtTotals}<div class="kpi small"><span class="num">{formatNumber(store.districts.visited)}</span><span class="lbl">{t('stats.districts')}</span></div>{/if}
    <div class="kpi small"><span class="num">{s.placesVisited}</span><span class="lbl">{t('stats.placesVisited')}</span></div>
    <div class="kpi small"><span class="num">{s.visitsTotal}</span><span class="lbl">{t('stats.visits')}</span></div>
    <div class="kpi small"><span class="num">{s.wishlistCount}</span><span class="lbl">{t('stats.wishlist')}</span></div>
    <div class="kpi small"><span class="num">{formatNumber(s.daysAway)}</span><span class="lbl">{t('stats.daysAway')} <button class="info" onclick={() => (showMethod = showMethod === 'days' ? null : 'days')} aria-label={t('stats.method')}>i</button></span></div>
  </section>
  {#if showMethod === 'days'}<p class="method">{t('stats.daysMethod')}</p>{/if}

  <section>
    <h2>{t('stats.distance')} <button class="info" onclick={() => (showMethod = showMethod === 'dist' ? null : 'dist')} aria-label={t('stats.method')}>i</button></h2>
    {#if showMethod === 'dist'}<p class="method">{t('stats.distanceMethod')}</p>{/if}
    {#if s.distance.km === null}
      <p class="muted">{t('stats.needHome')} <button class="link" onclick={() => (store.screen = 'settings')}>{t('stats.setHome')}</button></p>
    {:else}
      <p class="lead">{formatDistance(s.distance.km, unit)} · {t('stats.aroundEarth', { n: s.distance.aroundEarth ?? 0 })}</p>
    {/if}
  </section>

  {#if s.visitsPerYear.length}
    <section>
      <h2>{t('stats.visitsPerYear')}</h2>
      <BarChart data={s.visitsPerYear.map((d) => ({ x: String(d.year), y: d.visits }))} label={t('stats.visitsPerYear')} />
      <h2>{t('stats.cumulative')}</h2>
      <BarChart line color="var(--accent)" data={s.cumulativeCountries.map((d) => ({ x: String(d.year), y: d.countries }))} label={t('stats.cumulative')} />
    </section>
  {/if}

  {#if s.continents.byContinent.length}
    <section>
      <h2>{t('stats.byContinent')}</h2>
      <BarChart data={s.continents.byContinent.map((d) => ({ x: d.continent.replace('North America', 'N. Am.').replace('South America', 'S. Am.'), y: d.countries }))} label={t('stats.byContinent')} color="var(--map-partial)" />
    </section>
  {/if}

  <section>
    <h2>{t('stats.funFacts')}</h2>
    <dl class="facts">
      {#if s.extremes.farthestFromHome}<dt>{t('stats.farthest')}</dt><dd><button class="link" onclick={() => onOpen({ kind: 'place', id: s.extremes.farthestFromHome!.placeId })}>{s.extremes.farthestFromHome.name}</button> · {formatDistance(s.extremes.farthestFromHome.value, unit)}</dd>{/if}
      {#if s.extremes.north}<dt>{t('stats.north')}</dt><dd><button class="link" onclick={() => onOpen({ kind: 'place', id: s.extremes.north!.placeId })}>{s.extremes.north.name}</button> · {lat(s.extremes.north.value)}</dd>{/if}
      {#if s.extremes.south}<dt>{t('stats.south')}</dt><dd><button class="link" onclick={() => onOpen({ kind: 'place', id: s.extremes.south!.placeId })}>{s.extremes.south.name}</button> · {lat(s.extremes.south.value)}</dd>{/if}
      {#if s.extremes.east}<dt>{t('stats.east')}</dt><dd><button class="link" onclick={() => onOpen({ kind: 'place', id: s.extremes.east!.placeId })}>{s.extremes.east.name}</button> · {lon(s.extremes.east.value)}</dd>{/if}
      {#if s.extremes.west}<dt>{t('stats.west')}</dt><dd><button class="link" onclick={() => onOpen({ kind: 'place', id: s.extremes.west!.placeId })}>{s.extremes.west.name}</button> · {lon(s.extremes.west.value)}</dd>{/if}
      {#if s.extremes.mostVisited && s.extremes.mostVisited.value > 1}<dt>{t('stats.mostVisited')}</dt><dd>{s.extremes.mostVisited.name} · ×{s.extremes.mostVisited.value}</dd>{/if}
      {#if s.extremes.longestVisit}<dt>{t('stats.longest')}</dt><dd>{s.extremes.longestVisit.name} · {t('stats.days', { n: s.extremes.longestVisit.value })}</dd>{/if}
      <dt>{t('stats.landVisited')}</dt><dd>{formatArea(s.land.visitedKm2, unit)}</dd>
    </dl>
  </section>

  {#if treks.length || pk.count}
    <section>
      <h2>{t('stats.mountains')}</h2>
      <div class="grid2">
        <div class="kpi small"><span class="num">{formatDistance(trekKm, unit)}</span><span class="lbl">{t('stats.trekked', { n: treks.length })}</span></div>
        <div class="kpi small"><span class="num">{formatHeight(trekUp, hUnit)}</span><span class="lbl">{t('treks.ascent')}</span></div>
        <div class="kpi small"><span class="num">{formatHeight(highestAlt, hUnit)}</span><span class="lbl">{t('stats.highestAlt')}</span></div>
        <div class="kpi small"><span class="num">{pk.count}</span><span class="lbl">{t('stats.peaksBagged')}</span></div>
      </div>
      <dl class="facts">
        {#if pk.highest}<dt>{t('stats.highestSummit')}</dt><dd>{pk.highest.name} · {formatHeight(pk.highest.elevation_m ?? 0, hUnit)}</dd>{/if}
        {#if longest}<dt>{t('stats.longestTrek')}</dt><dd>{longest.name} · {formatDistance(longest.distance_km ?? 0, unit)}</dd>{/if}
      </dl>
      {#if treksPerYear.length > 1}<BarChart data={treksPerYear} label={t('stats.treksPerYear')} color="var(--map-trek)" />{/if}
    </section>
  {/if}

  {#if s.timeSpent.length}
    <section>
      <h2>{t('stats.timeSpent')}</h2>
      <ol class="ranked">
        {#each s.timeSpent.slice(0, 10) as c}<li><span class="with-flag"><Flag iso2={c.iso2} size={1.5} /> {c.name}</span><span class="muted">{t('stats.days', { n: c.days })}</span></li>{/each}
      </ol>
    </section>
  {/if}
</div>
