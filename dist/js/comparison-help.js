// Explanations only: opening this guide does not change any analysis settings.
import {h} from './ui.js';
import {comparisonMethods} from './comparison-methods.js';

const guide = [
  ['Do mean plate survival percentages differ, giving each plate equal weight?', 'Welch’s t-test'],
  ['Do survival counts differ, allowing extra variation among plates?', 'Quasibinomial or beta-binomial'],
  ['How does a bias-reduced count model compare sparse or all-surviving groups?', 'Firth logistic'],
  ['Do the groups differ in the ranks of plate survival?', 'Wilcoxon or rank permutation'],
  ['What does a count model give without an overdispersion adjustment?', 'Ordinary binomial'],
];

const explanation = {
  quasi_floor: {
    compares: 'Survival probabilities from alive/dead counts, allowing extra variation among plates. This is the manuscript default.',
    weights: 'Plate sizes contribute to the fitted group survival. Estimated dispersion increases the uncertainty.',
    limitation: 'Extra variation is summarized by one dispersion estimate; sparse outcomes can make the approximation unreliable.',
    procedure: 'Compares group-specific and common survival probabilities using a deviance F test. Pearson dispersion is estimated from the full fit and floored at 1.',
    reference: 'https://stat.ethz.ch/R-manual/R-devel/library/stats/html/family.html',
  },
  firth: {
    compares: 'Survival probabilities using bias-reduced logistic regression. Fitted probabilities remain finite with sparse outcomes or an all-surviving group.',
    weights: 'Uses alive/dead counts and a bias-reducing penalty; larger plates contribute more information.',
    limitation: 'Does not adjust for extra variation among plates. Bias reduction and overdispersion adjustment address different problems.',
    procedure: 'Uses a penalized-likelihood ratio test of the group coefficient. The null constrains that coefficient to zero within the same penalized model, matching the R logistf reference.',
    reference: 'https://search.r-project.org/CRAN/refmans/logistf/html/logistftest.html',
  },
  binomial: {
    compares: 'Survival probabilities using an ordinary binomial count model.',
    weights: 'Animal counts determine the group estimates; a larger plate contributes more.',
    limitation: 'Dispersion is fixed at 1. Extra variation among plates can lead to overly small P values.',
    procedure: 'Compares group-specific and common survival probabilities by a likelihood-ratio chi-square test with one degree of freedom.',
    reference: 'https://stat.ethz.ch/R-manual/R-devel/library/stats/html/family.html',
  },
  welch: {
    compares: 'Arithmetic mean plate survival percentages. This matches the quantity shown when the plot uses equal plate weighting.',
    weights: 'Each plate receives equal weight, regardless of animal count. Group variances may differ.',
    limitation: 'Very few plates or percentages concentrated at 0% or 100% can make the t approximation unreliable.',
    procedure: 'Uses the two-sided unequal-variance t-test, with Welch–Satterthwaite degrees of freedom, on plate survival percentages.',
    reference: 'https://stat.ethz.ch/R-manual/R-devel/library/stats/html/t.test.html',
  },
  beta_binomial: {
    compares: 'Survival probabilities using a count model that explicitly represents variation among plates.',
    weights: 'Uses each plate’s counts and denominator; estimated plate variation also affects its contribution.',
    limitation: 'Depends on the beta-binomial model. The P value is a simulation estimate with finite resolution.',
    procedure: 'Fits a common plate-dispersion parameter. The bootstrap simulates under a common group probability, retains observed plate sizes and refits both models. Difficult fits are retried on the same simulated data. The seed, simulation count, fit retries and Monte Carlo uncertainty are in the CSV.',
    reference: 'https://search.r-project.org/CRAN/refmans/aod/html/betabin.html',
    referenceLabel: 'Beta-binomial model reference',
  },
  wilcoxon: {
    compares: 'Ranks of plate survival percentages. The plotted mean difference remains a descriptive summary.',
    weights: 'Each plate contributes a rank; animal counts do not give a plate extra weight.',
    limitation: 'It does not directly test arithmetic means. Differences in distribution shape or spread can affect the result.',
    procedure: 'Uses exact inference when both groups have fewer than 50 plates and there are no ties; otherwise uses a tie-adjusted normal approximation with continuity correction.',
    reference: 'https://stat.ethz.ch/R-manual/R-devel/library/stats/html/wilcox.test.html',
  },
  rank_permutation: {
    compares: 'Ranks of plate survival percentages by reassigning group labels, including tied values. The plotted mean difference is descriptive.',
    weights: 'Each plate contributes a rank; animal counts do not give a plate extra weight.',
    limitation: 'Group labels must be exchangeable under the null. It does not directly test arithmetic means.',
    procedure: 'Evaluates the two-sided mid-rank sum distribution exactly when practical. Larger comparisons use reproducible Monte Carlo permutations; simulation details are in the CSV.',
  },
};

export function comparisonHelp(method, {open=false, technicalOpen=false}={}) {
  const info=explanation[method];
  const body=h('tbody', {}, guide.map(([question,test])=>h('tr', {}, h('td', {text:question}), h('td', {text:test}))));
  const technical=h('details', {id:'comparison-help-technical',class:'quick-help-technical',open:technicalOpen},
    h('summary', {text:'Technical assumptions'}),
    h('p', {text:info.procedure}),
    h('p', {text:'Tests are two-sided and performed separately at each heat duration, without adjustment across comparisons. Plates are treated as independent; shared runs and assay dates are not modeled. Shared-date counts describe coverage, not pairing.'}),
    h('p', {text:'Switching tests does not recalculate the plot’s means or error bars. Welch and rank tests use individual plate percentages even when the plot displays run-weighted means.'}));
  if(info.reference) technical.append(h('p', {}, h('a', {href:info.reference,target:'_blank',rel:'noopener noreferrer',text:info.referenceLabel||'Method reference'})));
  return h('details', {id:'comparison-help',class:'quick-help',open},
    h('summary', {text:'About these tests'}),
    h('table', {class:'quick-test-guide'}, h('thead', {}, h('tr', {}, h('th', {scope:'col',text:'Your question'}), h('th', {scope:'col',text:'Useful option'}))), body),
    h('h4', {class:'help-active-method',text:comparisonMethods[method]}),
    h('dl', {class:'quick-help-description'},
      h('dt', {text:'Compares'}), h('dd', {text:info.compares}),
      h('dt', {text:'Weighting'}), h('dd', {text:info.weights}),
      h('dt', {text:'Main limitation'}), h('dd', {text:info.limitation})),
    technical);
}
