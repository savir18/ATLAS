<script lang="ts">
  import { formatRange, fuzzy, parseFuzzy } from '../core/dates';
  import { formatDistance } from '../core/format';
  import { normalize } from '../core/search/normalize';
  import { formatDuration, LEG_MODES, summarize, visitsForCompletion, type LegMode, type StopRow, type TripRow, type TripStatus } from '../core/trips';
  import * as repo from '../data/repo';
  import { store, type Selection } from '../data/store.svelte';
  import * as tripsRepo from '../data/tripsRepo';
  import StopWeather from './StopWeather.svelte';
  import TripTools from './TripTools.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import { autosave } from '../ui/autosave';

  let { onOpen, onFit }: { onOpen: (s: Selection) => void; onFit: (tripId: string) => void } = $props();

  let newName = $state('');
  let confirmComplete = $state(false);
  let addQ = $state('');
  let addResults = $state<{ key: string; label: string; sub: string; run: () => Promise<string> }[]>([]);
  let dragId = $state<string | null>(null);
  let seq = 0;

  const trip = $derived(store.focusTripId ? store.trips.find((x) => x.id === store.focusTripId && !x.deleted_at) : undefined);
  const stops = $derived(trip ? (store.stopsByTrip.get(trip.id) ?? []) : []);
  const points = $derived(
    stops.map((s) => {
      const p = store.placeById.get(s.place_id);
      return { stopId: s.id, placeId: s.place_id, lat: p?.lat ?? null, lon: p?.lon ?? null, country: p?.country_iso2 ?? null, region: p?.admin1_code ?? null };
    }),
  );
  const summary = $derived(trip ? summarize(points, store.legs.filter((l) => l.trip_id === trip.id), trip, store.settings.speeds) : null);
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const groups = $derived.by(() => {
    const order: TripStatus[] = ['ongoing', 'planned', 'idea', 'completed'];
    return order.map((st) => ({ status: st, trips: store.liveTrips.filter((x) => x.status === st) })).filter((g) => g.trips.length);
  });

  async function create(e: Event): Promise<void> {
    e.preventDefault();
    if (!newName.trim()) return;
    const id = await tripsRepo.createTrip(newName.trim(), 'idea');
    newName = '';
    store.focusTripId = id;
  }

  function open(x: TripRow): void {
    store.focusTripId = x.id;
    confirmComplete = false;
  }
  // Shows the trip on the map, wherever it was opened from: this list, search, a place or the wishlist.
  $effect(() => {
    const id = store.focusTripId;
    if (!id) return;
    const timer = setTimeout(() => onFit(id), 50);
    return () => clearTimeout(timer);
  });

  function dateRange(x: TripRow): string {
    if (!x.start_date) return t('trips.noDates');
    return formatRange(fuzzy(x.start_date, x.date_precision), x.end_date ? fuzzy(x.end_date, x.date_precision) : null);
  }

  async function setDate(field: 'start_date' | 'end_date', v: string): Promise<void> {
    if (!trip) return;
    const d = parseFuzzy(v);
    await tripsRepo.updateTrip(trip.id, { [field]: d.iso, date_precision: 'day' });
  }

  async function move(i: number, dir: -1 | 1): Promise<void> {
    const ids = stops.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await tripsRepo.reorderStops(ids);
  }

  async function drop(target: StopRow): Promise<void> {
    if (!dragId || dragId === target.id) return;
    const ids = stops.map((s) => s.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(target.id), 0, dragId);
    dragId = null;
    await tripsRepo.reorderStops(ids);
  }

  $effect(() => {
    const q = addQ;
    const my = ++seq;
    void (async () => {
      const nq = normalize(q);
      if (nq.length < 2) {
        addResults = [];
        return;
      }
      const mine = store.livePlaces
        .filter((p) => normalize(p.name).includes(nq))
        .slice(0, 5)
        .map((p) => ({ key: p.id, label: p.name, sub: t('palette.yourPlace'), run: async () => p.id }));
      const cities = await repo.searchCities(q, 6);
      if (my !== seq) return;
      addResults = [
        ...mine,
        ...cities
          .filter((c) => !store.livePlaces.some((p) => p.ref_kind === 'city' && p.ref_id === String(c.geonameid)))
          .map((c) => ({
            key: `c${c.geonameid}`, label: c.name, sub: store.countryName(c.country_iso2),
            run: () => repo.createPlace({ type: 'town', name: c.name, lat: c.lat, lon: c.lon, ref_kind: 'city', ref_id: String(c.geonameid), country_iso2: c.country_iso2 }, store.locatedWith()),
          })),
      ];
    })();
  });

  async function addStop(run: () => Promise<string>): Promise<void> {
    if (!trip) return;
    // Clear first, so typing the next stop is never wiped by this one finishing.
    addQ = '';
    addResults = [];
    seq++;
    const placeId = await run();
    await tripsRepo.addStops(trip.id, [placeId]);
    setTimeout(() => trip && onFit(trip.id), 300);
  }

  async function complete(): Promise<void> {
    if (!trip) return;
    const n = await tripsRepo.completeTrip(trip, stops);
    confirmComplete = false;
    store.toast(t('toast.tripCompleted', { n }), { undo: true });
  }

  async function del(): Promise<void> {
    if (!trip) return;
    await tripsRepo.deleteTrip(trip.id);
    store.focusTripId = null;
    store.toast(t('toast.tripDeleted'), { undo: true });
  }

  /** When you are at a stop: its own date, or else the trip's. */
  const monthOf = (s: StopRow) => s.arrive_date ?? (trip && (trip.date_precision === 'day' || trip.date_precision === 'month') ? trip.start_date : null);
  const preview = $derived(trip && confirmComplete ? visitsForCompletion(stops, trip) : []);
