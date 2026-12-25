#!/usr/bin/env node
// Smoke flow + runtime offline guard. Runs against atlas-devserver.
// Usage: BASE=http://127.0.0.1:8787 SHOTS=./test-results node tests/e2e/smoke.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const SHOTS = process.env.SHOTS ?? 'test-results';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 880 } });
const external = [];
const consoleErrors = [];
page.on('request', (r) => {
  const u = new URL(r.url());
  if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['data:', 'blob:'].includes(u.protocol)) external.push(r.url());
});
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) consoleErrors.push(`HTTP ${r.status()} ${r.url()}`); });

const step = async (name, fn) => {
  process.stdout.write(`- ${name} … `);
  await fn();
  console.log('ok');
};
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });

try {
  await step('app loads and map is ready', async () => {
    for (let i = 0; i < 30; i++) {
      try {
        if ((await fetch(BASE)).ok) break;
      } catch {
        /* server still starting */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    await page.goto(BASE);
    await page.waitForSelector('[data-testid=map][data-ready=true]', { timeout: 60000 });
  });
  await step('onboarding sets home', async () => {
    await page.getByTestId('onboarding').waitFor();
    await page.getByRole('button', { name: 'Set up' }).click();
    await page.getByTestId('home-search').fill('Delhi');
    await page.locator('.home-picker .row').first().click();
  await page.getByTestId('onboard-ticks').click();
    await page.getByTestId('onboard-done').click();
    await page.getByTestId('onboarding').waitFor({ state: 'detached' });
  });
  await shot('01-start');
  await step('search finds São Paulo without accents and adds a visit', async () => {
    await page.keyboard.press('Control+k');
    await page.getByTestId('search-input').fill('sao paulo');
    await page.locator('#palette-list li').filter({ hasText: 'São Paulo' }).filter({ hasText: 'Town or city' }).first().click();
    await page.getByTestId('draft-card').waitFor();
    await page.getByTestId('draft-visited').click();
    await page.getByTestId('place-card').waitFor();
    await page.getByText('1 visit').waitFor();
  });
  await shot('02-place-card');
  await step('typo search finds a city and adds it to the wishlist', async () => {
    await page.keyboard.press('Control+k');
    await page.getByTestId('search-input').fill('Kyotto');
    await page.locator('#palette-list li').filter({ hasText: 'Kyoto' }).filter({ hasText: 'Town or city' }).first().click();
    await page.getByRole('button', { name: 'Add to wishlist' }).click();
    await page.getByTestId('place-card').waitFor();
  });
  await step('country card shows partial status and region progress', async () => {
    await page.keyboard.press('Control+k');
    await page.getByTestId('search-input').fill('Brazil');
    await page.locator('#palette-list li').filter({ hasText: 'Brazil' }).filter({ hasText: 'Country' }).first().click();
    await page.getByTestId('area-card').getByText('Partly visited').waitFor();
    await page.getByText('1 of 27 regions visited').waitFor();
    const card = page.getByTestId('area-card');
    await card.getByText('Brazilian Real (R$, BRL)').waitFor();
    await card.getByText('Brasília').waitFor();
    await card.getByText('Portuguese').waitFor();
    await card.getByText('BR · BRA').waitFor();
    await card.getByRole('button', { name: 'Paraguay' }).waitFor();
    await card.locator('.flag img').evaluate((img) => (img.complete && img.naturalWidth > 0) || new Promise((r, j) => { img.onload = r; img.onerror = () => j(new Error('flag did not load')); }));
  });
  await page.waitForTimeout(1500);
  await shot('03-country');
  await step('stats count the country', async () => {
    await page.getByRole('button', { name: 'Stats' }).click();
    await page.getByTestId('kpi-countries').getByText('1').first().waitFor();
  });
  await shot('04-stats');
  await step('status mode and dark theme switch without errors', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('s');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.waitForTimeout(2500);
  });
  await shot('05-dark-status');
  await step('plan a trip with two stops, complete it, then undo', async () => {
    await page.getByRole('radio', { name: 'Explore' }).click();
    await page.getByRole('button', { name: 'Trips' }).click();
    await page.getByTestId('new-trip').fill('Japan and Brazil');
    await page.getByRole('button', { name: 'New trip' }).click();
    await page.getByTestId('trip-detail').waitFor();
    for (const [i, q] of ['Tokyo', 'Kyoto'].entries()) {
      await page.getByTestId('add-stop').fill(q);
      await page.locator('.add-stop .row').filter({ hasText: q }).first().click();
      await page.locator('.stops .n').nth(i).waitFor();
    }
    await page.getByTestId('complete-trip').click();
    await page.getByTestId('complete-preview').getByText('This will log 2 visits').waitFor();
    await page.getByTestId('confirm-complete').click();
    await page.getByText('Trip completed: 2 visits logged.').waitFor();
    await page.waitForTimeout(1200);
    await shot('06-trip');
    await page.keyboard.press('Control+z');
    await page.getByText('Undone: complete trip').waitFor();
  });
  await step('import a GPX trek, see its profile, and find its summit', async () => {
    await page.getByRole('button', { name: 'Treks' }).click();
    await page.getByTestId('gpx-input').setInputFiles(new URL('../fixtures/kilimanjaro.gpx', import.meta.url).pathname);
    await page.getByTestId('trek-detail').waitFor();
    await page.locator('.elev canvas').first().waitFor();
    await page.waitForTimeout(1200);
    await shot('08-trek');
    await page.getByRole('button', { name: 'Find peaks on this track' }).click();
    await page.getByText('Kilimanjaro').first().waitFor();
  });
  await step('Seven Summits shows progress after logging an ascent', async () => {
    await page.getByRole('button', { name: 'Peaks', exact: true }).click();
    await page.getByRole('button', { name: /All lists/ }).click().catch(() => {});
    await page.locator('.list .row').filter({ hasText: 'Seven Summits (Bass list)' }).click();
    await page.getByTestId('peak-progress').getByText('0 of 7 bagged').waitFor();
    await page.locator('[data-testid^=log-]').first().click();
    await page.getByTestId('save-ascent').click();
    await page.getByTestId('peak-progress').getByText('1 of 7 bagged').waitFor();
    await shot('09-peaks');
  });
  await step('timeline lists visits and the replay plays', async () => {
    await page.getByRole('button', { name: 'Timeline' }).click();
    await page.getByTestId('play-replay').click();
    await page.getByTestId('replay-bar').waitFor();
    await page.getByTestId('replay-play').click();
    await page.waitForTimeout(2500);
    await shot('07-replay');
    await page.keyboard.press('Escape');
    await page.getByTestId('replay-bar').waitFor({ state: 'detached' });
  });
  await step('globe, scratch, heatmap and vintage theme render', async () => {
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('radio', { name: 'Scratch' }).click();
    await page.waitForTimeout(1500);
    await shot('10-scratch');
    await page.getByRole('radio', { name: 'Heat' }).click();
    await page.waitForTimeout(1200);
    await shot('11-heat');
    await page.getByRole('radio', { name: 'Explore' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('radio', { name: 'Vintage' }).click();
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await page.keyboard.press('g');
    await page.waitForTimeout(2500);
    await shot('12-globe-vintage');
    await page.keyboard.press('g');
  });
  await step('badges unlock from the data entered so far', async () => {
    await page.getByRole('button', { name: 'Badges' }).click();
    await page.getByTestId('badges').locator('.badge:not(.locked)').filter({ hasText: 'First pin' }).waitFor();
    await page.getByTestId('badges').locator('.badge:not(.locked)').filter({ hasText: 'Summiteer' }).waitFor();
    await shot('14-badges');
  });
  await step('install a terrain pack and view it in 3D', async () => {
    const path = new URL('../fixtures/test-kilimanjaro.pmtiles', import.meta.url).pathname;
    const r = await page.evaluate(async (p) => (await fetch('/api/pack_install', { method: 'POST', body: JSON.stringify({ path: p }) })).status, path);
    if (r !== 200) throw new Error(`pack_install returned ${r}`);
    await page.reload();
    await page.waitForSelector('[data-testid=map][data-ready=true]', { timeout: 30000 });
    await page.keyboard.press('Control+k');
    await page.getByTestId('search-input').fill('Moshi');
    await page.locator('#palette-list li').filter({ hasText: 'Moshi' }).first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.getByTestId('terrain-panel').waitFor();
    await page.waitForTimeout(3500);
    await shot('13-terrain');
    await page.getByTestId('contours').check({ timeout: 150000 });
    await page.evaluate(() => window.__atlas.map().jumpTo({ center: [37.35, -3.08], zoom: 10.6, pitch: 45 }));
    await page.waitForFunction(() => window.__atlas.map().queryRenderedFeatures({ layers: ['contour-lines'] }).length > 3, null, { timeout: 150000 });
    await page.evaluate(() => window.__atlas.store.setSetting('units', 'imperial'));
    await page.waitForFunction(() => window.__atlas.map().queryRenderedFeatures({ layers: ['contour-lines'] }).some((f) => f.properties.ele > 9000), null, { timeout: 150000 });
    await page.evaluate(() => window.__atlas.store.setSetting('units', 'metric'));
    await page.waitForTimeout(2500);
    await shot('15-contours');
    await page.keyboard.press('t');
  });
  await step('CSV import maps columns, previews problems and imports', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByTestId('csv-input').setInputFiles(new URL('../fixtures/past-trips.csv', import.meta.url).pathname);
    await page.getByTestId('csv-summary').getByText('3 rows ready · 1 with problems (skipped) · 1 duplicates').waitFor();
    await page.getByRole('checkbox', { name: /Skip places I already have/ }).uncheck();
    await page.getByTestId('csv-run').click();
    await page.getByText(/Imported 3 places and 4 visits/).waitFor();
  });
  await step('accessibility: no serious or critical axe violations', async () => {
    const axePath = new URL('../../node_modules/axe-core/axe.min.js', import.meta.url).pathname;
    for (const screen of ['Map', 'Places', 'Trips', 'Treks', 'Peaks', 'Timeline', 'Countries', 'Stats', 'Badges', 'Settings', 'About']) {
      await page.getByRole('button', { name: screen, exact: true }).click();
      await page.addScriptTag({ path: axePath });
      const res = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: true } } })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target}`));
      if (res.length) throw new Error(`${screen}: ${res.join(' | ')}`);
    }
  });
  await step('export, wipe, import: the data comes back identical', async () => {
    const result = await page.evaluate(async () => {
      const a = window.__atlas;
      const before = await a.exportAll();
      const tables = ['visit_companions', 'visit_tags', 'place_tags', 'trip_legs', 'trip_stops', 'visits', 'trips', 'companions', 'region_overrides', 'peak_ascents', 'trek_stops', 'trek_files', 'treks', 'places'];
      await a.bridge.batch(tables.map((t) => ({ sql: `DELETE FROM ${t}` })));
      await a.importAll(before);
      const after = await a.exportAll();
      const diff = [];
      for (const k of Object.keys(before)) {
        if (k === 'exported_at' || k === 'settings') continue;
        if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) diff.push(k);
      }
      return { diff, places: before.places.length, visits: before.visits.length };
    });
    if (result.diff.length) throw new Error(`tables differ after round trip: ${result.diff.join(', ')}`);
    if (!result.places || !result.visits) throw new Error('nothing to round-trip');
  });
} catch (e) {
  await shot('failure');
  console.log('FAILED');
  console.error(e);
  process.exitCode = 1;
}

const realErrors = consoleErrors.filter((e) => !/WebGL|GPU|swiftshader|Failed to load resource.*204/i.test(e));
if (external.length) {
  console.error('Offline guard: external requests made:\n  ' + external.join('\n  '));
  process.exitCode = 1;
}
if (realErrors.length) console.warn('Console errors:\n  ' + realErrors.slice(0, 10).join('\n  '));
console.log(external.length ? 'Offline guard FAILED' : 'Offline guard passed: no external requests');
await browser.close();
