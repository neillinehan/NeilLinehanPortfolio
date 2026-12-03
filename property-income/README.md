# Who lives from property? Property income in the United States, 2024

How many Americans receive more than 15% of their income from owning things rather than from selling their
labour, and who are they? The 15% line comes from Mao Zedong's 1933 rule for separating a "well-to-do middle
peasant" from a "rich peasant". This project measures that share for the United States under thirteen definitions
of property income. Every estimate has a standard error, and every definition keeps property income (the
numerator) and total income (the denominator) on the same concept.

The full report, with charts and all tables, is [`report.html`](report.html). It is generated from the CSV
files in [`results/`](results) by `build_report.py`.

A companion page, [`comparison.html`](comparison.html) (built by `build_comparison.py`), sorts US families into
the classes of Mao's 1933 and 1950 rules and compares them with China's rural classes in 1950, with Italy and Mexico,
with the national accounts of about 40 countries, and with earlier US years. Its results are summarised
[below](#maos-classes-china-other-countries-and-earlier-years-companion-page).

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

## Mao's classes, China, other countries and earlier years (companion page)

**The labels.** In Mao's scheme the "rich middle class" is the *rich peasant*, the "well-to-do middle class" is the
*well-to-do middle peasant*, and the "poor middle class" is the *poor peasant*. Only the top of the ladder is defined
by a percentage of income: more than 15% from exploitation makes a rich peasant (25% in the 1950 rules), and living
mainly (more than half) on it makes a landlord or capitalist. Middle peasant, poor peasant and worker are separated
by what the family owns and whether it sells its labour, not by a percentage.

**US families in 2024 (SCF 2025) and rural China in 1950**, % of families or households, standard errors in brackets:

| Class | US 2024, families | China 1950, rural households |
|---|---|---|
| Capitalists and landlords (China: landlords) | 3.4 (0.2) | 3.8 |
| Rich peasants | 3.8 (0.3) | 3.1 |
| Middle peasants, including well-to-do | 5.7 (0.4) | 29.2 |
| Poor peasants (China: with hired labourers) | 1.7 (0.2) | 57.4 |
| Workers | 55.2 (0.6) | (counted with poor peasants) |
| Not working (US) / others (China) | 30.2 (0.6) | 6.5 |

* **The top is of similar size; the base is not.** Capitalists, landlords and rich peasants are 7.2% of US families
  (4.9% to 8.0% across 13 readings of the rules; 6.1% under all three 1950 rules) and were 6.9% of Chinese rural
  households. Below them, China had peasants working their own or rented land; the US has wage workers, who are
  80.8% of working families.
* **Ownership is concentrated in both.** The US top classes hold 69% of family business assets and investment
  property and 44.5% of net worth. The official 1950 estimate gives Chinese landlords and rich peasants 51.9% of
  cultivated land; research using provincial land-reform records puts it nearer 30% in the south and 20% in the north.
* **Earlier US years (distributional national accounts, no hours or hired workers).** Tax units above 15% of income
  from property were 18.2% in 1962, peaked at 21.8% in 1984 and fell to 8.7% in 2019; those living mainly on
  property fell from 4.7% to 2.1%, while their share of all property income rose from 56% to 72%.
* **Other countries.** On a cash definition that the Italian and Mexican surveys also allow (rent, interest and
  dividends), 5.9% of US households were above 15% in 2024, 3.6% in Italy (2022) and 4.7% in Mexico (2024). In the
  national accounts, property income received is 18.7% of US household income from work and property (2024),
  against 7.2% in China (2023); employees are 94% of US employment and 62% of Chinese (ILO, 2024).
* **Caveats.** China's 1950 shares are an official estimate made during land reform, under a policy ceiling of about
  8% of households for landlords and rich peasants, and classify by three years against the SCF's one. The
  translation of Mao's labour and ownership tests into survey questions involves choices, which the 13 readings vary.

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
| OECD national accounts, table 14 (companion page) | households (S14) and households with non-profit institutions (S1M), 1970 onward, saved as `oecd_t14.csv` | `https://sdmx.oecd.org/public/rest/data/OECD.SDD.NAD,DSD_NASEC10@DF_TABLE14,1.1/A..S14+S1M.S1.C+D.D1+D11+B2N+B3N+B2G+B3G+B2A3G+B2A3N+D4+D41+D42+D43+D44+D45+B5N+B5G+B6N+B6G+P51C+D5+D61+D62+D63+D7...XDC....?startPeriod=1970` with header `Accept: application/vnd.sdmx.data+csv; charset=utf-8` |
| ILO modelled estimates, employment by status (companion page) | saved as `ilo_status.csv` | `https://rplumber.ilo.org/data/indicator/?id=EMP_2EMP_SEX_STE_NB_A&format=.csv` |
| Bank of Italy SHIW, historical archive 1977-2022 (companion page) | `storico_stata.zip` (unzipped: `STATA/rfam.dta`, `peso.dta`, `comp.dta`) | https://statistiche.bancaditalia.it/api/documents/getContent/269 |
| INEGI ENIGH household summaries (companion page) | `enigh{2016,2020,2022,2024}_ns_concentradohogar_csv.zip` | `https://www.inegi.org.mx/contenidos/programas/enigh/nc/<year>/microdatos/enigh<year>_ns_concentradohogar_csv.zip` |

China's figures in `results/china_reference.csv` are typed in from the sources named in each row: the 1950 class
estimate reproduced by Long Denggao and He Guoqing (2018) from the 1949-1952 economic archives, Mao's 1947 and 1948
texts, the 1954 farm-household survey, and the National Bureau of Statistics' 2024 household income release.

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
python homeowner_profile.py work/scf2025_family.parquet DATA/p25_rw1.dta results/homeowner_profile.csv 2024

# ACS (folder holding the unzipped psam_hus*.csv and psam_pus*.csv), DINA, BEA
python acs_analysis.py DATA/acs_csv results
python dina_analysis.py DATA/dina results 1962 1980 2000 2014 2016 2019
python bea_tables.py DATA/bea --benchmarks results/bea_benchmarks.csv 2024

# Report
python build_report.py results report.html --standalone

# Companion page: Mao's classes in the SCF and in the distributional national accounts
python mao_classes.py work/scf2025_family.parquet DATA/p25_rw1.dta results 2024 main
python mao_classes.py work/scf2022_family.parquet DATA/p22_rw1.dta results 2021 scf2022
python dina_classes.py DATA/dina results/dina_classes.csv

# Companion page: other countries (national accounts, employment status, matched survey definitions)
python international_macro.py DATA/oecd_t14.csv DATA/ilo_status.csv DATA/bea results
python matched_definitions.py work/scf2025_family.parquet 2024 results/matched_usa_2024.csv
python matched_definitions.py work/scf2022_family.parquet 2021 results/matched_usa_2021.csv
python shiw_analysis.py DATA/shiw/STATA results/matched_ita.csv
python enigh_analysis.py results/matched_mex.csv 2016=DATA/enigh2016/concentradohogar.csv \
    2020=DATA/enigh2020/concentradohogar.csv 2022=DATA/enigh2022/concentradohogar.csv \
    2024=DATA/enigh2024/concentradohogar.csv

# Companion page
python build_comparison.py results comparison.html --standalone
```

The two pages link to each other. Without `--standalone`, `build_report.py` and `build_comparison.py` write the page
body only, for publishing; `--compare-url=` and `--report-url=` then set the address of the other page.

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
| `homeowner_profile.py` | Homeowners at or below 15% and above it, on the Mao rule, with the own home counted (B1) and on the accrual basis (A2): age, race, education, family, work, Mao class, income, wealth, home and mortgage; and the share above 15% by whether the reference person works and whether the home is paid off |
| `acs_analysis.py` | States, sex, occupation and class of worker from the ACS |
| `dina_analysis.py` | 1962-2019 shares from the distributional national accounts |
| `bea_tables.py` | Reads BEA national-accounts tables |
| `build_report.py` | Builds `report.html` from `results/` |
| `mao_classes.py` | Sorts SCF families into Mao's classes (exploitation share, labour test, own account or wage work) under 13 readings of the 1933 and 1950 rules, with replicate-weight standard errors |
| `dina_classes.py` | The same classes from income composition alone, in the distributional national accounts, 1962-2019 |
| `international_macro.py` | Household property income in the OECD national accounts, employment status from the ILO, and US personal income by type from the BEA |
| `matched_definitions.py` | Five definitions of property income that the SCF, the Italian SHIW and the Mexican ENIGH can all compute (US side) |
| `shiw_analysis.py` | The five definitions for Italy, 1987-2022 |
| `enigh_analysis.py` | The five definitions for Mexico, 2016-2024 |
| `report_style.py` | Colours, type, table styles and number formats shared by both pages |
| `build_comparison.py` | Builds `comparison.html` from `results/` |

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
* Companion page: China's 1950 class shares are an official estimate made during land reform, by applying regional
  class proportions to national farm totals, at a time when policy limited the landlords and rich peasants to be
  targeted to about 8% of rural households; they are not independent measurements. The US and Chinese units differ
  (families over one year; rural households over three years), and so do the assets (land then; businesses, shares
  and pension funds now).
* Companion page: the distributional national accounts record no hours of work or hired workers, so their classes
  use income composition only. The Italian survey estimates financial income from holdings at average yields, so its
  series moves with interest rates. Survey coverage of property income was not checked against the national
  accounts for Italy or Mexico.
