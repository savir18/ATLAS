<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { formatRange, fuzzy } from '../core/dates';
  import { formatCoord } from '../core/format';
  import type { VisitRow } from '../core/types';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t, tn } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import VisitEditor from './VisitEditor.svelte';
  import ClimateChart from './ClimateChart.svelte';
  import PhotoStrip from './PhotoStrip.svelte';
  import { formatOffset, utcOffsetMinutes } from '../core/facts';
  import { parseMonths } from '../core/insights';
  import * as plan from '../data/planRepo';
  import * as tripsRepo from '../data/tripsRepo';

  let props: { id: string; onFly: () => void } = $props();
  // The card is rebuilt for each place, so the id is fixed for its lifetime. Reading the prop later
  // would give null once the card starts closing, and a last-moment save would be lost.
  // svelte-ignore state_referenced_locally
  const { id } = props;
  const onFly = () => props.onFly();

  const place = $derived(store.placeById.get(id));
  const district = $derived(store.districtOf.get(id));
  const visits = $derived(store.visitsByPlace.get(id) ?? []);
  const status = $derived(store.status.places.get(id) ?? 'none');
  let editing = $state<VisitRow | 'new' | null>(null);
  let editingName = $state(false);
  let name = $state('');
  let notes = $state('');
  // Follows the saved text only when that text changes, so a refresh never wipes what is being typed.
  const savedNotes = $derived(place?.notes ?? '');
  $effect(() => {
    notes = savedNotes;
  });

  async function saveVisit(v: repo.VisitInput): Promise<void> {
    if (editing === 'new') {
      await repo.createVisit(id, v);
      store.toast(t('toast.visitAdded'), { undo: true });
    } else if (editing) await repo.updateVisit(editing.id, v);
    editing = null;
  }

  async function toggleWish(): Promise<void> {
    if (!place) return;
    await repo.setWishlist(id, !place.wishlist, place.priority ?? 'med');
  }

  async function del(): Promise<void> {
    await repo.deletePlace(id);
    store.selection = null;
    store.toast(t('toast.placeDeleted'), { undo: true });
  }

  async function delVisit(v: VisitRow): Promise<void> {
    await repo.deleteVisit(v.id);
    store.toast(t('toast.visitDeleted'), { undo: true });
  }

  async function saveName(e: Event): Promise<void> {
    e.preventDefault();
    if (name.trim()) await repo.updatePlace(id, { name: name.trim() });
    editingName = false;
  }

  // Notes can be saved while the card is closing, when the selection is already gone. Each place gets its own card.
  const noteOwner = untrack(() => id);
  onDestroy(() => void saveNotes());
  async function saveNotes(): Promise<void> {
    const saved = store.placeById.get(noteOwner);
    if (saved && (saved.notes ?? '') !== notes) await repo.updatePlace(noteOwner, { notes: notes.trim() || null });
  }

  const months = $derived(parseMonths(place?.best_months));
  function toggleMonth(m: number): void {
    void plan.setBestMonths(id, months.includes(m) ? months.filter((x) => x !== m) : [...months, m].sort((a, b) => a - b));
  }
  const useMonths = (m: number[]) => void plan.setBestMonths(id, m);
  const monthName = (i: number, style: 'narrow' | 'long') => new Date(Date.UTC(2024, i - 1, 1)).toLocaleDateString(undefined, { month: style, timeZone: 'UTC' });

  let zone = $state<string | null>(null);
  let clock = $state(new Date());
  $effect(() => {
    const p = place;
    if (!p) return;
    void plan.timezoneOf(p).then((z) => (zone = z));
    const timer = setInterval(() => (clock = new Date()), 30_000);
    return () => clearInterval(timer);
  });
  const localTime = $derived(zone ? clock.toLocaleTimeString(undefined, { timeZone: zone, hour: '2-digit', minute: '2-digit', weekday: 'short' }) : '');

  const inTrips = $derived(store.liveTrips.filter((x) => (store.stopsByTrip.get(x.id) ?? []).some((s) => s.place_id === id)));

  async function addToTrip(value: string): Promise<void> {
    if (!value) return;
    const tripId = value === '__new' ? await tripsRepo.createTrip(t('trips.defaultName', { name: place?.name ?? '' }), 'planned') : value;
    await tripsRepo.addStops(tripId, [id]);
    store.toast(t('toast.addedToTrip', { trip: store.trips.find((x) => x.id === tripId)?.name ?? t('trips.newTrip') }));
  }

  async function setHome(): Promise<void> {
    if (place?.lat == null || place.lon == null) return;
    await store.setSetting('home', { lat: place.lat, lon: place.lon, name: place.name });
    store.toast(t('toast.homeSet', { name: place.name }));
  }
</script>

