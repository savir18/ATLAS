<script lang="ts">
  import { store } from '../data/store.svelte';
  import { t } from '../i18n';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl';
  const list = $derived([
    [`${mod} K`, 'shortcut.search'], ['/', 'shortcut.search'], ['E', 'shortcut.explore'], ['S', 'shortcut.status'], ['C', 'shortcut.scratch'], ['H', 'shortcut.heat'],
    ['G', 'shortcut.globe'], ...(store.districtTotals ? [['D', 'shortcut.districts']] : []), ['T', 'shortcut.terrain'], ['R', 'toolbar.surprise'], ['P', 'shortcut.poster'], ['Space', 'shortcut.replay'],
    [`${mod} Z`, 'shortcut.undo'], ['Esc', 'shortcut.close'], ['?', 'shortcut.help'],
  ]);
</script>

<dl class="facts keys">{#each list as [k, l] (k)}<dt><kbd>{k}</kbd></dt><dd>{t(l)}</dd>{/each}</dl>
