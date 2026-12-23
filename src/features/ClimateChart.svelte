<script lang="ts">
  import { monthSpans, pleasantMonths, type MonthlyClimate } from '../core/climate';
  import type { PlaceRow } from '../core/types';
  import { climateOf } from '../data/climateRepo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';

  let { place, chosen, onUse }: { place: PlaceRow; chosen: number[]; onUse: (months: number[]) => void } = $props();
  let c = $state.raw<MonthlyClimate | null>(null);
  $effect(() => {
    let live = true;
    void climateOf(place).then((r) => live && (c = r));
    return () => void (live = false);
  });
  const imperial = $derived(store.settings.units === 'imperial');
  const temp = (v: number) => `${Math.round(imperial ? v * 1.8 + 32 : v)}°`;
  const rain = (v: number) => (imperial ? `${(v / 25.4).toFixed(1)} in` : `${Math.round(v)} mm`);
  const name = (m: number, style: 'narrow' | 'short' | 'long') => new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString(undefined, { month: style, timeZone: 'UTC' });
  const good = $derived(c ? pleasantMonths(c) : null);
  const spans = $derived(good ? monthSpans(good.months).map(([a, b]) => (a === b ? name(a, 'long') : `${name(a, 'long')} – ${name(b, 'long')}`)).join(', ') : '');
  const same = $derived(!!good && good.months.join() === chosen.join());
  const top = $derived(c ? Math.max(...c.hi) : 0);
  const low = $derived(c ? Math.min(...c.lo) : 0);
  const H = 64;
  const y = (v: number) => 16 + ((top - v) / Math.max(8, top - low)) * H;
  const wettest = $derived(c ? Math.max(100, ...c.rain) : 100);
</script>

{#if c && good}
  <section class="climate" data-testid="climate">
    <h3>{t('climate.title')}</h3>
    <p class="best">{good.ideal ? (good.months.length === 12 ? t('climate.allYear') : t('climate.best', { months: spans })) : t('climate.closest', { months: spans })}</p>
    <svg viewBox="0 0 288 152" role="img" aria-label={t('climate.aria', { hi: temp(top), lo: temp(low) })}>
      {#each c.hi as hi, i}
        {@const x = i * 24}
        <g>
          <title>{t('climate.month', { month: name(i + 1, 'long'), hi: temp(hi), lo: temp(c.lo[i]), rain: rain(c.rain[i]) })}</title>
          {#if good.months.includes(i + 1)}<rect class="band" {x} y="0" width="24" height="152" />{/if}
          <rect class="hit" {x} y="0" width="24" height="152" />
          <text x={x + 12} y={y(hi) - 4}>{temp(hi)}</text>
          <rect class="temp" x={x + 8} y={y(hi)} width="8" height={Math.max(3, y(c.lo[i]) - y(hi))} rx="4" />
          <rect class="rain" x={x + 6} y={132 - (c.rain[i] / wettest) * 36} width="12" height={(c.rain[i] / wettest) * 36} rx="1.5" />
          <text class="m" x={x + 12} y="147">{name(i + 1, 'narrow')}</text>
        </g>
      {/each}
    </svg>
    <p class="legend-row muted small"><span><i class="k temp"></i>{t('climate.keyTemp')}</span><span><i class="k rain"></i>{t('climate.keyRain', { max: rain(Math.max(...c.rain)) })}</span></p>
    {#if !same && good.months.length < 12}<button class="link" onclick={() => onUse(good.months)} data-testid="use-months">{t('climate.use')}</button>{/if}
    <p class="muted tiny">{t('climate.note')}</p>
  </section>
{/if}

<style>
  .best { margin: 2px 0 6px; font-weight: 600; }
  svg { width: 100%; height: auto; display: block; }
  text { font-size: 9.5px; fill: var(--text); text-anchor: middle; }
  .m { fill: var(--muted); font-size: 10.5px; }
  .band { fill: var(--accent); opacity: 0.13; }
  .hit { fill: transparent; }
  .temp { fill: var(--map-wishlist); }
  .rain { fill: var(--map-planned); opacity: 0.85; }
  g:hover .hit { fill: var(--text); opacity: 0.06; }
  .legend-row { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 4px 0; }
  .legend-row span { display: inline-flex; align-items: center; gap: 5px; }
  .k { width: 9px; height: 9px; border-radius: 3px; }
  .k.temp { background: var(--map-wishlist); }
  .k.rain { background: var(--map-planned); }
</style>
