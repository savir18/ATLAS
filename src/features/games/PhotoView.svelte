<script lang="ts">
  import { photoUrl, type GamePhoto } from '../../data/gamesRepo';
  import { t } from '../../i18n';
  let { photo, hidden }: { photo: GamePhoto; hidden: boolean } = $props();

  let box = $state<HTMLDivElement>();
  let zoom = $state(1);
  let x = $state(0);
  let y = $state(0);
  let loaded = $state(false);
  let broken = $state(false);
  let drag: { px: number; py: number; x: number; y: number } | null = null;
  $effect(() => {
    void photo.id;
    zoom = 1;
    x = y = 0;
    loaded = broken = false;
  });
  /** Keeps the picture covering the frame. */
  function place(nx: number, ny: number, z: number): void {
    const r = box!.getBoundingClientRect();
    const mx = (r.width * (z - 1)) / 2;
    const my = (r.height * (z - 1)) / 2;
    zoom = z;
    x = Math.max(-mx, Math.min(mx, nx));
    y = Math.max(-my, Math.min(my, ny));
  }
  function by(f: number, cx = 0, cy = 0): void {
    const z = Math.max(1, Math.min(8, zoom * f));
    const k = z / zoom;
    place(cx - (cx - x) * k, cy - (cy - y) * k, z);
  }
  function wheel(e: WheelEvent): void {
    e.preventDefault();
    const r = box!.getBoundingClientRect();
    by(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  }
  $effect(() => {
    const b = box;
    b?.addEventListener('wheel', wheel, { passive: false });
    return () => b?.removeEventListener('wheel', wheel);
  });
</script>

<div
  class="view" class:hidden class:grab={zoom > 1} bind:this={box} role="group" aria-label={t('games.photo.title')} data-testid="game-photo" data-loaded={loaded}
  onpointerdown={(e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag = { px: e.clientX, py: e.clientY, x, y };
    box!.setPointerCapture(e.pointerId);
  }}
  onpointermove={(e) => drag && place(drag.x + e.clientX - drag.px, drag.y + e.clientY - drag.py, zoom)}
  onpointerup={() => (drag = null)} onpointercancel={() => (drag = null)}
  ondblclick={(e) => { const r = box!.getBoundingClientRect(); by(zoom > 1 ? 0.01 : 2.5, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); }}
>
  <!-- The larger file is used on 4K and high-density screens, and as soon as you zoom in. -->
  <img src={photoUrl(photo, 1920)} srcset="{photoUrl(photo, 1920)} 1920w, {photoUrl(photo, 3840)} 3840w" sizes={zoom > 1.2 ? '300vw' : '100vw'} alt={t('games.photo.alt')} draggable="false" style:transform="translate({x}px, {y}px) scale({zoom})" onload={() => (loaded = true)} onerror={() => (broken = true)} />
  {#if broken}<p class="note">{t('games.photo.broken')}</p>{:else if !loaded}<p class="note">{t('games.photo.loading')}</p>{/if}
  <div class="tools">
    <button onclick={() => by(1.6)} aria-label={t('games.zoomIn')} title={t('games.zoomIn')}>+</button>
    <button onclick={() => by(1 / 1.6)} disabled={zoom <= 1} aria-label={t('games.zoomOut')} title={t('games.zoomOut')}>−</button>
  </div>
</div>

<style>
  .view { position: absolute; inset: 0; overflow: hidden; background: #0b1116; touch-action: none; user-select: none; }
  .view.hidden { visibility: hidden; }
  .grab { cursor: grab; }
  .grab:active { cursor: grabbing; }
  img { width: 100%; height: 100%; object-fit: cover; will-change: transform; }
  .note { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; margin: 0; pointer-events: none; }
  .tools { position: absolute; left: 14px; top: 14px; display: grid; gap: 6px; }
  .tools button { width: 38px; height: 38px; justify-content: center; font-size: 1.3rem; padding: 0; }
</style>
