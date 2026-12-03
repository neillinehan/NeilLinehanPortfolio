# Who lives from property? Property income in the United States, 2024

How many Americans receive more than 15% of their income from owning things rather than from selling their
labour, and who are they? The 15% line comes from Mao Zedong's 1933 rule for separating a "well-to-do middle
peasant" from a "rich peasant". This project measures that share for the United States under thirteen definitions
of property income. Every estimate has a standard error, and every definition keeps property income (the
numerator) and total income (the denominator) on the same concept.

The full report, with charts and all tables, is [`report.html`](report.html). It is generated from the CSV
files in [`results/`](results) by `build_report.py`.

## Main results (Survey of Consumer Finances 2025, income year 2024)

Share of the 135.0 million US families with more than 15% of income from property. Standard errors are in
brackets.

| Definition | What counts as property income | Share of total income | Families over 15% | Families, millions | People, millions |
|---|---|---|---|---|---|
| R2 Pure property income | interest, dividends, net rent, royalties, trusts, passive business income | 6.3% | 5.6% (0.4) | 7.6 | 16.0 |
| R3 + realized gains | R2 + capital gains realized in 2024 | 13.2% | 8.4% (0.4) | 11.3 | 25.1 |
| **R4m Mao rule** | R3 + profit from businesses with hired workers, after an owner's wage | 19.0% | **10.0% (0.4)** | 13.5 | 31.6 |
| M2 Mao rule, mortgage offset | R4m minus mortgage interest paid (1950 offset rule) | 15.5% | 8.8% (0.4) | 11.8 | 27.2 |
| R4p 30% of business | R3 + 30% of all business income (Piketty-Saez-Zucman) | 16.6% | 15.0% (0.5) | 20.2 | 47.6 |
| B1 + own home | R4p + net rental value of owner-occupied homes | 19.2% | 24.0% (0.6) | 32.4 | 69.4 |
| A2 Accrual, real | own home + unsold gains + retirement-account returns, minus inflation on net worth | 28.3% | 43.6% (0.7) | 58.8 | 135.6 |
| A1 Accrual, nominal | A2 before inflation | 41.4% | 55.3% (0.7) | 74.7 | 172.2 |

What the numbers show:

* **The definition decides the answer.** The same families give 5.6% or 55.3% depending on what is counted.
  The Mao rule asks who lives partly from other people's work on their property. The accrual definitions ask whose
  wealth grew because they owned assets. These are different questions.
* **Age.** On the Mao rule, 7.7% of families whose reference person is aged 25-64 are above 15%, against 15.8% at
  65 and over.
* **Race.** On the Mao rule, 12.8% of white non-Hispanic families are above 15%, against 3.1% of Black, 5.4% of
  Hispanic and 17.6% of Asian families. White non-Hispanic families are 61% of all families but 77% of those above
  15%. The gap persists within income groups.
* **Class.** 63.6% of families employing ten or more workers are above 15%, and 45.9% of those employing two to
  nine. The figures are 14.0% for the self-employed without employees and 2.4-4.9% for employee families.
* **Wealth.** 81.9% of the wealthiest 1% of families are above 15%, and 0.5% of the bottom quarter. Half of the
  families above 15% are in the wealthiest tenth.
* **Geography (ACS 2024, cash property income only).** The share of households above 15% runs from 3.2% in
  Mississippi to 9.8% in Hawaii. The state ranking is nearly the same among households under 65, so it is not
  mainly an age effect.
* **Sex (ACS 2024, individuals).** 4.5% of men and 4.4% of women receive more than 15% of their own income from
  cash property income.
* **History (Piketty-Saez-Zucman national accounts).** Among working-age tax units the share above 15% fell from
  28.9% in 1962 to 13.5% in 2019. Counting pension-fund returns as they accrue, it fell from 30.2% to 20.3%.

## Method in brief

* **Five layers of property income:** (a) realized cash income, (b) realized capital gains, (c) the imputed
  rental value of a family's own home, net of maintenance, depreciation, property tax and mortgage interest,
  (d) gains that accrue before any sale, and (e) returns earned inside retirement accounts.
* **Same concept above and below the line.** Whenever an imputed or accrued item is added to property income, it is
  added to total income as well.
* **No double counting.** Accrual definitions drop realized gains and retirement-account withdrawals, because those
  were counted as they accrued. Mortgage interest is subtracted once. The inflation-adjusted definition subtracts
  inflation times net worth (excluding vehicles) from both property income and total income.
* **Mao rule.** The rule comes from the October 1933 decision on problems of the agrarian struggle, as reissued
  by the Government Administration Council in August 1950: exploitation income above 15% of a family's total
  annual income, sustained for three consecutive years, marks a rich peasant. Up to 30% is allowed for large, poor
  families with few workers. The 1950 rules raised the line to 25%, counted total income as own production plus
  exploitation, and offset exploitation suffered against exploitation exercised. The variants M1 and M2 and the 25%
  threshold test these rules. The SCF observes one year, so the three-year condition cannot be tested.
