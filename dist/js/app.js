// Thermotolerance viewer: application shell, data loading, sidebar filters and the render loop.
import * as T from './index.js';
import { h, clear, hint, field, select, setOptions, checkbox, multiSelect, toast, download, infoTip, nextId, narrow, hideTipsOnTouch, modal } from './ui.js';
import * as S from './settings.js';
import { filtered, decorated, keepSourcesApart, curveSummary, curveOrder, panelList, Invalid } from './pipeline.js';
import { describeCode, parseGlossaryFile, emptyGlossary } from './glossary.js';
import { genotypeRank, genotypeTag } from './genotype.js';
import { ROW_QUESTION, rowPositionSettings } from './questions.js';
import { openRowHelp } from './help.js';
import { createRowEffect } from './view-rowfx.js';
import { createCurves } from './view-curves.js';
import { createAuc } from './view-auc.js';
import { createPairing } from './view-pairing.js';
import { createDetail } from './view-detail.js';
import { sha256 } from './sha256.js';

// The "Show" choice: which data sources are charted. Two sources are always calculated separately.
const SHOW_CHOICES = [['SKKU', 'SKKU', ['SKKU']], ['JHU', 'JHU', ['JHU']], ['Both', 'both', ['SKKU', 'JHU']]];
const TIPS = {
  bacteria: 'The bacteria on the plates. OP50 and OP50-1 are the standard E. coli food strains; other codes mark mixed or contaminated lawns. Open the list to see what each code means.',
  config: 'Codes such as NS s-NGM EPSK-1 give the synchronization, growth plate and assay plate. “standard” is the routine setup at each site: SKKU used an inner container on a rack in the incubator, JHU used no inner container. It is therefore not the same physical arrangement in the two datasets. Open the list to see each code decoded. Full definitions are in the Glossary tab at the bottom of the page, next to Methods & provenance.',
  sync: 'How the worms were brought to the same developmental stage before the assay. The same code begins each configuration code (NS in NS s-NGM EPSK-1). Open the list to see what each code means.',
};
const FIELD_LABELS = { genotype: 'Genotype', strain: 'Strain', culture: 'Culture temperature', bacteria: 'Bacterial diet', config: 'Experimental configuration', sync: 'Synchronization' };

export const app = {
  frames: {}, files: {}, rows: [], version: 0, loadedAt: null,
  settings: S.defaultSettings(), pairing: S.defaultPairing(), auc: { reference: '', comparison: '' },
  selected: null, question: null, glossary: emptyGlossary(), glossaryFiles: [], view: null, projectData: null, sections: [],
  update() { schedule(); },
};

let queued = false;
function schedule() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; render(); }); }

function computeView() {
  if (!app.rows.length) return { ok: false, empty: true, message: 'Choose a source CSV to begin.' };
  try {
    const f = filtered(app.rows, app.settings);
    const dec = keepSourcesApart(decorated(f.data, f.settings), f.settings);
    const summary = curveSummary(dec, f.settings);
    return { ok: true, f, data: f.data, settings: f.settings, dec, summary, order: curveOrder(dec), panels: panelList(dec) };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, message: e.message };
    throw e;
  }
}
function render() {
  const t0 = performance.now();
  app.view = computeView();
  app.view.computeMs = performance.now() - t0;
  for (const s of app.sections) s.render(app.view);
  document.body.dataset.ready = 'true';
  document.body.dataset.renderMs = String(Math.round(performance.now() - t0));
}

// ---- data ----------------------------------------------------------------------------------
function rebuildRows() {
  const parts = ['SKKU', 'JHU'].filter((s) => app.frames[s]).map((s) => app.frames[s]);
  app.rows = parts.length === 0 ? [] : parts.length === 1 ? parts[0].rows : T.combineFrames(parts).rows;
  app.version++;
  app.loadedAt = new Date();
}
function dateRange() {
  const ds = app.rows.filter((r) => r.date !== null).map((r) => r.date).sort();
  return ds.length ? [ds[0], ds.at(-1)] : [null, null];
}
function hourRange(rows = app.rows) {
  const hs = rows.map((r) => r.hours).filter(Number.isFinite);
  return hs.length ? [Math.min(...hs), Math.max(...hs)] : [0, 0];
}
// Default heat-exposure window: 2–3.5 h (the window used for AUC and in the manuscript), when the data cover it; otherwise the full range.
function defaultHours(sources) {
  const [lo, hi] = hourRange(app.rows.filter((r) => sources.includes(r.source)));
  return lo <= 2 && hi >= 3.5 ? [2, 3.5] : [lo, hi];
}
// Whenever the loaded data change, filters reset to the defaults and manual exclusions are cleared.
function resetForData(sources) {
  const defaults = T.defaultFilterSelection(app.rows, sources);
  // The familiar SKKU comparison opens first (a view of all ~100 genotypes would only show a "too many curves" message).
  const pair = ['wild type', 'sma-9(wk55)'].filter((g) => app.rows.some((r) => sources.includes(r.source) && r.genotype === g));
  if (pair.length === 2) defaults.genotype = pair;
  app.settings = S.resetSettings(app.settings, { sources, defaults, dateRange: dateRange(), hourRange: defaultHours(sources) });
  app.genotypeMemory = null;
  app.selected = null; app.question = null; app.pairing = { ...S.defaultPairing() }; app.auc = { reference: '', comparison: '' };
  refreshChoices(); syncControls(); app.update();
}
export async function loadSource(source, file) {
  try {
    const buffer = await file.arrayBuffer();
    const text = new TextDecoder('utf-8').decode(buffer);
    const frame = T.normaliseData(T.readCsv(text), source);
    if (!frame.rows.length) throw new Error('The file has a header but no rows.');
    app.frames[source] = frame;
    app.files[source] = { name: file.name, size: buffer.byteLength, sha256: await sha256(buffer) };
    rebuildRows();
    resetForData([source]);
    refreshFileList();
    toast(`${source}: ${frame.rows.length.toLocaleString('en-US')} rows loaded from ${file.name}.`, 'message', false, { routine: true });
  } catch (e) {
    toast(`Cannot use ${file.name} as the ${source} file: ${e.message} The previous data were kept.`, 'error', true);
  }
}
function removeSource(source) {
  delete app.frames[source]; delete app.files[source];
  rebuildRows();
  const left = Object.keys(app.frames);
  resetForData(left.length ? left : []);
  refreshFileList();
}
export async function loadGlossaryFiles(files) {
  const entries = [];
  for (const f of files) {
    try { const g = parseGlossaryFile(await f.text()); entries.push({ ...g, name: f.name }); }
    catch (e) { toast(`${f.name}: ${e.message}`, 'error', true); }
  }
  for (const g of entries) { app.glossary[g.kind] = g.rows; app.glossaryFiles = [...app.glossaryFiles.filter((x) => x.kind !== g.kind), { kind: g.kind, name: g.name }]; }
  if (entries.length) { refreshChoices(); refreshFileList(); app.update(); toast(`Glossary loaded (${entries.map((g) => g.name).join(', ')}).`, 'message', false, { routine: true }); }
}

