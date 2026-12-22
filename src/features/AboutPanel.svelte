<script lang="ts">
  import { onMount } from 'svelte';
  import { assetBase } from '../data/bridge';
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  let attribution = $state('');
  onMount(async () => {
    try {
      const r = await fetch(`${assetBase()}/licenses/ATTRIBUTION.txt`);
      attribution = r.ok ? await r.text() : '';
      const tr = await fetch(`${assetBase()}/licenses/TERRAIN.txt`);
      if (tr.ok && tr.status === 200) attribution += '\n' + (await tr.text());
    } catch {
      attribution = '';
    }
  });
  const meta = $derived(store.ref.meta);
  const shortcuts = [
    ['Ctrl/⌘ K', 'shortcut.search'], ['/', 'shortcut.search'], ['E', 'shortcut.explore'], ['S', 'shortcut.status'],
    ['C', 'shortcut.scratch'], ['H', 'shortcut.heat'], ['G', 'shortcut.globe'], ['P', 'shortcut.poster'], ['T', 'shortcut.terrain'], ['Space', 'shortcut.replay'],
    ['Ctrl/⌘ Z', 'shortcut.undo'], ['Esc', 'shortcut.close'],
  ];
</script>

<header class="panel-head"><h1>{t('about.title')}</h1></header>
<div class="about">
  <p>{t('about.lead')}</p>
  <p class="muted small">{t('about.version', { v: String((store.info as { version?: string }).version ?? '') })}</p>
  <h2>{t('about.privacy')}</h2>
  <p>{t('about.privacyText')}</p>
  <h2>{t('about.shortcuts')}</h2>
  <dl class="facts">{#each shortcuts as [k, l]}<dt><kbd>{k}</kbd></dt><dd>{t(l)}</dd>{/each}</dl>
  <h2>{t('about.data')}</h2>
  <dl class="facts">
    {#each Object.entries(meta) as [k, v]}<dt>{k.replaceAll('_', ' ')}</dt><dd>{v}</dd>{/each}
  </dl>
  <h2>{t('about.licenses')}</h2>
  <pre class="licenses">{attribution || t('about.noLicenses')}</pre>
</div>
