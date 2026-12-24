#!/usr/bin/env node
// Planning, insights, photos, history, studio, trash and merge. Runs after smoke.mjs or on an empty database.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fixture, SHOTS, start } from './harness.mjs';

const { page, step, shot, ready, axe, finish } = await start();
const nav = (name) => page.getByRole('button', { name, exact: true }).click();
const open = (id) => page.getByTestId(id).evaluate((d) => (d.open = true));
const count = (sql) => page.evaluate(async (q) => Object.values((await window.__atlas.bridge.select(q))[0])[0], sql);
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };

await ready();
await page.evaluate(async () => {
  const { store } = window.__atlas;
  await store.setSetting('onboarded', true);
  await store.setSetting('home', { name: 'Delhi', lat: 28.61, lon: 77.21 });
  await store.setSetting('theme', 'light');
  await store.setSetting('mode', 'explore');
});

let tripId;
await step('trip shows time zones and nearby wishlist places', async () => {
  tripId = await page.evaluate(async () => {
    const { repo, tripsRepo, store } = window.__atlas;
    const lw = store.locatedWith();
    const add = async (q, extra = {}) => {
      const [c] = await repo.searchCities(q, 1);
      return repo.createPlace({ type: 'town', name: c.name, lat: c.lat, lon: c.lon, ref_kind: 'city', ref_id: String(c.geonameid), country_iso2: c.country_iso2, ...extra }, lw);
    };
    const delhi = await add('New Delhi');
    const tokyo = await add('Tokyo');
    await add('Yokohama', { wishlist: true, priority: 'high' });
    const id = await tripsRepo.createTrip('Spring in Japan', 'planned');
    await tripsRepo.updateTrip(id, { start_date: '2027-04-01', end_date: '2027-04-10' });
    await tripsRepo.addStops(id, [delhi, tokyo]);
    await new Promise((r) => setTimeout(r, 400));
    store.focusTripId = id;
    store.screen = 'trips';
    return id;
  });
  await page.getByTestId('nearby-wishes').getByText('Yokohama').waitFor();
  await page.getByTestId('zone-steps').getByText('+3:30 h').waitFor({ state: 'attached' });
  await page.getByTestId('nearby-wishes').getByRole('button', { name: 'Add stop' }).click();
  await page.locator('.stops .n').nth(2).waitFor();
  await page.getByTestId('nearby-wishes').waitFor({ state: 'detached' });
});

await step('packing list: template twice adds nothing new, items tick off', async () => {
  await open('packing');
  await page.getByTestId('pack-template').selectOption('trek');
  await page.getByText('29 items added').waitFor();
  await page.getByTestId('pack-template').selectOption('trek');
  await page.getByText('0 items added').waitFor();
  await page.getByTestId('packing').getByText('Hiking boots').click();
  await page.getByText('1 of 29 packed').waitFor();
});

await step('budget converts with typed rates and warns about missing ones', async () => {
  await open('budget');
  await page.getByTestId('budget-base').fill('inr');
  await page.getByRole('button', { name: 'Start budget' }).click();
  await page.getByTestId('budget-planned').fill('50000');
  await page.getByTestId('budget-planned').press('Tab');
  const add = async (amount, cur) => {
    await page.getByTestId('ex-amount').fill(amount);
    await page.getByTestId('ex-currency').fill(cur);
    await page.getByTestId('ex-add').click();
  };
  await add('1000', '');
  await page.getByTestId('budget-summary').waitFor();
  await add('2000', 'JPY');
  await page.getByText('1 expense is not in the total: add a rate for JPY.').waitFor();
  await page.getByTestId('rate-JPY').fill('0.5');
  await page.getByTestId('rate-JPY').press('Tab');
  await page.getByTestId('budget-summary').getByText('₹2,000').waitFor();
  await page.getByTestId('budget-summary').getByText('₹48,000').waitFor();
  await page.getByTestId('budget-summary').getByText('₹200.00').waitFor();
  await page.getByTestId('budget').scrollIntoViewIfNeeded();
  await shot('20-trip-tools');
});