* **Standard errors.** The SCF uses all five implicates and 999 replicate weights:
  SE = sqrt(sampling variance + 1.2 × imputation variance). The ACS uses 80 successive-difference replicate weights.
* **Calibration.** Gross rent per dollar of home value comes from the BEA national accounts (owner-occupied space
  rent, $2.38 trillion) divided by the Federal Reserve's Z.1 value of owner-occupied real estate. Trend real
  appreciation rates come from FHFA, Case-Shiller and Shiller's long-run data (see `params.py`).
  `scf_sensitivity.py` varies every assumption.

## Reproducing the results

Download the data (about 3 GB):

| Source | Files | Where |
|---|---|---|
| SCF 2025 and 2022 | `scf2025s.zip` (p25i6.dta), `scfp2025s.zip` (rscfp2025.dta), `scf2025rw1s.zip` (p25_rw1.dta), and the 2022 equivalents | https://www.federalreserve.gov/econres/scfindex.htm |
| ACS 2024 1-year PUMS | `csv_hus.zip`, `csv_pus.zip` | https://www2.census.gov/programs-surveys/acs/data/pums/2024/1-Year/ |
| Distributional National Accounts | `PSZ2022Dinafiles.zip` | https://gabriel-zucman.eu/usdina/ |
| BEA national accounts | `NipaDataA.txt`, `SeriesRegister.txt` | https://apps.bea.gov/national/Release/TXT/ |

Then run, from this folder (Python 3 with pandas, numpy, scipy and pyarrow):

```bash
# SCF: one row per family and implicate
python scf_build.py DATA/p25i6.dta DATA/rscfp2025.dta work/scf2025_family.parquet 2024
python scf_build.py DATA/p22i6.dta DATA/rscfp2022.dta work/scf2022_family.parquet 2021

# SCF estimates, sensitivity analysis and checks
python scf_estimates.py work/scf2025_family.parquet DATA/p25_rw1.dta results 2024 main
python scf_estimates.py work/scf2022_family.parquet DATA/p22_rw1.dta results 2021 scf2022
python scf_sensitivity.py work/scf2025_family.parquet DATA/p25_rw1.dta results
python scf_checks.py work/scf2025_family.parquet DATA/p25_rw1.dta results/scf_checks.csv
python scf_totals.py work/scf2025_family.parquet results/scf_totals.csv

# ACS (folder holding the unzipped psam_hus*.csv and psam_pus*.csv), DINA, BEA
python acs_analysis.py DATA/acs_csv results
python dina_analysis.py DATA/dina results 1962 1980 2000 2014 2016 2019
python bea_tables.py DATA/bea --benchmarks results/bea_benchmarks.csv 2024

# Report
python build_report.py results report.html --standalone
```

## Files

| File | Purpose |
|---|---|
| `params.py` | Calibration constants from BEA, Z.1, BLS, FRED and Shiller, each with its source |
| `scf_build.py` | Reads the SCF and builds every income component per family; splits Schedule E income into passive and active parts; counts hired workers |
| `definitions.py` | The thirteen definitions of property income and matching total income |
| `scf_estimates.py` | Shares, means, medians, thresholds, group breakdowns, concentration, with replicate-weight standard errors |
| `scf_sensitivity.py` | Re-estimates the main shares under 16 alternative assumptions |
| `scf_checks.py` | Direct tests of the earlier review's "median homeowner" and "middle-aged owner with a 401(k)" calculations |
| `scf_totals.py` | Weighted SCF totals for comparison with national accounts |
| `acs_analysis.py` | States, sex, occupation and class of worker from the ACS |
| `dina_analysis.py` | 1962-2019 shares from the distributional national accounts |
| `bea_tables.py` | Reads BEA national-accounts tables |
| `build_report.py` | Builds `report.html` from `results/` |

## Limitations

* One survey year: the three-year condition in Mao's rule and lifetime class position cannot be tested.
* The SCF excludes the Forbes 400, and some cells are small (Black and Hispanic families above the 80th income
  percentile number fewer than 50).
* The SCF does not report the wages paid to each worker in a family business, so the owner's wage is imputed as the
  median full-time wage. Halving or doubling it moves the Mao-rule share by less than one point.
* Imputed rent uses a national rent-to-value ratio (state ratios in the ACS). The broad definitions are sensitive
  to it: 19.0% to 29.2% for B1.
* The ACS records no capital gains and underreports property income.
* The 2019 DINA file is the 2017 file with incomes and weights rescaled, so 2019 is not an independent observation.
