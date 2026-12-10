# Changelog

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
