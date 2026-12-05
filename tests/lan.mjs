// Run against a preview bound to the LAN, not localhost (which is treated as a secure context).
// THERMO_LAN_URL=http://192.168.x.x:8765/ node tests/lan.mjs
import { chromium, webkit } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { check, finish, projectRoot } from './helpers.mjs';
const url = process.env.THERMO_LAN_URL;
if (!url) throw new Error('Set THERMO_LAN_URL to the plain HTTP LAN preview address.');
const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'dist/data/manifest.json'), 'utf8'));
for (const [engine, type, options] of [['Chrome', chromium, { channel: 'chrome' }], ['WebKit', webkit, {}]]) {
  const browser = await type.launch(options);
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
    try {
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(() => window.thermo?.glossary?.configs?.length && window.thermo.view?.ok);
      check(`${engine}: test runs without Web Crypto`, await page.evaluate(() => !isSecureContext && !globalThis.crypto?.subtle));
      for (const entry of manifest.datasets.filter((d) => d.default)) {
        check(`${engine}: ${entry.source} defaults load with correct identity`, await page.evaluate((e) => window.thermo.files[e.source]?.sha256 === e.sha256, entry));
      }
      check(`${engine}: opening comparison contains 130 observations`, await page.evaluate(() => window.thermo.view.data.length === 130));
      check(`${engine}: no data-loading errors`, await page.locator('.toast.error').count() === 0);
      // View export and local CSV loading also hash files, independently of the manifest.
      await page.locator('#filters-toggle').tap();
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-view').tap()]);
      const savedFile = await download.path();
      const saved = JSON.parse(readFileSync(savedFile, 'utf8'));
      check(`${engine}: saved view retains dataset hashes`, saved.hash_algorithm === 'sha256' && JSON.stringify(saved).includes(manifest.datasets.find((d) => d.source === 'SKKU' && d.default).sha256));
      await page.setInputFiles('#file-SKKU', { name: 'phone-upload.csv', mimeType: 'text/csv', buffer: readFileSync(path.join(projectRoot, 'dist/data/skku_manuscript.csv')) });
      await page.waitForFunction(() => window.thermo.files.SKKU?.name === 'phone-upload.csv' && window.thermo.view?.ok);
      check(`${engine}: local CSV loads without Web Crypto`, await page.evaluate(() => window.thermo.frames.SKKU.rows.length === 4208));
      await page.setInputFiles('#restore-view', savedFile);
      check(`${engine}: view restore has no hash warning`, !/different data|do not match/i.test(await page.locator('.toasts').innerText()));
      check(`${engine}: no JavaScript errors`, errors.length === 0, errors.join(' | '));
    } finally { await context.close(); }
    const rejected = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    try {
      const page = await rejected.newPage();
      await page.route('**/data/skku_manuscript.csv', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.body()).toString('utf8') + '\n' });
      });
      await page.goto(url);
      await page.waitForFunction(() => window.thermo?.glossary?.configs?.length);
      check(`${engine}: a changed CSV is still rejected`, await page.evaluate(() => !window.thermo.files.SKKU) && /SHA-256/.test(await page.locator('.toast.error').innerText()));
      check(`${engine}: other valid dataset remains usable`, await page.evaluate(() => window.thermo.frames.JHU?.rows.length === 4041 && window.thermo.view?.ok));
    } finally { await rejected.close(); }
  } finally { await browser.close(); }
}
finish('phone over LAN HTTP');