await step('itinerary exports as a page and a calendar', async () => {
  const get = async (id) => {
    await page.locator('details', { has: page.getByTestId(id) }).evaluate((d) => (d.open = true));
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]);
    return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
  };
  const ics = await get('export-ics');
  eq(ics.name, 'Spring in Japan.ics', 'file name');
  if (!ics.text.includes('DTEND;VALUE=DATE:20270411')) throw new Error('calendar end date is wrong');
  const html = await get('export-html');
  for (const s of ['Tokyo', 'Hiking boots', '☑']) if (!html.text.includes(s)) throw new Error(`itinerary lacks ${s}`);
});

await step('itinerary exports as a PDF that other programs can read, Devanagari included', async () => {
  await page.evaluate(async (id) => {
    const { store, tripsRepo } = window.__atlas;
    const st = store.stopsByTrip.get(id);
    await tripsRepo.updateTrip(id, { notes: `Visas first (see folder).\nहिमालय की यात्रा: पहाड़ों में ठंड रहती है।\n${'A long note that has to wrap over several lines and pages. '.repeat(90)}` });
    await tripsRepo.updateStop(st[0].id, { notes: '東京 مرحبا Ελλάδα' });
  }, tripId);
  await page.waitForTimeout(600);
  await page.locator('details', { has: page.getByTestId('export-pdf') }).evaluate((d) => (d.open = true));
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-pdf').click()]);
  eq(d.suggestedFilename(), 'Spring in Japan.pdf', 'file name');
  const f = `${SHOTS}/itinerary.pdf`;
  await d.saveAs(f);
  const tool = (cmd, ...args) => { try { return execFileSync(cmd, args, { encoding: 'utf8' }); } catch (e) { if (e.code === 'ENOENT') { console.log(`(${cmd} not installed)`); return null; } throw e; } };
  const check = tool('qpdf', '--check', f);
  if (check !== null && !/No syntax or stream encoding errors/.test(check)) throw new Error(check);
  const text = tool('pdftotext', '-layout', f, '-');
  if (text !== null) for (const x of ['Spring in Japan', 'Tokyo', 'Visas first (see folder).', 'Page 2 of', 'Hiking boots']) if (!text.includes(x)) throw new Error(`PDF text lacks ${x}`);
  if (readFileSync(f).length > 6e6) throw new Error('PDF is needlessly large');
});

await step('place card shows typical weather and offers the good months', async () => {
  const id = await page.evaluate(() => { const { store } = window.__atlas; const p = store.livePlaces.find((x) => x.name === 'New Delhi'); store.selection = { kind: 'place', id: p.id }; return p.id; });
  const c = page.getByTestId('climate');
  await c.waitFor();
  eq(await c.locator('svg g').count(), 12, 'months');
  await c.getByTestId('use-months').click();
  await page.waitForFunction((x) => (window.__atlas.store.placeById.get(x).best_months ?? '').split(',').length >= 5, id);
  const m = await page.evaluate((x) => window.__atlas.store.placeById.get(x).best_months.split(',').map(Number), id);
  if (!m.includes(1) || m.includes(6)) throw new Error(`best months for Delhi: ${m}`);
  await c.getByTestId('use-months').waitFor({ state: 'detached' });
  await shot('27-climate');
});

await step('a trip warns about the monsoon', async () => {
  const w = await page.evaluate(async () => {
    const { repo, tripsRepo, store } = window.__atlas;
    const [c] = await repo.searchCities('Mumbai', 1);
    const p = await repo.createPlace({ type: 'town', name: c.name, lat: c.lat, lon: c.lon, ref_kind: 'city', ref_id: String(c.geonameid), country_iso2: 'IN' }, store.locatedWith());
    const id = await tripsRepo.createTrip('Monsoon', 'planned');
    await tripsRepo.updateTrip(id, { start_date: '2027-07-01', end_date: '2027-07-03' });
    await tripsRepo.addStops(id, [p]);
    store.focusTripId = id;
    store.screen = 'trips';
    return id;
  });
  await page.getByTestId('weather-hint').getByText('Mumbai is usually very wet in July').waitFor();
  await page.evaluate((x) => { window.__atlas.store.focusTripId = x; }, tripId);
});