// ---- sidebar -------------------------------------------------------------------------------
const ctl = {};      // controls by name
const filterOption = (f, v, genotypes) => {
  const of = genotypes?.get(v);   // a strain is listed with its genotype, and can be found by it
  return { value: v, lines: [v, ...(of ? [of.join(' / ')] : []), ...describeCode(app.glossary, f, v)], ...(of ? { rankBy: of.join('; ') } : {}), ...(f === 'genotype' && genotypeTag(v) ? { tag: genotypeTag(v) } : {}) };
};
// The filter lists offer only what the shown data contain.
const shownRows = (sources = app.settings.sources) => (sources.length ? app.rows.filter((r) => sources.includes(r.source)) : app.rows);
function setFilterChoices() {
  const rows = shownRows();
  const genotypes = new Map();
  for (const r of rows) {
    if (r.strain === null || r.genotype === null) continue;
    if (!genotypes.has(r.strain)) genotypes.set(r.strain, []);
    if (!genotypes.get(r.strain).includes(r.genotype)) genotypes.get(r.strain).push(r.genotype);
  }
  for (const f of S.FILTER_FIELDS) ctl[f].setOptions(filterOptions(f, rows.map((r) => r[f]), f === 'strain' ? genotypes : null));
  ctl.runs.setOptions(T.sortUnique(rows.map((r) => r.run_id)).map((v) => ({ value: v, lines: [v] })));
}
// Selections that the data about to be shown do not contain are removed from the patch; returns what was removed.
function dropAbsent(patch, sources, fields) {
  const rows = shownRows(sources); const gone = [];
  for (const f of fields) {
    const chosen = patch[f] ?? app.settings[f];
    if (!chosen.length) continue;
    const have = new Set(rows.map((r) => (f === 'runs' ? r.run_id : r[f])));
    const left = chosen.filter((v) => have.has(v));
    if (left.length === chosen.length) continue;
    patch[f] = left;
    gone.push(`${FIELD_LABELS[f] ?? 'Recorded runs'}: ${chosen.filter((v) => !have.has(v)).join(', ')}${left.length ? '' : ' (that filter now includes all)'}`);
  }
  return gone;
}
const SCOPED_FIELDS = ['strain', 'culture', 'bacteria', 'config', 'sync', 'runs'];   // genotype has its own rule (wild type stands in)
// Filter choices in sorted order, except that “standard” leads the configuration and synchronization lists.
const filterOptions = (f, values, genotypes = null) => {
  const sorted = T.sortUnique(values);
  const first = ['config', 'sync'].includes(f) && sorted.includes('standard') ? ['standard', ...sorted.filter((v) => v !== 'standard')] : sorted;
  return first.map((v) => filterOption(f, v, genotypes));
};
const SHOWS_CONTROLS = new Set(['compare_periods', 'period_method', 'period_count']);
function onSetting(patch) {
  const keys = Object.keys(patch);
  if (keys.includes('cut_mode') || keys.includes('cut_date')) {
    // The date-cutoff shortcut only sets the assay-date range (and remembers how, so the figures can say so).
    Object.assign(app.settings, patch);
    app.settings.dates = S.cutRange(app.settings.cut_mode, app.settings.cut_date, dateRange());
    syncControls();
  } else if (keys.includes('dates')) {
    Object.assign(app.settings, patch, { cut_mode: 'all' });   // dates edited by hand: no cutoff is in use
    syncControls();
  } else Object.assign(app.settings, patch);
  if (keys.some((k) => SHOWS_CONTROLS.has(k))) syncControls();   // reveal or hide dependent controls
  app.update();
}

async function askRowQuestion() {
  if (!Object.keys(app.frames).length) { toast('Load a data file first.', 'error'); return; }
  // The row-position question uses all bundled SKKU data (the assays without the inner container are outside the
  // manuscript file). Switch only when a bundled SKKU file is loaded; a file the user chose is left alone.
  const entries = app.bundled?.datasets.filter((d) => d.source === 'SKKU') || [];
  const wanted = entries.find((d) => d.row_question);
  const current = entries.find((d) => d.sha256 === app.files.SKKU?.sha256);
  const switching = !!(wanted && current && wanted !== current);
  // What "Back to my view" returns to. It must be copied before any data switch, which resets the filters.
  const before = app.question || { snapshot: copy(app.settings), pairing: copy(app.pairing), auc: copy(app.auc), dataset: null };
  if (switching) await loadBundledDataset(wanted);
  const switched = switching && app.files.SKKU?.sha256 === wanted.sha256;
  app.question = switched ? { ...before, dataset: current.id } : before;
  const sources = ['SKKU', 'JHU'].filter((x) => app.frames[x]);
  Object.assign(app.settings, rowPositionSettings(app.rows, sources, dateRange()));
  syncControls(); app.update();
  toast(`${ROW_QUESTION.title} The sidebar now shows this question; change anything, or choose "Back to my view".`);
}
const copy = (x) => JSON.parse(JSON.stringify(x));
const closeRowHelp = () => document.getElementById('help-dialog-close')?.click();
// Leaving the question without going back: normal display settings and analyses return.
function exitQuestion() {
  if (!app.question) return;
  const d = S.defaultSettings(); app.question = null; closeRowHelp();
  Object.assign(app.settings, { group: d.group, facet: d.facet, mode: d.mode, unit: d.unit, uncertainty: d.uncertainty, date_selection: d.date_selection, row_within_genotype: false });
}
async function leaveQuestion() {
  const q = app.question; if (!q) return;
  app.question = null; closeRowHelp();
  const entry = q.dataset && app.bundled?.datasets.find((d) => d.id === q.dataset);
  if (entry) await loadBundledDataset(entry);
  const restored = !entry || app.files[entry.source]?.sha256 === entry.sha256;
  app.settings = restored ? q.snapshot : { ...q.snapshot, excluded: [] };   // row-based exclusions belong to the original file
  app.pairing = q.pairing; app.auc = q.auc; app.selected = null;
  syncControls(); app.update();
}

