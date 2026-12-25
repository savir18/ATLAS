<script lang="ts">
  import { onMount } from 'svelte';
  import { assetBase, bridge } from '../data/bridge';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  import { photos, type GamePhoto } from '../data/gamesRepo';
  import ShortcutList from './ShortcutList.svelte';
  let attribution = $state('');
  onMount(async () => {
    try {
      const r = await fetch(`${assetBase()}/licenses/ATTRIBUTION.txt`);
      attribution = r.ok ? await r.text() : '';
      for (const f of ['TERRAIN', 'DISTRICTS']) {
        const more = await fetch(`${assetBase()}/licenses/${f}.txt`);
        if (more.status === 200) attribution += '\n' + (await more.text());
      }
    } catch {
      attribution = '';
    }
  });
  let credits = $state.raw<GamePhoto[]>([]);
  void photos().then((p) => (credits = p));
  const meta = $derived(store.ref.meta);
</script>

<header class="panel-head"><h1>{t('about.title')}</h1></header>
<div class="about">
  <p>{t('about.lead')}</p>
  <p class="muted small">{t('about.version', { v: String((store.info as { version?: string }).version ?? '') })}</p>
  <h2>{t('about.privacy')}</h2>
  <p>{t(bridge.isWeb ? 'about.privacyWeb' : 'about.privacyText')}</p>
  <div class="keys-only"><h2>{t('about.shortcuts')}</h2>
  <ShortcutList /></div>
  <details><summary>{t('about.data')}</summary>
  <dl class="facts">
    {#each Object.entries(meta) as [k, v]}<dt>{k.replaceAll('_', ' ')}</dt><dd>{v}</dd>{/each}
  </dl></details>
  <details><summary>{t('about.licenses')}</summary>
  <pre class="licenses">{attribution || t('about.noLicenses')}</pre></details>
  {#if credits.length}
    <details><summary>{t('about.photos')}</summary>
    <p class="muted small">{t('about.photosHelp')}</p>
    <ul class="credits" data-testid="photo-credits">
      {#each credits as p (p.id)}<li><b>{p.name}</b><br />{p.author || t('games.unknownAuthor')} · {p.licence}<br /><span class="muted">{decodeURIComponent(p.page.replace('https://', ''))}</span></li>{/each}
    </ul></details>
  {/if}
</div>

<style>
  details { border: 1px solid var(--border); border-radius: var(--radius); padding: 9px 12px; margin: 10px 0; }
  summary { cursor: pointer; font-weight: 600; }
  details > :global(:nth-child(2)) { margin-top: 8px; }
  .credits { list-style: none; padding: 0; margin: 0; font-size: 0.82rem; display: grid; gap: 10px; overflow-wrap: anywhere; }
</style>
