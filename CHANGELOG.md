# Changelog

## 1.3.0 — 2026-12-14

- Add six optional two-group tests alongside the unchanged quasibinomial default:
  Firth logistic, ordinary binomial, Welch, Wilcoxon, rank permutation and
  beta-binomial with a parametric-bootstrap P value.
- Put the test selector at the top of Comparison details; add a collapsed
  “About these tests” guide explaining the questions, weighting and assumptions.
- Add “Show significance on plot,” off by default. Labels follow the selected
  test, retain the quick comparison tiles, and appear in SVG/PNG exports with a
  method caption. Saved views retain the display choice and statistical method.
- Run repeatable simulations in background workers with per-duration progress,
  cancellation and a tappable explanation of Monte Carlo resolution. Starting
  a calculation needs no further script download. Speed up beta-binomial fitting
  by reusing identical arithmetic while retaining every plate and simulation.
- Size plots for short phone landscape screens without reducing label sizes.
  Bundled datasets, descriptive summaries, AUCs and paired-date analyses are unchanged.

Validation includes independent R references for Firth, binomial, Welch,
Wilcoxon, beta-binomial fits and exact rank permutation; 40 real comparisons
with 999 bootstrap simulations each; and Chrome/WebKit layout and export checks.
The default continues to match the manuscript's 1,044 estimable comparisons.

## 1.2.0 — 2026-12-10

- Add compact two-group comparisons beneath survival curves: survival differences,
  significance stars and plate counts, with per-duration quasibinomial F tests
  using a dispersion floor of 1.
- Keep P values, dispersion and assay-date coverage in collapsible details;
  export full numerical results and contributing observation IDs as CSV.
- Widen the x-axis margins to keep observation clouds visible. Keep wrapped
  comparison tiles the same width, explain mixed conditions once per panel,
  and summarize panels missing a comparison group in one line.
- Include separate plates measured at the same duration after a missed time
  point. Bundled datasets, descriptive means, error bars, AUCs and paired-date
  calculations are unchanged.

Statistical calculations were checked against the manuscript R function on
1,044 estimable cases, with additional checks using the latest local dataset.

## 1.1.0 — 2026-12-05

- Put figures first on phones, with “Change comparison” opening the filters and
  “Show figures” returning to the previous position. Keep the main filters first
  and fold longer control sections.
- Draw charts at the available phone width, stack panels, and wrap legends and
  panel labels while retaining readable text sizes.
- Add touch-sized controls, nearest-point selection and a bottom point-details
  panel; allow wide tables to scroll horizontally.
- Support data loading and file-hash checks over local Wi-Fi HTTP connections,
  where the browser's Web Crypto API is unavailable. Add Chrome/WebKit mobile
  layout and local-network loading checks.

Bundled datasets and analytical calculations are unchanged from version 1.0.0.
