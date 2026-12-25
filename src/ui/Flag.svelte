<script lang="ts">
  import { flagUrl } from '../data/flags.svelte';
  /** A country's flag, with an optional dot for what the country is to you. Decoration: the name stands beside it. */
  let { iso2, status = 'none', size = 1.9 }: { iso2: string | null | undefined; status?: string; size?: number } = $props();
  const src = $derived(flagUrl(iso2));
</script>

<span class="flag" style="--w:{size}rem">
  {#if src}<img {src} alt="" loading="lazy" decoding="async" />{/if}
  {#if status !== 'none'}<i class="dot status-{status}"></i>{/if}
</span>

<style>
  .flag { position: relative; flex: none; width: var(--w); height: calc(var(--w) * 0.7); border-radius: 4px; background: var(--panelAlt); box-shadow: 0 0 0 1px var(--border); display: inline-block; }
  img { width: 100%; height: 100%; object-fit: cover; border-radius: 4px; display: block; }
  .dot { position: absolute; right: -4px; bottom: -4px; width: 11px; height: 11px; border: 2px solid var(--panel); }
</style>
