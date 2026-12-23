#!/usr/bin/env node
// Full-scale test: a heavy traveller's 25 years, then every screen, timed. Needs an empty database.
// Usage: PLACES=5000 VISITS=30000 node tests/e2e/scale.mjs
import { start } from './harness.mjs';

const PLACES = Number(process.env.PLACES ?? 5000);
const VISITS = Number(process.env.VISITS ?? 30000);
const { page, step, shot, ready, finish } = await start();
page.setDefaultTimeout(120000);
const limits = [];
const within = (what, ms, max) => { limits.push({ what, ms: Math.round(ms), max, ok: ms <= max }); };

await ready();
await step(`create ${PLACES} places, ${VISITS} visits, 300 trips, 2,000 photos and 4,000 expenses`, async () => {
  const ms = await page.evaluate(async ([P, V]) => {
    const { repo, bridge, store } = window.__atlas;
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const cities = await bridge.select('SELECT geonameid, name, lat, lon, country_iso2 FROM ref.cities ORDER BY population DESC LIMIT ?1', [P]);
    const data = { format: 'atlas-export', version: 2, companions: [], places: [], visits: [], visit_companions: [], trips: [], trip_stops: [], trip_items: [], trip_budgets: [], trip_expenses: [], photos: [], goals: [] };
    const now = '2026-01-01T00:00:00.000Z';
    const row = { created_at: now, updated_at: now, deleted_at: null };
    for (let i = 0; i < 40; i++) data.companions.push({ id: `c${i}`, name: `Friend ${i}`, ...row });
    for (let i = 0; i < P; i++) {
      const c = cities[i % cities.length];
      const loc = await repo.locate(c.lon, c.lat);
      const again = i >= cities.length;
      data.places.push({ id: `p${i}`, type: again ? 'custom' : 'town', name: again ? `Spot ${i}` : c.name, lat: c.lat + (again ? rnd() * 0.2 : 0), lon: c.lon, ref_kind: again ? null : 'city', ref_id: again ? null : String(c.geonameid), country_iso2: c.country_iso2 ?? loc.iso2, admin1_code: loc.admin1, wishlist: rnd() < 0.1 ? 1 : 0, ...row });
    }
    for (let i = 0; i < V; i++) {
      const y = 2001 + Math.floor(rnd() * 25);
      const m = String(1 + Math.floor(rnd() * 12)).padStart(2, '0');
      const k = rnd();
      const precision = k < 0.85 ? 'day' : k < 0.93 ? 'month' : k < 0.98 ? 'year' : 'unknown';
      const d = String(1 + Math.floor(rnd() * 25)).padStart(2, '0');
      const start = precision === 'unknown' ? null : precision === 'year' ? `${y}-01-01` : precision === 'month' ? `${y}-${m}-01` : `${y}-${m}-${d}`;
      data.visits.push({ id: `v${i}`, place_id: `p${Math.floor(rnd() * P)}`, start_date: start, end_date: precision === 'day' && rnd() < 0.5 ? `${y}-${m}-${String(Math.min(28, Number(d) + 3)).padStart(2, '0')}` : null, date_precision: precision, notes: rnd() < 0.2 ? 'A note about this stay, long enough to matter.' : null, rating: rnd() < 0.4 ? 1 + Math.floor(rnd() * 5) : null, ...row });
      if (rnd() < 0.3) data.visit_companions.push({ visit_id: `v${i}`, companion_id: `c${Math.floor(rnd() * 40)}` });
    }
    for (let i = 0; i < 300; i++) {
      data.trips.push({ id: `t${i}`, name: `Trip ${i}`, status: i % 5 ? 'completed' : 'planned', start_date: `${2001 + (i % 25)}-05-01`, end_date: `${2001 + (i % 25)}-05-20`, date_precision: 'day', ...row });
      for (let k = 0; k < 8; k++) data.trip_stops.push({ id: `s${i}-${k}`, trip_id: `t${i}`, position: k, place_id: `p${Math.floor(rnd() * P)}`, ...row });
      data.trip_budgets.push({ trip_id: `t${i}`, base_currency: 'INR', planned: 1e5, rates_json: '{"USD":85}', updated_at: now });
    }
    for (let i = 0; i < 4000; i++) data.trip_expenses.push({ id: `e${i}`, trip_id: `t${i % 300}`, date: null, category: 'food', amount: 10 + i, currency: i % 3 ? 'INR' : 'USD', ...row });
    const thumb = `data:image/jpeg;base64,${'A'.repeat(40000)}`;
    for (let i = 0; i < 2000; i++) data.photos.push({ id: `ph${i}`, place_id: `p${i % 200}`, visit_id: null, file_name: `IMG_${i}.jpg`, taken_at: `2020-01-01T00:00:${String(i % 60).padStart(2, '0')}`, thumb, sha256: `h${i}`, ...row });
    const t0 = performance.now();
    const r = await repo.importAll(data);
    const took = performance.now() - t0;
    if (r.places !== P || r.dropped) throw new Error(`import kept ${JSON.stringify(r)}`);
    await store.setSetting('onboarded', true);
    await store.setSetting('home', { name: 'Delhi', lat: 28.61, lon: 77.21 });
    return took;
  }, [PLACES, VISITS]);
  within('import the whole history', ms, 30000);
});

await step('cold start with everything loaded', async () => {
  const t0 = Date.now();
  await page.goto('about:blank');
  await ready();
  within('cold start to a usable map', Date.now() - t0, 15000);
  await page.waitForTimeout(3000);
  await shot('30-scale-map');
});