</script>

{#if !trip}
  <header class="panel-head">
    <h1>{t('trips.title')}</h1>
    <form class="inline" onsubmit={create}>
      <input bind:value={newName} placeholder={t('trips.newPlaceholder')} aria-label={t('trips.new')} data-testid="new-trip" />
      <button class="primary" type="submit" disabled={!newName.trim()}><Icon name="plus" size={16} /> {t('trips.new')}</button>
    </form>
  </header>
  {#if !store.liveTrips.length}<p class="muted pad">{t('trips.empty')}</p>{/if}
  {#each groups as g (g.status)}
    <h3 class="pad-x">{t(`tripStatus.${g.status}`)}</h3>
    <ul class="list">
      {#each g.trips as x (x.id)}
        <li>
          <button class="row" onclick={() => open(x)}>
            <Icon name="route" size={16} />
            <span class="grow"><strong>{x.name}</strong><span class="muted small">{dateRange(x)} · {t('trips.stops', { n: store.stopsByTrip.get(x.id)?.length ?? 0 })}</span></span>
            <Icon name="chevron" size={16} />
          </button>
        </li>
      {/each}
    </ul>
  {/each}
{:else}
  <header class="panel-head" data-testid="trip-detail">
    <button class="link back" onclick={() => (store.focusTripId = null)}>← {t('trips.all')}</button>
    <input use:autosave={{ id: trip.id, value: trip.name, required: true, save: (v, id) => tripsRepo.updateTrip(id, { name: v.trim() }) }} class="title-input" aria-label={t('trips.name')} />
    <div class="seg small" role="radiogroup" aria-label={t('trips.status')}>
      {#each ['idea', 'planned', 'ongoing', 'completed'] as const as st}
        <button role="radio" aria-checked={trip.status === st} class:on={trip.status === st} onclick={() => tripsRepo.updateTrip(trip.id, { status: st })} disabled={st === 'completed' && trip.status !== 'completed'} title={st === 'completed' ? t('trips.useComplete') : ''}>{t(`tripStatus.${st}`)}</button>
      {/each}
    </div>
    <div class="row2">
      <label>{t('visit.from')}<input type="date" value={trip.start_date ?? ''} onchange={(e) => setDate('start_date', e.currentTarget.value)} /></label>
      <label>{t('trips.until')}<input type="date" value={trip.end_date ?? ''} onchange={(e) => setDate('end_date', e.currentTarget.value)} /></label>
    </div>
  </header>

  {#if summary}
    <div class="trip-summary pad-x">
      <div><b>{formatDistance(summary.totalKm, unit)}</b><span>{t('trips.distance')}</span></div>
      <div><b>{formatDuration(summary.totalHours)}</b><span>{t('trips.travelTime')}</span></div>
      <div><b>{summary.countries.length}</b><span>{t('trips.countries')}</span></div>
      <div><b>{summary.days ?? '—'}</b><span>{t('trips.days')}</span></div>
    </div>
  {/if}

  <h3 class="pad-x">{t('trips.stopsTitle')}</h3>
  <ol class="stops">
    {#each stops as s, i (s.id)}
      {@const p = store.placeById.get(s.place_id)}
      <li draggable="true" ondragstart={() => (dragId = s.id)} ondragover={(e) => e.preventDefault()} ondrop={() => drop(s)} class:dragging={dragId === s.id}>
        <span class="n">{i + 1}</span>
        <div class="grow">
          <button class="link strong" onclick={() => onOpen({ kind: 'place', id: s.place_id })}>{p?.name ?? '?'}</button>
          <span class="muted small">{store.countryName(p?.country_iso2)}</span>
          {#if p && monthOf(s)}<div><StopWeather place={p} date={monthOf(s)!} /></div>{/if}
          <div class="row2 tight">
            <input type="date" value={s.arrive_date ?? ''} onchange={(e) => tripsRepo.updateStop(s.id, { arrive_date: e.currentTarget.value || null })} aria-label={t('trips.arrive')} title={t('trips.arrive')} />
            <input type="date" value={s.depart_date ?? ''} onchange={(e) => tripsRepo.updateStop(s.id, { depart_date: e.currentTarget.value || null })} aria-label={t('trips.depart')} title={t('trips.depart')} />
          </div>
          <input use:autosave={{ id: s.id, value: s.notes ?? '', save: (v, id) => tripsRepo.updateStop(id, { notes: v.trim() || null }) }} class="stop-note" placeholder={t('trips.stopNote')} aria-label={t('trips.stopNote')} />
        </div>
        <div class="row-actions col">
          <button class="icon-btn" onclick={() => move(i, -1)} disabled={i === 0} aria-label={t('trips.moveUp')}><Icon name="up" size={15} /></button>
          <button class="icon-btn" onclick={() => move(i, 1)} disabled={i === stops.length - 1} aria-label={t('trips.moveDown')}><Icon name="down" size={15} /></button>
          <button class="icon-btn" onclick={() => tripsRepo.removeStop(s.id)} aria-label={t('trips.removeStop')}><Icon name="close" size={15} /></button>
        </div>
      </li>
      {#if summary && summary.legs[i]}
        {@const leg = summary.legs[i]}
        <li class="leg">
          <select value={leg.mode} onchange={(e) => tripsRepo.setLegMode(trip.id, leg.from.stopId, leg.to.stopId, e.currentTarget.value as LegMode)} aria-label={t('trips.mode')}>
            {#each LEG_MODES as m}<option value={m}>{t(`legMode.${m}`)}</option>{/each}
          </select>
          <span class="muted small">{leg.km !== null ? formatDistance(leg.km, unit) : '—'} · {leg.hours !== null ? formatDuration(leg.hours) : '—'}</span>
        </li>
      {/if}
    {/each}
  </ol>
  {#if !stops.length}<p class="muted pad">{t('trips.noStops')}</p>{/if}

  <div class="pad-x add-stop">
    <input type="search" bind:value={addQ} placeholder={t('trips.addStop')} aria-label={t('trips.addStop')} data-testid="add-stop" />
    {#if addResults.length}
      <ul class="list compact">
        {#each addResults as r (r.key)}<li><button class="row" onclick={() => addStop(r.run)}><span class="grow">{r.label}</span><span class="muted small">{r.sub}</span></button></li>{/each}
      </ul>
    {/if}
  </div>

  {#if summary}{#key trip.id}<TripTools {trip} {stops} {summary} />{/key}{/if}

  <div class="pad-x">
    <label>{t('place.notes')}<textarea use:autosave={{ id: trip.id, value: trip.notes ?? '', save: (v, id) => tripsRepo.updateTrip(id, { notes: v || null }) }} rows="2"></textarea></label>
    {#if trip.status !== 'completed' && stops.length}
      {#if confirmComplete}
        <div class="preview" data-testid="complete-preview">
          <p><strong>{t('trips.previewTitle', { n: preview.length })}</strong></p>
          <ul>
            {#each preview as v}
              <li>{store.placeById.get(v.placeId)?.name} · {v.date_precision === 'unknown' ? t('visit.undated') : formatRange(fuzzy(v.start_date, v.date_precision), v.end_date ? fuzzy(v.end_date, v.date_precision) : null)}</li>
            {/each}
          </ul>
          <div class="actions"><button class="primary" onclick={complete} data-testid="confirm-complete">{t('trips.confirmComplete')}</button><button onclick={() => (confirmComplete = false)}>{t('common.cancel')}</button></div>
        </div>
      {:else}
        <button class="primary wide" onclick={() => (confirmComplete = true)} data-testid="complete-trip"><Icon name="check" size={16} /> {t('trips.complete')}</button>
      {/if}
    {/if}
    <div class="actions wrap subtle">
      <button onclick={() => onFit(trip.id)}><Icon name="map" size={15} /> {t('trips.showAll')}</button>
      <button class="danger" onclick={del}><Icon name="trash" size={15} /> {t('trips.delete')}</button>
    </div>
  </div>
{/if}
