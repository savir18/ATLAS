<script lang="ts">
  import { formatFuzzy, formatRange, fuzzy } from '../core/dates';
  import { formatDistance, formatHeight, formatNumber } from '../core/format';
  import { companionStats, gapFinder, GOAL_METRICS, goalProgress, onThisDay, yearReview, yearsWithVisits, type GoalMetric } from '../core/insights';
  import * as plan from '../data/planRepo';
  import { store, type Selection } from '../data/store.svelte';
  import { t, tn } from '../i18n';
  import BarChart from '../ui/BarChart.svelte';
  import Icon from '../ui/Icon.svelte';

  let { onOpen }: { onOpen: (s: Selection) => void } = $props();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const thisYear = now.getFullYear();
  const years = $derived([...new Set([thisYear, ...yearsWithVisits(store.visits)])].sort((a, b) => b - a));
  let year = $state(now.getFullYear());
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const hUnit = $derived(store.settings.units === 'imperial' ? ('ft' as const) : ('m' as const));
  const review = $derived(yearReview(year, { visits: store.visits, places: store.placeById, treks: store.treks, ascents: store.ascents, home: store.settings.home }));
  const memories = $derived(onThisDay(store.visits, store.placeById, today));
  const goals = $derived(store.goals.filter((g) => g.year === year).map((g) => ({ g, p: goalProgress(g, review, today) })));
  const friends = $derived(companionStats(store.visits, store.placeById));
  const gaps = $derived(gapFinder(store.status, store.ref.admin1, store.places));
  let metric = $state<GoalMetric>('newCountries');
  let target = $state('');
  const monthName = (i: number, style: 'short' | 'long' | 'narrow') => new Date(Date.UTC(2024, i, 1)).toLocaleDateString(undefined, { month: style, timeZone: 'UTC' });

  async function addGoal(e: Event): Promise<void> {
    e.preventDefault();
    if (!(Number(target) > 0)) return;
    await plan.setGoal(year, metric, Number(target));
    target = '';
  }
  function openRegion(code: string): void {
    const r = store.ref.admin1.find((x) => x.code === code);
    if (r) onOpen({ kind: 'region', code, lat: r.lat, lon: r.lon });
  }
  function showWith(name: string): void {
    void store.setSetting('filters', { ...$state.snapshot(store.settings.filters), companion: name });
    store.screen = 'map';
  }
</script>