await step('every screen opens promptly', async () => {
  for (const name of ['Places', 'Trips', 'Treks', 'Peaks', 'Timeline', 'Countries', 'Stats', 'Insights', 'Badges', 'Create', 'Settings', 'Map']) {
    const ms = await page.evaluate(async (n) => {
      const b = [...document.querySelectorAll('.rail-btn')].find((x) => x.getAttribute('aria-label') === n);
      const t0 = performance.now();
      b.click();
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      return performance.now() - t0;
    }, name);
    within(`open ${name}`, ms, 1500);
    await page.waitForTimeout(name === 'Create' ? 2500 : 300);
    if (name === 'Insights') await shot('31-scale-insights');
  }
});

await step('adding one visit updates everything', async () => {
  const ms = await page.evaluate(async () => {
    const { repo, store } = window.__atlas;
    const t0 = performance.now();
    const n = store.stats.visits ?? store.visits.length;
    await repo.createVisit(store.livePlaces[0].id, { start_date: '2026-01-01', end_date: null, date_precision: 'day', notes: null, rating: null, companions: [] });
    while (store.visits.length <= n && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 10));
    void store.stats;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    return performance.now() - t0;
  });
  within('add a visit, map and numbers updated', ms, 2500);
});

await step('search stays quick', async () => {
  await page.waitForTimeout(3000);
  const ms = await page.evaluate(async () => {
    const t = [];
    await window.__atlas.repo.searchCities('warm up', 12);
    for (const q of ['del', 'delhi', 'sao pau', 'xyzzyq', 'münch', 'new y', 'kyotto', "'; DROP TABLE places; --", '"*(', '日本', '    ', '%_%']) {
      const t0 = performance.now();
      await window.__atlas.repo.searchCities(q, 12);
      t.push({ q, ms: performance.now() - t0 });
    }
    return t.sort((a, b) => b.ms - a.ms);
  });
  within(`slowest city search (${ms[0].q})`, ms[0].ms, 700);
});

await step('replay runs at a watchable rate', async () => {
  await page.getByRole('button', { name: 'Timeline' }).click();
  await page.getByTestId('play-replay').click();
  await page.getByTestId('replay-play').click();
  await page.waitForTimeout(6000);
  await shot('32-scale-replay');
  await page.keyboard.press('Escape');
});

await step('export and re-import the whole file', async () => {
  const r = await page.evaluate(async () => {
    const { repo, bridge } = window.__atlas;
    let t0 = performance.now();
    const text = JSON.stringify(await repo.exportAll());
    const exp = performance.now() - t0;
    t0 = performance.now();
    const again = await repo.importAll(JSON.parse(text));
    return { exp, imp: performance.now() - t0, added: again.added, mb: text.length / 1e6, fk: (await bridge.select('PRAGMA foreign_key_check')).length, ok: (await bridge.select('PRAGMA integrity_check'))[0].integrity_check };
  });
  if (r.added || r.fk || r.ok !== 'ok') throw new Error(JSON.stringify(r));
  within(`export ${r.mb.toFixed(0)} MB`, r.exp, 15000);
  within('import it again, nothing new', r.imp, 15000);
});

await step('every place gets its district', async () => {
  if (!(await page.evaluate(() => !!window.__atlas.store.districtTotals))) return;
  const ms = await page.evaluate(async () => {
    const { bridge, store } = window.__atlas;
    while (store.districtsPending) await new Promise((r) => setTimeout(r, 50));
    await bridge.execute('DELETE FROM place_district_cache');
    store.districtOf = new Map();
    const t = performance.now();
    store.syncDistricts(0);
    await new Promise((r) => setTimeout(r, 20));
    while ((await bridge.select("SELECT count(*) AS n FROM places p WHERE lat IS NOT NULL AND type NOT IN ('country','region') AND deleted_at IS NULL AND id NOT IN (SELECT place_id FROM place_district_cache)"))[0].n) await new Promise((r) => setTimeout(r, 200));
    return Math.round(performance.now() - t);
  });
  within('look up the districts of all places', ms, 60000);
});

await step('300 rapid edits and undos leave the data as it was', async () => {
  const t0 = Date.now();
  const r = await page.evaluate(async () => {
    const { repo, bridge, store } = window.__atlas;
    const sum = async () => JSON.stringify(await bridge.select('SELECT (SELECT count(*) FROM places WHERE deleted_at IS NULL) AS p, (SELECT count(*) FROM visits WHERE deleted_at IS NULL) AS v, (SELECT count(*) FROM region_overrides) AS o'));
    const before = await sum();
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < 25; i++) {
        if (i % 3 === 0) await repo.deletePlace(store.livePlaces[(round * 25 + i) * 7].id);
        else if (i % 3 === 1) await repo.deleteVisit(store.visits[(round * 25 + i) * 11].id);
        else await repo.setOverride('country', ['IN', 'FR', 'BR', 'JP'][i % 4], ['visited', 'wishlist', null][i % 3]);
      }
      for (let i = 0; i < 25; i++) await repo.undoLast();
    }
    return { before, after: await sum() };
  });
  if (r.before !== r.after) throw new Error(`before ${r.before}, after ${r.after}`);
  within('300 edits and undos', Date.now() - t0, 60000);
});

const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.collectGarbage');
const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6;
within('memory in use after clean-up (MB)', heap, 900);
console.log('\nMeasured against limits:');
for (const l of limits) console.log(`  ${l.ok ? 'ok  ' : 'SLOW'} ${l.what}: ${l.ms} (limit ${l.max})`);
if (limits.some((l) => !l.ok)) process.exitCode = 1;
await finish();
