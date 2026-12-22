<script lang="ts">
  let { data, label, color = 'var(--map-visited)', line = false }: { data: { x: string; y: number }[]; label: string; color?: string; line?: boolean } = $props();
  const W = 320;
  const H = 120;
  const pad = { l: 26, r: 6, t: 8, b: 20 };
  const max = $derived(Math.max(1, ...data.map((d) => d.y)));
  const bw = $derived(data.length ? (W - pad.l - pad.r) / data.length : 0);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const every = $derived(Math.ceil(data.length / 8));
</script>

<figure class="chart">
  <svg viewBox="0 0 {W} {H}" role="img" aria-label={label}>
    <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} class="axis" />
    <text x={pad.l - 4} y={pad.t + 8} text-anchor="end" class="tick">{max}</text>
    <text x={pad.l - 4} y={H - pad.b} text-anchor="end" class="tick">0</text>
    {#if line}
      <polyline fill="none" stroke={color} stroke-width="2" points={data.map((d, i) => `${pad.l + bw * (i + 0.5)},${y(d.y)}`).join(' ')} />
      {#each data as d, i}<circle cx={pad.l + bw * (i + 0.5)} cy={y(d.y)} r="2.5" fill={color}><title>{d.x}: {d.y}</title></circle>{/each}
    {:else}
      {#each data as d, i}
        <rect x={pad.l + bw * i + 1} y={y(d.y)} width={Math.max(1, bw - 2)} height={H - pad.b - y(d.y)} fill={color} rx="1.5"><title>{d.x}: {d.y}</title></rect>
      {/each}
    {/if}
    {#each data as d, i}
      {#if i % every === 0}<text x={pad.l + bw * (i + 0.5)} y={H - 6} text-anchor="middle" class="tick">{d.x}</text>{/if}
    {/each}
  </svg>
  <figcaption class="sr-only">{label}: {data.map((d) => `${d.x} ${d.y}`).join(', ')}</figcaption>
</figure>
