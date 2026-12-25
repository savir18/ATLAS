<script lang="ts">
  // Fast way to start: tap the flags of the countries you have been to.
  import { normalize } from '../core/search/normalize';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t, tn } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import Flag from '../ui/Flag.svelte';

  let q = $state('');
  let continent = $state('');
  const ORDER = ['Asia', 'Europe', 'Africa', 'North America', 'South America', 'Oceania', 'Antarctica'];
  const continents = $derived(ORDER.filter((c) => store.ref.countries.some((x) => x.continent === c)));
  const list = $derived.by(() => {
    const nq = normalize(q);
    return store.ref.countries
      .filter((c) => (nq ? normalize(c.name).includes(nq) : !continent || c.continent === continent))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  const stateOf = (iso2: string) => store.status.countries.get(iso2);
  const been = (iso2: string) => ['visited', 'partial'].includes(stateOf(iso2)?.status ?? '');
  /** Ticked because of a logged visit: only deleting the visit changes that. */
  const logged = (iso2: string) => been(iso2) && stateOf(iso2)?.override !== 'visited';
  const count = $derived(store.ref.countries.filter((c) => been(c.iso2)).length);
  async function toggle(iso2: string): Promise<void> {
    if (logged(iso2)) return;
    await repo.setOverride('country', iso2, stateOf(iso2)?.override === 'visited' ? null : 'visited');
  }
</script>

<div class="ticks" data-testid="country-ticks">
  <div class="top">
    <input type="search" bind:value={q} placeholder={t('countries.filter')} aria-label={t('countries.filter')} />
    <b class="n" aria-live="polite">{tn('ticks.count', count)}</b>
  </div>
  <div class="conts" role="group" aria-label={t('facts.continent')}>
    <button class:on={!continent && !q} aria-pressed={!continent && !q} onclick={() => { continent = ''; q = ''; }}>{t('badges.tab.all')}</button>
    {#each continents as c}<button class:on={continent === c && !q} aria-pressed={continent === c && !q} onclick={() => { continent = c; q = ''; }}>{c}</button>{/each}
  </div>
  <ul>
    {#each list as c (c.iso2)}
      <li><button class="tile" class:on={been(c.iso2)} aria-pressed={been(c.iso2)} disabled={logged(c.iso2)} title={logged(c.iso2) ? t('ticks.logged') : c.name} onclick={() => toggle(c.iso2)}>
        <Flag iso2={c.iso2} size={2.2} /><span>{c.name}</span>{#if been(c.iso2)}<Icon name="check" size={16} />{/if}
      </button></li>
    {/each}
  </ul>
  {#if !list.length}<p class="muted">{t('palette.none')}</p>{/if}
</div>

<style>
  .ticks { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
  .top { display: flex; gap: 12px; align-items: center; }
  .top input { flex: 1; min-width: 0; }
  .n { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .conts { display: flex; gap: 5px; overflow-x: auto; scrollbar-width: none; flex: none; padding-bottom: 2px; }
  .conts button { flex: none; padding: 4px 11px; border-radius: 99px; font-size: 0.88rem; }
  .conts button.on { background: var(--accent); border-color: var(--accent); color: var(--accentText); }
  ul { list-style: none; margin: 0; padding: 2px; display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 6px; overflow-y: auto; min-height: 0; }
  @media (max-width: 700px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } .tile { gap: 8px; padding: 6px 8px; font-size: 0.92rem; } .tile :global(.flag) { --w: 1.8rem !important; } }
  .tile { width: 100%; height: 100%; min-height: 3rem; gap: 10px; text-align: left; padding: 7px 10px; }
  .tile span { flex: 1; min-width: 0; line-height: 1.25; }
  .tile.on { border-color: var(--map-visited); background: color-mix(in srgb, var(--map-visited) 16%, var(--panel)); }
  .tile.on :global(svg) { color: var(--map-visited); flex: none; }
  .tile:disabled { opacity: 1; }
</style>