await step('districts: looked up for every place, shaded, counted and clickable', async () => {
  if (!(await page.evaluate(() => !!window.__atlas.store.districtTotals))) return console.log('(no district data in this build)');
  await page.waitForFunction(() => { const { store } = window.__atlas; const p = store.livePlaces.find((x) => x.name === 'Mumbai'); return p && store.districtOf.get(p.id)?.name.startsWith('Mumbai'); });
  await page.evaluate(async () => {
    const { store, repo } = window.__atlas;
    const p = store.livePlaces.find((x) => x.name === 'Mumbai');
    await repo.createVisit(p.id, { start_date: '2024-02-03', end_date: null, date_precision: 'day', notes: null, rating: null, companions: [] });
    store.selection = null;
    store.screen = 'map';
    window.__atlas.map().jumpTo({ center: [73.6, 19.4], zoom: 6.5 });
  });
  await page.keyboard.press('d');
  await page.waitForFunction(() => { const m = window.__atlas.map(); return m.getLayer('district-fill') && m.areTilesLoaded() && m.queryRenderedFeatures({ layers: ['district-fill'] }).some((f) => f.state.status === 'visited'); });
  await shot('28-districts');
  // Click inside Pune district, away from any pin.
  const at = await page.evaluate(() => { const m = window.__atlas.map(); const q = m.project([74.1, 18.45]); const r = m.getCanvas().getBoundingClientRect(); return [r.left + q.x, r.top + q.y]; });
  await page.mouse.click(...at);
  await page.getByTestId('picked-district').getByText('Pune').waitFor();
  await page.getByText(/^1 of 3\d districts visited$/).waitFor();
  await page.getByTestId('show-districts').click();
  await page.locator('.card li', { hasText: 'Nagpur' }).first().waitFor();
  // Moving the place moves its district.
  await page.evaluate(async () => { const { store, repo } = window.__atlas; const p = store.livePlaces.find((x) => x.name === 'Mumbai'); await repo.updatePlace(p.id, { lat: 18.52, lon: 73.86 }); });
  await page.waitForFunction(() => { const { store } = window.__atlas; return store.districtOf.get(store.livePlaces.find((x) => x.name === 'Mumbai').id)?.name === 'Pune'; });
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
});

await step('search goes to any screen, trip or theme from the keyboard', async () => {
  await page.keyboard.press('Control+k');
  await page.getByTestId('search-input').fill('spring in');
  await page.locator('.palette li', { hasText: 'Spring in Japan' }).waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction((id) => window.__atlas.store.screen === 'trips' && window.__atlas.store.focusTripId === id, tripId);
  await page.keyboard.press('Control+k');
  await page.waitForFunction(() => document.querySelectorAll('.palette li').length > 20);
  for (let i = 0; i < 24; i++) await page.keyboard.press('ArrowDown');
  const seen = await page.evaluate(() => { const a = document.querySelector('.palette li.active').getBoundingClientRect(); const l = document.querySelector('.palette ul').getBoundingClientRect(); return a.top >= l.top - 1 && a.bottom <= l.bottom + 1; });
  if (!seen) throw new Error('the highlighted row scrolled out of sight');
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await page.getByTestId('shortcuts').waitFor();
  await page.keyboard.press('Escape');
  await page.getByTestId('shortcuts').waitFor({ state: 'detached' });
});

