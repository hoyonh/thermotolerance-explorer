import {createQuickComparison} from './view-quick-comparison.js';
// Survival-curve card: controls, data notice, panel pages, SVG figure with hover and click, exports.
import { h, clear, hint, field, select, download, svgToPng, toast, plotWidth, nearestMark, usingTouch, narrow } from './ui.js';
import { separatedFields } from './separation.js';
import * as S from './settings.js';
import { describeDateSelection, plateIdentified, RACK_LAST_ROW } from './data.js';
import { describeTimePeriods } from './periods.js';
import { curvePlot, MAX_CURVES } from './plots.js';
import { pagePanels, safePage, PANELS_PER_PAGE } from './pipeline.js';
import { esc, addCaption } from './chart.js';
import { rCompare } from './rcompat.js';
import { sourceGaps, genotypeGaps } from './sourcegaps.js';
import { rowCountNote } from './questions.js';
import { openRowHelp } from './help.js';
import { toCsv } from './csvout.js';
import { comparisonMethods } from './comparison-methods.js';

// What the chart contains, in one line.
export function chartCaption(view, name) {
  const d = view.data; if (!d.length) return '';
  const values = (k) => [...new Set(d.map((r) => r[k]).filter((v) => v !== null))].sort(rCompare);
  const part = (label, k, many) => { const v = values(k); return v.length ? (v.length > 3 ? `${v.length} ${many}` : `${label} ${v.join(', ')}`) : ''; };
  return ['Showing ' + values('source').map(name).join(' + '), part('culture', 'culture', 'culture temperatures'), part('diet', 'bacteria', 'diets'), part('configuration', 'config', 'configurations')].filter(Boolean).join(' · ');
}
// How to read the marks, following the display and error-bar choices.
export function markKey(s) {
  const marks = { mean: 'Points joined by lines are means.', points: 'Small dots are observations; larger points joined by lines are means.', replicates: 'Thin lines join different plates with the same date, experiment, row, strain and conditions.', both: 'Thin lines join different plates with the same date, experiment, row, strain and conditions; larger points joined by thick lines are means.' }[s.mode] ?? '';
  const bars = { se: 'Error bars: ± standard error.', sd: 'Error bars: ± standard deviation.', ci95: 'Error bars: 95% confidence interval.', none: 'No error bars.' }[s.uncertainty] ?? '';
  return `${marks} ${s.mode === 'replicates' ? '' : bars} Each observation is one plate at one heat-exposure time.`.replace(/\s+/g, ' ');
}

// True while the help panel sits beside the page (on narrow screens it overlays the bottom instead).
export const helpDocked = () => document.body.classList.contains('help-docked') && window.innerWidth > 900;

export const message = (text, cls = 'validation') => h('div', { class: cls, text });

// Genotype and strain overlap: coloring by one while the other is filtered shows only part of each group.
const LIST_MAX = 6;
export function filterNarrowing(d, s) {
  const pair = { genotype: ['Genotype', 'strain', 'strains'], strain: ['Strain', 'genotype', 'genotypes'] }[s.group];
  if (!pair || !(s[pair[1]] || []).length) return '';
  const used = [...new Set(d.map((r) => r[pair[1]]).filter((v) => v !== null))].sort(rCompare);
  if (!used.length) return '';
  const shown = used.slice(0, LIST_MAX).join(', ') + (used.length > LIST_MAX ? ` and ${used.length - LIST_MAX} more` : '');
  return `${pair[0]} curves use only the selected ${pair[2]}: ${shown}.`;
}

// Colored by row position: the second rack is drawn dashed, and a line above the figure says so.
export function dashedRacks(view) {
  if (view.settings.group !== 'row_position') return null;
  return new Set(view.dec.rows.filter((r) => r.rack === 'Rack 2').map((r) => `${r.panel}::${r.curve}`));
}
export function rackKey(view) {
  if (view.settings.group !== 'row_position') return '';
  const src = [...new Set(view.dec.rows.map((r) => r.source))].filter((x) => x in RACK_LAST_ROW).sort();
  if (!src.length) return '';
  return `Solid = first rack, dashed = second rack (${src.map((x) => `${x} rows 1–${RACK_LAST_ROW[x]} | ${RACK_LAST_ROW[x] + 1}+`).join('; ')})`;
}

