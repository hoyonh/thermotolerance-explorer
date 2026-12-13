// Uses the already-filtered, already-decorated curve rows. Never changes plot data.
import { comparisonTest } from './comparison-methods.js';
const allowed = new Set(['genotype', 'strain', 'culture', 'bacteria', 'config', 'sync']);
const fields = ['source', 'culture', 'bacteria', 'config', 'sync'];
const known = v => v !== null && v !== undefined && v !== '' && v !== 'Not recorded';
export const comparisonSymbol = r => r.status === 'pending' ? '…' : r.status !== 'available' ? '—' : r.direction_disagrees ? 'Check' : r.symbol;
export function quickComparisons(view) {
  if (!view.ok || view.order.length !== 2 || !allowed.has(view.settings.group) || view.settings.compare_periods) return [];
  const [reference, comparison] = [...view.order].sort((a, b) => ['wild type', 'N2'].includes(a) ? -1 : ['wild type', 'N2'].includes(b) ? 1 : view.order.indexOf(a) - view.order.indexOf(b));
  const nuisance = fields.filter(f => f !== view.settings.group);
  if (!['genotype', 'strain'].includes(view.settings.group)) nuisance.push('genotype', 'strain');
  const out = [];
  for (const panel of view.panels) {
    const rows = view.dec.rows.filter(r => r.panel === panel);
    const mixed = nuisance.filter(f => new Set(rows.map(r => r[f])).size > 1);
    const unknown = nuisance.filter(f => rows.some(r => !known(r[f])));
    for (const hours of [...new Set(rows.map(r => r.hours))].sort((a, b) => a - b)) {
      const a = rows.filter(r => r.hours === hours && r.curve === reference), b = rows.filter(r => r.hours === hours && r.curve === comparison), all = [...a, ...b];
      let reason = mixed.length ? `Separate ${mixed.join(', ')} with filters or panels before testing.` : unknown.length ? `Unrecorded ${unknown.join(', ')} prevents a condition-matched test.` : '';
      let result = reason ? {status:'unavailable',reason,p_value:null,symbol:'—'} : comparisonTest(a,b,view.settings.p_method||'quasi_floor',view.settings.p_resamples||1999);
      if (reason) result = { ...result, status: 'unavailable', p_value: null, symbol: '—', reason };
      const sm = curve => view.summary.find(r => r.panel === panel && r.curve === curve && r.hours === hours);
      const difference = a.length && b.length ? sm(comparison)?.mean - sm(reference)?.mean : NaN;
      const testDifference = result.test_difference_pp ?? result.count_difference_pp;
      const directionDisagrees = Number.isFinite(difference) && Number.isFinite(testDifference) && difference * testDifference < -1e-9;
      const dates = z => [...new Set(z.map(r => r.date).filter(Boolean))].sort();
      const ad = dates(a), bd = dates(b);
      out.push({ ...result, panel, source: [...new Set(all.map(r => r.source))].join(';'), hours, reference, comparison,
        reference_observations: a.length, comparison_observations: b.length,
        // Each selected row is a plate observation. Different plates can share a rack position and actual heat duration.
        reference_plates: a.length, comparison_plates: b.length,
        difference_pp: Number.isFinite(difference) ? difference : null, difference_weighting: view.settings.unit === 'run' ? 'equal recorded runs' : 'equal plate observations',
        direction_disagrees: directionDisagrees, reference_dates: ad.length, comparison_dates: bd.length, shared_dates: ad.filter(d => bd.includes(d)).length,
        reference_date_range: ad.length ? `${ad[0]} to ${ad.at(-1)}` : '', comparison_date_range: bd.length ? `${bd[0]} to ${bd.at(-1)}` : '',
        reference_observation_ids: a.map(r => r.observation_id).join(';'), comparison_observation_ids: b.map(r => r.observation_id).join(';'),
        date_adjustment: 'None; unpaired per-duration comparison', multiplicity_adjustment: 'None; nominal per-duration P value' });
    }
  }
  return out;
}