{#if place && !place.deleted_at}
  <div class="card-body" data-testid="place-card">
    <p class="eyebrow">{t(`type.${place.type}`)}</p>
    {#if editingName}
      <form class="inline" onsubmit={saveName}>
        <input bind:value={name} aria-label={t('place.name')} />
        <button class="primary" type="submit">{t('common.save')}</button>
      </form>
    {:else}
      <h2>
        {place.name}
        <button class="icon-btn" onclick={() => { name = place.name; editingName = true; }} aria-label={t('place.rename')} title={t('place.rename')}><Icon name="edit" size={15} /></button>
      </h2>
    {/if}
    <nav class="crumbs" aria-label={t('place.breadcrumbs')}>
      {#if place.country_iso2}
        <button class="link" onclick={() => (store.selection = { kind: 'country', iso2: place.country_iso2! })}>{store.countryName(place.country_iso2)}</button>
      {/if}
      {#if place.admin1_code}
        <span aria-hidden="true">›</span>
        <button class="link" onclick={() => { const r = store.regionByCode.get(place.admin1_code!); if (r) store.selection = { kind: 'region', code: r.code, lat: (r as { lat: number }).lat, lon: (r as { lon: number }).lon }; }}>{store.regionName(place.admin1_code)}</button>
      {/if}
      {#if district}<span aria-hidden="true">›</span><span class="muted" data-testid="place-district">{district.name}</span>{/if}
      {#if !place.country_iso2}<span class="muted">{t('place.noCountry')}</span>{/if}
    </nav>
    <div class="chips">
      <span class="chip status-{status}">{t(`status.${status}`)}</span>
      {#if place.wishlist}<span class="chip">{t(`priority.${place.priority ?? 'med'}`)}</span>{/if}
    </div>

    <div class="actions wrap">
      <button class="primary" onclick={() => (editing = 'new')}><Icon name="plus" size={16} /> {t('place.addVisit')}</button>
      <button onclick={toggleWish} aria-pressed={!!place.wishlist}><Icon name="heart" size={16} /> {place.wishlist ? t('place.unwish') : t('place.wish')}</button>
      {#if place.lat != null}<button onclick={onFly}><Icon name="pin" size={16} /> {t('place.show')}</button>{/if}
    </div>
    {#if place.wishlist}
      <label class="inline-label">{t('place.priority')}
        <select value={place.priority ?? 'med'} onchange={(e) => repo.setWishlist(id, true, (e.currentTarget as HTMLSelectElement).value as 'low')}>
          <option value="low">{t('priority.low')}</option><option value="med">{t('priority.med')}</option><option value="high">{t('priority.high')}</option>
        </select>
      </label>
    {/if}

    <label class="inline-label">{t('trips.addToTrip')}
      <select value="" onchange={(e) => { void addToTrip(e.currentTarget.value); e.currentTarget.value = ''; }} data-testid="add-to-trip">
        <option value="">{t('trips.choose')}</option>
        {#each store.liveTrips.filter((x) => x.status !== 'completed') as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
        <option value="__new">{t('trips.newTrip')}</option>
      </select>
    </label>
    {#if inTrips.length}
      <p class="muted small">{t('trips.inTrips')} {#each inTrips as x, i (x.id)}{i ? ', ' : ''}<button class="link" onclick={() => { store.focusTripId = x.id; store.screen = 'trips'; }}>{x.name}</button>{/each}</p>
    {/if}

    {#if editing}
      <h3>{editing === 'new' ? t('visit.new') : t('visit.edit')}</h3>
      <VisitEditor visit={editing === 'new' ? null : editing} onSave={saveVisit} onCancel={() => (editing = null)} />
    {/if}

    <h3>{tn('place.visits', visits.length)}</h3>
    {#if visits.length === 0}<p class="muted">{t('place.noVisits')}</p>{/if}
    <ul class="visits">
      {#each visits as v (v.id)}
        <li>
          <div>
            <strong>{v.date_precision === 'unknown' ? t('visit.undated') : formatRange(fuzzy(v.start_date, v.date_precision), v.end_date ? fuzzy(v.end_date, v.date_precision) : null)}</strong>
            {#if v.rating}<span class="stars" aria-label={t('visit.stars', { n: v.rating })}>{'★'.repeat(v.rating)}</span>{/if}
            {#if v.companions?.length}<div class="muted small">{t('visit.with', { names: v.companions.join(', ') })}</div>{/if}
            {#if v.notes}<p class="small">{v.notes}</p>{/if}
          </div>
          <div class="row-actions">
            <button class="icon-btn" onclick={() => (editing = v)} aria-label={t('visit.edit')}><Icon name="edit" size={15} /></button>
            <button class="icon-btn" onclick={() => delVisit(v)} aria-label={t('visit.delete')}><Icon name="trash" size={15} /></button>
          </div>
        </li>
      {/each}
    </ul>

    {#if place.lat != null && place.lon != null}<ClimateChart {place} chosen={months} onUse={useMonths} />{/if}

    <fieldset class="months"><legend>{t('season.title')}</legend>
      {#each Array.from({ length: 12 }, (_, i) => i + 1) as m}<button type="button" aria-pressed={months.includes(m)} class:on={months.includes(m)} onclick={() => toggleMonth(m)} aria-label={monthName(m, 'long')} title={monthName(m, 'long')}>{monthName(m, 'narrow')}</button>{/each}
    </fieldset>

    <PhotoStrip placeId={id} />

    <h3>{t('place.notes')}</h3>
    <textarea rows="3" bind:value={notes} onblur={saveNotes} aria-label={t('place.notes')}></textarea>

    {#if place.lat != null && place.lon != null}
      <p class="muted small">{formatCoord(place.lat, place.lon)}{#if zone}<br />{t('place.localTime', { t: localTime, o: formatOffset(utcOffsetMinutes(zone, clock) ?? 0) })}{/if}</p>
    {/if}
    <div class="actions wrap subtle">
      {#if place.type === 'custom' || place.type === 'town'}
        <button onclick={() => (store.movingPlaceId = id)}><Icon name="move" size={15} /> {t('place.move')}</button>
      {/if}
      {#if place.lat != null}<button onclick={setHome}><Icon name="home" size={15} /> {t('place.setHome')}</button>{/if}
      <button class="danger" onclick={del}><Icon name="trash" size={15} /> {t('place.delete')}</button>
    </div>
  </div>
{:else}
  <p class="muted">{t('place.gone')}</p>
{/if}
