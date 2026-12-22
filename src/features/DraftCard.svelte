<script lang="ts">
  import { formatCoord } from '../core/format';
  import * as repo from '../data/repo';
  import { store, type Selection } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { draft }: { draft: Extract<Selection, { kind: 'draft' }> } = $props();
  let name = $state(draft.name);
  let busy = $state(false);

  async function create(mode: 'visit' | 'wish' | 'pin'): Promise<void> {
    if (!name.trim()) return;
    busy = true;
    try {
      const id = await repo.createPlace(
        {
          type: draft.cityId ? 'town' : 'custom',
          name: name.trim(),
          lat: draft.lat,
          lon: draft.lon,
          ref_kind: draft.cityId ? 'city' : null,
          ref_id: draft.cityId ? String(draft.cityId) : null,
          country_iso2: draft.iso2,
          admin1_code: draft.admin1,
          wishlist: mode === 'wish',
          priority: mode === 'wish' ? 'med' : null,
        },
        store.locatedWith(),
      );
      await store.reload(new Set(['places']));
      if (mode === 'visit') {
        const today = new Date().toISOString().slice(0, 10);
        await repo.createVisit(id, { start_date: today, end_date: null, date_precision: 'day', notes: null, rating: null, companions: [] });
      }
      store.toast(mode === 'wish' ? t('toast.wishAdded', { name: name.trim() }) : t('toast.placeAdded', { name: name.trim() }), { undo: true });
      store.selection = { kind: 'place', id };
    } finally {
      busy = false;
    }
  }

  function useExact(): void {
    store.selection = { ...draft, cityId: null, snappedKm: null, name };
  }
</script>

<div class="card-body" data-testid="draft-card">
  <p class="eyebrow">{t('draft.eyebrow')}</p>
  <h2>{t('draft.title')}</h2>
  {#if draft.snappedKm !== null}
    <p class="muted small">{t('draft.snapped', { km: draft.snappedKm })} <button class="link" onclick={useExact}>{t('draft.useExact')}</button></p>
  {/if}
  <label>{t('place.name')}<input bind:value={name} placeholder={t('draft.namePlaceholder')} data-testid="draft-name" /></label>
  <p class="muted small">{draft.iso2 ? store.countryName(draft.iso2) : t('place.noCountry')} · {formatCoord(draft.lat, draft.lon)}</p>
  <div class="actions column">
    <button class="primary" disabled={busy || !name.trim()} onclick={() => create('visit')} data-testid="draft-visited"><Icon name="check" size={16} /> {t('draft.visitedToday')}</button>
    <button disabled={busy || !name.trim()} onclick={() => create('pin')}><Icon name="pin" size={16} /> {t('draft.justAdd')}</button>
    <button disabled={busy || !name.trim()} onclick={() => create('wish')}><Icon name="heart" size={16} /> {t('draft.wishlist')}</button>
  </div>
</div>
