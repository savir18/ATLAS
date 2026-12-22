<script lang="ts">
  import { onMount } from 'svelte';
  import uPlot from 'uplot';
  import 'uplot/dist/uPlot.min.css';

  let {
    km,
    ele,
    cursorIndex = null,
    onHover,
    units = 'metric',
  }: { km: number[]; ele: (number | null)[]; cursorIndex?: number | null; onHover: (i: number | null) => void; units?: 'metric' | 'imperial' } = $props();
  let el: HTMLDivElement;
  let plot: uPlot | null = null;
  let fromChart = false;

  const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  function build(): void {
    plot?.destroy();
    const kx = units === 'imperial' ? 0.621371 : 1;
    const ky = units === 'imperial' ? 3.28084 : 1;
    const xs = km.map((v) => v * kx);
    const ys = ele.map((v) => (v === null ? null : v * ky));
    const stroke = css('--map-trek') || '#c2410c';
    const muted = css('--muted');
    const grid = css('--border');
    plot = new uPlot(
      {
        width: el.clientWidth || 320,
        height: 150,
        legend: { show: false },
        cursor: { points: { size: 8 }, drag: { x: false, y: false } },
        scales: { x: { time: false } },
        axes: [
          { stroke: muted, grid: { stroke: grid, width: 0.5 }, ticks: { show: false }, size: 26, values: (_u, v) => v.map((x) => `${Math.round(x * 10) / 10}`) },
          { stroke: muted, grid: { stroke: grid, width: 0.5 }, ticks: { show: false }, size: 46 },
        ],
        series: [{}, { stroke, width: 2, fill: stroke + '33', spanGaps: true }],
        hooks: {
          setCursor: [
            (u) => {
              fromChart = true;
              onHover(u.cursor.idx ?? null);
              fromChart = false;
            },
          ],
        },
      },
      [xs, ys as number[]],
      el,
    );
  }

  onMount(() => {
    build();
    const ro = new ResizeObserver(() => plot?.setSize({ width: el.clientWidth, height: 150 }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      plot?.destroy();
    };
  });

  $effect(() => {
    void km;
    void units;
    if (plot) build();
  });

  // Map hover moves the chart cursor.
  $effect(() => {
    const i = cursorIndex;
    if (!plot || fromChart || i === null || i < 0 || i >= km.length) return;
    const left = plot.valToPos(plot.data[0][i] as number, 'x');
    plot.setCursor({ left, top: 10 }, false);
  });
</script>

<div class="elev" bind:this={el}></div>
