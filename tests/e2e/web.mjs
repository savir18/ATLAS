// The browser-only build: opens from a static host, keeps data across reloads, and never calls out.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { serve } from './static-server.mjs';
const site = process.env.BASE ? { url: process.env.BASE, close() {} } : await serve('dist-web');
if (!process.env.BASE) process.env.BASE_OWN = '1';
process.env.BASE = site.url;
const { start, SHOTS } = await import('./harness.mjs');
const h = await start();
const { page } = h;
const flush = () => page.evaluate(() => window.__atlas.bridge.flush());

await page.addInitScript(() => addEventListener('atlas-drawn', () => (window.__drawn ??= performance.now())));
await h.step('opens with a progress screen, then the map, then the rest', async () => {
  await h.ready();
  await page.getByTestId('onboard-skip').click();
  assert.ok(await page.evaluate(() => window.__atlas.store.ref.countries.length) > 200);
  await page.waitForFunction(() => window.__drawn);
  const before = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /reference/.test(e.name) && e.startTime < window.__drawn).map((e) => [e.name.split('/').pop(), e.encodedBodySize]));
  const big = before.reduce((n, [, b]) => n + b, 0);
  assert.ok(before.length && big < 10e6, `before the map is drawn: ${JSON.stringify(before)}`);
  console.log(`  ${(big / 1e6).toFixed(1)} MB of reference data before the map is drawn`);
});
await h.step('draws the base map from byte ranges', async () => {
  await page.waitForFunction(() => { const m = window.__atlas.map(); return m.areTilesLoaded() && m.querySourceFeatures('protomaps', { sourceLayer: 'water' }).length > 0; });
  await h.shot('web-map');
});
await h.step('finds a city, adds it and a visit', async () => {
  await page.keyboard.press('/');
  await page.getByRole('dialog').getByRole('combobox').or(page.locator('.palette input')).first().fill('manali');
  await page.locator('.palette').getByText('Manali').first().click();
  await page.getByTestId('draft-visited').click();
  await page.getByTestId('place-card').waitFor();
  await flush();
});
await h.step('still there after a reload', async () => {
  await page.reload();
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  const s = await page.evaluate(() => { const { store } = window.__atlas; return { n: store.livePlaces.length, v: store.visits.length, c: store.stats.countries.visited, onboarded: store.settings.onboarded }; });
  assert.deepEqual(s, { n: 1, v: 1, c: 1, onboarded: true });
});
await h.step('rarely used data comes when it is asked for', async () => {
  const n = await page.evaluate(async () => (await window.__atlas.bridge.select("SELECT p.name FROM ref.peaks_fts f JOIN ref.peaks p ON p.rid = f.rowid WHERE peaks_fts MATCH 'kilimanjaro' LIMIT 5")).length);
  assert.ok(n > 0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await page.getByTestId('search-input').fill('bangalroe'); // misspelt
  await page.locator('.palette').getByText('Bengaluru').first().waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(async () => (await window.__atlas.bridge.select('SELECT count(*) AS n FROM place_district_cache WHERE code IS NOT NULL'))[0].n === 1, null, { timeout: 60000 });
});
await h.step('a second tab is told the atlas is already open', async () => {
  const other = await page.context().newPage();
  await other.goto(site.url);
  await other.getByRole('alert').getByText('already open').waitFor();
  await other.close();
});
await h.step('original GPX files survive storing', async () => {
  const back = await page.evaluate(async () => {
    const { bridge } = window.__atlas;
    const now = new Date().toISOString();
    const [p] = await bridge.select('SELECT id FROM places');
    await bridge.execute("INSERT INTO treks(id, place_id, name, created_at, updated_at) VALUES ('t1', ?1, 'Test', ?2, ?2)", [p.id, now]).catch((e) => { throw new Error(`trek: ${e}`); });
    await bridge.saveTrekFile('t1', 'a.gpx', 'x', '<gpx>ñ मनाली</gpx>');
    return bridge.readTrekFile('t1');
  });
  assert.equal(back, '<gpx>ñ मनाली</gpx>');
});
await h.step('a failed batch leaves nothing behind', async () => {
  const n = await page.evaluate(async () => {
    const { bridge } = window.__atlas;
    await bridge.batch([{ sql: "INSERT INTO settings(key, value) VALUES ('zz', '1')" }, { sql: 'INSERT INTO nowhere VALUES (1)' }]).catch(() => {});
    return (await bridge.select("SELECT count(*) AS n FROM settings WHERE key = 'zz'"))[0].n;
  });
  assert.equal(n, 0);
});
await h.step('sample data opens separately and can be left', async () => {
  await flush();
  await page.goto(`${site.url}?demo`);
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  await page.waitForFunction(() => window.__atlas.store.livePlaces.length > 10);
  if (await page.getByTestId('onboard-skip').isVisible()) await page.getByTestId('onboard-skip').click();
  await page.waitForTimeout(1500);
  await h.shot('web-demo');
  await page.locator('.demo-banner button').click();
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  await page.waitForFunction(() => window.__atlas.store.livePlaces.length === 1);
});
await h.step('the hologram opens from its own link', async () => {
  await page.goto('about:blank');
  await page.goto(`${site.url.replace(/#.*$/, '')}#hologram`);
  await page.waitForSelector('[data-testid=hologram][data-ready=true]', { timeout: 120000 });
  await page.getByTestId('layer-good').click();
  await page.getByTestId('good-list').getByRole('button').first().waitFor();
  await h.shot('web-hologram');
});
await h.step('Back closes one thing at a time and stays on the site', async () => {
  const back = () => page.evaluate(() => new Promise((ok) => { addEventListener('popstate', () => setTimeout(ok, 150), { once: true }); history.back(); }));
  const at = () => page.evaluate(() => { const s = window.__atlas.store; return [s.screen, !!s.focusTripId, !!s.selection, s.paletteOpen].join(); });
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  await page.evaluate(async () => { const { tripsRepo, store } = window.__atlas; const id = await tripsRepo.createTrip('There and back', 'planned'); store.screen = 'trips'; store.focusTripId = id; });
  await page.getByTestId('trip-detail').waitFor();
  await page.evaluate(() => { const s = window.__atlas.store; s.selection = { kind: 'country', iso2: 'IN' }; });
  await page.getByTestId('area-card').waitFor();
  await page.evaluate(() => (window.__atlas.store.paletteOpen = true));
  await page.getByTestId('search-input').waitFor();
  const seen = [];
  for (let i = 0; i < 4; i++) { await back(); seen.push(await at()); }
  assert.deepEqual(seen, ['trips,true,true,false', 'trips,true,false,false', 'trips,false,false,false', 'map,false,false,false']);
  assert.equal(new URL(page.url()).pathname, new URL(site.url).pathname);
  await page.goBack();
  assert.equal(page.url(), 'about:blank');
});
await h.step('opens and works without a connection', async () => {
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  // One look around with the offline helper at work, then the site disappears.
  await page.evaluate(() => { window.__atlas.store.screen = 'stats'; });
  await page.reload();
  await page.waitForSelector('[data-testid=map][data-ready=true]');
  await page.waitForFunction(() => window.__atlas.map().areTilesLoaded());
  await flush();
  await page.waitForTimeout(6000); // lets the helper finish storing
  if (process.env.BASE_OWN) site.close();
  else await page.context().setOffline(true);
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('[data-testid=map][data-ready=true]', { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__atlas.store.livePlaces.length), 1);
  await page.waitForFunction(() => { const m = window.__atlas.map(); return m.areTilesLoaded() && m.querySourceFeatures('protomaps', { sourceLayer: 'water' }).length > 0; });
  await page.evaluate(() => { window.__atlas.store.screen = 'settings'; });
  await page.getByTestId('web-device').getByText('Works without a connection').waitFor();
  await h.shot('web-offline');
});
await h.finish();
site.close();
