// Bundled-data checks. Builds a throw-away copy of dist/ with a temporary data/ folder (slices of the project CSVs,
// deleted afterwards), serves it as a plain static site (no launcher), and checks the manifest behaviour:
// empty manifest, default dataset opens on load, switching replaces it, a wrong hash is refused, a bad manifest is ignored.
// Nothing from this test is kept or published.   Run: node tests/bundled.mjs   (THERMO_ENGINE=webkit for Safari's engine)
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { projectRoot, dataDir, check, finish } from './helpers.mjs';

const engine = process.env.THERMO_ENGINE || 'chrome';
const tmp = mkdtempSync(path.join(tmpdir(), 'thermo-bundled-'));
const site = path.join(tmp, 'site'); cpSync(path.join(projectRoot, 'dist'), site, { recursive: true });
const dataOut = path.join(site, 'data');
const lines = (f) => readFileSync(path.join(dataDir, f), 'utf8').split('\n');
const sha = (t) => createHash('sha256').update(t).digest('hex');
// slices: header + rows with date <= cutoff (SKKU "approved" slice), and a smaller "manuscript" slice
const skkuAll = lines('Lithgow_SKKU_ldh.csv'); const head = skkuAll[0]; const dcol = head.replace(/^﻿/, '').split(',').indexOf('date');
const slice = (cut) => [head, ...skkuAll.slice(1).filter((l) => { const d = l.split(',')[dcol]; return d && d <= cut; })].join('\n') + '\n';
const wide = slice('2026-07-25'), narrow = slice('2026-03-01');
const jhu = readFileSync(path.join(dataDir, 'Lithgow_NEWset3_Frontiers2020_subset.csv'), 'utf8');
const files = { 'skku_narrow.csv': narrow, 'skku_wide.csv': wide, 'jhu_subset.csv': jhu };
const entry = (id, label, source, file, def = false, hash) => ({ id, label, source, file, sha256: hash ?? sha(files[file]), default: def });
const setManifest = (m) => writeFileSync(path.join(dataOut, 'manifest.json'), JSON.stringify(m));
mkdirSync(dataOut, { recursive: true });
for (const [n, t] of Object.entries(files)) writeFileSync(path.join(dataOut, n), t);
const nrows = (t) => t.trim().split('\n').length - 1;

