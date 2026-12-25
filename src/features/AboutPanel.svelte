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
  <h2>{t('about.shortcuts')}</h2>
  <ShortcutList />
  <h2>{t('about.data')}</h2>
  <dl class="facts">
    {#each Object.entries(meta) as [k, v]}<dt>{k.replaceAll('_', ' ')}</dt><dd>{v}</dd>{/each}
  </dl>
  <h2>{t('about.licenses')}</h2>
  <pre class="licenses">{attribution || t('about.noLicenses')}</pre>
  {#if credits.length}
    <h2>{t('about.photos')}</h2>
    <p class="muted small">{t('about.photosHelp')}</p>
    <ul class="credits" data-testid="photo-credits">
      {#each credits as p (p.id)}<li><b>{p.name}</b><br />{p.author || t('games.unknownAuthor')} · {p.licence}<br /><span class="muted">{decodeURIComponent(p.page.replace('https://', ''))}</span></li>{/each}
    </ul>
  {/if}
</div>

<style>
  .credits { list-style: none; padding: 0; margin: 0; font-size: 0.82rem; display: grid; gap: 10px; overflow-wrap: anywhere; }
</style>