<header class="panel-head"><h1>{t('insights.title')}</h1></header>
<div class="stats" data-testid="insights">
  {#if memories.length}
    <section data-testid="on-this-day">
      <h2>{t('memories.title')}</h2>
      <ul class="list compact">
        {#each memories.slice(0, 8) as m (m.visit.id)}
          <li><button class="row" onclick={() => onOpen({ kind: 'place', id: m.place.id })}><Icon name="clock" size={16} /><span class="grow"><strong>{m.place.name}</strong><span class="muted small">{tn('memories.ago', m.yearsAgo)} · {formatRange(fuzzy(m.visit.start_date, 'day'), m.visit.end_date ? fuzzy(m.visit.end_date, 'day') : null)}</span></span></button></li>
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <div class="year-pick">
      <h2>{t('review.title')}</h2>
      <select bind:value={year} aria-label={t('review.year')} data-testid="review-year">{#each years as y}<option value={y}>{y}</option>{/each}</select>
    </div>
    {#if review.visits}
      <div class="big">
        <div class="kpi"><b>{review.daysAway}</b><span>{t('review.days')}</span></div>
        <div class="kpi"><b>{review.places}</b><span>{t('review.places')}</span></div>
        <div class="kpi"><b>{review.countries.length}</b><span>{t('review.countries')}</span></div>
        <div class="kpi"><b>{review.newCountries.length}</b><span>{t('review.newCountries')}</span></div>
      </div>
      {#if review.newCountries.length}
        <p>{t('review.firsts')} {#each review.newCountries as iso, i (iso)}{i ? ', ' : ''}<button class="link" onclick={() => onOpen({ kind: 'country', iso2: iso })}>{store.countryName(iso)}</button>{/each}</p>
      {/if}
      <BarChart label={t('review.byMonth')} data={review.byMonth.map((y, i) => ({ x: monthName(i, 'narrow'), y }))} />
      <ul class="plain facts-list">
        {#if review.busiestMonth !== null}<li>{t('review.busiest', { m: monthName(review.busiestMonth, 'long') })}</li>{/if}
        {#if review.farthest}<li>{t('review.farthest', { name: store.placeById.get(review.farthest.placeId)?.name ?? '', d: formatDistance(review.farthest.km, unit) })}</li>{/if}
        {#if review.newRegions.length}<li>{tn('review.newRegions', review.newRegions.length)}</li>{/if}
        {#if review.trekKm > 0}<li>{t('review.trekked', { d: formatDistance(review.trekKm, unit), h: formatHeight(review.ascentM, hUnit) })}</li>{/if}
        {#if review.peaks}<li>{tn('review.peaks', review.peaks)}</li>{/if}
        {#if review.companions.length}<li>{t('review.company', { names: review.companions.slice(0, 5).map((c) => c.name).join(', ') })}</li>{/if}
      </ul>
      {#if review.topRated.length}
        <h3>{t('review.top')}</h3>
        <ul class="list compact">{#each review.topRated as r (r.visitId)}<li><button class="row" onclick={() => onOpen({ kind: 'place', id: r.placeId })}><span class="grow">{store.placeById.get(r.placeId)?.name}</span><span class="stars" aria-label={t('visit.stars', { n: r.rating })} role="img">{'★'.repeat(r.rating)}</span></button></li>{/each}</ul>
      {/if}
    {:else}<p class="muted">{t('review.empty', { y: year })}</p>{/if}
  </section>

  <section data-testid="goals">
    <h2>{t('goals.title', { y: year })}</h2>
    {#each goals as { g, p } (g.id)}
      <div class="progress-block">
        <div class="progress-label goal-line"><span class="fill">{t(`goal.${g.metric}`)}: <b>{formatNumber(p.value)}</b> / {formatNumber(g.target)}</span>
          <span class="small">{p.done ? t('goals.done') : g.year !== thisYear ? '' : p.onTrack ? t('goals.onTrack') : t('goals.behind')}</span>
          <button class="icon-btn" onclick={() => plan.setGoal(g.year, g.metric, null)} aria-label={t('goals.remove', { g: t(`goal.${g.metric}`) })}><Icon name="close" size={14} /></button></div>
        <div class="bar" role="progressbar" aria-label={t(`goal.${g.metric}`)} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(p.percent)}><span style="width:{p.percent}%"></span></div>
      </div>
    {/each}
    <form class="goal-form" onsubmit={addGoal}>
      <select bind:value={metric} aria-label={t('goals.metric')} data-testid="goal-metric">{#each GOAL_METRICS as m}<option value={m}>{t(`goal.${m}`)}</option>{/each}</select>
      <input type="number" min="1" bind:value={target} placeholder={t('goals.target')} aria-label={t('goals.target')} data-testid="goal-target" />
      <button type="submit" disabled={!(Number(target) > 0)} data-testid="goal-add">{t('goals.set')}</button>
    </form>
  </section>

  {#if gaps.length}
    <section data-testid="gaps">
      <h2>{t('gaps.title')}</h2>
      <p class="muted small">{t('gaps.help')}</p>
      <ul class="list compact">
        {#each gaps as g (g.iso2)}
          <li class="gap"><div><button class="link strong" onclick={() => onOpen({ kind: 'country', iso2: g.iso2 })}>{store.countryName(g.iso2)}</button> <span class="muted small">{t('gaps.left', { n: g.remaining, total: g.total })}</span></div><div class="small">{t('gaps.next')} <button class="link" onclick={() => openRegion(g.nearest.code)}>{store.regionName(g.nearest.code)}</button>{g.nearest.km !== null ? ` · ${formatDistance(g.nearest.km, unit)}` : ''}</div></li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if friends.length}
    <section data-testid="companions">
      <h2>{t('companions.title')}</h2>
      <ul class="list compact">
        {#each friends.slice(0, 30) as c (c.name)}
          <li><button class="row" onclick={() => showWith(c.name)} title={t('companions.show')}><span class="grow"><strong>{c.name}</strong><span class="muted small">{[tn('n.visits', c.visits), tn('n.places', c.places), tn('n.countries', c.countries), tn('n.days', c.days)].join(' · ')}{c.last ? ` · ${t('companions.last', { d: formatFuzzy(fuzzy(c.last, 'month')) })}` : ''}</span></span><Icon name="chevron" size={16} /></button></li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
