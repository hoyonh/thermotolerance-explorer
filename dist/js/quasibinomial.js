// Two-group, one-duration grouped-count quasibinomial F test.
// Matches p_binom_test(method='quasi_floor') in the manuscript R code.
// The two-group fit is evaluated with R glm's initialization/stopping rules,
// including its final working weights, so dispersion and P values match R.
// No general GLM framework, animal-level expansion, or fallback test.
import { fTail1 } from './rcompat.js';
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
const counts = rows => ({ plates: rows.length, alive: sum(rows, r => r.alive), dead: sum(rows, r => r.dead) });
const valid = r => Number.isSafeInteger(r.alive) && Number.isSafeInteger(r.dead) && r.alive >= 0 && r.dead >= 0 && r.alive + r.dead > 0;
function logitInverse(eta) {
  // stats::binomial(link='logit') uses machine epsilon beyond |eta| = 30.
  const e = eta < -30 ? Number.EPSILON : eta > 30 ? 1 / Number.EPSILON : Math.exp(eta);
  return e / (1 + e);
}
function derivative(eta) {
  if (Math.abs(eta) > 30) return Number.EPSILON;
  const e = Math.exp(eta); return e / (1 + e) ** 2;
}
function deviance(rows, probabilities) {
  return 2 * sum(rows, (r) => {
    const i = r.index, n = r.alive + r.dead, p = probabilities[i];
    return (r.alive ? r.alive * Math.log(r.alive / n / p) : 0) + (r.dead ? r.dead * Math.log(r.dead / n / (1 - p)) : 0);
  });
}
function groupFit(rows, groups) {
  const n = rows.map(r => r.alive + r.dead), y = rows.map((r,i) => r.alive / n[i]);
  let mu = rows.map((r,i) => (r.alive + .5) / (n[i] + 1)), eta = mu.map(p => Math.log(p / (1-p))), previous = deviance(rows, mu), weights;
  for (let iteration = 0; iteration < 25; iteration++) {
    const totals = new Map();
    weights = eta.map((e,i) => n[i] * derivative(e) ** 2 / (mu[i] * (1-mu[i])));
    for (let i = 0; i < rows.length; i++) {
      const z = eta[i] + (y[i]-mu[i]) / derivative(eta[i]);
      const t = totals.get(groups[i]) || [0,0];t[0] += weights[i] * z;t[1] += weights[i];totals.set(groups[i],t);
    }
    eta = groups.map(g => totals.get(g)[0] / totals.get(g)[1]);mu = eta.map(logitInverse);
    const dev = deviance(rows, mu);
    if (!Number.isFinite(dev)) return null;
    if (Math.abs(dev-previous) / (.1+Math.abs(dev)) < 1e-8) {
      const pearson = weights.reduce((s,w,i) => s+w*((y[i]-mu[i])/derivative(eta[i]))**2,0);
      return {deviance:dev,pearson};
    }
    previous = dev;
  }
  return null;
}
export const evidenceSymbol = p => !Number.isFinite(p) ? '—' : p < .001 ? '***' : p < .01 ? '**' : p < .05 ? '*' : 'NS';
export function quasibinomialTwoGroups(reference, comparison) {
  const a = counts(reference), b = counts(comparison), all = [...reference, ...comparison];
  const out = { method: 'quasibinomial F test; dispersion floor 1', reference_plates: a.plates, comparison_plates: b.plates,
    reference_alive: a.alive, reference_dead: a.dead, comparison_alive: b.alive, comparison_dead: b.dead,
    numerator_df: 1, residual_df: all.length - 2, dispersion_raw: null, dispersion_used: null, deviance_change: null, f_statistic: null, p_value: null, symbol: '—', status: 'unavailable', reason: '' };
  const fail = reason => ({ ...out, reason });
  if (!reference.length || !comparison.length) return fail('One group was not measured at this duration.');
  if (!all.every(valid)) return fail('Invalid alive/dead counts; no observations were silently removed.');
  if (out.residual_df <= 0) return fail('More plates are needed to estimate plate-to-plate dispersion.');
  const pa = a.alive / (a.alive + a.dead), pb = b.alive / (b.alive + b.dead), p0 = (a.alive + b.alive) / (a.alive + a.dead + b.alive + b.dead);
  out.reference_count_pct = pa * 100; out.comparison_count_pct = pb * 100; out.count_difference_pp = (pb - pa) * 100;
  if (p0 === 0 || p0 === 1) return fail(p0 === 1 ? 'No deaths observed in either group; the comparison is not estimable.' : 'No survivors observed in either group; the comparison is not estimable.');
  const indexed = all.map((r,index) => ({...r,index})), full = groupFit(indexed, indexed.map((_,i) => i < a.plates ? 0 : 1)), reduced = groupFit(indexed, indexed.map(() => 0));
  if (!full || !reduced) return fail('The quasibinomial fit did not converge; no alternative test was substituted.');
  out.dispersion_raw = full.pearson / out.residual_df;
  out.dispersion_used = Math.max(1, out.dispersion_raw);
  const change = reduced.deviance - full.deviance;
  if (!Number.isFinite(change) || change < -1e-8) return fail('The model calculation could not be resolved.');
  out.deviance_change = Math.max(0, change); out.f_statistic = out.deviance_change / out.dispersion_used;
  out.p_value = fTail1(out.f_statistic, out.residual_df);
  if (!Number.isFinite(out.p_value)) return fail('The model calculation could not be resolved.');
  out.symbol = evidenceSymbol(out.p_value); out.status = 'available';
  out.boundary_group = pa === 0 || pa === 1 || pb === 0 || pb === 1;
  return out;
}
