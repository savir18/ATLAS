<script lang="ts">
  import { formatRange, fuzzy } from '../core/dates';
  import { formatDistance } from '../core/format';
  import { formatOffset, utcOffsetMinutes } from '../core/facts';
  import { nearbyWishes, outOfSeason } from '../core/insights';
  import { EXPENSE_CATEGORIES, formatMoney, formatShift, PACK_TEMPLATES, packingItems, summarizeBudget, tripHtml, tripIcs, zoneStep, type ExpenseCategory, type ExpenseRow, type Itinerary, type PackTemplate, type ZoneStep } from '../core/tripTools';
  import { formatDuration, shorterOrder, type StopRow, type TripRow, type TripSummary } from '../core/trips';
  import { bestTripMonths, monthSpans, notable, type MonthlyClimate } from '../core/climate';
  import { climateOf } from '../data/climateRepo';
  import { itineraryPdf } from './itineraryPdf';
  import { safeName, saveBlob, saveText } from '../data/files';
  import * as plan from '../data/planRepo';
  import { store } from '../data/store.svelte';
  import * as tripsRepo from '../data/tripsRepo';
  import { t, tn } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { trip, stops, summary }: { trip: TripRow; stops: StopRow[]; summary: TripSummary } = $props();
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));

  // ---------- nearby wishes and seasons ----------
  const wishes = $derived(
    nearbyWishes(
      stops.map((s) => store.placeById.get(s.place_id)).filter((p) => p?.lat != null && p.lon != null).map((p) => ({ lat: p!.lat!, lon: p!.lon! })),
      store.livePlaces, (id) => store.status.places.get(id) === 'visited', new Set(stops.map((s) => s.place_id)),
    ).slice(0, 8),
  );
  const offSeason = $derived(stops.map((s) => ({ s, p: store.placeById.get(s.place_id) })).filter(({ s, p }) => outOfSeason(p?.best_months, s.arrive_date ?? (trip.date_precision === 'day' ? trip.start_date : null))));

  // Weather worth knowing about in the month of each stop.
  let climates = $state.raw<Map<string, MonthlyClimate>>(new Map());
  $effect(() => {
    const list = stops.map((s) => store.placeById.get(s.place_id)).filter((p) => !!p);
    let live = true;
    void Promise.all(list.map(async (p) => [p.id, await climateOf(p)] as const)).then((r) => live && (climates = new Map(r.filter((x): x is [string, MonthlyClimate] => !!x[1]))));
    return () => void (live = false);
  });
  const deg = (v: number) => `${Math.round(store.settings.units === 'imperial' ? v * 1.8 + 32 : v)}°`;
  const weather = $derived(
    stops.flatMap((s) => {
      const p = store.placeById.get(s.place_id);
      const c = p && climates.get(p.id);
      const date = s.arrive_date ?? (trip.date_precision !== 'unknown' && trip.date_precision !== 'year' ? trip.start_date : null);
      const m = date ? Number(date.slice(5, 7)) : 0;
      const kind = c && m ? notable(c, m) : null;
      if (!kind || !c || !p) return [];
      const month = new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' });
      return [{ id: s.id, text: t(`climate.warn.${kind}`, { name: p.name, month, hi: deg(c.hi[m - 1]), lo: deg(c.lo[m - 1]), rain: store.settings.units === 'imperial' ? `${(c.rain[m - 1] / 25.4).toFixed(1)} in` : `${Math.round(c.rain[m - 1])} mm` }) }];
    }),
  );

  // ---------- best months and a shorter way round ----------
  const open = $derived(trip.status !== 'completed');
  const best = $derived(bestTripMonths(stops.flatMap((s) => climates.get(s.place_id) ?? [])));
  const monthName = (m: number, style: 'narrow' | 'long') => new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString(undefined, { month: style, timeZone: 'UTC' });
  const bestText = $derived(monthSpans(best.months).map(([a, b]) => (a === b ? monthName(a, 'long') : `${monthName(a, 'long')} – ${monthName(b, 'long')}`)).join(', '));
  const tripMonth = $derived(trip.start_date && (trip.date_precision === 'day' || trip.date_precision === 'month') ? Number(trip.start_date.slice(5, 7)) : 0);
  /** Only while no stop has a date of its own: a new order would put those out of step. */
  const shorter = $derived.by(() => {
    if (!open || stops.some((s) => s.arrive_date || s.depart_date)) return null;
    const pts = stops.map((s) => store.placeById.get(s.place_id));
    if (pts.some((p) => p?.lat == null || p.lon == null)) return null;
    const r = shorterOrder(pts.map((p) => ({ lat: p!.lat!, lon: p!.lon! })));
    return r && { ...r, names: r.order.map((i) => pts[i]!.name) };
  });
  async function useShorter(): Promise<void> {
    if (!shorter) return;
    const before = stops.map((s) => s.id);
    await tripsRepo.reorderStops(shorter.order.map((i) => before[i]));
    store.toast(t('route.done'), { action: { label: t('common.undo'), run: () => void tripsRepo.reorderStops(before) } });
  }

  // ---------- time zones ----------
  let zones = $state.raw<{ name: string; zone: string | null }[]>([]);
  const at = $derived(new Date(`${trip.start_date ?? new Date().toISOString().slice(0, 10)}T12:00:00Z`));
  $effect(() => {
    const list = stops.map((s) => store.placeById.get(s.place_id)).filter((p) => !!p);
    let live = true;
    void Promise.all(list.map(async (p) => ({ name: p.name, zone: await plan.timezoneOf(p) }))).then((z) => live && (zones = z));
    return () => void (live = false);
  });
  const shifts = $derived(
    zones.slice(1).map((z, i) => ({ from: zones[i], to: z, step: zones[i].zone && z.zone ? zoneStep(zones[i].zone!, z.zone, at) : null })).filter((x): x is typeof x & { step: ZoneStep } => !!x.step && x.step.shift !== 0),
  );

  // ---------- packing and budget ----------
  let items = $state.raw<plan.PackItem[]>([]);
  let budget = $state.raw<plan.Budget | null>(null);
  let expenses = $state.raw<ExpenseRow[]>([]);
  let suggested = $state('');
  $effect(() => {
    void store.trips; // reloads after every trip write
    const id = trip.id;
    let live = true;
    void plan.loadItems(id).then((r) => live && (items = r));
    void plan.loadBudget(id).then((r) => {
      if (!live) return;
      budget = r.budget;
      expenses = r.expenses;
    });
    return () => void (live = false);
  });
  $effect(() => {
    void plan.currencyOf(store.placeById.get(stops[0]?.place_id)?.country_iso2 ?? null).then((c) => (suggested = c ?? ''));
  });
  const CATS = ['documents', 'clothes', 'toiletries', 'health', 'electronics', 'gear', 'other'];
  const groups = $derived(CATS.map((c) => ({ c, list: items.filter((x) => (CATS.includes(x.category) ? x.category : 'other') === c) })).filter((g) => g.list.length));
  const packed = $derived(items.filter((x) => x.packed).length);
  let newItem = $state('');

  async function template(k: string): Promise<void> {
    if (!k) return;
    const n = await plan.addItems(trip.id, packingItems(k as PackTemplate, summary.days).map((x) => ({ category: x.category, name: t(`pack.item.${x.key}`), qty: x.qty })));
    store.toast(tn('pack.added', n));
  }
  async function addItem(e: Event): Promise<void> {
    e.preventDefault();
    const name = newItem.trim();
    if (!name) return;
    newItem = '';
    await plan.addItems(trip.id, [{ category: 'other', name, qty: 1 }]);
  }

  const base = $derived(budget?.base ?? '');
  const spent = $derived(summarizeBudget(expenses, base, budget?.rates ?? {}, budget?.planned ?? null, summary.days));
  const foreign = $derived([...new Set(expenses.map((e) => e.currency))].filter((c) => c !== base).sort());
  let ex = $state({ amount: '', currency: '', category: 'food' as ExpenseCategory, note: '', date: '' });
  let baseInput = $state('');
  const isCode = (s: string) => /^[A-Za-z]{3}$/.test(s.trim());

  async function setBudget(p: Partial<plan.Budget>): Promise<void> {
    await plan.saveBudget(trip.id, { ...(budget ?? { base: '', planned: null, rates: {} }), ...p });
  }
  async function addExpense(e: Event): Promise<void> {
    e.preventDefault();
    const amount = Number(ex.amount);
    const currency = (ex.currency.trim() || base).toUpperCase();
    if (!(amount > 0) || !isCode(currency)) return;
    await plan.addExpense({ trip_id: trip.id, amount, currency, category: ex.category, note: ex.note.trim() || null, date: ex.date || null });
    ex = { ...ex, amount: '', note: '' };
  }

  // ---------- exports ----------
  function itinerary(): Itinerary {
    return {
      id: trip.id, name: trip.name, notes: trip.notes, start: trip.date_precision === 'day' ? trip.start_date : null, end: trip.date_precision === 'day' ? trip.end_date : null,
      dates: trip.start_date ? formatRange(fuzzy(trip.start_date, trip.date_precision), trip.end_date ? fuzzy(trip.end_date, trip.date_precision) : null) : '',
      stops: stops.map((s, i) => {
        const p = store.placeById.get(s.place_id);
        const leg = summary.legs[i];
        return {
          name: p?.name ?? '', country: store.countryName(p?.country_iso2), arrive: s.arrive_date, depart: s.depart_date, notes: s.notes, lat: p?.lat ?? null, lon: p?.lon ?? null,
          leg: leg && leg.km !== null && leg.hours !== null ? { mode: leg.mode, label: t(`legMode.${leg.mode}`), distance: formatDistance(leg.km, unit), duration: formatDuration(leg.hours) } : null,
        };
      }),
    };
  }
  async function exportIcs(): Promise<void> {
    const p = await saveText(`${safeName(trip.name)}.ics`, tripIcs(itinerary(), new Date().toISOString()), 'text/calendar');
    if (p) store.toast(t('toast.exported', { p }));
  }
  const packGroups = () => groups.map((g) => ({ category: t(`pack.cat.${g.c}`), items: g.list.map((x) => ({ name: x.name, qty: x.qty, packed: !!x.packed })) }));
  const html = () => tripHtml(itinerary(), { packing: t('pack.title'), notes: t('place.notes'), made: t('itinerary.made') }, packGroups());
  let making = $state(false);
  async function exportPdf(): Promise<void> {
    making = true;
    try {
      const blob = await itineraryPdf(itinerary(), packGroups(), { packing: t('pack.title'), made: t('itinerary.made'), page: (n, total) => t('itinerary.page', { n, total }) }, store.settings.units === 'imperial');
      const p = await saveBlob(`${safeName(trip.name)}.pdf`, blob);
      if (p) store.toast(t('toast.exported', { p }));
    } catch (e) {
      store.toast(String(e), { kind: 'error' });
    } finally {
      making = false;
    }
  }
  async function exportHtml(): Promise<void> {
    const p = await saveText(`${safeName(trip.name)}.html`, html(), 'text/html');
    if (p) store.toast(t('toast.exported', { p }));
  }
  const datable = $derived((trip.start_date && trip.date_precision === 'day') || stops.some((s) => s.arrive_date));