function buildSidebar() {
  const s = () => app.settings;
  const side = h('div', { class: 'filters' });
  // data
  const fileList = h('div', { class: 'file-list', id: 'file-list' });
  ctl.fileList = fileList;
  const pick = (source) => {
    const input = h('input', { type: 'file', accept: '.csv,text/csv', id: `file-${source}`, class: 'file-input', 'aria-label': `Choose ${source} CSV` });
    input.addEventListener('change', async () => { if (input.files[0]) await loadSource(source, input.files[0]); input.value = ''; });
    return input;
  };
  ctl.pickSKKU = pick('SKKU'); ctl.pickJHU = pick('JHU');
  const gl = h('input', { type: 'file', accept: '.csv,text/csv', multiple: true, id: 'file-glossary', class: 'file-input', 'aria-label': 'Choose glossary CSVs' });
  gl.addEventListener('change', async () => { await loadGlossaryFiles([...gl.files]); gl.value = ''; });
  ctl.projectButton = h('button', { type: 'button', class: 'btn quiet-button', id: 'load-project', text: 'Load project data folder', hidden: true, onclick: loadProjectData });
  // Bundled data (only shown when data/manifest.json lists datasets): one chooser per source slot.
  ctl.bundledBox = h('div', { class: 'bundled', id: 'bundled-data', hidden: true });
  // The genotype selector is the most used control, so it sits at the top of the sidebar.
  const filterField = (f) => {
    ctl[f] = multiSelect({ onChange: (v) => onSetting({ [f]: v }), ...(f === 'genotype' ? { rank: genotypeRank, placeholder: 'All — type genes, e.g. tax-2 sma-9' } : {}), ...(f === 'strain' ? { rank: genotypeRank, placeholder: 'All — type strain or genes' } : {}) });
    ctl[f].input.id = `ms-${f}`;
    return field(FIELD_LABELS[f], ctl[f].el, { tip: TIPS[f], id: `ms-${f}` });
  };
  // File loading: open when the site ships no data, closed once bundled data are found.
  ctl.ownData = h('details', { class: 'own-data', id: 'own-data', open: true }, h('summary', { text: 'Load your own data' }),
    h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: 'file-SKKU', text: 'SKKU CSV' }), ctl.pickSKKU),
    h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: 'file-JHU', text: 'JHU legacy CSV (optional)' }), ctl.pickJHU),
    h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: 'file-glossary', text: 'Glossary CSVs (optional)' }), gl),
    ctl.projectButton, fileList,
    hint('Files are read in this browser and never uploaded. Choosing a file replaces the loaded one and resets the filters to their defaults.'));
  // Shown once both sources can be had (loaded, or shipped with the site).
  ctl.show = h('div', { class: 'radio-group show-row', role: 'radiogroup', 'aria-label': 'Show data from', id: 'show-sources', hidden: true, title: 'With both, SKKU and JHU are calculated separately.' },
    h('div', { class: 'control-label', text: 'Show' }),
    SHOW_CHOICES.map(([label, v, sources]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'show_sources', value: v, onchange: () => showSources(sources) }), h('span', { text: label }))));

  // preset questions
  ctl.questionRow = h('button', { type: 'button', class: 'btn quiet-button', id: 'question-row', text: ROW_QUESTION.title, onclick: askRowQuestion, title: ROW_QUESTION.text });
  ctl.questionBack = h('button', { type: 'button', class: 'btn quiet-button', id: 'question-back', text: 'Back to my view', hidden: true, onclick: leaveQuestion });
  const within = checkbox('Also show the within-genotype comparison', false, (v) => onSetting({ row_within_genotype: v }), { id: 'row-within' }); ctl.rowWithin = within.input; ctl.rowWithinBox = within.el;
  ctl.questionHelp = h('button', { type: 'button', class: 'btn primary quiet-button', id: 'question-help', text: 'How to read these figures', onclick: () => openRowHelp(app) });
  // The sidebar is built as sections so that phones can show them in another order (see arrangeSidebar).
  const sec = (id, ...kids) => h('div', { class: 'side-sec', id }, ...kids);
  const secQuestions = sec('sec-questions', h('div', { class: 'section-title', text: 'Questions' }), ctl.questionRow, ctl.questionBack, ctl.questionHelp, ctl.rowWithinBox, h('hr'));
  const secData = sec('sec-data', h('div', { class: 'section-title', text: 'Data' }), ctl.show, ctl.bundledBox, ctl.ownData, h('hr'));
  const secFilters = sec('sec-filters', h('div', { class: 'section-title', text: 'Filters' }));
  for (const f of S.FILTER_FIELDS) {
    secFilters.append(filterField(f));
    if (f === 'bacteria') secFilters.append(hint('JHU data are all OP50, SKKU mostly OP50-1.'));
  }
  secFilters.append(h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'btn', id: 'example', text: 'Example comparison', onclick: () => resetFilters(true) }), h('button', { type: 'button', class: 'btn', id: 'clear', text: 'Clear filters', onclick: () => resetFilters(false) })),
    hint('Filters combine by intersection.'));
  const cmp = checkbox('Compare time periods', false, (v) => onSetting({ compare_periods: v }), { id: 'compare_periods' });
  ctl.compare = cmp.input;
  ctl.periodBox = h('div', { class: 'conditional', id: 'period-box' });
  ctl.periodMethod = h('div', { class: 'radio-group', role: 'radiogroup', 'aria-label': 'Periods from' },
    S.PERIOD_METHODS.map(([label, v]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'period_method', value: v, onchange: () => onSetting({ period_method: v }) }), h('span', { text: label }))));
  ctl.periodCount = select([2, 3, 4, 5, 6].map((n) => [String(n), n]), 2, (v) => onSetting({ period_count: +v }), { id: 'period_count' });
  ctl.cutoffs = S.CUTOFF_LABELS.map((label, i) => {
    const input = h('input', { type: 'date', class: 'form-control', id: `cutoff${i}`, value: S.CUTOFF_DEFAULTS[i] });
    input.addEventListener('change', () => { const c = [...s().period_cutoffs]; c[i] = input.value; onSetting({ period_cutoffs: c }); });
    return { wrap: h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: `cutoff${i}`, text: label }), input), input };
  });
  ctl.periodN = select(Array.from({ length: 9 }, (_, i) => [String(i + 2), i + 2]), 3, (v) => onSetting({ period_n: +v }), { id: 'period_n' });
  ctl.cutoffBlock = h('div', {}, field('Number of time periods', ctl.periodCount), ctl.cutoffs.map((c) => c.wrap),
    hint('Cutoffs must increase. Each cutoff starts the next period; dates before the first and after the last remain included.'));
  ctl.equalBlock = h('div', {}, field('Number of time periods', ctl.periodN),
    h('div', { id: 'period-help-balanced' }, hint('Consecutive periods balance observation counts in the current selection while keeping each assay date intact. Counts are pooled across selected strains; balance within each strain or in independent experiments is not guaranteed.')),
    h('div', { id: 'period-help-equal' }, hint('The distinct assay dates in the current selection are split, in order, into periods with near-equal numbers of dates. Works best with one strain selected; with several, the dates are pooled.')));
  ctl.periodSummary = h('div', { class: 'hint period-summary', id: 'period_summary' });
  ctl.periodBox.append(field('Periods from', ctl.periodMethod), ctl.cutoffBlock, ctl.equalBlock, ctl.periodSummary);
  const secPeriods = sec('sec-periods', h('div', { class: 'control-group' }, cmp.el, ctl.periodBox));
  ctl.dateFrom = h('input', { type: 'date', class: 'form-control', id: 'date-from', 'aria-label': 'Assay dates from' });
  ctl.dateTo = h('input', { type: 'date', class: 'form-control', id: 'date-to', 'aria-label': 'Assay dates to' });
  const dateChange = () => onSetting({ dates: [ctl.dateFrom.value || null, ctl.dateTo.value || null] });
  ctl.dateFrom.addEventListener('change', dateChange); ctl.dateTo.addEventListener('change', dateChange);
  ctl.cutMode = select(S.DATE_CUT_MODES, 'all', (v) => onSetting({ cut_mode: v }), { id: 'cut-mode', 'aria-label': 'Date cutoff' });
  ctl.cutDate = h('input', { type: 'date', class: 'form-control', id: 'cut-date', value: S.DATE_CUT_DEFAULT, 'aria-label': 'Cutoff date' });
  ctl.cutDate.addEventListener('change', () => { if (ctl.cutDate.value) onSetting({ cut_date: ctl.cutDate.value }); });
  ctl.cutBox = h('div', { class: 'form-group', id: 'cut-box' }, h('div', { class: 'control-label', text: 'Date cutoff (shortcut)' }), ctl.cutMode, ctl.cutDate,
    hint(`Sets the assay dates above. ${S.DATE_CUT_DEFAULT} is the last assay date of the manuscript data.`));
  ctl.coverage = h('div', { class: 'hint date-coverage', id: 'date_coverage' });
  ctl.fullRange = h('button', { type: 'button', class: 'link-button', text: 'Use full range', onclick: () => { const r = dateRange(); onSetting({ dates: r }); syncControls(); } });
  const undated = checkbox('Include undated observations', false, (v) => onSetting({ undated: v }), { id: 'undated' }); ctl.undated = undated.input;
  ctl.hoursFrom = h('input', { type: 'range', id: 'hours-from', min: 0, max: 10, step: 0.5, 'aria-label': 'Heat exposure from' });
  ctl.hoursTo = h('input', { type: 'range', id: 'hours-to', min: 0, max: 10, step: 0.5, 'aria-label': 'Heat exposure to' });
  ctl.hoursText = h('div', { class: 'range-text', id: 'hours-text' });
  const hoursChange = (which) => () => {
    let a = +ctl.hoursFrom.value, b = +ctl.hoursTo.value;
    if (a > b) { if (which === 'from') a = b; else b = a; }
    onSetting({ hours: [a, b] }); syncHours();
  };
  ctl.hoursFrom.addEventListener('input', hoursChange('from')); ctl.hoursTo.addEventListener('input', hoursChange('to'));
  ctl.runs = multiSelect({ placeholder: 'All recorded runs', onChange: (v) => onSetting({ runs: v }) }); ctl.runs.input.id = 'ms-runs';
  const datesGroup = (h('div', { class: 'control-group' }, h('div', { class: 'group-title', text: 'Dates, hours & experiments' }),
    h('div', { class: 'form-group' }, h('div', { class: 'control-label', text: 'Assay dates' }), h('div', { class: 'date-pair' }, ctl.dateFrom, h('span', { text: 'to' }), ctl.dateTo)),
    h('div', { class: 'hint date-coverage-wrap' }, ctl.coverage, ctl.fullRange), ctl.cutBox, undated.el,
    h('div', { class: 'form-group' }, h('div', { class: 'control-label', text: 'Heat exposure (hours)' }), ctl.hoursFrom, ctl.hoursTo, ctl.hoursText),
    field('Recorded runs', ctl.runs.el, { id: 'ms-runs' })));
  const quality = checkbox('Apply standard exclusions', true, (v) => onSetting({ quality: v }), { id: 'quality' }); ctl.quality = quality.input;
  ctl.datesNote = h('span', { class: 'sec-note', id: 'dates-note' });
  const secDates = collapsible('sec-dates', 'Dates, hours & experiments', ctl.datesNote, [datesGroup, quality.el]);
  const secKeep = collapsible('sec-keep', 'Keep this view', null, [
    h('hr'), h('div', { class: 'section-title', text: 'Keep this view' }),
    h('button', { type: 'button', class: 'btn', id: 'save-view', text: 'Save view (.json)', onclick: saveView }),
    (() => { const i = h('input', { type: 'file', accept: '.json,application/json', id: 'restore-view', class: 'file-input', 'aria-label': 'Restore a saved view' }); i.addEventListener('change', async () => { if (i.files[0]) await restoreView(i.files[0]); i.value = ''; }); return field('Restore a saved view', i, { id: 'restore-view' }); })(),
    h('div', { class: 'hint', id: 'loaded_at' })]);
  ctl.sections = { secQuestions, secData, secFilters, secPeriods, secDates, secKeep };
  side.append(secQuestions, secData, secFilters, secPeriods, secDates, secKeep);
  return side;
}
// A section that phones show folded under a heading button; the note beside the heading always states its current
// settings, so a folded section never hides a change. Wider screens ignore the button and show the section as before.
function collapsible(id, title, note, kids) {
  const body = h('div', { class: 'sec-body', id: `${id}-body` }, ...kids);
  const toggle = h('button', { type: 'button', class: 'sec-toggle', id: `${id}-toggle`, 'aria-expanded': 'false', 'aria-controls': `${id}-body` },
    h('span', { class: 'sec-toggle-title', text: title }), ...(note ? [note] : []));
  const el = h('div', { class: 'side-sec collapsible collapsed', id }, toggle, body);
  toggle.addEventListener('click', () => { const open = el.classList.toggle('collapsed') === false; toggle.setAttribute('aria-expanded', String(open)); });
  return el;
}
// Desktop keeps the original sidebar order. Phones put the main filters first; the nodes are moved (not only shown
// in another order) so that screen readers and keyboard focus follow what is on screen.
function arrangeSidebar(side, phone) {
  const c = ctl.sections; const done = side.querySelector('#filters-done');
  const order = phone ? [c.secFilters, c.secData, c.secQuestions, c.secPeriods, c.secDates, c.secKeep] : [c.secQuestions, c.secData, c.secFilters, c.secPeriods, c.secDates, c.secKeep];
  side.append(...order, ...(done ? [done] : []));
}
// Current settings of the Dates, hours & experiments section, in a few words.
function datesNote() {
  const st = app.settings; if (!st) return '';
  const full = dateRange(); const d = st.dates || [];
  const dates = !d.some(Boolean) || (d[0] === full[0] && d[1] === full[1]) ? 'all dates' : `${d[0] || '…'} to ${d[1] || '…'}`;
  return [st.hours?.length ? `${st.hours.join('–')} h` : '', dates, st.undated ? 'with undated' : '', st.runs?.length ? `${st.runs.length} runs` : '', st.quality ? '' : 'standard exclusions off'].filter(Boolean).join(' · ');
}