await step('photos become visits with previews, and are never added twice', async () => {
  await nav('Settings');
  const files = ['photo-agra-1.jpg', 'photo-agra-2.jpg', 'photo-sydney.jpg', 'photo-nogps.jpg'].map(fixture);
  await page.getByTestId('photos-input').setInputFiles(files);
  await page.getByText('2 visits found').waitFor();
  await page.getByText('1 photo has no location.').waitFor();
  await page.getByTestId('photos-save').click();
  await page.getByText('Added 2 visits, 2 new places and 3 photos.').waitFor();
  eq(await count("SELECT end_date FROM visits WHERE start_date = '2024-02-10'"), '2024-02-11', 'Agra visit end');
  await page.getByTestId('photos-input').setInputFiles(files);
  await page.getByText('0 visits found').waitFor();
  await page.getByText('3 are already in Atlas').waitFor();
  await page.waitForFunction(() => window.__atlas.store.photos.length > 0);
  await page.evaluate(() => { const s = window.__atlas.store; s.selection = { kind: 'place', id: s.photos[0].place_id }; });
  await page.getByTestId('photo-grid').locator('button').first().click();
  await page.locator('.photo-view img').waitFor();
  await page.getByTestId('photo-grid').scrollIntoViewIfNeeded();
  await shot('21-photos');
});

await step('photos can be added to a place by hand, and removal can be undone', async () => {
  await page.getByTestId('place-photos').setInputFiles([fixture('photo-nogps.jpg')]);
  await page.getByText('1 photos added').waitFor();
  const n = await count('SELECT count(*) FROM photos WHERE deleted_at IS NULL');
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await page.getByText('Photo removed from Atlas').waitFor();
  eq(await count('SELECT count(*) FROM photos WHERE deleted_at IS NULL'), n - 1, 'photos after removal');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  eq(await count('SELECT count(*) FROM photos WHERE deleted_at IS NULL'), n, 'photos after undo');
});

await step('Google Timeline import skips home and short stops', async () => {
  await nav('Settings');
  await page.getByTestId('takeout-input').setInputFiles(fixture('Timeline.json'));
  await page.getByText('2 visits found').waitFor();
  await page.getByTestId('takeout-save').click();
  await page.getByText('Imported 2 places and 2 visits').waitFor();
  await page.getByTestId('takeout-input').setInputFiles(fixture('Timeline.json'));
  await page.getByText('0 visits found, 2 already in Atlas').waitFor();
});

await step('best months are kept and clash with trip dates', async () => {
  await page.evaluate(() => { const s = window.__atlas.store; s.selection = { kind: 'place', id: s.livePlaces.find((p) => p.name === 'Tokyo').id }; });
  await page.getByRole('button', { name: 'October', exact: true }).click();
  await page.locator('.months button.on').waitFor();
  await page.getByText(/there now \(UTC\+9\)/).waitFor();
  await page.evaluate((id) => { const s = window.__atlas.store; s.selection = null; s.focusTripId = id; s.screen = 'trips'; }, tripId);
  await page.getByText('Tokyo: these dates are outside the months you marked as best.').waitFor();
});

await step('text typed just before pressing Escape is kept', async () => {
  const id = await page.evaluate(() => { const s = window.__atlas.store; const x = s.livePlaces.find((p) => p.name === 'Tokyo').id; s.selection = { kind: 'place', id: x }; return x; });
  await page.getByTestId('place-card').getByLabel('Notes').fill('Ramen near the station');
  await page.keyboard.press('Escape');
  await page.getByTestId('place-card').waitFor({ state: 'detached' });
  await page.evaluate((t) => { const s = window.__atlas.store; s.focusTripId = t; s.screen = 'trips'; }, tripId);
  await page.getByTestId('trip-detail').waitFor();
  await page.locator('.panel').getByLabel('Notes', { exact: true }).fill('Bring cash');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  eq(await page.evaluate(async ([p, t]) => { const b = window.__atlas.bridge; return [(await b.select('SELECT notes FROM places WHERE id = ?1', [p]))[0].notes, (await b.select('SELECT notes FROM trips WHERE id = ?1', [t]))[0].notes]; }, [id, tripId]), ['Ramen near the station', 'Bring cash'], 'saved notes');
});

