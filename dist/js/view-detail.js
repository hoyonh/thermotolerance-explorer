// Detail tabs: point inspector, observations, summary, glossary, methods & provenance.
import { h, clear, hint, tabs, analysisTable, toast } from './ui.js';
import { asCharacter, orderBy, sortUnique } from './rcompat.js';
import { plateIdentified } from './data.js';
import { GLOSSARY_HEADINGS, configParts } from './glossary.js';
import { safePage } from './pipeline.js';
import { message } from './view-curves.js';

const DETAIL_COLUMNS = ['observation_id', 'date', 'expt', 'row', 'hours', 'strain', 'genotype', 'survival_pct', 'alive', 'dead', 'Rup', 'suicide', 'missing', 'note'];
const ROWS_PER_PAGE = 25;

export function createDetail(app) {
  const inspector = h('div', { id: 'point_detail' });
  const exclusionText = h('div', { class: 'hint', id: 'excluded_count' });
  const plateBox = h('div', { id: 'plate_detail' });
  const inspectorPane = h('div', {}, inspector,
    h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'btn', id: 'exclude_point', text: 'Exclude selected observation', onclick: excludeSelected }),
      h('button', { type: 'button', class: 'btn', id: 'clear_exclusions', text: 'Clear manual exclusions', onclick: () => { app.settings.excluded = []; app.update(); } })),
    exclusionText, plateBox);

  let search = ''; let page = 1;
  const searchInput = h('input', { type: 'text', class: 'form-control', id: 'row_search', placeholder: 'Strain, date, note, experiment…', 'aria-label': 'Search selected rows' });
  searchInput.addEventListener('input', () => { search = searchInput.value; page = 1; pageInput.value = 1; renderRows(); });
  const pageInput = h('input', { type: 'number', class: 'form-control', id: 'row_page', min: 1, step: 1, value: 1, 'aria-label': 'Page (25 rows)' });
  pageInput.addEventListener('change', () => { page = Math.trunc(+pageInput.value) || 1; renderRows(); });
  const rowCount = h('div', { class: 'hint', id: 'row_count' });
  const rowTable = h('div', { id: 'rows' });
  const rowsPane = h('div', {}, h('div', { class: 'table-controls' }, h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: 'row_search', text: 'Search selected rows' }), searchInput),
    h('div', { class: 'form-group' }, h('label', { class: 'control-label', for: 'row_page', text: 'Page (25 rows)' }), pageInput)), rowCount, rowTable);
  const summaryPane = h('div', { id: 'summary_table' });
  const glossaryPane = h('div', { id: 'glossary_tab' });
  const methodsPane = h('div', { id: 'methods' });

  const ts = tabs([{ id: 'inspector', label: 'Point inspector' }, { id: 'rows', label: 'Observations' }, { id: 'summary', label: 'Summary' }, { id: 'glossary', label: 'Glossary' }, { id: 'methods', label: 'Methods & provenance' }], { onSelect: () => {} });
  ts.panes[0].append(inspectorPane); ts.panes[1].append(rowsPane); ts.panes[2].append(summaryPane); ts.panes[3].append(glossaryPane); ts.panes[4].append(methodsPane);
  const el = h('div', { class: 'card detail-card', id: 'detail-card' }, ts.el);

  let lastView = null;
  const orderedRows = (view) => {
    const q = search.trim().toLowerCase();
    let d = view.data;
    if (q) d = d.filter((r) => DETAIL_COLUMNS.some((c) => String(asCharacter(r[c]) ?? '').toLowerCase().includes(q)));
    return orderBy(d, [[(r) => r.date, 'number'], [(r) => (typeof r.expt === 'number' ? r.expt : asCharacter(r.expt)), 'collate'], [(r) => r.row, 'number'], [(r) => r.hours, 'number']]);
  };
  function renderRows() {
    if (!lastView?.ok) return;
    const d = orderedRows(lastView); const pages = Math.max(1, Math.ceil(d.length / ROWS_PER_PAGE));
    page = safePage(page, pages); pageInput.value = page;
    rowCount.textContent = `${d.length} matching rows · ${pages} pages`;
    clear(rowTable).append(analysisTable(d.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE), DETAIL_COLUMNS));
  }
  function selectedRow(view) { return app.selected && !app.selected.startsWith('mean::') ? view.data.find((r) => r.observation_id === app.selected) : null; }
  function excludeSelected() {
    const row = lastView?.ok ? selectedRow(lastView) : null;
    if (!row) { toast('Click an individual observation first.'); return; }
    app.settings.excluded = [...new Set([...app.settings.excluded, row.observation_id])];
    app.update();
  }
  function renderInspector(view) {
    clear(inspector); clear(plateBox);
    exclusionText.textContent = `${app.settings.excluded.length} manually excluded observations in this view.`;
    if (!view.ok) { inspector.append(message(view.message)); return; }
    const key = app.selected;
    if (key === null) { inspector.append(h('div', { class: 'empty-detail' }, h('h3', { text: 'Every point has a story.' }), h('p', { text: 'Click an observation to inspect its counts, assay notes and related plates. Click a mean point to see its summary.' }))); return; }
    if (key.startsWith('mean::')) {
      const s = view.summary.find((x) => `mean::${x.panel}::${x.curve}::${x.hours}` === key);
      if (!s) { inspector.append(h('p', { text: 'The selected mean is outside the current filters.' })); return; }
      inspector.append(h('h3', { text: `${s.curve} · ${s.hours} hours` }), h('p', { text: `Mean ${s.mean.toFixed(2)}% · ${s.n_observations} observations · ${s.n_runs} recorded runs · SE ${Number.isFinite(s.se) ? (Math.round(s.se * 100) / 100) : 'undefined'}` }));
      return;
    }
    const r = selectedRow(view);
    if (!r) { inspector.append(h('p', { text: 'The selected observation is excluded or outside the current filters.' })); return; }
    const meaning = r.source === 'JHU' && r.config === 'standard' ? 'Incubator: JHU routine setup, no inner container. For plate details see Hwang et al. 2020.' : describeConfig(app, r.config);
    inspector.append(...[h('h3', { text: `${r.strain} · ${r.date ?? 'undated'} · ${r.hours} hours` }), h('p', { text: `${r.genotype} | ${r.culture} | ${r.bacteria} | ${r.config}` }),
      meaning ? hint(meaning) : null,
      h('p', { text: `Survival ${r.survival_pct.toFixed(2)}% · alive ${r.alive} · dead ${r.dead} · ruptured ${r.Rup} · suicide ${r.suicide} · missing ${r.missing}` }),
      h('p', { text: `Original strain: ${asCharacter(r.raw_strain) ?? 'NA'} · original diet: ${asCharacter(r.raw_bacteria) ?? 'NA'}` }),
      h('p', { text: `File: ${app.files[r.source]?.name ?? r.source} · data row ${r.source_row} · experiment ${asCharacter(r.expt) ?? 'NA'} · row ${asCharacter(r.row) ?? 'NA'}` }),
      h('p', { text: `Note: ${r.note ? r.note : '—'}` }),
      plateIdentified(r) ? null : hint('Date, experiment or row not recorded, so this plate is not linked to others.')].filter(Boolean));
    if (plateIdentified(r)) plateBox.append(h('h3', { text: 'Related plates' }), hint('Plates with the same date, experiment, row, strain and conditions, including the selected one.'), analysisTable(orderBy(view.data.filter((x) => x.plate_id === r.plate_id), [[(x) => x.hours, 'number']]), DETAIL_COLUMNS));
  }
  function renderGlossary() {
    const g = app.glossary; clear(glossaryPane);
    if (!g.terms.length && !g.configs.length) { glossaryPane.append(h('p', { text: 'No glossary is loaded. Choose data/glossary.csv and data/config_glossary.csv under “Glossary CSVs (optional)” in the sidebar to see plain-language meanings of the condition codes here and in the filters.' })); return; }
    const table = (header, rows) => h('table', { class: 'data-table glossary-table' }, h('thead', {}, h('tr', {}, header.map((x) => h('th', { text: x })))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))));
    const code = (t) => h('code', { text: t });
    const inData = sortUnique(app.rows.map((r) => r.config));
    const codes = inData.length ? inData : g.configs.map((c) => c.config);
    const configRows = codes.map((c) => {
      const row = g.configs.find((x) => x.config === c); const inc = ['bare', 'cfloor'].includes(c) ? c : 'standard';
      if (!row) return [code(c), ['bare', 'cfloor', 'standard'].includes(c) ? '' : h('em', { text: 'Not in config_glossary.csv' }), inc, '', '', ''];
      return [code(c), row.label1, inc, row.synchronization, row.growth, row.assay];
    });
    const cats = [...new Set([...Object.keys(GLOSSARY_HEADINGS).filter((k) => g.terms.some((t) => t.category === k)), ...g.terms.map((t) => t.category)])];
    glossaryPane.append(h('p', { text: 'Plain-language meanings of the condition codes used in the filters. Open a Bacterial diet, Configuration or Synchronization filter to see the same meanings next to each code.' }),
      h('h3', { text: 'Configuration codes' }),
      hint('A configuration code gives two things: the incubator setup, and how the worms and plates were prepared (synchronization, growth plate, assay plate). “standard” is the routine setup at each site (SKKU: inner container on a rack; JHU: no inner container). Plate and synchronization details listed here describe SKKU assays.'),
      table(['Code', 'Plot label', 'Incubator', 'Synchronization', 'Growth plate', 'Assay plate'], configRows),
      ...cats.map((cat) => [h('h3', { text: GLOSSARY_HEADINGS[cat] ?? cat[0].toUpperCase() + cat.slice(1) }),
        table(['Code', 'Meaning'], g.terms.filter((t) => t.category === cat).map((t) => [code(t.item), t.definition]))]).flat());
  }
  function renderMethods() {
    clear(methodsPane);
    const section = (title, ...text) => [h('h3', { text: title }), ...text.map((t) => h('p', { text: t }))];
    methodsPane.append(
      ...section('Observations and survival',
        'Each observation is one plate at one heat-exposure time; separate plates were used for each exposure time. Survival = 100 × alive / (alive + dead). Ruptured, suicide and missing worms are not in this denominator.',
        'In the SKKU assays, ruptured worms that were still moving were scored as alive, so the ruptured count covers only those scored as dead. Suicide means a worm that died after climbing the side of the plate.'),
      ...section('Means and error bars',
        'By default each observation has equal weight at each time. “Equal recorded runs” first averages within each experiment (source, date and experiment number), then averages those means; a recorded run is not necessarily a biological replicate.',
        'SE = SD / √n, where n is the number of observations or runs averaged. The 95% confidence interval is mean ± t(0.975, n − 1) × SE. A single value has no error bar. Lines join means at observed times and are not fitted survival models. The Quick comparison below the curves defaults to per-duration quasibinomial F tests (dispersion floor 1) for two groups under a single recorded condition combination. The displayed change follows the plotted mean weighting; the default test uses alive/dead counts. Test in Comparison details offers Firth, ordinary binomial, Welch, beta-binomial and rank-based alternatives. Changing the test preserves the selected observations, descriptive summaries and confidence intervals. Full precision, the chosen method and observation IDs are in the comparison results CSV.'),
      ...section('Linked plates',
        'Thin plate lines join different plates with the same date, experiment, row, strain, culture temperature, diet, configuration and synchronization. Where two such plates share an exposure time, the line passes through their average; both count separately in every summary. Plates without a date, experiment or row are shown as points only.'),
      ...section('Two laboratories',
        'JHU and SKKU assays were done in different laboratories and years under different conditions. “standard” names the routine setup at each site (SKKU: inner container on a rack; JHU: no inner container). When both are selected, curves, means and AUCs are calculated separately for each. Compare them side by side; do not pool them, including in your own analysis of downloaded data.'),
      ...section('Standard exclusions',
        'All sources: plates with fewer than 15 worms across all five count categories. SKKU: plates noted exactly ‘10 total’. JHU: strain IW938cuz_4G, notes containing room_temp_high_setup, donotuse, odd_result_all or special_N2, and temperature-shift assays.',
        'The checkbox “Apply standard exclusions” controls these rules. Plates with invalid counts or times, or with no worm scored alive or dead, are always omitted.'),
      ...section('Labels',
        'SKKU diet recorded as OP50 is shown as OP50-1, and “plain” as OP50. CB1370-SNU is shown as CB1370, and text after a space in a strain name is not shown. JHU culture labels and two genotype spellings are standardized; all JHU observations have diet OP50 and “standard” configuration and synchronization. N2, N2.therm and N2.thaw are distinct strains. Downloaded data keep the original labels in the raw_* columns.'),
      ...section('Saved views and your files',
        'Files you choose are read in this browser and are not uploaded. A saved view stores filters, manual exclusions and plot settings, not data; reopening it warns if the data files differ. Download the Selected data CSV to keep the observations themselves.'));
  }
  document.addEventListener('thermo:select', () => { ts.show(0); if (lastView) renderInspector(lastView); });
  return {
    el,
    render(view) {
      lastView = view;
      renderInspector(view);
      if (view.ok) { renderRows(); clear(summaryPane).append(analysisTable(view.summary.slice(0, 100), ['panel', 'curve', 'hours', 'mean', 'sd', 'se', 'ci95', 'n_units', 'n_observations', 'n_runs', 'unit']), hint('First 100 rows shown. Download Summary CSV for the complete table.')); }
      else { clear(rowTable).append(message(view.message)); clear(summaryPane).append(message(view.message)); rowCount.textContent = ''; }
      renderGlossary(); renderMethods();
    },
  };
}
function describeConfig(app, code) {
  const parts = configParts(app.glossary, code);
  return parts.length ? parts.map(([k, v]) => (k === 'Label' ? v : `${k}: ${v}`)).join(' · ') : '';
}
