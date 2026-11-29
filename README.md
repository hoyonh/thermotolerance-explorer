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

## Code

`dist/` is the whole viewer (no build step). `tests/` and `tools/` record how the numbers were checked against R.
`node tests/unit.mjs` runs as is; most other tests need laboratory files and R code that are not part of this release.

## License and citation

- Code: MIT (`LICENSE`).
- SKKU data: CC BY 4.0 (`DATA_LICENSE.md`).
- JHU data: CC BY 4.0, Hwang, Dankovich and Wang (2020), *Frontiers in Genetics* 11:566948,
  https://doi.org/10.3389/fgene.2020.566948. See `DATA_LICENSE.md`.

To cite the viewer or its data, cite the archived release, https://doi.org/10.5281/zenodo.24640613 (see `CITATION.cff`).