// A plain static server with no launcher, as GitHub Pages would serve it.
const port = 8800 + Math.floor(Math.random() * 100);
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', site], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const url = `http://127.0.0.1:${port}/`;
const browser = await (engine === 'webkit' ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
const open = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/404/.test(m.text())) errs.push(m.text()); });
  await page.goto(url); await page.waitForSelector('body[data-ready=true]'); await page.waitForTimeout(700);
  return { ctx, page, errs };
};
const rowsOf = (page, src) => page.evaluate((s) => window.thermo.rows.filter((r) => r.source === s).length, src);
try {
  // 1. empty manifest: viewer unchanged
  setManifest({ manifest_version: 1, datasets: [], glossary: [] });
  let t = await open();
  check('empty manifest: bundled box hidden', await t.page.locator('#bundled-data').isHidden());
  check('empty manifest: nothing loaded', (await t.page.evaluate(() => window.thermo.rows.length)) === 0);
  check('empty manifest: welcome visible', await t.page.locator('#welcome').isVisible());
  check('empty manifest: no errors', t.errs.length === 0, t.errs.join(' | ')); await t.ctx.close();

  // 2. default dataset opens loaded; the other entry replaces it
  setManifest({ manifest_version: 1, datasets: [entry('narrow', 'Manuscript-related SKKU', 'SKKU', 'skku_narrow.csv', true), entry('wide', 'All SKKU through 2026-07-25', 'SKKU', 'skku_wide.csv'), entry('jhu', 'JHU public subset', 'JHU', 'jhu_subset.csv')], glossary: [] });
  t = await open();
  check('default: bundled box shown', await t.page.locator('#bundled-data').isVisible());
  check('bundled data: "Load your own data" starts closed', !(await t.page.locator('#own-data').evaluate((d) => d.open)));
  check('default: SKKU slot lists both entries', (await t.page.locator('#scope_SKKU input[type=radio]').count()) === 2);
  check('default: SKKU slice loaded on open', (await rowsOf(t.page, 'SKKU')) === nrows(narrow), String(await rowsOf(t.page, 'SKKU')));
  check('default: JHU not loaded until chosen', (await rowsOf(t.page, 'JHU')) === 0);
  check('default: plot area populated', (await t.page.evaluate(() => !!window.thermo.view?.ok)));
  await t.page.click('#scope_SKKU input[value=wide]'); await t.page.waitForFunction((n) => window.thermo.rows.filter((r) => r.source === 'SKKU').length === n, nrows(wide)); 
  check('switching replaces the SKKU slice', (await rowsOf(t.page, 'SKKU')) === nrows(wide));
  check('loaded file hash equals manifest hash', (await t.page.evaluate(() => window.thermo.files.SKKU.sha256)) === sha(wide));
  check('wide slice has no date after 2026-07-25', (await t.page.evaluate(() => window.thermo.rows.filter((r) => r.source === 'SKKU').every((r) => !r.date || r.date <= '2026-07-25'))));
  check('user CSV picker still works after bundled data', await t.page.locator('#file-SKKU').count() === 1);
  await t.page.setInputFiles('#file-SKKU', path.join(dataDir, 'Lithgow_SKKU_ldh.csv')); await t.page.waitForFunction(() => window.thermo.rows.length > 9000);
  check('own CSV replaces bundled SKKU', (await rowsOf(t.page, 'SKKU')) === nrows(skkuAll.join('\n') + '\n') || (await rowsOf(t.page, 'SKKU')) > nrows(wide));
  check('default: no errors', t.errs.length === 0, t.errs.join(' | ')); await t.ctx.close();

  // 3. wrong hash is refused
  setManifest({ manifest_version: 1, datasets: [entry('bad', 'Bad hash', 'SKKU', 'skku_narrow.csv', true, '0'.repeat(64))], glossary: [] });
  t = await open();
  check('wrong hash: nothing loaded', (await t.page.evaluate(() => window.thermo.rows.length)) === 0);
  check('wrong hash: user told why', /SHA-256/.test(await t.page.locator('body').innerText()));
  await t.ctx.close();

  // 4. malformed manifest ignored
  for (const bad of [{ manifest_version: 2, datasets: [] }, { manifest_version: 1, datasets: [{ id: 'x', label: 'x', source: 'SKKU', file: '../secret.csv', sha256: 'a'.repeat(64) }] }]) {
    setManifest(bad); t = await open();
    check('malformed manifest ignored', (await t.page.locator('#bundled-data').isHidden()) && (await t.page.evaluate(() => window.thermo.rows.length)) === 0); await t.ctx.close();
  }

  // A, B, C, D: dataset marking, "Back to my view", own files with other exposure times, sidebar width
  const rowEntry = { ...entry('wide', 'Wider', 'SKKU', 'skku_wide.csv'), row_question: true };
  setManifest({ manifest_version: 1, datasets: [entry('narrow', 'Narrow', 'SKKU', 'skku_narrow.csv', true), rowEntry, entry('jhu', 'JHU', 'JHU', 'jhu_subset.csv', true)], glossary: [] });
  { const t = await open(); const p = t.page; const checked = () => p.evaluate(() => [...document.querySelectorAll('#scope_SKKU input')].filter((i) => i.checked).map((i) => i.value));
    const state = () => p.evaluate(() => ({ g: window.thermo.settings.genotype, group: window.thermo.settings.group, hours: window.thermo.settings.hours, q: !!window.thermo.question }));
    await p.evaluate(() => { window.thermo.settings.genotype = ['wild type']; window.thermo.settings.hours = [2.5, 3]; window.thermo.syncAll(); window.thermo.update(); });
    await p.click('#question-row'); await p.waitForTimeout(900);
    check('row question switches to the marked dataset', JSON.stringify(await checked()) === '["wide"]' && (await rowsOf(p, 'SKKU')) === nrows(wide));
    await p.click('#question-row'); await p.waitForTimeout(600);   // asking twice must not overwrite what to return to
    await p.click('#question-back'); await p.waitForTimeout(900);
    const s = await state();
    check('Back to my view restores the dataset', JSON.stringify(await checked()) === '["narrow"]' && (await rowsOf(p, 'SKKU')) === nrows(narrow));
    check('Back to my view restores the selections', JSON.stringify(s.g) === '["wild type"]' && JSON.stringify(s.hours) === '[2.5,3]' && s.group === 'genotype' && !s.q, JSON.stringify(s));
    // own file with exposure times outside 2-3.5 h
    const cols = head.replace(/^\uFEFF/, '').split(','); const hc = cols.indexOf('hours');
    const shifted = [head, ...narrow.trim().split('\n').slice(1).map((l) => { const c = l.split(','); c[hc] = String(Number(c[hc].replace(/"/g, '')) + 3); return c.join(','); })].join('\n') + '\n';
    const own = path.join(tmp, 'own_shifted.csv'); writeFileSync(own, shifted);
    await p.locator('#own-data > summary').click(); await p.setInputFiles('#file-SKKU', own); await p.waitForFunction(() => window.thermo.files.SKKU?.name === 'own_shifted.csv'); await p.waitForTimeout(600);
    check('own file: no bundled SKKU dataset stays marked', (await checked()).length === 0);
    check('own file: the panel names it', (await p.locator('#bundled-note-SKKU').innerText()).includes('own_shifted.csv'));
    const after = await p.evaluate(() => ({ n: window.thermo.view.data.length, hours: window.thermo.settings.hours }));
    check('own file with other exposure times is shown', after.n > 0 && after.hours[0] >= 3.5, JSON.stringify(after));
    await p.click('#scope_SKKU input[value=narrow]'); await p.waitForTimeout(900);
    check('the bundled dataset can be chosen again', (await rowsOf(p, 'SKKU')) === nrows(narrow) && (await p.locator('#bundled-note-SKKU').isHidden()));
    const over = await p.evaluate(() => { const f = document.querySelector('.filters'); return { over: f.scrollWidth - f.clientWidth, past: [...f.querySelectorAll('input[type=date]')].filter((i) => i.offsetParent && i.getBoundingClientRect().right > f.getBoundingClientRect().right - 1).length }; });
    check('sidebar has no sideways overflow', over.over <= 0 && over.past === 0, JSON.stringify(over));
    // genotypes survive a dataset switch; N2 finds wild type; a missing curve is explained
    const pick = await p.evaluate(() => { const T = window.thermo; const n = {}; for (const r of T.rows) if (r.source === 'SKKU' && r.genotype !== 'wild type' && r.genotype !== 'sma-9(wk55)') (n[r.genotype] ||= new Set()).add(r.bacteria);
      return Object.keys(n).find((g) => T.rows.some((r) => r.source === 'SKKU' && r.genotype === g && r.bacteria === 'OP50-1' && r.culture === '20°C' && r.config === 'standard' && r.sync === 'standard')); });
    await p.evaluate((g) => { window.thermo.settings.genotype = ['wild type', g]; window.thermo.syncAll(); window.thermo.update(); }, pick);
    await p.click('#scope_SKKU input[value=wide]'); await p.waitForTimeout(900);
    check('switching datasets keeps the selected genotypes', JSON.stringify((await state()).g) === JSON.stringify(['wild type', pick]), JSON.stringify((await state()).g));
    await p.evaluate(() => { window.thermo.settings.genotype = []; window.thermo.syncAll(); window.thermo.update(); });
    await p.fill('#ms-genotype', 'N2'); await p.waitForTimeout(300);
    check('typing N2 lists wild type first', (await p.locator('.ms-option:visible .ms-code').first().innerText()).startsWith('wild type'));
    await p.keyboard.press('Escape');
    await p.evaluate(() => { const s = window.thermo.settings; s.genotype = ['wild type', 'sma-9(wk55)']; s.bacteria = ['no such diet']; window.thermo.syncAll(); window.thermo.update(); }); await p.waitForTimeout(500);
    const msg = await p.locator('#data_notice').innerText();
    check('a missing curve names the filter responsible', msg.includes('wild type has no curve: the Bacterial diet filter (no such diet) excludes it; its data use'), msg.slice(0, 200));
    // the "Show" choice controls what is charted
    const src = () => p.evaluate(() => window.thermo.settings.sources);
    const show = async (v) => { await p.check(`#show-sources input[value=${v}]`); await p.waitForTimeout(900); };
    const shownRadio = () => p.evaluate(() => document.querySelector('#show-sources input:checked')?.value);
    check('opens showing SKKU, with the JHU file named only when shown', (await shownRadio()) === 'SKKU' && JSON.stringify(await src()) === '["SKKU"]' && (await p.locator('#bundled-JHU').isHidden()) && (await p.locator('#bundled-SKKU').isVisible()));
    await p.evaluate(() => { const s = window.thermo.settings; s.genotype = ['wild type', 'sma-9(wk55)']; s.bacteria = ['OP50-1']; window.thermo.syncAll(); window.thermo.update(); });
    await show('JHU');
    const j = await p.evaluate(() => ({ g: window.thermo.settings.genotype, b: window.thermo.settings.bacteria, s: [...new Set(window.thermo.view.data.map((r) => r.source))] }));
    check('JHU alone: charted with its own diet and genotypes', JSON.stringify(await src()) === '["JHU"]' && JSON.stringify(j.s) === '["JHU"]' && JSON.stringify(j.b) === '["OP50"]' && JSON.stringify(j.g) === '["wild type"]', JSON.stringify(j));
    check('JHU alone: SKKU dataset choices are hidden', (await p.locator('#bundled-SKKU').isHidden()) && (await p.locator('#bundled-JHU').isVisible()));
    await show('SKKU');
    check('back to SKKU restores the genotypes and diet', JSON.stringify((await state()).g) === '["wild type","sma-9(wk55)"]' && JSON.stringify(await p.evaluate(() => window.thermo.settings.bacteria)) === '["OP50-1"]');
    // the filter lists hold only what the shown data contain; strains carry their genotype
    { const listed = async (f) => { await p.locator(`#ms-${f}`).blur(); await p.waitForTimeout(200); await p.fill(`#ms-${f}`, ''); await p.locator(`#ms-${f}`).dispatchEvent('input'); await p.waitForTimeout(200); const x = await p.evaluate(() => [...document.querySelectorAll('.ms-list:not([hidden]) .ms-option')].map((o) => [o.querySelector('.ms-code').firstChild.textContent, o.querySelector('.ms-line')?.textContent ?? ''])); await p.keyboard.press('Escape'); await p.locator(`#ms-${f}`).blur(); await p.waitForTimeout(200); return x; };
      const inData = (f, sources) => p.evaluate(([k, s]) => [...new Set(window.thermo.rows.filter((r) => s.includes(r.source)).map((r) => r[k]).filter((v) => v !== null))].sort(), [f, sources]);
      const matches = async (f, sources) => { const chosen = await p.evaluate((k) => window.thermo.settings[k], f); const got = (await listed(f)).map((o) => o[0]); return JSON.stringify([...got, ...chosen].sort()) === JSON.stringify(await inData(f, sources)); };
      check('SKKU shown: genotype and strain lists hold only SKKU entries', (await matches('genotype', ['SKKU'])) && (await matches('strain', ['SKKU'])));
      const strains = await listed('strain');
      const right = await p.evaluate((list) => list.every(([s, g]) => window.thermo.rows.some((r) => r.source === 'SKKU' && r.strain === s && g.split(' / ').includes(r.genotype))), strains);
      check('each strain is listed with its genotype', strains.length > 0 && right, JSON.stringify(strains.slice(0, 3)));
      const [name, geno] = strains.find(([, g]) => g.includes('sma-9(')) ?? ['', ''];
      await p.fill('#ms-strain', 'sma9'); await p.waitForTimeout(200);
      const found = await p.locator('.ms-list:not([hidden]) .ms-line').allInnerTexts(); await p.fill('#ms-strain', ''); await p.keyboard.press('Escape'); await p.locator('#ms-strain').blur();
      check('typing a gene finds its strains', !!name && geno.includes('sma-9') && found.length > 0 && found.every((g) => g.includes('sma-9')), found.slice(0, 3).join(' | '));
      const only = await p.evaluate(() => { const T = window.thermo; const j = new Set(T.rows.filter((r) => r.source === 'JHU').map((r) => r.strain)); return T.rows.find((r) => r.source === 'SKKU' && !j.has(r.strain)).strain; });
      await p.evaluate((s) => { window.thermo.settings.strain = [s]; window.thermo.syncAll(); window.thermo.update(); }, only);
      await show('JHU');
      check('a selected strain absent from the shown data is dropped, with a notice', (await p.evaluate(() => window.thermo.settings.strain.length)) === 0 && (await p.locator('.toast').allInnerTexts()).some((x) => x.includes(`Strain: ${only}`)));
      check('JHU shown: the lists hold only JHU entries', (await matches('genotype', ['JHU'])) && (await matches('strain', ['JHU'])));
      await show('SKKU'); }
    await p.evaluate(() => { const s = window.thermo.settings; s.genotype = ['wild type']; s.bacteria = []; window.thermo.syncAll(); window.thermo.update(); });
    await show('both');
    check('both: charts the two sources and keeps the genotype', JSON.stringify(await src()) === '["SKKU","JHU"]' && JSON.stringify((await state()).g) === '["wild type"]' && (await p.locator('#chart-caption').innerText()).includes('JHU'));
    await p.click('#scope_SKKU input[value=narrow]'); await p.waitForTimeout(900);
    check('changing the SKKU dataset keeps both on screen', JSON.stringify(await src()) === '["SKKU","JHU"]' && (await rowsOf(p, 'SKKU')) === nrows(narrow));
    await p.click('#clear'); await p.waitForTimeout(500);
    check('Clear filters keeps the shown sources', JSON.stringify(await src()) === '["SKKU","JHU"]');
    await show('SKKU');
    await p.click('#scope_SKKU input[value=wide]'); await p.waitForTimeout(900);
    await p.click('.file-item[data-source=JHU] .link-button'); await p.waitForTimeout(500);
    await p.evaluate(() => { window.thermo.settings.genotype = ['wild type']; window.thermo.syncAll(); window.thermo.update(); });   // removing a file resets the filters
    await show('JHU');
    check('after removal, choosing JHU loads it again', JSON.stringify(await src()) === '["JHU"]' && (await rowsOf(p, 'JHU')) === nrows(jhu) && JSON.stringify((await state()).g) === '["wild type"]' && (await p.evaluate(() => window.thermo.view.data.length)) > 0);
    await show('SKKU');
    await p.evaluate(() => { window.thermo.settings.genotype = ['wild type', 'sma-9(wk55)']; window.thermo.settings.sources = ['SKKU']; window.thermo.pairing.reference = ''; window.thermo.pairing.dimension = 'genotype'; window.thermo.syncAll(); window.thermo.update(); }); await p.waitForTimeout(700);
    { const msg = () => p.locator('#pair_period_message').innerText();
      const before = await msg(); const m = before.match(/Matched dates at \S+ h: (\S+) to (\S+) \((\d+) dates\)/);
      check('paired comparison shows the matched date range and says the default date does not divide it', !!m && before.includes('set “Recent period begins” after') && before.includes('does not divide') && (await p.inputValue('#pair-cutoff')) === '2026-09-01', before);
      await p.fill('#pair-cutoff', m?.[2] ?? ''); await p.dispatchEvent('#pair-cutoff', 'change'); await p.waitForTimeout(500);
      const after = await msg();
      check('a date inside the range divides the periods and keeps the range visible', after.includes(m?.[0] ?? '?') && after.includes('Recent − historic') && !after.includes('does not divide'), after);
      await p.fill('#pair-cutoff', m?.[1] ?? ''); await p.dispatchEvent('#pair-cutoff', 'change'); await p.waitForTimeout(500);
      check('the first matched date itself does not divide the periods', (await msg()).includes('does not divide'), await msg()); }
    await p.evaluate(() => { window.thermo.pairing.dimension = 'strain'; window.thermo.pairing.reference = ''; window.thermo.settings.sources = ['JHU']; window.thermo.settings.genotype = ['wild type']; window.thermo.settings.bacteria = []; window.thermo.settings.sync = []; window.thermo.settings.config = []; window.thermo.settings.culture = []; window.thermo.syncAll(); window.thermo.update(); });
    await show('JHU'); await p.evaluate(() => { window.thermo.settings.genotype = ['wild type']; window.thermo.syncAll(); window.thermo.update(); }); await p.waitForTimeout(700);
    { const left = await p.evaluate(() => ({ n: new Set(window.thermo.view.data.map((r) => r.strain)).size, st: [...document.querySelectorAll('#pair-stratum option')].map((o) => o.text), pages: document.querySelector('#pair_page_count').textContent, plots: document.querySelectorAll('#pairing-card .plot svg').length }));
      check('with one group only, nothing from an earlier comparison is left', left.n === 1 && JSON.stringify(left.st) === '["No matched combination"]' && left.pages === '' && left.plots === 0, JSON.stringify(left)); }
    check('no page errors', t.errs.length === 0, t.errs.join('; ')); await t.ctx.close(); }
} catch (e) { check('bundled run completed', false, e.message.split('\n')[0]); }
finally { await browser.close(); server.kill(); rmSync(tmp, { recursive: true, force: true }); }
finish(`bundled-data checks (${engine})`);
