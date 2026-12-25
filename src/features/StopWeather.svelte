<script lang="ts">
  import type { MonthlyClimate } from '../core/climate';
  import type { PlaceRow } from '../core/types';
  import { climateOf } from '../data/climateRepo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  /** One line under a stop: what the weather is usually like in the month you are there. */
  let { place, date }: { place: PlaceRow; date: string } = $props();
  let c = $state.raw<MonthlyClimate | null>(null);
  $effect(() => {
    let live = true;
    void climateOf(place).then((r) => live && (c = r));
    return () => void (live = false);
  });
  const m = $derived(Number(date.slice(5, 7)) - 1);
  const imperial = $derived(store.settings.units === 'imperial');
  const temp = (v: number) => `${Math.round(imperial ? v * 1.8 + 32 : v)}°`;
  const month = $derived(new Date(Date.UTC(2024, m, 1)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' }));
</script>

{#if c && m >= 0}<span class="muted small" data-testid="stop-weather">{t('climate.stop', { month, hi: temp(c.hi[m]), lo: temp(c.lo[m]), rain: imperial ? `${(c.rain[m] / 25.4).toFixed(1)} in` : `${Math.round(c.rain[m])} mm` })}</span>{/if}
