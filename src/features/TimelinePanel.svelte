<script lang="ts">
  import { formatRange, fuzzy, yearOf } from '../core/dates';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Flag from '../ui/Flag.svelte';
  import Icon from '../ui/Icon.svelte';

  let { onOpen, onPlay }: { onOpen: (s: Selection) => void; onPlay: () => void } = $props();
  let country = $state('');
  let type = $state('');
  let companion = $state('');
  let limitYears = $state(10);

  const items = $derived.by(() => {
    const list = store.visits
      .filter((v) => !v.deleted_at)
      .map((v) => ({ v, p: store.placeById.get(v.place_id) }))
      .filter(({ v, p }) => {
        if (!p || p.deleted_at) return false;
        if (country && p.country_iso2 !== country) return false;
        if (type && p.type !== type) return false;
        if (companion && !(v.companions ?? []).includes(companion)) return false;
        return true;
      });
    list.sort((a, b) => (b.v.start_date ?? '').localeCompare(a.v.start_date ?? '') || b.v.created_at.localeCompare(a.v.created_at));
    const groups: { year: string; rows: typeof list }[] = [];
    for (const it of list) {
      const y = yearOf(fuzzy(it.v.start_date, it.v.date_precision));
      const key = y === null ? t('timeline.undated') : String(y);
      if (!groups.length || groups[groups.length - 1].year !== key) groups.push({ year: key, rows: [] });
      groups[groups.length - 1].rows.push(it);
    }
    return groups;
  });
  const countries = $derived([...new Set(store.livePlaces.map((p) => p.country_iso2).filter(Boolean) as string[])].map((iso) => ({ iso, name: store.countryName(iso) })).sort((a, b) => a.name.localeCompare(b.name)));
  const companions = $derived([...new Set(store.visits.flatMap((v) => v.companions ?? []))].sort());
  const tripName = (id: string | null) => (id ? store.trips.find((x) => x.id === id)?.name : undefined);
</script>

<header class="panel-head">
  <h1>{t('timeline.title')}</h1>
  <button class="primary" onclick={onPlay} disabled={!store.visits.some((v) => !v.deleted_at && v.start_date)} data-testid="play-replay"><Icon name="play" size={16} /> {t('timeline.replay')}</button>
</header>
<div class="panel-tools">
  <div class="row2">
    <select bind:value={country} aria-label={t('type.country')}><option value="">{t('places.anyCountry')}</option>{#each countries as c}<option value={c.iso}>{c.name}</option>{/each}</select>
    <select bind:value={type} aria-label={t('places.type')}><option value="">{t('places.anyType')}</option>{#each ['town', 'custom', 'country', 'region'] as ty}<option value={ty}>{t(`type.${ty}`)}</option>{/each}</select>
  </div>
  {#if companions.length}
    <select bind:value={companion} aria-label={t('filters.companion')}><option value="">{t('filters.anyone')}</option>{#each companions as c}<option value={c}>{c}</option>{/each}</select>
  {/if}
</div>
{#if !items.length}<p class="muted pad">{t('timeline.empty')}</p>{/if}
<div class="timeline">
  {#each items.slice(0, limitYears) as g (g.year)}
    <h3 class="pad-x year">{g.year} <span class="muted">· {g.rows.length}</span></h3>
    <ul class="list">
      {#each g.rows as { v, p } (v.id)}
        <li>
          <button class="row" onclick={() => onOpen({ kind: 'place', id: p!.id })}>
            <Flag iso2={p!.country_iso2} />
            <span class="grow">
              <strong>{p!.name}</strong>
              <span class="muted small">
                {v.date_precision === 'unknown' ? t('visit.undated') : formatRange(fuzzy(v.start_date, v.date_precision), v.end_date ? fuzzy(v.end_date, v.date_precision) : null)}
                {#if p!.country_iso2}· {store.countryName(p!.country_iso2)}{/if}{#if tripName(v.trip_id)} · {tripName(v.trip_id)}{/if}
              </span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/each}
  {#if items.length > limitYears}<button class="link pad-x" onclick={() => (limitYears += 10)}>{t('timeline.more')}</button>{/if}
</div>
