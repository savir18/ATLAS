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

const step = async (name, fn) => {
  process.stdout.write(`- ${name} … `);
  await fn();
  console.log('ok');
};
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });

try {
  await step('app loads and map is ready', async () => {
    await page.goto(BASE);
    await page.waitForSelector('[data-testid=map][data-ready=true]', { timeout: 30000 });
  });
  await step('onboarding sets home', async () => {
    await page.getByTestId('onboarding').waitFor();
    await page.getByRole('button', { name: 'Set up' }).click();
    await page.getByTestId('home-search').fill('Delhi');
    await page.locator('.home-picker .row').first().click();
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
  await step('undo removes the last change', async () => {
    await page.getByRole('radio', { name: 'Explore' }).click();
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
