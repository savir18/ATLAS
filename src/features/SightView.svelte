<script lang="ts">
  import { photoUrl, type GamePhoto } from '../data/gamesRepo';
  import * as repo from '../data/repo';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';

  let { onFly }: { onFly: (p: GamePhoto) => void } = $props();
  const s = $derived(store.sight ?? { list: [], at: 0 });
  const p = $derived(s.list[s.at]);
  const mine = $derived(store.livePlaces.find((x) => x.name === p.name && x.lat !== null && Math.abs(x.lat - p.lat) < 0.05));
  const go = (d: number) => (store.sight = { list: s.list, at: (s.at + d + s.list.length) % s.list.length });
  // Closing clears `p`, so keep the photo at hand first.
  function fly(): void {
    const at = p;
    store.sight = null;
    onFly(at);
  }
  async function wish(): Promise<void> {
    const at = p;
    const id = await repo.createPlace({ type: 'custom', name: at.name, lat: at.lat, lon: at.lon, country_iso2: at.iso2, wishlist: true }, store.locatedWith());
    store.sight = null;
    store.selection = { kind: 'place', id };
    onFly(at);
  }
  let closeBtn = $state<HTMLButtonElement>();
  $effect(() => closeBtn?.focus());
</script>

<svelte:window onkeydown={(e) => { if (s.list.length > 1 && e.key === 'ArrowRight') go(1); else if (s.list.length > 1 && e.key === 'ArrowLeft') go(-1); }} />
<div class="sight" role="dialog" aria-modal="true" aria-label={p.name} data-testid="sight">
  <img src={photoUrl(p, 1920)} srcset="{photoUrl(p, 1920)} 1920w, {photoUrl(p, 3840)} 3840w" sizes="100vw" alt={p.name} />
  <button class="x" bind:this={closeBtn} onclick={() => (store.sight = null)} aria-label={t('common.close')}><Icon name="close" /></button>
  {#if s.list.length > 1}
    <button class="turn left" onclick={() => go(-1)} aria-label={t('sight.prev')}><Icon name="prev" /></button>
    <button class="turn right" onclick={() => go(1)} aria-label={t('sight.next')}><Icon name="next" /></button>
  {/if}
  <footer>
    <div><h1>{p.name}</h1><p>{store.countryByIso.get(p.iso2)?.name ?? ''}</p><p class="credit">{t('games.photoBy', { author: p.author || t('games.unknownAuthor') })} · {t('sight.source', { licence: p.licence })}</p></div>
    <div class="do">
      <button onclick={fly}><Icon name="map" size={16} /> {t('sight.fly')}</button>
      <button class="primary" onclick={wish} disabled={!!mine}><Icon name="heart" size={16} /> {mine ? t('sight.wished') : t('sight.wish')}</button>
    </div>
  </footer>
</div>

<style>
  .sight { position: fixed; inset: 0; z-index: 30; background: #0b1116; color: #fff; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  footer { position: absolute; inset: auto 0 0 0; display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: end; justify-content: space-between; padding: 60px clamp(16px, 4vw, 60px) 22px; background: linear-gradient(0deg, rgba(4, 9, 13, 0.92), rgba(4, 9, 13, 0.62) 60%, transparent); }
  h1 { font-size: clamp(1.5rem, 2.6vw, 2.8rem); margin: 0; }
  p { margin: 0; }
  .credit { opacity: 0.85; font-size: 0.86rem; margin-top: 4px; }
  button:not(.primary) { background: var(--panel); color: var(--text); }
  .do { display: flex; flex-wrap: wrap; gap: 8px; }
  .x { position: absolute; top: 16px; right: 16px; }
  .turn { position: absolute; top: 45%; }
  .left { left: 16px; } .right { right: 16px; }
</style>