</script>

<div class="pad-x tools" data-testid="trip-tools">
  {#if open && best.months.length}
    <section class="when" data-testid="trip-months">
      <strong>{t(best.ideal ? (best.months.length === 12 ? 'tripWhen.any' : 'tripWhen.best') : 'tripWhen.closest', { months: bestText })}</strong>
      <div class="mbars" aria-hidden="true">
        {#each best.score as v, i}<span class:now={tripMonth === i + 1} class:good={best.months.includes(i + 1)}><i style="height:{6 + v * 26}px"></i>{monthName(i + 1, 'narrow')}</span>{/each}
      </div>
      <p class="muted tiny">{t('tripWhen.note')} {tripMonth ? t('tripWhen.marked') : ''}</p>
    </section>
  {/if}
  {#if shorter}
    <div class="hint" data-testid="shorter-route">
      <strong>{t('route.shorter', { km: formatDistance(shorter.savedKm, unit) })}</strong>
      <p class="small">{shorter.names.join(' → ')}</p>
      <button class="small-btn" onclick={useShorter}>{t('route.use')}</button>
    </div>
  {/if}
  {#if wishes.length}
    <div class="hint" data-testid="nearby-wishes">
      <strong>{t('nearby.title')}</strong>
      <ul class="list compact">
        {#each wishes as w (w.place.id)}
          <li class="row static"><Icon name="heart" size={14} /><span class="grow">{w.place.name} <span class="muted small">{formatDistance(w.km, unit)}</span></span><button class="small-btn" onclick={() => tripsRepo.addStops(trip.id, [w.place.id])}>{t('nearby.add')}</button></li>
        {/each}
      </ul>
    </div>
  {/if}
  {#each offSeason as { s, p } (s.id)}
    <p class="hint small">{t('season.clash', { name: p?.name ?? '' })}</p>
  {/each}

  {#each weather as w (w.id)}<p class="hint small" data-testid="weather-hint">{w.text}</p>{/each}

  {#if shifts.length}
    <details>
      <summary>{t('zones.title')} <span class="muted small">{tn('zones.count', shifts.length)}</span></summary>
      <ul class="plain" data-testid="zone-steps">
        {#each shifts as x}
          <li><strong>{x.from.name} → {x.to.name}</strong> {formatShift(x.step.shift)}
            <div class="muted small">{formatOffset(utcOffsetMinutes(x.to.zone!, at) ?? 0)}{x.step.adjustDays ? ` · ${t('zones.adjust', { n: x.step.adjustDays })}` : ''}</div></li>
        {/each}
      </ul>
      <p class="muted tiny">{t('zones.note')}</p>
    </details>
  {/if}

  <details data-testid="packing">
    <summary>{t('pack.title')} <span class="muted small">{items.length ? t('pack.progress', { n: packed, total: items.length }) : ''}</span></summary>
    <select value="" onchange={(e) => { void template(e.currentTarget.value); e.currentTarget.value = ''; }} aria-label={t('pack.template')} data-testid="pack-template">
      <option value="">{t('pack.template')}</option>{#each PACK_TEMPLATES as k}<option value={k}>{t(`pack.tpl.${k}`)}</option>{/each}
    </select>
    {#each groups as g (g.c)}
      <h4>{t(`pack.cat.${g.c}`)}</h4>
      <ul class="plain">
        {#each g.list as x (x.id)}
          <li class="pack-row">
            <label class="check grow"><input type="checkbox" checked={!!x.packed} onchange={(e) => plan.updateItem(x.id, { packed: e.currentTarget.checked ? 1 : 0 })} /> <span class:done={x.packed}>{x.name}</span></label>
            <input class="qty" type="number" min="1" max="99" value={x.qty} aria-label={t('pack.qty', { name: x.name })} onchange={(e) => plan.updateItem(x.id, { qty: Math.max(1, Math.round(Number(e.currentTarget.value)) || 1) })} />
            <button class="icon-btn" onclick={() => plan.removeItem(x.id)} aria-label={t('pack.remove', { name: x.name })}><Icon name="close" size={14} /></button>
          </li>
        {/each}
      </ul>
    {/each}
    <form class="inline" onsubmit={addItem}><input bind:value={newItem} placeholder={t('pack.new')} aria-label={t('pack.new')} /><button type="submit" disabled={!newItem.trim()}>{t('common.add')}</button></form>
  </details>

  <details data-testid="budget">
    <summary>{t('budget.title')} <span class="muted small">{base && expenses.length ? formatMoney(spent.total, base) : ''}</span></summary>
    {#if !budget}
      <form class="inline" onsubmit={(e) => { e.preventDefault(); if (isCode(baseInput || suggested)) void setBudget({ base: (baseInput || suggested).trim().toUpperCase() }); }}>
        <input bind:value={baseInput} placeholder={suggested || t('budget.currency')} maxlength="3" aria-label={t('budget.base')} data-testid="budget-base" />
        <button type="submit" disabled={!isCode(baseInput || suggested)}>{t('budget.start')}</button>
      </form>
      <p class="muted small">{t('budget.baseHelp')}</p>
    {:else}
      <label>{t('budget.planned', { c: base })}<input type="number" min="0" step="any" value={budget.planned ?? ''} onchange={(e) => setBudget({ planned: e.currentTarget.value === '' ? null : Math.max(0, Number(e.currentTarget.value)) })} data-testid="budget-planned" /></label>
      {#if expenses.length}
        <div class="trip-summary" data-testid="budget-summary">
          <div><b>{formatMoney(spent.total, base)}</b><span>{t('budget.spent')}</span></div>
          <div><b>{spent.perDay === null ? '—' : formatMoney(spent.perDay, base)}</b><span>{t('budget.perDay')}</span></div>
          <div><b class:over={spent.remaining !== null && spent.remaining < 0}>{spent.remaining === null ? '—' : formatMoney(spent.remaining, base)}</b><span>{t('budget.left')}</span></div>
        </div>
        <ul class="bars plain">
          {#each spent.byCategory as c (c.category)}<li><span class="small">{t(`expense.${c.category}`)} · {formatMoney(c.amount, base)}</span><div class="bar"><span style="width:{c.percent}%"></span></div></li>{/each}
        </ul>
      {/if}
      {#each foreign as c (c)}
        <label>{t('budget.rate', { c, base })}<input type="number" min="0" step="any" value={budget.rates[c] ?? ''} onchange={(e) => setBudget({ rates: { ...budget!.rates, [c]: Number(e.currentTarget.value) } })} data-testid="rate-{c}" /></label>
      {/each}
      {#if spent.missingRates.length}<p class="hint small">{tn('budget.missing', spent.uncounted, { c: spent.missingRates.join(', ') })}</p>{/if}
      <form onsubmit={addExpense} class="expense-form">
        <input type="number" min="0" step="any" bind:value={ex.amount} placeholder={t('budget.amount')} aria-label={t('budget.amount')} data-testid="ex-amount" />
        <input bind:value={ex.currency} placeholder={base} maxlength="3" aria-label={t('budget.currency')} data-testid="ex-currency" />
        <select bind:value={ex.category} aria-label={t('budget.category')}>{#each EXPENSE_CATEGORIES as c}<option value={c}>{t(`expense.${c}`)}</option>{/each}</select>
        <input type="date" bind:value={ex.date} aria-label={t('budget.date')} />
        <input class="wide2" bind:value={ex.note} placeholder={t('budget.note')} aria-label={t('budget.note')} />
        <button type="submit" disabled={!(Number(ex.amount) > 0)} data-testid="ex-add">{t('common.add')}</button>
      </form>
      <ul class="plain">
        {#each expenses as x (x.id)}
          <li class="pack-row"><span class="grow small">{x.note || t(`expense.${x.category}`)}{x.date ? ` · ${x.date}` : ''}</span><span class="small">{formatMoney(x.amount, x.currency)}</span><button class="icon-btn" onclick={() => plan.removeExpense(x.id)} aria-label={t('budget.remove')}><Icon name="close" size={14} /></button></li>
        {/each}
      </ul>
    {/if}
  </details>

  {#if stops.length}
    <details>
      <summary>{t('itinerary.title')}</summary>
      <p class="muted small">{t('itinerary.help')}</p>
      <div class="actions wrap">
        <button class="primary" onclick={exportPdf} disabled={making} data-testid="export-pdf"><Icon name="download" size={15} /> {t('itinerary.pdf')}</button>
        <button onclick={exportHtml} data-testid="export-html"><Icon name="download" size={15} /> {t('itinerary.html')}</button>
        <button onclick={exportIcs} disabled={!datable} title={datable ? '' : t('itinerary.needDates')} data-testid="export-ics"><Icon name="download" size={15} /> {t('itinerary.ics')}</button>
      </div>
    </details>
  {/if}
</div>

<style>
  .when { border: 1px solid var(--border); border-radius: var(--radius); padding: 11px 12px 7px; margin: 8px 0; }
  .mbars { display: grid; grid-template-columns: repeat(12, 1fr); gap: 3px; align-items: end; height: 54px; margin-top: 8px; }
  .mbars span { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; font-size: 0.8rem; color: var(--muted); border-radius: 4px; }
  .mbars i { width: 100%; border-radius: 3px; background: var(--border); }
  .mbars .good i { background: var(--map-visited); }
  .mbars .now { color: var(--accent); font-weight: 700; }
  .hint p { margin: 4px 0 6px; }
</style>