await step('notes are saved even when the panel closes under the cursor, and typing survives a refresh', async () => {
  const note = (table, id) => page.evaluate(async ([t, i]) => (await window.__atlas.bridge.select(`SELECT notes FROM ${t} WHERE id = ?1`, [i]))[0].notes, [table, id]);
  await page.evaluate((id) => { const { store } = window.__atlas; store.selection = null; store.screen = 'trips'; store.focusTripId = id; }, tripId);
  // Saved, then typed again before the slow refresh of the first save arrives.
  await page.locator('.panel textarea').last().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('first');
  await page.keyboard.press('Tab');
  await page.locator('.panel textarea').last().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('typed, then closed');
  await page.evaluate(() => window.__atlas.store.reload(new Set(['trips', 'places'])));
  await page.waitForTimeout(300);
  // As in web views that say nothing when a focused field goes away.
  await page.evaluate(() => { for (const x of ['blur', 'change']) addEventListener(x, (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true); window.__atlas.store.focusTripId = null; });
  await page.waitForTimeout(1500);
  eq(await note('trips', tripId), 'typed, then closed', 'trip note');
  const pid = await page.evaluate(() => { const { store } = window.__atlas; store.selection = { kind: 'place', id: store.livePlaces[0].id }; return store.livePlaces[0].id; });
  const box = page.getByTestId('place-card').locator('textarea');
  await box.fill('half a sentence');
  await page.evaluate(() => window.__atlas.store.reload(new Set(['places'])));
  await page.waitForTimeout(300);
  eq(await box.inputValue(), 'half a sentence', 'text being typed');
  await page.evaluate(() => { window.__atlas.store.selection = null; });
  await page.waitForTimeout(1500);
  eq(await note('places', pid), 'half a sentence', 'place note');
  await page.reload();
  await page.waitForSelector('[data-testid=map][data-ready=true]');
});

await step('insights: on this day, review, goals, gaps and companions', async () => {
  await page.evaluate(async () => {
    const { repo, store } = window.__atlas;
    const d = new Date();
    const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const p = store.livePlaces.find((x) => x.name === 'Tokyo');
    await repo.createVisit(p.id, { start_date: `${d.getFullYear() - 3}-${md === '02-29' ? '02-28' : md}`, end_date: null, date_precision: 'day', notes: null, rating: 5, companions: ['Asha'] });
  });
  await nav('Insights');
  await page.getByTestId('on-this-day').getByText('3 years ago').waitFor();
  await page.getByTestId('review-year').selectOption('2023');
  await page.getByTestId('insights').getByText('new countries', { exact: true }).waitFor();
  await page.getByTestId('goal-metric').selectOption('visits');
  await page.getByTestId('goal-target').fill('2');
  await page.getByTestId('goal-add').click();
  await page.getByTestId('goals').getByText('Reached').waitFor();
  await page.getByTestId('companions').getByText('Asha').waitFor();
  await page.getByTestId('gaps').getByText('regions left').first().waitFor();
  await shot('22-insights');
});

await step('poster renders the world and one country, and saves as PNG and SVG', async () => {
  await nav('Create');
  await page.getByTestId('poster-preview').locator('img').waitFor();
  await page.getByTestId('poster-preview').locator('img').evaluate((i) => i.decode());
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('poster-png').click()]);
  const b = readFileSync(await png.path());
  eq([b.readUInt32BE(16), b.readUInt32BE(20)], [5052, 3573], 'PNG size');
  const [svg] = await Promise.all([page.waitForEvent('download'), page.getByTestId('poster-svg').click()]);
  const s = readFileSync(await svg.path(), 'utf8');
  if (/NaN|undefined/.test(s)) throw new Error('poster SVG has broken numbers');
  await shot('23-poster-world');
  await page.getByTestId('poster-area').selectOption({ label: 'India' });
  await page.getByTestId('poster-format').selectOption('portrait');
  await page.waitForTimeout(500);
  await shot('24-poster-india');
});

await step('replay video records and saves', async () => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.getByTestId('record-video').click()]);
  const file = await d.path();
  const size = readFileSync(file).length;
  if (process.env.KEEP_VIDEO) await d.saveAs(process.env.KEEP_VIDEO);
  if (size < 50_000) throw new Error(`video is only ${size} bytes`);
  await page.keyboard.press('Escape');
});

