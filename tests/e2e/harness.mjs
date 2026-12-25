// Shared browser setup: offline guard, console-error capture, steps and screenshots.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';

export const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
export const SHOTS = process.env.SHOTS ?? 'test-results';
mkdirSync(SHOTS, { recursive: true });
export const fixture = (n) => new URL(`../fixtures/${n}`, import.meta.url).pathname;

export async function start({ width = 1400, height = 880 } = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, ...(process.env.MOBILE ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) }) // MOBILE=1: a phone, with touch and no mouse;
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  // THROTTLE=4 makes this computer behave like one four times slower.
  if (process.env.THROTTLE) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
  const external = [];
  const open = new Set();
  page.on('request', (r) => open.add(r));
  for (const ev of ['requestfinished', 'requestfailed']) page.on(ev, (r) => open.delete(r));
  const errors = [];
  let failed = false;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['data:', 'blob:'].includes(u.protocol)) external.push(r.url());
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(/Failed to load/.test(m.text()) ? `${m.text()} ${m.location().url}` : m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.stack ?? e}`));
  // No elevation data at sea: the contour builder needs a plain 404 there (crates/atlas-core/src/assets.rs).
  page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 404 && r.url().includes('/demc/'))) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  return {
    page,
    shot: (n) => page.screenshot({ path: `${SHOTS}/${n}.png` }),
    async step(name, fn) {
      process.stdout.write(`- ${name} … `);
      const t0 = Date.now();
      try {
        await fn();
        console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      } catch (e) {
        failed = true;
        console.log('FAILED');
        console.error(e);
        await page.screenshot({ path: `${SHOTS}/failure-${name.replace(/\W+/g, '-').slice(0, 40)}.png` });
      }
    },
    async ready() {
      for (let i = 0; i < 30; i++) {
        try {
          if ((await fetch(BASE)).ok) break;
        } catch { /* still starting */ }
        await new Promise((r) => setTimeout(r, 500));
      }
      await page.goto(BASE);
      try {
        await page.waitForSelector('[data-testid=map][data-ready=true]', { timeout: 60000 });
      } catch (e) {
        await page.screenshot({ path: `${SHOTS}/failure-start.png` }).catch(() => {});
        const state = await page.evaluate(() => ({ store: { ready: window.__atlas?.store.ready, error: window.__atlas?.store.error }, visible: document.visibilityState, canvas: !!document.querySelector('canvas'), notes: document.body.innerText.slice(0, 300) })).catch((x) => String(x));
        console.error('start stalled:', JSON.stringify(state), errors.slice(0, 5), 'unanswered:', [...open].map((r) => `${r.url()} ${(r.postData() ?? '').slice(0, 120)}`));
        throw e;
      }
    },
    /** Accessibility check of the rail screens named, or of whatever is open now (a label). */
    async axe(screens) {
      const src = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
      const bad = [];
      for (const s of [screens].flat()) {
        if (Array.isArray(screens)) await page.getByRole('button', { name: s, exact: true }).click();
        await page.waitForTimeout(300);
        await page.locator('.panel details').evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
        await page.evaluate(src);
        const res = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target}`));
        if (res.length) bad.push(`${s}: ${res.join(' | ')}`);
      }
      if (bad.length) throw new Error(bad.join('\n'));
    },
    /** Unexpected console errors fail the run; missing optional build files do not. */
    async finish() {
      const real = errors.filter((e) => !/WebGL|GPU|swiftshader|TERRAIN\.txt|status of 404/i.test(e));
      if (external.length) console.error(`Offline guard: external requests made:\n  ${external.join('\n  ')}`);
      if (real.length) console.error(`Console errors:\n  ${real.slice(0, 10).join('\n  ')}`);
      console.log(external.length ? 'Offline guard FAILED' : 'Offline guard passed: no external requests');
      if (failed || external.length || real.length) process.exitCode = 1;
      await browser.close();
    },
  };
}