export function dataNotice(view, s, rows = []) {
  const d = view.data; const notes = [];
  const info = view.f.info;
  const kept = info ? info.rows_before : d.length;
  const narrowed = filterNarrowing(d, s); if (narrowed) notes.push(narrowed);
  notes.push(...genotypeGaps(rows, s), ...sourceGaps(rows, s));
  if (s.group === 'row_position') { const rc = rowCountNote(view.summary); if (rc) notes.push(rc); }
  if (view.f.candidate > kept) notes.push(`${view.f.candidate - kept} observations omitted by quality rules or manual exclusions.`);
  const ds = describeDateSelection(info); if (ds) notes.push(ds);
  const sources = [...new Set(d.map((r) => r.source))].sort();
  const separated = separatedFields(s);
  if (sources.length > 1) notes.push(`${sources.join(' and ')} come from different laboratories and years, with different conditions (for example, JHU used no inner container). Curves, means and AUCs are calculated separately for each. Compare them side by side; do not pool them.`);
  const mixed = ['culture', 'bacteria', 'config', 'sync'].filter((x) => !separated.has(x) && sources.some((src) => new Set(d.filter((r) => r.source === src).map((r) => r[x])).size > 1));
  if (mixed.length) notes.push(`Pooled across: ${mixed.join(', ')} — use filters or panels to separate these conditions.`);
  if (s.compare_periods && d.some((r) => r.date === null)) notes.push('Undated observations are shown separately as ‘Undated (not assigned)’; they are not placed in a dated time period.');
  return notes.join(' ');
}

export function obsTip(r) {
  const e = esc;
  const f = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : '—');
  return `<b>${e(r.strain)} · ${e(r.genotype)}</b><br>${e(r.source)} · ${e(r.date ?? 'undated')} · experiment ${e(r.expt)} · row ${e(r.row)}<br>${r.hours} h · ${f(r.survival_pct)}% survival<br>Alive / dead: ${r.alive} / ${r.dead}<br>Ruptured / suicide / missing: ${r.Rup} / ${r.suicide} / ${r.missing}<br>${e(r.culture)} · ${e(r.bacteria)} · ${e(r.config)}${r.time_period ? `<br>${e(r.time_period)}` : ''}<br>${e(r.observation_id)}${r.note ? `<br>Note: ${e(r.note)}` : ''}`;
}
export function meanTip(s) {
  const e = esc; const f = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : 'undefined (one unit)');
  return `<b>${e(s.curve)}</b><br>${e(s.panel)}<br>${s.hours} h · mean ${Math.round(s.mean * 10) / 10}%<br>${s.n_observations} observations · ${s.n_runs} recorded runs<br>Weighting: ${s.unit === 'run' ? 'equal run means' : 'equal observations'}<br>SE: ${f(s.se)}<br>95% CI: ${Number.isFinite(s.ci95) ? `${Math.round((s.mean - s.ci95) * 10) / 10} to ${Math.round((s.mean + s.ci95) * 10) / 10}%` : 'undefined (one unit)'}`;
}

