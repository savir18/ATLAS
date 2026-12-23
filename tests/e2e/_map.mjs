import { start } from './harness.mjs';
const tag = process.argv[2] ?? 'a'; const themes = (process.argv[3] ?? 'light,dark,vintage,minimal,high-contrast').split(',');
const { page, ready, finish } = await start(); await ready();
await page.evaluate(async () => { const { store, repo } = window.__atlas; await repo.seedDemo(store.locatedWith()); await store.setSetting('onboarded', true); await store.setSetting('spin', false); });
await page.waitForTimeout(1500); await page.evaluate(() => { window.__atlas.store.toasts = []; });
const idle = () => page.evaluate(() => new Promise((r) => { const m = window.__atlas.map(); const t = setTimeout(r, 12000); m.once('idle', () => { clearTimeout(t); r(); }); m.triggerRepaint(); }));
for (const th of themes) {
  await page.evaluate((t) => window.__atlas.store.setSetting('theme', t), th); await page.waitForTimeout(800);
  for (const [n, c, z, mode] of [['world', [40, 25], 1.9, 'explore'], ['india', [79, 21], 4.3, 'explore'], ['city', [77.6, 12.97], 8.5, 'explore'], ['status', [60, 25], 2.2, 'status'], ['scratch', [60, 25], 2.2, 'scratch'], ['heatmap', [79, 21], 3.8, 'heatmap']]) {
    if (th !== themes[0] && n === 'heatmap' && !process.argv[4]) { /* keep all */ }
    await page.evaluate(([c, z, m]) => { window.__atlas.store.setSetting('mode', m); window.__atlas.map().jumpTo({ center: c, zoom: z, pitch: 0 }); }, [c, z, mode]);
    await page.waitForTimeout(500); await idle(); await page.screenshot({ path: `/tmp/map-${tag}-${th}-${n}.png` });
  }
}
await finish();