await step('trek planner splits days and compares two treks', async () => {
  await nav('Treks');
  if (await page.getByTestId('trek-detail').isVisible()) await page.getByRole('button', { name: /All treks/ }).click();
  for (let i = 0; i < 2; i++) {
    const gpx = readFileSync(fixture('kilimanjaro.gpx'), 'utf8').replace('Marangu route', `Planner ${i}`);
    await page.getByTestId('gpx-input').setInputFiles({ name: `p${i}.gpx`, mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) });
    await page.getByTestId('trek-detail').waitFor();
    if (i === 0) await page.getByRole('button', { name: /All treks/ }).click();
  }
  await open('stage-planner');
  if ((await page.getByTestId('stage-planner').locator('tbody tr').count()) < 2) throw new Error('expected several days');
  await page.getByTestId('stage-planner').getByText(/sleeping .* higher|Add a rest day/).first().waitFor();
  await open('trek-compare');
  await page.getByTestId('trek-compare').locator('select').selectOption({ label: 'Planner 0' });
  await page.locator('.compare .b').waitFor();
  await page.getByTestId('stage-planner').scrollIntoViewIfNeeded();
  await shot('25-trek-planner');
});

await step('trash: a trek comes back whole, and emptying it leaves no broken links', async () => {
  const r = await page.evaluate(async () => {
    const { repo, tripsRepo, bridge, store } = window.__atlas;
    // Real map data makes redraws slower, so wait for the change itself rather than a fixed time.
    const wait = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((x) => setTimeout(x, 100)); return ok(); };
    const trek = store.liveTreks[0];
    await repo.deletePlace(trek.place_id);
    const gone = await wait(() => !store.liveTreks.some((x) => x.id === trek.id));
    await repo.restorePlace(trek.place_id);
    const back = await wait(() => store.liveTreks.some((x) => x.id === trek.id));
    // Delete a place used in a trip, a trek with a file, and a trip with packing and expenses; then purge.
    await repo.deletePlace(trek.place_id);
    const trip = store.liveTrips.find((x) => x.name === 'Spring in Japan');
    await repo.deletePlace(store.livePlaces.find((p) => p.name === 'Yokohama').id);
    const kept = (await bridge.select("SELECT count(*) AS n FROM trip_stops WHERE deleted_at IS NULL"))[0].n;
    await repo.purgeTrash();
    const stopsAfter = (await bridge.select("SELECT count(*) AS n FROM trip_stops WHERE deleted_at IS NULL"))[0].n;
    await tripsRepo.deleteTrip(trip.id);
    await repo.purgeTrash();
    return {
      gone, back, kept, stopsAfter,
      fk: (await bridge.select('PRAGMA foreign_key_check')).length,
      files: (await bridge.select('SELECT count(*) AS n FROM trek_files WHERE trek_id = ?1', [trek.id]))[0].n,
      items: (await bridge.select('SELECT count(*) AS n FROM trip_items WHERE trip_id = ?1', [trip.id]))[0].n,
    };
  });
  eq({ ...r, stopsAfter: r.stopsAfter === r.kept }, { gone: true, back: true, kept: r.kept, stopsAfter: true, fk: 0, files: 0, items: 0 }, 'trash');
});

