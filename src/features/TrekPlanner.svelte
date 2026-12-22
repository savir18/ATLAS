<script lang="ts">
  import { formatDistance, formatHeight } from '../core/format';
  import { profile, type ProcessedTrack } from '../core/gpx/gpx';
  import { altitudeWarnings, NAISMITH, overlay, planStages, walkingHours } from '../core/trekPlan';
  import { formatDuration } from '../core/trips';
  import { store } from '../data/store.svelte';
  import * as treksRepo from '../data/treksRepo';
  import { t } from '../i18n';

  let { trek, detail }: { trek: treksRepo.TrekRow; detail: ProcessedTrack } = $props();
  const unit = $derived(store.settings.units === 'imperial' ? ('mi' as const) : ('km' as const));
  const hUnit = $derived(store.settings.units === 'imperial' ? ('ft' as const) : ('m' as const));

  let hours = $state(6);
  let kmh = $state(NAISMITH.kmh);
  const prof = $derived(profile(detail.segments));
  const pace = $derived({ ...NAISMITH, kmh });
  const stages = $derived(planStages(prof, hours, pace));
  const warnings = $derived(altitudeWarnings(stages.slice(0, -1).map((s) => s.sleepM), prof.ele.find((e) => e !== null) ?? null));
  const total = $derived(walkingHours(prof.km[prof.km.length - 1] ?? 0, trek.ascent_m ?? 0, pace));

  // ---------- comparison ----------
  let otherId = $state('');
  let other = $state.raw<ProcessedTrack | null>(null);
  const otherTrek = $derived(store.liveTreks.find((x) => x.id === otherId));
  $effect(() => {
    const o = otherTrek;
    other = null;
    if (o) void treksRepo.trekSegments(o).then((d) => o.id === otherId && (other = d));
  });
  const chart = $derived.by(() => {
    if (!other) return null;
    const o = overlay([prof, profile(other.segments)], 240);
    const all = o.series.flat().filter((v): v is number => v !== null);
    if (!all.length) return null;
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const max = o.km[o.km.length - 1] || 1;
    const path = (s: (number | null)[]) => {
      let d = '';
      s.forEach((v, i) => { if (v !== null) d += `${d ? 'L' : 'M'}${(6 + (308 * o.km[i]) / max).toFixed(1)} ${(100 - (88 * (v - lo)) / (hi - lo || 1)).toFixed(1)}`; });
      return d;
    };
    return { a: path(o.series[0]), b: path(o.series[1]), lo, hi, max };
  });
  const rows = $derived(
    otherTrek
      ? [
          { k: 'trips.distance', a: formatDistance(trek.distance_km ?? 0, unit), b: formatDistance(otherTrek.distance_km ?? 0, unit) },
          { k: 'treks.ascent', a: h(trek.ascent_m), b: h(otherTrek.ascent_m) },
          { k: 'treks.descent', a: h(trek.descent_m), b: h(otherTrek.descent_m) },
          { k: 'treks.highest', a: h(trek.max_elev_m), b: h(otherTrek.max_elev_m) },
          { k: 'treks.moving', a: trek.moving_time_s ? formatDuration(trek.moving_time_s / 3600) : '—', b: otherTrek.moving_time_s ? formatDuration(otherTrek.moving_time_s / 3600) : '—' },
        ]
      : [],
  );
  function h(v: number | null): string {
    return v === null ? '—' : formatHeight(v, hUnit);
  }
</script>

<div class="pad-x tools">
  <details data-testid="stage-planner">
    <summary>{t('stages.title')} <span class="muted small">{t('stages.total', { h: formatDuration(total) })}</span></summary>
    <div class="row2">
      <label>{t('stages.hours', { n: hours })}<input type="range" min="2" max="12" step="0.5" bind:value={hours} /></label>
      <label>{t('stages.pace', { n: unit === 'mi' ? `${(kmh * 0.621371).toFixed(1)} mph` : `${kmh} km/h` })}<input type="range" min="2" max="7" step="0.5" bind:value={kmh} /></label>
    </div>
    <table class="days">
      <thead><tr><th>{t('treks.day')}</th><th>{unit}</th><th>↑</th><th>↓</th><th>{t('stages.time')}</th><th>{t('treks.sleep')}</th></tr></thead>
      <tbody>{#each stages as s (s.day)}<tr><td>{s.day}</td><td>{(unit === 'mi' ? s.km * 0.621371 : s.km).toFixed(1)}</td><td>{h(s.up)}</td><td>{h(s.down)}</td><td>{formatDuration(s.hours)}</td><td>{s.day === stages.length ? '—' : h(s.sleepM)}</td></tr>{/each}</tbody>
    </table>
    {#each warnings as w}
      <p class="hint small">{w.kind === 'gain' ? t('stages.gain', { d: w.day, g: h(w.gain), s: h(w.sleepM) }) : t('stages.rest', { d: w.day, n: w.nights })}</p>
    {/each}
    <p class="muted tiny">{t('stages.note')}</p>
  </details>
  {#if store.liveTreks.length > 1}
    <details data-testid="trek-compare">
      <summary>{t('compare.title')}</summary>
      <select bind:value={otherId} aria-label={t('compare.choose')}><option value="">{t('compare.choose')}</option>{#each store.liveTreks.filter((x) => x.id !== trek.id) as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</select>
      {#if chart && otherTrek}
        <svg viewBox="0 0 320 112" role="img" aria-label={t('compare.chart', { a: trek.name, b: otherTrek.name })} class="compare">
          <path d={chart.a} class="a" /><path d={chart.b} class="b" />
          <text x="6" y="10" class="tick">{h(chart.hi)}</text><text x="6" y="110" class="tick">{h(chart.lo)}</text><text x="314" y="110" text-anchor="end" class="tick">{formatDistance(chart.max, unit)}</text>
        </svg>
        <table class="days"><thead><tr><th></th><th><span class="key a"></span>{trek.name}</th><th><span class="key b"></span>{otherTrek.name}</th></tr></thead>
          <tbody>{#each rows as r}<tr><td>{t(r.k)}</td><td>{r.a}</td><td>{r.b}</td></tr>{/each}</tbody></table>
      {/if}
    </details>
  {/if}
</div>
