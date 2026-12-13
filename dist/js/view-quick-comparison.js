// Compact readout; optional tests stay inside the collapsed details.
import { h, clear, download, field, select, infoTip, checkbox } from './ui.js';
import { comparisonMethods, methodNotes, resamplingMethods } from './comparison-methods.js';
import { comparisonHelp } from './comparison-help.js';
import { scheduleStatisticalJobs, onStatisticalJobUpdate } from './statistical-jobs.js';
import { quickComparisons, comparisonSymbol } from './quick-comparison.js';
import { pagePanels } from './pipeline.js';
import { toCsv } from './csvout.js';
const changeText = value => {if(value===null)return '—';const rounded=Math.round(value*10)/10;return `${rounded>0?'+':rounded<0?'−':''}${Math.abs(rounded).toFixed(1).replace(/\.0$/, '')} pp`;};
export function formatComparisonP(p) {
  if (!Number.isFinite(p) || p < 0 || p > 1) return 'unavailable';
  if (p === 0) return '0 (limit)';
  return p < 1e-4 ? p.toExponential(2) : String(Number(p.toPrecision(3)));
}
export function createQuickComparison(app) {
  const root = h('section', { id: 'quick-comparison', class: 'quick-comparison', 'aria-label': 'Quick two-group comparison', hidden: true });
  let wasOpen = false, helpOpen = false, technicalOpen = false, progressText = null, progressRows = [];
  const progressLabel = (key,progress=null) => {
    const i=progressRows.findIndex(r=>r.resampling_key===key);
    if(i<0)return ' · calculating…';
    const noun=new Set(progressRows.map(r=>r.panel)).size===1?'duration':'comparison';
    return ` · ${noun} ${i+1} of ${progressRows.length}${progress?` · ${Math.round(100*progress.done/progress.total)}%`:''}`;
  };
  onStatisticalJobUpdate((key,progress) => {
    if (!progress) app.update();
    else if (progressText) progressText.textContent = progressLabel(key,progress);
  });
  return { el: root, render(view, { question = false } = {}) {
    wasOpen = root.querySelector('#comparison-details')?.open ?? wasOpen;
    helpOpen = root.querySelector('#comparison-help')?.open ?? helpOpen;
    technicalOpen = root.querySelector('#comparison-help-technical')?.open ?? technicalOpen;
    clear(root); root.hidden = true;
    const results = question ? [] : quickComparisons(view);
    progressRows = results.filter(r=>r.resampling_key);
    scheduleStatisticalJobs(results.filter(r=>r.status==='pending'&&r.job).map(r=>r.job));
    if (!results.length) return results;
    const method = view.settings.p_method || 'quasi_floor';
    const showDispersion = method === 'quasi_floor' || method === 'beta_binomial';
    const pending = results.some(r=>r.status==='pending');
    root.hidden = false;
    const shown = new Set(pagePanels(view.panels, view.settings.panel_page));
    const panels = [...new Set(results.map(r => r.panel))].filter(p => shown.has(p)).map(panel => {
      const group = results.filter(r => r.panel === panel);
      const missing = group.every(r => !r.reference_observations) ? group[0].reference : group.every(r => !r.comparison_observations) ? group[0].comparison : '';
      const reason = group[0].reason && group.every(r => r.status !== 'available' && r.reason === group[0].reason) ? group[0].reason : '';
      return { panel, group, missing, reason, label: panel === 'All selected observations' ? group[0].source : panel };
    });
    const significance = checkbox('Show significance on plot', view.settings.show_significance === true,
      value => { app.settings.show_significance = value; app.update(); }, {id:'show-significance'});
    root.append(h('div', {class:'quick-heading'}, h('h3', { text: 'Quick comparison' }), significance.el), h('p', { class: 'quick-groups', text: `${results[0].reference} → ${results[0].comparison}` }));
    progressText = null;
    if (method !== 'quasi_floor' || view.settings.show_significance) {
      progressText = h('span', {class:'comparison-progress',role:'status',text:pending?progressLabel(progressRows.find(r=>r.status==='pending')?.resampling_key):''});
      root.append(h('p', {class:'quick-method-current'}, comparisonMethods[method], progressText));
    }
    for (const { group, missing, reason, label } of panels) {
      if (missing) {
        root.append(h('p', { class: 'quick-panel-title quick-panel-message', text: `${label}: ${missing} not in the selected data.` }));
        continue;
      }
      const tiles = h('div', { class: 'quick-times' });
      root.append(h('div', { class: 'quick-panel-title', text: label }));
      if (reason) root.append(h('p', { class: 'quick-panel-message', text: reason }));
      root.append(tiles);
      for (const r of group) {
        const symbol = comparisonSymbol(r);
        const label = r.status === 'pending' ? 'Calculating in the background.' : r.status !== 'available' ? r.reason : r.direction_disagrees ? 'Displayed and tested differences point in opposite directions; see details.' : r.symbol === 'NS' ? 'No clear difference in this test (nominal P ≥ 0.05).' : `${r.symbol.length} significance stars; see comparison details for definitions.`;
        tiles.append(h('div', { class: 'quick-time', 'data-comparison-hour': r.hours, title: label },
          h('span', { class: 'quick-hour', text: `${r.hours} h` }),
          h('div', { class: 'quick-effect' }, h('strong', { text: changeText(r.difference_pp) }), h('span', { class: `quick-symbol${symbol === 'NS' ? ' quiet' : ''}`, text: symbol, 'aria-label': label })),
          h('span', { class: 'quick-count', text: `${r.reference_plates} / ${r.comparison_plates} plates` }),
          r.status === 'unavailable' && !reason ? h('span', { class: 'quick-status', text: !r.reference_observations || !r.comparison_observations ? 'Not measured' : r.residual_df <= 0 ? 'Too few plates' : 'See details' }) : null));
      }
    }
    const choose = (name,value) => { app.settings[name] = value; app.update(); };
    const controls = h('div', {id:'comparison-advanced',class:'quick-advanced'},
      field('Test', select(Object.entries(comparisonMethods).map(([value,label])=>[label,value]),method,value=>choose('p_method',value),{id:'comparison-method'})),
      h('p', {class:'quick-method-note',text:methodNotes[method]}));
    if (resamplingMethods.has(method)) controls.append(field('Simulations',select([['999 · min P 0.001','999'],['1,999 · min P 0.0005','1999'],['9,999 · min P 0.0001','9999']],String(view.settings.p_resamples||1999),value=>choose('p_resamples',Number(value)),{id:'comparison-resamples'})));
    const details = h('details', { class: 'quick-details', id: 'comparison-details', open: wasOpen }, h('summary', { text: 'Comparison details' }), controls,
      h('p', { text: `Change = comparison − reference, in percentage points. Plate counts are reference / comparison. ${comparisonMethods[method]}, separately at each heat duration. Tests do not adjust for assay date.` }),
      h('p', { text: '* P < 0.05; ** P < 0.01; *** P < 0.001; NS P ≥ 0.05 (unadjusted).' }));
    for (const { group, missing, reason, label } of panels) {
      if (missing) continue;
      const body = h('tbody');
      const table = h('table', { class: 'quick-values' },
        h('caption', { text: label }),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Time' }), h('th', { scope: 'col', text: 'P' }),
          showDispersion ? h('th', { scope: 'col', text: method === 'beta_binomial' ? 'ρ' : 'φ', title: method === 'beta_binomial' ? 'Beta-binomial plate dispersion' : 'Dispersion used in the test' }) : null, h('th', { scope: 'col', text: 'Dates', title: 'Reference / comparison assay dates; shared dates shown underneath' }))), body);
      for (const r of group) {
        const pCell=h('td', { class: 'comparison-p', text: r.status === 'pending' ? '…' : formatComparisonP(r.p_value), title: r.p_value === 0 ? 'Calculated P is zero at numerical precision; an exact positive value is not resolved.' : Number.isFinite(r.p_value) ? `Calculated P: ${r.p_value}` : r.reason });
        if(r.status==='available'&&Number.isInteger(r.resamples)&&Number.isInteger(r.tail_count)){
          const marker=infoTip('Monte Carlo estimate',`${r.tail_count.toLocaleString('en-US')} / ${r.resamples.toLocaleString('en-US')} simulated statistics were at least as extreme as observed. P = (exceedances + 1) / (simulations + 1). Resolution: ${formatComparisonP(r.p_value_resolution)}.`);
          marker.textContent='MC';marker.classList.add('comparison-mc');pCell.append(marker);
        }
        body.append(h('tr', {}, h('td', { text: `${r.hours} h` }), pCell,
          showDispersion ? h('td', { text: r.status !== 'available' || !Number.isFinite(method === 'beta_binomial' ? r.beta_binomial_rho : r.dispersion_used) ? '—' : String(Number((method === 'beta_binomial' ? r.beta_binomial_rho : r.dispersion_used).toPrecision(3))) }) : null,
          h('td', {}, `${r.reference_dates} / ${r.comparison_dates}`, h('span', { class: 'quick-shared', text: `${r.shared_dates} shared` }))));
        const note = (reason ? '' : r.reason) || (r.direction_disagrees ? 'Displayed and tested weightings give opposite directions; see the full results CSV.' : '');
        if (note) body.append(h('tr', {}, h('td', { colspan: showDispersion ? 4 : 3, class: 'quick-result-note', text: `${r.hours} h: ${note}` })));
      }
      details.append(table);
    }
    details.append(h('button', { type: 'button', class: 'btn', id: 'export-comparison', text: pending ? 'Calculating…' : 'Full results CSV', disabled:pending,
      onclick: () => download('thermotolerance_comparisons.csv', toCsv(results.map(({job,...r})=>({...r,method_key:method,test_unit:'plate',simulations_requested:resamplingMethods.has(method)?view.settings.p_resamples||1999:null})))) }));
    details.append(comparisonHelp(method, {open:helpOpen,technicalOpen}));
    root.append(details);
    return results;
  } };
}