await step('export carries everything but the backup passphrase, and survives wipe and import', async () => {
  const r = await page.evaluate(async () => {
    const { repo, bridge, store } = window.__atlas;
    await store.setSetting('backup', { ...store.settings.backup, pass: 'correct horse' });
    const before = await repo.exportAll();
    const leaked = JSON.stringify(before).includes('correct horse');
    const user = (await bridge.select("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).map((x) => x.name);
    const uncovered = user.filter((n) => !(n in before) && !['schema_migrations', 'place_district_cache', 'achievements_unlocked', 'attachments', 'activity_log'].includes(n));
    const again = await repo.importAll(before);
    await bridge.batch([{ sql: 'PRAGMA defer_foreign_keys = ON' }, ...user.filter((n) => !['schema_migrations', 'settings'].includes(n)).map((n) => ({ sql: `DELETE FROM ${n}` }))]);
    await repo.importAll(before);
    const after = await repo.exportAll();
    const diff = Object.keys(before).filter((k) => !['exported_at', 'settings'].includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    return { leaked, uncovered, addedAgain: again.added, diff, treks: before.treks.length, photos: before.photos.length };
  });
  eq([r.leaked, r.uncovered, r.addedAgain, r.diff], [false, [], 0, []], 'round trip');
  if (!r.treks || !r.photos) throw new Error('nothing to round-trip');
});

await step("a friend's file merges without duplicates", async () => {
  const r = await page.evaluate(async () => {
    const { repo, bridge } = window.__atlas;
    const mine = await repo.exportAll();
    // The same history under different ids, as another person's app would write it.
    const ids = new Map();
    const re = (s) => { if (!ids.has(s)) ids.set(s, crypto.randomUUID()); return ids.get(s); };
    const theirs = JSON.parse(JSON.stringify(mine), (k, v) => (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(v) ? re(v) : v));
    theirs.companions.push({ id: 'new-friend', name: 'Someone New', created_at: 't', updated_at: 't', deleted_at: null });
    const n = async (t) => (await bridge.select(`SELECT count(*) AS n FROM ${t}`))[0].n;
    const a = [await n('places'), await n('visits'), await n('companions'), await n('photos')];
    await repo.importAll(theirs);
    return { a, b: [await n('places'), await n('visits'), await n('companions'), await n('photos')], treks: mine.treks.length, fk: (await bridge.select('PRAGMA foreign_key_check')).length };
  });
  eq(r.fk, 0, 'broken links');
  // Treks are recordings, so another person's copy stays separate, with its place and visit.
  eq(r.b, [r.a[0] + r.treks, r.a[1] + r.treks, r.a[2] + 1, r.a[3]], 'counts after merging');
});

await step('accessibility of the new screens, with every section open', async () => {
  await page.evaluate(async () => {
    const { tripsRepo, planRepo, store } = window.__atlas;
    const id = await tripsRepo.createTrip('Axe trip', 'planned');
    await tripsRepo.addStops(id, store.livePlaces.filter((p) => p.type === 'town').slice(0, 3).map((p) => p.id));
    await planRepo.addItems(id, [{ category: 'documents', name: 'Passport', qty: 1 }]);
    await planRepo.saveBudget(id, { base: 'INR', planned: 10, rates: {} });
    await planRepo.addExpense({ trip_id: id, amount: 100, currency: 'USD', category: 'food', note: null, date: null });
    store.focusTripId = id;
    store.selection = { kind: 'place', id: store.photos[0].place_id };
  });
  for (const theme of ['light', 'dark', 'high-contrast', 'vintage', 'minimal']) {
    await page.evaluate((t) => window.__atlas.store.setSetting('theme', t), theme);
    await page.waitForTimeout(300);
    await axe(['Insights', 'Create', 'Trips', 'Treks', 'Settings', 'Trash']);
  }
});

await step('works at a small window and at 140% text size', async () => {
  await page.evaluate(() => window.__atlas.store.setSetting('uiScale', 1.4));
  await page.setViewportSize({ width: 1024, height: 640 });
  await nav('Insights');
  await page.waitForTimeout(400);
  await shot('26-small-window');
  await page.evaluate(() => { const { store } = window.__atlas; store.selection = { kind: 'place', id: store.livePlaces[0].id }; });
  await nav('Stats');
  await page.getByTestId('stats').getByRole('heading').first().waitFor({ state: 'visible' });
  if (await page.getByTestId('place-card').count()) throw new Error('the card still covers the panel that was asked for');
  const over = await page.evaluate(() => [...document.querySelectorAll('.panel')].map((e) => e.scrollWidth - e.clientWidth));
  if (over.some((x) => x > 2)) throw new Error(`panel overflows sideways by ${over} px`);
  await page.evaluate(() => window.__atlas.store.setSetting('uiScale', 1));
});

await finish();