const bundledFor = (src) => app.bundled?.datasets.filter((d) => d.source === src) || [];
// Chart the chosen sources. A source that is shipped with the site but not loaded is loaded first. The view is kept;
// the diet filter, genotypes, dates and hours are adjusted only where the shown data call for it.
async function showSources(next) {
  const view = copy(app.settings); const before = view.sources;
  const kept = { question: app.question, pairing: copy(app.pairing), auc: copy(app.auc), genotypeMemory: app.genotypeMemory };
  const spanBefore = dateRange(); const hoursBefore = defaultHours(before);
  const missing = next.filter((src) => !app.frames[src]);
  for (const src of missing) {
    const entries = bundledFor(src); const entry = entries.find((d) => d.default) || entries[0];
    if (entry) await loadBundledDataset(entry);
    if (!app.frames[src]) { syncControls(); return; }
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (missing.length) {
    Object.assign(app, kept);
    app.settings = view;
    if (same(view.dates, spanBefore)) view.dates = dateRange();   // the full range stays the full range
  }
  const patch = { sources: next };
  const bacteria = S.bacteriaOnSourceChange(app.rows, before, next, app.settings.bacteria);   // untouched diet filter follows the sources
  if (bacteria) { patch.bacteria = bacteria; toast(`Bacterial diet filter is now ${bacteria.join(', ') || 'empty (all)'}, the default for the selected sources.`); }
  const g = S.genotypesForSources(app.rows, next, app.settings.genotype, app.genotypeMemory);
  patch.genotype = g.genotype; app.genotypeMemory = g.memory;
  const gone = [...(g.dropped.length ? [`Genotype: ${g.dropped.join(', ')}`] : []), ...dropAbsent(patch, next, SCOPED_FIELDS)];
  if (gone.length) toast(`Not in ${next.join(' or ')} data, so not selected. ${gone.join('; ')}.`, 'warning');
  if (same(app.settings.hours, hoursBefore)) patch.hours = defaultHours(next);
  app.selected = null;
  onSetting(patch); syncControls();
}
function syncHours() {
  const [a, b] = app.settings.hours;
  ctl.hoursFrom.value = a; ctl.hoursTo.value = b;
  ctl.hoursText.textContent = `${a} – ${b} h`;
}
function syncControls() {
  const s = app.settings;
  setFilterChoices();
  ctl.questionBack.hidden = !app.question; ctl.questionHelp.hidden = !app.question; syncBundled(); ctl.rowWithin.checked = s.row_within_genotype === true;
  ctl.rowWithinBox.hidden = !app.question && !ctl.rowWithin.checked;   // offered with the question
  ctl.compare.checked = s.compare_periods;
  ctl.periodBox.hidden = !s.compare_periods;
  ctl.periodMethod.querySelectorAll('input').forEach((i) => { i.checked = i.value === s.period_method; });
  ctl.periodCount.value = String(s.period_count); ctl.periodN.value = String(s.period_n);
  ctl.cutoffBlock.hidden = s.period_method !== 'cutoffs'; ctl.equalBlock.hidden = s.period_method === 'cutoffs';
  document.getElementById('period-help-balanced').hidden = s.period_method !== 'balanced';
  document.getElementById('period-help-equal').hidden = s.period_method !== 'equal';
  ctl.cutoffs.forEach((c, i) => { c.input.value = s.period_cutoffs[i]; c.wrap.hidden = i > 0 && i >= s.period_count - 1; });
  for (const f of S.FILTER_FIELDS) ctl[f].setValue(s[f]);
  ctl.runs.setValue(s.runs);
  ctl.dateFrom.value = s.dates[0] || ''; ctl.dateTo.value = s.dates[1] || '';
  ctl.cutMode.value = s.cut_mode; ctl.cutDate.value = s.cut_date; ctl.cutDate.hidden = s.cut_mode === 'all';
  ctl.undated.checked = s.undated; ctl.quality.checked = s.quality;
  const [lo, hi] = hourRange(); for (const e of [ctl.hoursFrom, ctl.hoursTo]) { e.min = lo; e.max = hi; }
  syncHours();
  for (const c of app.sections) c.syncControls?.();
  document.getElementById('loaded_at').textContent = app.loadedAt ? `Loaded ${app.loadedAt.toLocaleString()}` : '';
}
// The name shown for a loaded source: the bundled dataset's label, or the file name.
export function sourceName(src) {
  const f = app.files[src]; if (!f) return src;
  const e = app.bundled?.datasets.find((d) => d.source === src && d.sha256 === f.sha256);
  const label = e ? e.label : f.name;
  return label.startsWith(src) ? label : `${src}: ${label}`;
}
export function refreshChoices() {
  setFilterChoices();
  const lines = T.dateCoverageLines(app.rows);
  clear(ctl.coverage).append(h('div', { class: 'cov-title', text: 'Loaded data' }), ...lines.map((l) => h('div', { text: l })));
  for (const c of app.sections) c.refreshChoices?.();
}
// A bundled entry is marked only while its own file is the one loaded; otherwise say what is shown instead.
function syncBundled() {
  const shown = app.settings.sources;
  ctl.show.hidden = !['SKKU', 'JHU'].every((src) => app.frames[src] || bundledFor(src).length);
  for (const i of ctl.show.querySelectorAll('input')) i.checked = SHOW_CHOICES.some(([, v, sources]) => v === i.value && sources.length === shown.length && sources.every((x) => shown.includes(x)));
  for (const src of ['SKKU', 'JHU']) {
    const section = ctl.bundledBox.querySelector(`#bundled-${src}`);
    if (section) section.hidden = !shown.includes(src);   // dataset choices only for the sources on screen
    const entries = bundledFor(src);
    if (!entries.length) continue;
    const loaded = app.files[src];
    const match = entries.find((d) => d.sha256 === loaded?.sha256);
    for (const i of ctl.bundledBox.querySelectorAll(`#scope_${src} input[type=radio]`)) i.checked = i.value === match?.id;
    const note = ctl.bundledBox.querySelector(`#bundled-note-${src}`);
    if (!note) continue;
    note.hidden = !!match; clear(note);
    if (match) continue;
    note.append(loaded ? `Your ${src} file: ${loaded.name} ` : `No ${src} data loaded.`);
    if (src === 'JHU' && entries.length === 1) note.append(h('button', { type: 'button', class: 'link-button', id: 'use-published-jhu', text: 'Use the published file', onclick: () => keepView(() => loadBundledDataset(entries[0])) }));
  }
}
// Load or replace a file without losing the current filters and shown sources.
async function keepView(load) {
  const view = copy(app.settings);
  await load();
  const patch = {}; const gone = dropAbsent(patch, view.sources, ['genotype', ...SCOPED_FIELDS]);
  app.settings = { ...view, ...patch }; syncControls(); app.update();
  if (gone.length) toast(`Not in the loaded data, so no longer selected. ${gone.join('; ')}.`, 'warning');
}
function refreshFileList() {
  syncBundled();
  const box = clear(ctl.fileList);
  for (const src of ['SKKU', 'JHU']) {
    if (!app.files[src]) continue;
    box.append(h('div', { class: 'file-item', 'data-source': src }, h('div', {}, h('b', { text: `${src}: ` }), app.files[src].name), h('div', { class: 'hint', text: `${app.frames[src].rows.length.toLocaleString('en-US')} rows` }),
      h('button', { type: 'button', class: 'link-button', text: 'Remove', onclick: () => removeSource(src) })));
  }
  for (const g of app.glossaryFiles) box.append(h('div', { class: 'file-item' }, h('div', {}, h('b', { text: 'Glossary: ' }), g.name)));
}

function resetFilters(example) {
  exitQuestion();
  const s = app.settings;
  const all = Object.keys(app.frames).length ? ['SKKU', 'JHU'].filter((x) => app.frames[x]) : [];
  const shown = s.sources.filter((x) => app.frames[x]);   // "Clear filters" keeps the data on screen
  const sources = example ? (app.frames.SKKU ? ['SKKU'] : all) : shown.length ? shown : all;
  app.genotypeMemory = null;
  Object.assign(s, {
    sources,
    genotype: example ? ['wild type', 'sma-9(wk55)'].filter((g) => app.rows.some((r) => r.genotype === g)) : [], strain: [],
    culture: example ? ['20°C'] : [], bacteria: example ? ['OP50-1'] : [], config: example ? ['standard'] : [], sync: example ? ['standard'] : [],
    runs: [], dates: dateRange(), cut_mode: 'all', cut_date: S.DATE_CUT_DEFAULT, hours: defaultHours(sources), undated: !example, date_selection: 'all', quality: true, compare_periods: false,
    period_cutoffs: [...S.CUTOFF_DEFAULTS], period_count: 2, period_method: 'cutoffs', period_n: 3, panel_page: 1, excluded: [],
  });
  app.selected = null;
  syncControls(); app.update();
}

// ---- saved views ------------------------------------------------------------------------------
function saveView() {
  const hashes = Object.fromEntries(Object.entries(app.files).map(([k, v]) => [k, v.sha256]));
  const files = Object.fromEntries(Object.entries(app.files).map(([k, v]) => [k, v.name]));
  const doc = S.viewDocument({ settings: app.settings, pairing: app.pairing, auc: app.auc, files, hashes, savedAt: new Date().toISOString() });
  doc.hash_algorithm = 'sha256';
  download(`thermo-view-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(doc, null, 2), 'application/json');
}
async function restoreView(file) {
  try {
    const view = JSON.parse(await file.text());
    const { settings: rawSettings, pairing, auc } = S.validateView(view);
    // Manual exclusions are row-based: apply them only when the loaded data match the fingerprints saved with the view.
    const loaded = Object.fromEntries(Object.entries(app.files).map(([k, v]) => [k, v.sha256]));
    const rec = S.reconcileRestoredView(view, rawSettings, loaded);
    const settings = rec.settings; const { status, withheld } = rec;
    app.settings = settings; app.question = null; closeRowHelp();   // a saved view opens as an ordinary view
    app.pairing = pairing ? { ...S.defaultPairing(), ...pairing } : S.defaultPairing();
    app.auc = auc ? { reference: auc.reference, comparison: auc.comparison } : { reference: '', comparison: '' };
    app.selected = null;
    syncControls(); app.update();
    if (status === 'nodata') toast('View restored, but no data are loaded. Load your CSVs, then restore the view again.', 'warning', true);
    else if (status === 'differ') toast(`View restored, but the data files differ from the ones it was saved with, so results may have changed.${withheld ? ` ${withheld} saved manual exclusion${withheld === 1 ? ' was' : 's were'} NOT applied, because row-based exclusions could remove different observations in a different file. Restore this view with the original CSV to apply ${withheld === 1 ? 'it' : 'them'}.` : ''}`, 'warning', true);
    else toast('View restored; the data files match.');
  } catch (e) { toast(`Cannot restore this view: ${e.message}`, 'error', true); }
}

// ---- bundled data (data/manifest.json) ------------------------------------------------------------------
// The manifest lists CSVs shipped with the site. Each entry fills one source slot (SKKU or JHU); choosing another
// entry for the same slot replaces it. Every file is checked against its SHA-256 before use. With no manifest, or
// an empty one, nothing changes: the viewer asks for the user's own CSVs as before.
function validBundledManifest(m) {
  return m && m.manifest_version === 1 && Array.isArray(m.datasets)
    && m.datasets.every((d) => d && ['SKKU', 'JHU'].includes(d.source) && /^[\w.\-]+\.csv$/.test(d.file || '') && /^[0-9a-f]{64}$/.test(d.sha256 || '') && d.id && d.label);
}
async function fetchBundled(name, sha) {
  const r = await fetch(`data/${encodeURIComponent(name)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const buffer = await r.arrayBuffer();
  if (sha) { const got = await sha256(buffer); if (got !== sha) throw new Error(`${name} does not match its recorded SHA-256, so it was not loaded.`); }
  return new File([buffer], name, { type: 'text/csv' });
}
// Radio buttons that choose which dataset fills a source slot (for example the manuscript data or all SKKU data).
function scopeControl(src, options, current, onChange) {
  const name = `scope_${src}`;
  return h('div', { class: 'radio-group scope', role: 'radiogroup', 'aria-label': `${src} data scope`, id: name },
    h('div', { class: 'control-label', text: `${src} data` }),
    options.map(([label, v]) => h('label', { class: 'check' }, h('input', { type: 'radio', name, value: v, checked: v === current, onchange: () => onChange(v) }), h('span', { text: label }))));
}
async function loadBundledDataset(entry) {
  try { await loadSource(entry.source, await fetchBundled(entry.file, entry.sha256)); }
  catch (e) { toast(`Could not load ${entry.label}: ${e.message}`, 'error', true); syncBundled(); }
}
// Switching datasets from the sidebar keeps the selected genotypes that the newly shown data also contain.
async function switchDataset(entry) {
  const keep = [...app.settings.genotype]; const strains = [...app.settings.strain]; const shown = [...app.settings.sources];
  await loadBundledDataset(entry);
  if (app.files[entry.source]?.sha256 !== entry.sha256) return;
  keepShown(entry.source, shown);
  const there = keep.filter((g) => shownRows().some((r) => r.genotype === g));
  if (there.length) app.settings.genotype = there;
  const lost = keep.filter((g) => !there.includes(g));
  const patch = { strain: strains };
  const gone = [...(lost.length ? [`Genotype: ${lost.join(', ')}`] : []), ...dropAbsent(patch, app.settings.sources, ['strain'])];
  app.settings.strain = patch.strain;
  if (there.length || strains.length) { syncControls(); app.update(); }
  if (gone.length) toast(`Not in ${entry.label}, so no longer selected. ${gone.join('; ')}.`, 'warning');
}
// Loading a file shows that source alone; when another was on screen beside it, put it back.
function keepShown(loaded, shown) {
  if (!shown.includes(loaded) || shown.length < 2 || !shown.every((x) => app.frames[x])) return;
  const bacteria = S.bacteriaOnSourceChange(app.rows, [loaded], shown, app.settings.bacteria);
  Object.assign(app.settings, { sources: shown }, bacteria ? { bacteria } : {});
  syncControls(); app.update();
}
async function detectBundledData() {
  try {
    const r = await fetch('data/manifest.json', { cache: 'no-store' });
    if (!r.ok) return;
    const m = await r.json();
    if (!validBundledManifest(m)) { console.warn('data/manifest.json is not a valid manifest; ignoring it.'); return; }
    if (!m.datasets.length) return;
    app.bundled = m;
    const box = clear(ctl.bundledBox); box.hidden = false; ctl.ownData.open = false;
    for (const src of ['SKKU', 'JHU']) {
      const entries = m.datasets.filter((d) => d.source === src); if (!entries.length) continue;
      const first = (entries.find((d) => d.default) || entries[0]).id;
      const note = h('div', { class: 'hint bundled-note', id: `bundled-note-${src}`, hidden: true });
      // JHU has one published file, so it is named rather than offered as a choice
      const choice = src === 'JHU' && entries.length === 1
        ? h('div', { class: 'hint', text: `${entries[0].label}.` })
        : scopeControl(src, entries.map((d) => [d.label, d.id]), first, async (v) => { await switchDataset(entries.find((d) => d.id === v)); });
      box.append(h('div', { class: 'include-source', id: `bundled-${src}` }, choice, note));
    }
    // Open with the entries marked "default" (JHU first, so SKKU is the one shown with its own defaults).
    for (const src of ['JHU', 'SKKU']) { const d = m.datasets.find((x) => x.source === src && x.default); if (d) await loadBundledDataset(d); }
    syncControls();
    if (m.glossary?.length) { try { await loadGlossaryFiles(await Promise.all(m.glossary.map((n) => fetchBundled(n)))); } catch (e) { console.warn(e.message); } }
  } catch { /* no manifest: file pickers only */ }
}

// ---- project data folder (only when launched with tools/preview.py) ------------------------------------
async function detectProjectData() {
  try {
    const r = await fetch('/__data__/index.json', { cache: 'no-store' });
    if (!r.ok) return;
    app.projectData = await r.json();
    ctl.projectButton.hidden = false;
  } catch { /* opened without the local server: file pickers only */ }
}
async function loadProjectData() {
  const fetchFile = async (name) => { const r = await fetch(`/__data__/${encodeURIComponent(name)}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`${name}: ${r.status}`); return new File([await r.blob()], name, { type: 'text/csv' }); };
  try {
    const { sources, glossary, skku_scopes: scopes } = app.projectData;
    if (glossary?.length) await loadGlossaryFiles(await Promise.all(glossary.map(fetchFile)));
    // Load JHU first so the SKKU file, the one chosen last, is the one shown with its own defaults.
    // When a manuscript file is available it opens first; the scope buttons switch to all SKKU data.
    const skkuFirst = scopes?.length ? scopes[0] : null;
    if (sources.JHU) await loadSource('JHU', await fetchFile(sources.JHU));
    if (skkuFirst) {
      await loadSource('SKKU', await fetchFile(skkuFirst.file));
      const box = clear(ctl.bundledBox); box.hidden = false;
      box.append(h('div', { id: 'bundled-SKKU' }, h('div', { class: 'control-label', text: 'Data scope' }),
        scopeControl('SKKU', scopes.map((d) => [d.label, d.id]), skkuFirst.id, async (v) => { const d = scopes.find((x) => x.id === v); const shown = [...app.settings.sources]; await loadSource('SKKU', await fetchFile(d.file)); keepShown('SKKU', shown); }),
        hint('The manuscript data open by default. Choose All SKKU data to see every record in the file.')));
      syncControls();
    } else if (sources.SKKU) await loadSource('SKKU', await fetchFile(sources.SKKU));
  } catch (e) { toast(`Could not load the project data folder: ${e.message}`, 'error', true); }
}

// ---- page ----------------------------------------------------------------------------------------------
export function start() {
  const root = document.getElementById('app');
  const side = buildSidebar();
  const welcome = h('div', { class: 'card welcome', id: 'welcome' }, h('h2', { text: 'Choose your data to begin' }),
    h('p', { text: 'Choose the SKKU CSV in the sidebar (and, optionally, the JHU legacy CSV and the glossary CSVs). Everything is computed in this browser; no data leave this computer.' }),
    h('p', { class: 'hint', text: 'To update your data later, simply choose the newer CSV. A browser refresh clears the loaded files; choose them again. Saved views store settings, not data.' }));
  const metrics = h('div', { class: 'metrics', id: 'metrics' });
  const curves = createCurves(app); const rowfx = createRowEffect(app); const auc = createAuc(app); const pairing = createPairing(app); const detail = createDetail(app);
  const main = h('div', { class: 'main-content' }, welcome, metrics, curves.el, rowfx.el, auc.el, pairing.el, detail.el);
  // Phones: the figures come first and the sidebar opens from this bar, which also says which filters are in use.
  // Named for what it does (a first-time visitor may take the chart for a static figure); the panel's own heading stays "Filters".
  const OPEN_LABEL = 'Change comparison';
  const filterToggle = h('button', { type: 'button', class: 'btn primary', id: 'filters-toggle', 'aria-expanded': 'false', 'aria-controls': 'filters-panel', text: OPEN_LABEL });
  const filterSummaryText = h('span', { class: 'filter-summary-text' });
  const filterSummary = h('button', { type: 'button', class: 'filter-summary', id: 'filter-summary', 'aria-label': 'View all current filters', onclick: () => modal('Current filters', h('p', { text: activeFilters(true) }), { id: 'selection-dialog' }) }, filterSummaryText);
  let figureScroll = 0;
  const setFiltersOpen = (open) => {
    if (open) figureScroll = window.scrollY;
    // Dismiss the software keyboard before returning to the figures.
    if (side.contains(document.activeElement)) document.activeElement.blur();
    document.body.classList.toggle('filters-open', open); filterToggle.setAttribute('aria-expanded', String(open));
    filterToggle.textContent = open ? 'Show figures' : OPEN_LABEL;
    if (!open) { filterToggle.focus({ preventScroll: true }); window.scrollTo({ top: figureScroll }); }
    else { side.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }
  };
  filterToggle.addEventListener('click', () => setFiltersOpen(!document.body.classList.contains('filters-open')));
  side.id = 'filters-panel'; side.tabIndex = -1; side.setAttribute('role', 'region'); side.setAttribute('aria-label', 'Data and filters');
  side.append(h('button', { type: 'button', class: 'btn primary filters-done', id: 'filters-done', text: 'Show figures', onclick: () => setFiltersOpen(false) }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && narrow() && document.body.classList.contains('filters-open') && !document.querySelector('dialog[open]')) setFiltersOpen(false);
  });
  const filterBar = h('div', { class: 'filter-bar', id: 'filter-bar' }, filterToggle, filterSummary);
  arrangeSidebar(side, narrow());
  // while a question is active, the AUC and paired-date cards (which say nothing about row position) are hidden
  app.sections = [
    { render() { filterSummaryText.textContent = activeFilters(); ctl.datesNote.textContent = datesNote(); }, syncControls() {} },
    { render(view) { welcome.hidden = !view.empty; metrics.hidden = !view.ok; for (const el of [curves.el, detail.el]) el.hidden = !!view.empty; for (const el of [auc.el, pairing.el]) el.hidden = !!view.empty || !!app.question; if (view.ok) renderMetrics(metrics, view); }, syncControls() {} },
    { render(view) { renderPeriodSummary(view); }, syncControls() {} },
    curves, rowfx, auc, pairing, detail,
  ];
  root.append(
    h('div', { class: 'topbar' }, h('div', {}, h('div', { class: 'eyebrow', text: 'THERMO / DATA WORKSPACE' }), h('h1', { text: 'Thermotolerance explorer' }), h('p', {}, 'Heat survival of ', h('i', { text: 'C. elegans' }), '. Follow the curve. Find the experiment behind it.')),
      h('span', { class: 'local-badge', text: 'RUNS IN YOUR BROWSER · NOTHING UPLOADED' })),
    h('div', { class: 'workspace' }, filterBar, side, main),
    h('div', { class: 'footer' }, 'THERMOTOLERANCE EXPLORER', h('span', { text: 'Computed in your browser · traceable observations · reproducible views' })));
  app.syncAll = syncControls;
  app.sourceName = sourceName;
  // Back to the opening comparison: genotype curves of wild type and sma-9 under the usual conditions.
  app.canReset = () => ['wild type', 'sma-9(wk55)'].every((g) => app.rows.some((r) => r.genotype === g));
  app.resetDefault = () => {
    const d = S.defaultSettings(); exitQuestion();
    Object.assign(app.settings, { group: d.group, facet: d.facet, mode: 'points', unit: d.unit, uncertainty: d.uncertainty, date_selection: d.date_selection, row_within_genotype: false });
    resetFilters(true);
  };
  refreshChoices(); syncControls(); detectProjectData(); detectBundledData();
  // Figures depend only on the width. Phones resize the window height while scrolling (the address bar shows and hides),
  // which must not redraw the figures or close an open point card.
  let lastWidth = window.innerWidth;
  let wasNarrow = narrow();
  window.addEventListener('resize', debounce(() => {
    const isNarrow = narrow();
    if (window.innerWidth === lastWidth && isNarrow === wasNarrow) return;
    if (!isNarrow && wasNarrow) {
      document.body.classList.remove('filters-open'); filterToggle.setAttribute('aria-expanded', 'false'); filterToggle.textContent = OPEN_LABEL;
    }
    if (isNarrow !== wasNarrow) arrangeSidebar(side, isNarrow);
    lastWidth = window.innerWidth; wasNarrow = isNarrow; app.update();
  }, 200));
  hideTipsOnTouch();
  render();
  window.thermo = app;   // handle for the browser tests
}
// The filters in use, in one line (shown beside the Filters button on phones).
function activeFilters(full = false) {
  const st = app.settings; if (!st) return '';
  const parts = [(st.sources || []).map(sourceName).join(' + ')];
  for (const f of S.FILTER_FIELDS) {
    const v = st[f] || []; if (!v.length) continue;
    const tag = full ? `${FIELD_LABELS[f]}: ` : ({ config: 'configuration ', sync: 'synchronization ' }[f] || '');
    parts.push(!full && v.length > 3 ? `${v.length} ${FIELD_LABELS[f].toLowerCase()} values` : tag + v.join(', '));
  }
  if (st.hours?.length) parts.push(`heat exposure ${st.hours.join('–')} h`);
  if (st.dates?.some(Boolean)) parts.push(`assay dates ${st.dates.map((d) => d || 'any').join(' to ')}`);
  if (st.undated) parts.push('including undated observations');
  if (st.runs?.length) parts.push(full ? `Recorded runs: ${st.runs.join(', ')}` : `${st.runs.length} selected recorded runs`);
  parts.push(st.quality ? 'standard exclusions on' : 'standard exclusions off');
  if (st.excluded?.length) parts.push(`${st.excluded.length} manually excluded observations`);
  return parts.filter(Boolean).join(' · ');
}
function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

function renderMetrics(el, view) {
  const d = view.data;
  const m = (n, label) => h('div', { class: 'metric' }, h('div', { class: 'metric-value', text: n.toLocaleString('en-US') }), h('div', { class: 'metric-label', text: label }));
  clear(el).append(m(d.length, 'observations'), m(new Set(d.map((r) => r.run_id)).size, 'recorded runs'),
    m(new Set(d.map((r) => r.genotype)).size, 'genotypes'));
}
function renderPeriodSummary(view) {
  const box = clear(ctl.periodSummary);
  if (!view.ok || !app.settings.compare_periods) return;
  const lines = T.describeTimePeriods(view.data);
  if (!lines.length) return;
  box.append(h('div', { class: 'cov-title', text: 'Current selection' }), ...lines.map((x) => h('div', { class: 'period-line' }, h('div', { text: x.replace(/: [^:]*$/, '') }), h('div', { class: 'period-counts', text: x.replace(/^.*: /, '') }))));
}
