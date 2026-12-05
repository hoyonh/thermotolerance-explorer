// Uses the release's bundled data. Run from this repository: node tests/mobile.mjs
// THERMO_ENGINE=webkit checks Safari's engine; THERMO_MOBILE_ARTIFACTS optionally saves screenshots.
import { chromium, webkit } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { projectRoot, check, finish } from './helpers.mjs';

const engine = process.env.THERMO_ENGINE || 'chrome';
const artifacts = process.env.THERMO_MOBILE_ARTIFACTS;
if (artifacts) mkdirSync(artifacts, { recursive: true });
const server = process.env.THERMO_TEST_URL ? null : spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', path.join(projectRoot, 'dist')]);
const url = process.env.THERMO_TEST_URL || await new Promise((resolve, reject) => {
  server.stdout.on('data', (b) => { const m = /port (\d+)/.exec(String(b)); if (m) resolve(`http://127.0.0.1:${m[1]}/`); });
  server.on('error', reject); server.on('exit', (code) => reject(new Error(`Static server exited (${code})`)));
});
let browser;
const shot = async (page, name) => { if (artifacts) await page.screenshot({ path: path.join(artifacts, `${engine}_${name}.png`) }); };
const plotReady = (page) => page.waitForFunction(() => window.thermo?.glossary?.configs?.length && window.thermo.view?.ok && document.querySelector('#curve_container svg'));
const rect = (page, selector) => page.locator(selector).evaluate((e) => e.getBoundingClientRect().toJSON());
const noPageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const clippedText = (page, selector) => page.locator(selector).evaluate((svg) => {
  const box = svg.getBoundingClientRect();
  return [...svg.querySelectorAll('text')].filter((e) => {
    const r = e.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1;
  }).map((e) => e.textContent);
});
let defaultSummary;
try {
  browser = await (engine === 'webkit' ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [844, 390], [1440, 900]]) {
    const phone = width < 1000, name = `${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, acceptDownloads: true });
    try {
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url); await plotReady(page);
      const summary = await page.evaluate(() => JSON.stringify(window.thermo.view.summary));
      defaultSummary ??= summary;
      check(`${name}: numerical summaries match other screen sizes`, summary === defaultSummary);
      check(`${name}: page fits screen`, await noPageOverflow(page));
      check(`${name}: chart text fits`, (await clippedText(page, '#curve_container svg')).length === 0);
      await shot(page, `${name}_opening`);
      if (!phone) {
        check('desktop: sidebar visible and phone bar hidden', await page.locator('.filters').isVisible() && await page.locator('#filter-bar').isHidden());
        check('desktop: phone return button hidden', await page.locator('#filters-done').isHidden());
        check('desktop: chart retains original dimensions', (await rect(page, '#curve_container svg')).width === 990 && (await rect(page, '#curve_container svg')).height === 482);
        continue;
      }
      check(`${name}: filters initially collapsed`, await page.locator('.filters').isHidden());
      check(`${name}: filters button has a 44 px touch target`, (await rect(page, '#filters-toggle')).height >= 44);
      check(`${name}: sticky bar stays compact`, (await rect(page, '#filter-bar')).height <= 64);
      check(`${name}: select has a 44 px touch target and readable text`, await page.locator('#group').evaluate((e) => e.getBoundingClientRect().height >= 44 && parseFloat(getComputedStyle(e).fontSize) >= 16));
      await page.locator('#filter-summary').tap();
      check(`${name}: complete filter summary opens`, await page.locator('#selection-dialog').isVisible() && /heat exposure 2–3.5 h/.test(await page.locator('#selection-dialog').innerText()) && /standard exclusions on/.test(await page.locator('#selection-dialog').innerText()));
      await page.locator('#selection-dialog-close').tap();
      // Opening filters from further down the page must return to that position.
      await page.locator('#auc-card').scrollIntoViewIfNeeded();
      const oldScroll = await page.evaluate(() => scrollY);
      await page.locator('#filters-toggle').tap();
      check(`${name}: filters expand with accessible state`, await page.locator('.filters').isVisible() && await page.locator('#filters-toggle').getAttribute('aria-expanded') === 'true');
      check(`${name}: opening filters focuses the region without summoning a keyboard`, await page.locator('.filters').evaluate((e) => document.activeElement === e));
      await page.locator('#ms-genotype').fill('daf');
      const list = await rect(page, '.ms-list:not([hidden])');
      check(`${name}: genotype dropdown fits screen`, list.left >= 0 && list.right <= width);
      check(`${name}: search text is at least 16 px`, await page.locator('#ms-genotype').evaluate((e) => parseFloat(getComputedStyle(e).fontSize) >= 16));
      await page.locator('#ms-genotype').fill('dbl-1(nk3)');
      await page.locator('.ms-list:not([hidden]) .ms-option').filter({ hasText: /^dbl-1\(nk3\)/ }).first().tap();
      await page.waitForFunction(() => window.thermo.view.order.includes('dbl-1(nk3)'));
      check(`${name}: tapping a search result updates the plotted groups`, await page.evaluate(() => window.thermo.settings.genotype.includes('dbl-1(nk3)')));
      await page.getByRole('button', { name: 'Remove dbl-1(nk3)', exact: true }).tap();
      await page.waitForFunction(() => !window.thermo.view.order.includes('dbl-1(nk3)'));
      await page.locator('#ms-genotype').blur();
      await shot(page, `${name}_filters`);
      await page.locator('#filters-done').tap();
      check(`${name}: return button closes filters and restores figure position`, await page.locator('.filters').isHidden() && Math.abs((await page.evaluate(() => scrollY)) - oldScroll) < 2);
      check(`${name}: focus returns to filters button`, await page.locator('#filters-toggle').evaluate((e) => e === document.activeElement));
      // Select an observation by tapping the chart; the panel must remain inside the viewport.
      await page.locator('#curve_container').scrollIntoViewIfNeeded();
      const mark = page.locator('#curve_container .mark').last();
      await mark.tap();
      const card = await rect(page, '#point-card');
      check(`${name}: point details stay on screen`, await page.locator('#point-card').isVisible() && card.left >= 0 && card.right <= width && card.top >= 0 && card.bottom <= height);
      const selected = await page.evaluate(() => window.thermo.selected);
      await shot(page, `${name}_point`);
      // Address-bar height changes must not replace the chart or dismiss the selected point.
      await page.evaluate(() => { window.__mobileSvg = document.querySelector('#curve_container svg'); });
      await page.setViewportSize({ width, height: height - 20 });
      await page.waitForTimeout(300);
      check(`${name}: height-only resize preserves chart and point`, await page.evaluate(() => window.__mobileSvg === document.querySelector('#curve_container svg') && !document.querySelector('#point-card').hidden && window.thermo.selected !== null));
      await page.setViewportSize({ width, height });
      await page.locator('#point-card-close').tap();
      check(`${name}: dismissing point retains inspector selection`, await page.evaluate((id) => window.thermo.selected === id, selected));
      if (width === 390) {
        for (const [id, ext] of [['plot-svg', 'svg'], ['plot-png', 'png'], ['export-summary', 'csv']]) {
          const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`#${id}`).tap()]);
          const file = await download.path(), content = readFileSync(file);
          check(`phone: ${ext} export works`, !await download.failure() && content.length > 100);
          if (ext === 'png') check('phone: image export is a PNG', content.subarray(1, 4).toString() === 'PNG');
        }
        await page.evaluate(() => {
          window.thermo.settings.genotype = ['wild type', 'sma-9(wk55)', 'dbl-1(nk3)', 'sma-2(e502)'];
          window.thermo.syncAll(); window.thermo.update();
        });
        await page.waitForFunction(() => window.thermo.view.order.length === 4);
        await page.locator('#filter-summary').tap();
        const full = await page.locator('#selection-dialog').innerText();
        check('phone: full summary lists all four genotypes', ['wild type', 'sma-9(wk55)', 'dbl-1(nk3)', 'sma-2(e502)'].every((g) => full.includes(g)));
        await shot(page, `${name}_selection`);
        await page.locator('#selection-dialog-close').tap();
      }
      // Long real genotype names must remain readable in the legend.
      await page.evaluate(() => {
        window.thermo.settings.genotype = ['wild type', 'sma-2(e502) dpy-18(ldh102); sma-9(wk55)'];
        window.thermo.syncAll(); window.thermo.update();
      });
      await page.waitForFunction(() => window.thermo.view.order.some((g) => g.includes('dpy-18')));
      check(`${name}: long genotype legend fits`, (await clippedText(page, '#curve_container svg')).length === 0);
      await page.locator('#curve_container').scrollIntoViewIfNeeded(); await shot(page, `${name}_long_legend`);
      // The row-position question exercises multiple panels, notes and help.
      await page.locator('#filters-toggle').tap(); await page.locator('#question-row').tap();
      await page.waitForFunction(() => window.thermo.question && window.thermo.view.settings.group === 'row_position');
      await page.locator('#filters-toggle').tap();
      check(`${name}: question chart text fits`, (await clippedText(page, '#curve_container svg')).length === 0);
      check(`${name}: question has no page overflow`, await noPageOverflow(page));
      const panels = await page.locator('#curve_container svg clipPath rect').evaluateAll((nodes) => nodes.map((e) => ({ x: e.getAttribute('x'), y: e.getAttribute('y') })));
      check(`${name}: phone panels use one column, including landscape`, new Set(panels.map((r) => r.x)).size === 1 && panels.length > 1);
      await page.locator('#curve_container').scrollIntoViewIfNeeded(); await shot(page, `${name}_question`);
      await page.locator('#filters-toggle').tap();
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.waitForFunction(() => !document.body.classList.contains('filters-open'));
      check(`${name}: resizing to desktop exposes the sidebar`, await page.locator('.filters').isVisible() && await page.locator('#filter-bar').isHidden());
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => !document.querySelector('.filters').getClientRects().length);
      check(`${name}: returning to phone starts with figures`, await page.locator('#filter-bar').isVisible());
      check(`${name}: no JavaScript errors`, errors.length === 0, errors.join(' | '));
    } finally { await context.close(); }
  }
} finally { await browser?.close(); server?.kill(); }
finish(`mobile (${engine})`);
