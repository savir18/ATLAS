<script lang="ts">
  import { normalize } from '../core/search/normalize';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Flag from '../ui/Flag.svelte';
  import * as tripsRepo from '../data/tripsRepo';

  let { onOpen }: { onOpen: (s: Selection) => void } = $props();
  let tab = $state<'all' | 'visited' | 'wishlist'>('all');
  let q = $state('');
  let country = $state('');
  let continent = $state('');
  let priority = $state('');
  let type = $state('');
  let sort = $state<'name' | 'recent' | 'visits' | 'priority'>('recent');

  const rank = { high: 0, med: 1, low: 2 } as Record<string, number>;
  let picked = $state<Set<string>>(new Set());
  let target = $state('__new');

  function toggle(id: string): void {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    picked = n;
  }

  async function promote(): Promise<void> {
    if (!picked.size) return;
    const tripId = target === '__new' ? await tripsRepo.createTrip(t('trips.fromWishlist'), 'planned') : target;
    await tripsRepo.addStops(tripId, [...picked]);
    store.toast(t('toast.promoted', { n: picked.size }));
    picked = new Set();
    store.focusTripId = tripId;
    store.screen = 'trips';
  }
  const rows = $derived.by(() => {
    const nq = normalize(q);
    const list = store.livePlaces.filter((p) => {
      const s = store.status.places.get(p.id) ?? 'none';
      if (tab === 'visited' && s !== 'visited') return false;
      if (tab === 'wishlist' && !(p.wishlist && s !== 'visited')) return false;
      if (country && p.country_iso2 !== country) return false;
      if (continent && store.countryByIso.get(p.country_iso2 ?? '')?.continent !== continent) return false;
      if (priority && (p.priority ?? 'med') !== priority) return false;
      if (type && p.type !== type) return false;
      if (nq && !normalize(p.name).includes(nq)) return false;
      return true;
    });
    const visits = (id: string) => store.status.visitCount.get(id) ?? 0;
    list.sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name)
      : sort === 'visits' ? visits(b.id) - visits(a.id)
      : sort === 'priority' ? (rank[a.priority ?? 'med'] ?? 1) - (rank[b.priority ?? 'med'] ?? 1)
      : b.created_at.localeCompare(a.created_at),
    );
    return list;
  });
  const countries = $derived([...new Set(store.livePlaces.map((p) => p.country_iso2).filter(Boolean) as string[])].map((iso) => ({ iso, name: store.countryName(iso) })).sort((a, b) => a.name.localeCompare(b.name)));
  const continents = $derived([...new Set(countries.map((c) => store.countryByIso.get(c.iso)?.continent).filter(Boolean) as string[])].sort());
</script>

<header class="panel-head">
  <h1>{t('places.title')}</h1>
  <div class="seg" role="tablist">
    {#each ['all', 'visited', 'wishlist'] as const as k}
      <button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k)}>{t(`places.tab.${k}`)}</button>
    {/each}
  </div>
</header>
<div class="panel-tools">
  <input type="search" bind:value={q} placeholder={t('places.filter')} aria-label={t('places.filter')} />
  <div class="row2">
    <select bind:value={continent} aria-label={t('facts.continent')}><option value="">{t('places.anyContinent')}</option>{#each continents as c}<option value={c}>{c}</option>{/each}</select>
    <select bind:value={country} aria-label={t('type.country')}><option value="">{t('places.anyCountry')}</option>{#each countries as c}<option value={c.iso}>{c.name}</option>{/each}</select>
  </div>
  <div class="row2">
    <select bind:value={type} aria-label={t('places.type')}><option value="">{t('places.anyType')}</option>{#each ['town', 'custom', 'country', 'region'] as ty}<option value={ty}>{t(`type.${ty}`)}</option>{/each}</select>
    {#if tab === 'wishlist'}
      <select bind:value={priority} aria-label={t('place.priority')}><option value="">{t('places.anyPriority')}</option><option value="high">{t('priority.high')}</option><option value="med">{t('priority.med')}</option><option value="low">{t('priority.low')}</option></select>
    {/if}
    <select bind:value={sort} aria-label={t('places.sort')} class:full={tab === 'wishlist'}><option value="recent">{t('places.sort.recent')}</option><option value="name">{t('countries.by.name')}</option><option value="visits">{t('places.sort.visits')}</option><option value="priority">{t('places.sort.priority')}</option></select>
  </div>
</div>
<p class="muted small count">{t('places.count', { n: rows.length })}</p>
{#if tab === 'wishlist' && rows.length}
  <div class="promote pad-x">
    <span class="small">{t('places.promoteHint', { n: picked.size })}</span>
    <select bind:value={target} aria-label={t('trips.addToTrip')}>
      <option value="__new">{t('trips.newTrip')}</option>
      {#each store.liveTrips.filter((x) => x.status !== 'completed') as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
    </select>
    <button class="primary" disabled={!picked.size} onclick={promote} data-testid="promote">{t('places.promote')}</button>
  </div>
{/if}
{#if !store.livePlaces.length}
  <div class="empty-state"><p>{t('places.empty')}</p><button class="primary" onclick={() => (store.paletteOpen = true)}>{t('places.emptyCta')}</button></div>
{/if}
<ul class="list">
  {#each rows.slice(0, 500) as p (p.id)}
    {@const s = store.status.places.get(p.id) ?? 'none'}
    <li class="with-check">
      {#if tab === 'wishlist'}<input type="checkbox" checked={picked.has(p.id)} onchange={() => toggle(p.id)} aria-label={t('places.select', { name: p.name })} />{/if}
      <button class="row" onclick={() => onOpen({ kind: 'place', id: p.id })}>
        <Flag iso2={p.country_iso2} status={s} />
        <span class="grow"><strong>{p.name}</strong><span class="muted small">{[store.regionName(p.admin1_code), store.countryName(p.country_iso2)].filter(Boolean).join(', ')}</span></span>
        {#if p.wishlist && s !== 'visited'}<span class="chip small">{t(`priority.${p.priority ?? 'med'}`)}</span>{/if}
        {#if store.status.visitCount.get(p.id)}<span class="muted small">×{store.status.visitCount.get(p.id)}</span>{/if}
      </button>
    </li>
  {/each}
</ul>
