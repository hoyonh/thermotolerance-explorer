# Thermotolerance Explorer

A viewer for *C. elegans* acute thermotolerance survival data, companion to the manuscript “Branch-specific effects of
TGF-β signaling on acute thermotolerance across genetic and environmental contexts in *Caenorhabditis elegans*”
(Hwang, Lee and Lee). It runs entirely in your browser; files you open are not uploaded.

## Using it

Open https://hoyonh.github.io/thermotolerance-explorer/, or run it locally and open http://localhost:8000:

```sh
python3 -m http.server 8000 --directory dist
```

You can use the bundled data or open your own CSV files with the file pickers.

On phones, figures open first. **Change comparison** opens the data and filter controls; **Show figures** returns to your previous position.
Tap the selection text beside **Change comparison** to read the complete active selection, including date and heat-exposure ranges.
Tap a plotted point for its details, then open the Point inspector for the full record. Wide tables scroll sideways.

**Quick comparison** appears below the survival curves when two groups are selected.
Each heat duration shows the difference in plotted mean survival (comparison minus reference,
in percentage points), significance stars, and reference/comparison plate counts.
**Comparison details** contains P values to three significant digits, dispersion, assay-date
coverage, and a CSV download with full precision and contributing observation IDs.

## Data (`dist/data/`)

| File | Rows | Contents |
|---|---|---|
| `skku_manuscript.csv` | 4,208 | Manuscript data (SKKU); opens by default |
| `skku_all_through_2026-07-25.csv` | 7,459 | All SKKU assays through 25 July 2026, including strains not in the manuscript |
| `jhu_frontiers2020_subset.csv` | 4,041 | Published JHU data (Hwang et al. 2020); opens by default |

**Show** selects SKKU, JHU or both, and buttons switch between the two SKKU files. The two laboratories are
always summarised separately. The question **Does row position matter?** switches to all SKKU data, as used
in Supplementary Figure 14; that comparison is descriptive. In the SKKU files the allele `iw146` is written without a gene
assignment. Genotype labels are otherwise shown as recorded. `glossary.csv` and `config_glossary.csv` explain the codes
used in the data. The SKKU records were checked against the laboratory notebook on 28 November 2026.

## Analysis notes

- **Apply standard exclusions** is on by default. A plate is kept if its five count categories (alive, dead,
  ruptured, suicide, missing) total at least 15, and SKKU plates noted exactly “10 total” are dropped. JHU exclusions are
  listed in the viewer's Methods tab. Switching the option off includes every valid plate; no records are deleted.
- The *All selected data* AUC with equal-observation weighting gives the AUCnorm point estimates used in the manuscript.
  Bootstrap intervals are not computed.
- Quick comparisons use separate quasibinomial F tests at each heat duration, with Pearson
  dispersion floored at 1. Tests use alive/dead counts, have unadjusted P values, and do not
  adjust for assay date. Each selected row contributes as a plate observation at its recorded
  duration, including separate plates measured at the same duration after a missed time point.
  Mixed conditions must be separated using filters or panels; the laboratories are never pooled.
  Existing means, error bars, AUCs and paired-date calculations are unchanged.

## Code

`dist/` is the whole viewer (no build step). `tests/` and `tools/` record how the numbers were checked against R.
`node tests/unit.mjs` runs as is; most other tests need laboratory files and R code that are not part of this release.

Install browser-test dependencies with `npm ci`. With `python3 tools/preview.py` running
on port 8874, `npm run test:comparison:browser` checks the quick-comparison layout and
downloads in Chrome and WebKit using bundled data. Set `THERMO_TEST_URL` if using another
address. No shared `node_modules` directory is required.

To regenerate the statistical reference checks, run
`npm run fixtures:comparison -- /path/to/manuscript/scripts/plot_functions.R`, then `npm test`.
The reference uses the manuscript's `p_binom_test()` function and the bundled counts;
generated fixtures and test outputs stay local. For the larger uploaded-data layout check,
set `THERMO_TEST_CSV` to the CSV path and run `node tests/plot-margins-browser.mjs`.

`npm run test:mobile` checks the bundled viewer in Chrome at phone portrait, phone landscape and desktop sizes.
`npm run test:mobile:safari` repeats the checks with WebKit. These need Playwright and the corresponding browser installed.
Set `THERMO_MOBILE_ARTIFACTS` to a directory to save screenshots. Browser emulation does not cover a physical phone's software keyboard or browser chrome.

To preview on a phone, serve `dist` with `python3 -m http.server 8765 --bind 0.0.0.0 --directory dist`
and open `http://<your-computer-Wi-Fi-address>:8765/` on the same network.
File hashes are checked on HTTP previews as well as HTTPS sites; the viewer uses a JavaScript SHA-256 fallback when Web Crypto is unavailable.
`npm run test:hash` checks both hashing paths. Set `THERMO_LAN_URL` to that network address and run `npm run test:lan`
to check loading, uploads, saved views and rejection of altered data in both browser engines. Set `THERMO_TEST_URL` to the same address
to run the full phone layout checks against HTTP instead of localhost.

## License and citation

- Code: MIT (`LICENSE`).
- SKKU data: CC BY 4.0 (`DATA_LICENSE.md`).
- JHU data: CC BY 4.0, Hwang, Dankovich and Wang (2020), *Frontiers in Genetics* 11:566948,
  https://doi.org/10.3389/fgene.2020.566948. See `DATA_LICENSE.md`.

The original viewer and data are archived at https://doi.org/10.5281/zenodo.24640613 (see `CITATION.cff`).
Version 1.2.0 adds quick comparisons, wider plot margins to keep individual observations visible,
and simpler comparison panels. The bundled data are unchanged from version 1.1.0.