const DATES_HELP = 'Dates compared: “shared” keeps only assay dates on which every Color / compare group was measured; “overlapping” keeps dates from the latest first date to the earliest last date among the groups. Both drop undated observations.';
export function createCurves(app) {
  const s = () => app.settings;
  const sel = {};
  const mk = (name, options, key, id) => { sel[name] = select(options, s()[key], (v) => { s()[key] = v; if (key !== 'mode' && key !== 'uncertainty') s().panel_page = 1; app.update(); }, { id }); return sel[name]; };
  const main = h('div', { class: 'plot-controls' },
    field('Color / compare', mk('group', S.GROUP_CHOICES, 'group', 'group'), { id: 'group' }),
    field('Arrange panels', mk('facet', S.FACET_CHOICES, 'facet', 'facet'), { id: 'facet' }),
    field('Display', mk('mode', S.MODES, 'mode', 'mode'), { id: 'mode' }));
  // Less-used menus. The heading says when any of them differs from its default, so a closed section hides nothing silently.
  const MORE_LABELS = { date_selection: 'Dates compared', unit: 'Mean weighting', uncertainty: 'Error bars' };
  const MORE = Object.keys(MORE_LABELS);
  const moreSummary = h('summary', { text: 'More options' });
  const more = h('details', { class: 'more-options', id: 'more-options' }, moreSummary, h('div', { class: 'plot-controls' },
    field('Dates compared', mk('date_selection', S.DATE_SELECTIONS, 'date_selection', 'date_selection'), { id: 'date_selection' }),
    field('Mean weighting', mk('unit', S.UNITS, 'unit', 'unit'), { id: 'unit' }),
    field('Error bars', mk('uncertainty', S.UNCERTAINTY, 'uncertainty', 'uncertainty'), { id: 'uncertainty' })));
  const noteMore = () => {
    const d = S.defaultSettings();
    const changed = MORE.filter((k) => String(s()[k]) !== String(d[k])).map((k) => `${MORE_LABELS[k]}: ${sel[k].selectedOptions[0]?.textContent}`);
    moreSummary.textContent = changed.length ? `More options · – ${changed.join('; ')}` : 'More options';
  };
  const controls = h('div', { id: 'curve-controls' }, main, more);
  const notice = h('div', { id: 'data_notice' });
  const pageInput = h('input', { type: 'number', min: 1, step: 1, value: 1, id: 'panel_page', class: 'form-control' });
  pageInput.addEventListener('change', () => { s().panel_page = Math.max(1, Math.trunc(+pageInput.value) || 1); app.update(); });
  const panelCount = h('span', { id: 'panel_count' });
  const pagination = h('div', { class: 'panel-pagination' }, h('label', { for: 'panel_page', text: `Panel page (${PANELS_PER_PAGE} per page)` }), pageInput, panelCount);
  const caption = h('div', { class: 'chart-caption', id: 'chart-caption' });
  const key = h('div', { class: 'chart-key', id: 'chart-key' });
  const plot = h('div', { class: 'plot', id: 'curve_container' });
  const card = h('div', { class: 'point-card', id: 'point-card', role: 'dialog', 'aria-label': 'Point details', hidden: true });
  const tip = h('div', { class: 'plot-tip', hidden: true, role: 'tooltip' });
  document.body.append(tip);
  const quick = createQuickComparison(app);
  const exportBar = h('div', { class: 'export-bar' });
  const helpBtn = h('button', { type: 'button', class: 'btn', id: 'curves-help', text: 'How to read these figures', hidden: true, onclick: () => openRowHelp(app) });   // shown while the row-position question is active
  const el = h('div', { class: 'card', id: 'curves-card' },
    h('div', { class: 'card-heading' }, h('h2', { text: 'Survival curves' }), helpBtn, h('span', { class: 'hint', text: 'Hover to inspect · click a point for details' })),
    controls,
    notice, pagination, caption, key, plot, quick.el, card, exportBar);

  let current = null;   // { view, svg, pageRows, byId, byMean }
  let landscapeWidth = null, landscapePlotHeight = null;
  plot.addEventListener('mousemove', (e) => {
    const m = e.target.closest?.('.mark');
    if (!m || !current) { tip.hidden = true; return; }
    const k = m.getAttribute('data-k');
    let html = null;
    if (k.startsWith('mean::')) { const sm = current.byMean.get(k); html = sm ? meanTip(sm) : null; }
    else { const r = current.byId.get(k); html = r ? obsTip(r) : null; }
    if (!html) { tip.hidden = true; return; }
    if (!card.hidden) { tip.hidden = true; return; }
    tip.innerHTML = html; tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX + 14, window.innerWidth - 330)}px`; tip.style.top = `${e.clientY + 14}px`;
  });
  plot.addEventListener('mouseleave', () => { tip.hidden = true; });
  // Touch: a tap selects the nearest point within a finger's width, and a tap away from the points closes the card.
  const awayFromCard = (e) => { if (usingTouch() && !card.hidden && !card.contains(e.target) && !plot.contains(e.target)) hideCard(); };
  document.addEventListener('pointerdown', awayFromCard, true); document.addEventListener('touchstart', awayFromCard, { capture: true, passive: true });
  plot.addEventListener('click', (e) => {
    const touch = usingTouch();
    const m = e.target.closest?.('.mark') || (touch ? nearestMark(plot, e.clientX, e.clientY) : null);
    if (!m) { if (touch) hideCard(); return; }
    app.selected = m.getAttribute('data-k');
    document.dispatchEvent(new CustomEvent('thermo:select'));
    showCard(app.selected, e);
  });
  // Details of the clicked point, next to it; the full record and related plates stay in the Point inspector below.
  const hideCard = () => { card.hidden = true; };
  function showCard(k, e) {
    if (!current) return;
    const mean = k.startsWith('mean::') ? current.byMean.get(k) : null; const row = mean ? null : current.byId.get(k);
    if (!mean && !row) return;
    tip.hidden = true;
    const body = h('div', { class: 'point-card-body' }); body.innerHTML = mean ? meanTip(mean) : obsTip(row);
    clear(card).append(h('button', { type: 'button', class: 'point-card-close', id: 'point-card-close', 'aria-label': 'Close point details', text: '×', onclick: hideCard }), body,
      h('button', { type: 'button', class: 'link-button', id: 'point-card-more', text: mean ? 'Open in the Point inspector' : 'Full record and related plates', onclick: () => { hideCard(); document.getElementById('detail-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); } }));
    card.hidden = false;
    const box = el.getBoundingClientRect(); const w = card.offsetWidth, ht = card.offsetHeight;
    let x = e.clientX - box.left + 16; if (e.clientX + 16 + w > Math.min(box.right, window.innerWidth) - 8) x = e.clientX - box.left - w - 16;
    let y = e.clientY - box.top - 20; if (e.clientY - 20 + ht > window.innerHeight - 8) y = e.clientY - box.top - ht + 20;
    card.style.left = `${Math.max(8, x)}px`; card.style.top = `${Math.max(8, y)}px`;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCard(); });

  const exportFile = async (kind) => {
    if (!current) return;
    try {
      if (kind === 'svg') download('thermotolerance_curves.svg', current.svg, 'image/svg+xml');
      else download('thermotolerance_curves.png', await svgToPng(current.svg, 2), 'image/png');
    } catch (e) { toast(e.message, 'error'); }
  };
  const btn = (id, label, fn, primary) => h('button', { type: 'button', class: `btn${primary ? ' primary' : ''}`, id, text: label, onclick: fn });
  clear(exportBar).append(btn('plot-png', 'Figure PNG', () => exportFile('png'), true), btn('plot-svg', 'Figure SVG', () => exportFile('svg')),
    btn('export-rows', 'Selected data CSV', () => app.view?.ok && download('thermotolerance_selected.csv', toCsv(app.view.data, Object.keys(app.view.data[0] || {})))),
    btn('export-summary', 'Summary CSV', () => app.view?.ok && download('thermotolerance_summary.csv', toCsv(app.view.summary))));

  return {
    el,
    syncControls() { for (const [k, c] of Object.entries(sel)) c.value = String(s()[k]); pageInput.value = s().panel_page; sel.date_selection.title = DATES_HELP; noteMore(); },
    render(view) {
      helpBtn.hidden = !app.question; noteMore();
      current = null; tip.hidden = true; card.hidden = true; clear(caption); clear(key);
      const comparisons = quick.render(view, {question:!!app.question}) || [];
      const dis = !view.ok;
      for (const x of [controls, notice, pagination, exportBar]) x.hidden = false;
      if (dis) { clear(notice); clear(plot).append(message(view.message)); pagination.hidden = true; return; }
      const pooled = [...sel.facet.options].find((o) => o.value === 'none');   // with two sources the first arrangement is one panel each
      if (pooled) pooled.textContent = new Set(view.data.map((r) => r.source)).size > 1 ? 'One panel per source' : S.FACET_CHOICES.find((c) => c[1] === 'none')[0];
      pagination.hidden = Math.ceil(view.panels.length / PANELS_PER_PAGE) <= 1;   // no page controls when everything fits on one page
      clear(notice); const nt = dataNotice(view, view.settings, app.rows); if (nt) notice.append(h('div', { class: 'notice', text: nt }));
      const total = Math.ceil(view.panels.length / PANELS_PER_PAGE);
      panelCount.textContent = `${view.panels.length} panels · ${Math.max(1, total)} pages`;
      const page = safePage(s().panel_page, total); s().panel_page = page; pageInput.value = page;
      if (!view.dec.rows.length) { clear(plot).append(message('No observations match these filters. Clear a filter or choose another data source.')); return; }
      if (view.order.length > MAX_CURVES) {
        const m = message('More than 30 curves selected. Narrow the genotype or strain filters, or change Color / compare.');
        if (app.canReset()) m.append(h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'btn primary', id: 'reset-default', text: 'Reset to default comparison', onclick: () => app.resetDefault() })));
        clear(plot).append(m); return;
      }
      caption.textContent = chartCaption(view, app.sourceName); key.textContent = markKey(view.settings);
      const names = pagePanels(view.panels, page); const set = new Set(names);
      const rows = view.dec.rows.filter((r) => set.has(r.panel)); const summary = view.summary.filter((x) => set.has(x.panel));
      const docked = helpDocked();   // one panel per row while the help panel takes up the side
      const width = plotWidth(Math.floor(plot.clientWidth || plot.parentElement.clientWidth - 44 || 900), docked);
      const landscape = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (hover: none)').matches;
      if (!landscape) { landscapeWidth = null; landscapePlotHeight = null; }
      else if (landscapeWidth !== width) {
        landscapeWidth = width;
        // Keep this height while browser bars show/hide: scrolling must not
        // redraw the plot or make background test updates change its shape.
        landscapePlotHeight = window.innerHeight - (document.querySelector('#filter-bar')?.getBoundingClientRect().height || 52) - 16;
      }
      const options = { rows, summary, panels: names, mode: s().mode, uncertainty: s().uncertainty, order: view.order, width, note: [S.dateRangeNote(s(), S.dataDateSpan(app.rows)), rackKey(view)], dashed: dashedRacks(view), maxCols: docked || narrow() ? 1 : 3,
        comparisons: s().show_significance ? comparisons : [] };
      if (landscape) options.cellHeight = Math.max(160, Math.min(names.length === 1 ? 300 : 250, landscapePlotHeight - 62));
      let out = curvePlot(options);
      // Leave room for a wrapped legend without shrinking the text or symbols.
      if (landscape && names.length === 1 && view.order.length <= 8 && out.height > landscapePlotHeight && options.cellHeight > 160) {
        options.cellHeight = Math.max(160, options.cellHeight - (out.height - landscapePlotHeight));
        out = curvePlot(options);
      }
      plot.innerHTML = out.svg;
      const significanceCaption = s().show_significance && comparisons.some(r => set.has(r.panel) && r.status === 'available')
        ? `Significance: ${comparisonMethods[s().p_method || 'quasi_floor']}, separately at each duration; unadjusted. * P < 0.05; ** P < 0.01; *** P < 0.001; NS P ≥ 0.05.` : '';
      current = { view, svg: addCaption(out.svg, [caption.textContent, key.textContent, significanceCaption]), byId: new Map(rows.map((r) => [r.observation_id, r])), byMean: new Map(summary.map((x) => [`mean::${x.panel}::${x.curve}::${x.hours}`, x])) };
    },
  };
}
