// Compact readout, full numerical audit only when requested. No method controls.
import { h, clear, download } from './ui.js';
import { quickComparisons } from './quick-comparison.js';
import { pagePanels } from './pipeline.js';
import { toCsv } from './csvout.js';
const changeText = value => {if(value===null)return '—';const rounded=Math.round(value*10)/10;return `${rounded>0?'+':rounded<0?'−':''}${Math.abs(rounded).toFixed(1).replace(/\.0$/, '')} pp`;};
export function formatComparisonP(p) {
  if (!Number.isFinite(p) || p < 0 || p > 1) return 'unavailable';
  if (p === 0) return '0 (limit)';
  return p < 1e-4 ? p.toExponential(2) : String(Number(p.toPrecision(3)));
}
export function createQuickComparison() {
  const root = h('section', { id: 'quick-comparison', class: 'quick-comparison', 'aria-label': 'Quick two-group comparison', hidden: true });
  let wasOpen = false;
  return { el: root, render(view, { question = false } = {}) {
    wasOpen = root.querySelector('details')?.open ?? wasOpen;
    clear(root); root.hidden = true;
    const results = question ? [] : quickComparisons(view);
    if (!results.length) return;
    root.hidden = false;
    const shown = new Set(pagePanels(view.panels, view.settings.panel_page));
    const panels = [...new Set(results.map(r => r.panel))].filter(p => shown.has(p)).map(panel => {
      const group = results.filter(r => r.panel === panel);
      const missing = group.every(r => !r.reference_observations) ? group[0].reference : group.every(r => !r.comparison_observations) ? group[0].comparison : '';
      const reason = group[0].reason && group.every(r => r.status !== 'available' && r.reason === group[0].reason) ? group[0].reason : '';
      return { panel, group, missing, reason, label: panel === 'All selected observations' ? group[0].source : panel };
    });
    root.append(h('h3', { text: 'Quick comparison' }), h('p', { class: 'quick-groups', text: `${results[0].reference} → ${results[0].comparison}` }));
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
        const symbol = r.status !== 'available' ? '—' : r.direction_disagrees ? 'Check' : r.symbol;
        const label = r.status !== 'available' ? r.reason : r.direction_disagrees ? 'Plate-mean and count-weighted differences point in opposite directions; see details.' : r.symbol === 'NS' ? 'No clear difference in this test (nominal P ≥ 0.05).' : `${r.symbol.length} significance stars; see comparison details for definitions.`;
        tiles.append(h('div', { class: 'quick-time', 'data-comparison-hour': r.hours, title: label },
          h('span', { class: 'quick-hour', text: `${r.hours} h` }),
          h('div', { class: 'quick-effect' }, h('strong', { text: changeText(r.difference_pp) }), h('span', { class: `quick-symbol${symbol === 'NS' ? ' quiet' : ''}`, text: symbol, 'aria-label': label })),
          h('span', { class: 'quick-count', text: `${r.reference_plates} / ${r.comparison_plates} plates` }),
          r.status !== 'available' && !reason ? h('span', { class: 'quick-status', text: !r.reference_observations || !r.comparison_observations ? 'Not measured' : r.residual_df <= 0 ? 'Too few plates' : 'See details' }) : null));
      }
    }
    const details = h('details', { class: 'quick-details', id: 'comparison-details', open: wasOpen }, h('summary', { text: 'Comparison details' }),
      h('p', { text: 'Change = comparison − reference, in percentage points. Plate counts are reference / comparison. Quasibinomial F tests (dispersion ≥ 1), separately at each heat duration. Tests do not adjust for assay date.' }),
      h('p', { text: '* P < 0.05; ** P < 0.01; *** P < 0.001; NS P ≥ 0.05 (unadjusted).' }));
    for (const { group, missing, reason, label } of panels) {
      if (missing) continue;
      const body = h('tbody');
      const table = h('table', { class: 'quick-values' },
        h('caption', { text: label }),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Time' }), h('th', { scope: 'col', text: 'P' }),
          h('th', { scope: 'col', text: 'φ', title: 'Dispersion used in the test' }), h('th', { scope: 'col', text: 'Dates', title: 'Reference / comparison assay dates; shared dates shown underneath' }))), body);
      for (const r of group) {
        body.append(h('tr', {}, h('td', { text: `${r.hours} h` }), h('td', { class: 'comparison-p', text: formatComparisonP(r.p_value), title: r.p_value === 0 ? 'Calculated P is zero at numerical precision; an exact positive value is not resolved.' : Number.isFinite(r.p_value) ? `Calculated P: ${r.p_value}` : r.reason }),
          h('td', { text: r.status !== 'available' || r.dispersion_used === null ? '—' : String(Number(r.dispersion_used.toPrecision(3))) }),
          h('td', {}, `${r.reference_dates} / ${r.comparison_dates}`, h('span', { class: 'quick-shared', text: `${r.shared_dates} shared` }))));
        const note = (reason ? '' : r.reason) || (r.direction_disagrees ? 'Mean and count weighting give opposite directions; see the full results CSV.' : '');
        if (note) body.append(h('tr', {}, h('td', { colspan: 4, class: 'quick-result-note', text: `${r.hours} h: ${note}` })));
      }
      details.append(table);
    }
    details.append(h('button', { type: 'button', class: 'btn', id: 'export-comparison', text: 'Full results CSV', onclick: () => download('thermotolerance_comparisons.csv', toCsv(results)) }));
    root.append(details);
  } };
}
