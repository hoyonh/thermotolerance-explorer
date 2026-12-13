// Optional two-group tests. The default remains the validated manuscript procedure.
import {quasibinomialTwoGroups,evidenceSymbol} from './quasibinomial.js';
import {welchTest,rankSumTest,normalTwoSided} from './plate-tests.js';
import {cachedStatisticalResult} from './statistical-jobs.js';
import {seedFor,simulationCount} from './resampling-tests.js';

export const comparisonMethods = {
  quasi_floor: 'Quasibinomial (dispersion ≥ 1)',
  firth: 'Firth logistic',
  binomial: 'Ordinary binomial',
  welch: 'Welch’s t-test',
  beta_binomial: 'Beta-binomial (bootstrap P)',
  wilcoxon: 'Wilcoxon rank-sum',
  rank_permutation: 'Rank permutation (including ties)',
};
export const methodNotes = {
  quasi_floor: 'Alive/dead counts; dispersion estimated across plates and floored at 1.',
  firth: 'Bias-reduced logistic regression with a penalized-likelihood ratio test; no overdispersion adjustment.',
  binomial: 'Alive/dead counts with dispersion fixed at 1.',
  welch: 'Compares mean plate survival percentages, with equal weight per plate and unequal group variances.',
  beta_binomial: 'Alive/dead counts with plate-level beta variation; the P value is estimated by parametric bootstrap.',
  wilcoxon: 'Compares ranks of plate survival percentages. The displayed mean change is descriptive.',
  rank_permutation: 'Compares ranks of plate survival percentages, including ties. The displayed mean change is descriptive.',
};
export const resamplingMethods = new Set(['beta_binomial','rank_permutation']);
const total = rows => rows.reduce((s,r)=>s+r.alive+r.dead,0);
const survivors = rows => rows.reduce((s,r)=>s+r.alive,0);
const logTerm = (n,p) => n === 0 ? 0 : n*Math.log(p);

function logisticTest(a,b,firth) {
  const na=total(a),nb=total(b),ya=survivors(a),yb=survivors(b);
  // Under the null the group coefficient is constrained to zero within the
  // SAME two-parameter penalized model. Refitting a one-parameter Firth null
  // and subtracting its penalized likelihood would be a different test.
  const half=firth ? 0.5 : 0,pa=(ya+half)/(na+2*half),pb=(yb+half)/(nb+2*half);
  const p0=(ya+yb+2*half)/(na+nb+4*half);
  const ll=(p,q)=>logTerm(ya+half,p)+logTerm(na-ya+half,1-p)+logTerm(yb+half,q)+logTerm(nb-yb+half,1-q);
  const statistic=Math.max(0,2*(ll(pa,pb)-ll(p0,p0)));
  return {status:'available',reason:'',p_value:normalTwoSided(Math.sqrt(statistic)),statistic,numerator_df:1,
    dispersion_used:firth?null:1,model_probability_a:pa,model_probability_b:pb,count_difference_pp:100*(pb-pa),
    inference:firth?'Penalized-likelihood ratio with group coefficient fixed to zero under the null':'Binomial likelihood-ratio chi-square test'};
}

export function comparisonTest(a,b,method='quasi_floor',resamples=1999) {
  if (method==='quasi_floor') return quasibinomialTwoGroups(a,b);
  const base={method:comparisonMethods[method],status:'unavailable',reason:'',p_value:null,symbol:'—',
    reference_plates:a.length,comparison_plates:b.length,residual_df:a.length+b.length-2,
    reference_alive:survivors(a),reference_dead:total(a)-survivors(a),
    comparison_alive:survivors(b),comparison_dead:total(b)-survivors(b)};
  const fail=reason=>({...base,reason});
  if (!comparisonMethods[method]) return fail('The selected statistical method is not recognised.');
  if (!a.length||!b.length) return fail('One group was not measured at this duration.');
  if (![...a,...b].every(r=>Number.isSafeInteger(r.alive)&&Number.isSafeInteger(r.dead)&&r.alive>=0&&r.dead>=0&&r.alive+r.dead>0)) return fail('Invalid alive/dead counts.');
  const av=a.map(r=>100*r.alive/(r.alive+r.dead)),bv=b.map(r=>100*r.alive/(r.alive+r.dead));
  let result;
  if (method==='firth'||method==='binomial') result=logisticTest(a,b,method==='firth');
  else if (method==='welch') result=welchTest(av,bv);
  else if (method==='wilcoxon') result=rankSumTest(av,bv);
  else {
    const counts=rows=>rows.map(r=>({y:r.alive,n:r.alive+r.dead}));
    const payload={method,a:method==='beta_binomial'?counts(a):av,b:method==='beta_binomial'?counts(b):bv,resamples:simulationCount(resamples)};
    payload.seed=seedFor(JSON.stringify(payload));
    const key=JSON.stringify(payload),cached=cachedStatisticalResult(key);
    result=cached?{...cached,resampling_key:key}:{status:'pending',reason:'',p_value:null,symbol:'…',job:{key,payload},resampling_key:key};
  }
  const out={...base,...result};
  if (method==='welch' && Number.isFinite(out.mean_difference)) out.test_difference_pp=out.mean_difference;
  if (Number.isFinite(out.model_difference)) out.count_difference_pp=out.model_difference;
  if (out.status==='available') out.symbol=evidenceSymbol(out.p_value);
  return out;
}
