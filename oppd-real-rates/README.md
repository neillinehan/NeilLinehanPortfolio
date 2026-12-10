# Real OPPD electricity rates, and electricity bills as a share of income

Two scripts. Run them in this order, since the second reads the first's output.

## 1. `oppd_real_rates.py`: rates by customer class, 1990 to 2025

**Rate.** OPPD's revenue from a customer class divided by the kWh that class bought, from EIA Form 861 (OPPD is utility 14127). It is an average over all of that class's tariffs and charges, not the price on any one rate schedule.

**Real rate.** The rate × (price index in 2025 ÷ price index that year), in 2025 dollars. The index is the **Extended Chained CPI-U**, the one EPI uses to deflate pay and productivity in its productivity-pay gap. It is built from:
- the Chained CPI-U from 2000,
- the CPI-U-RS for 1978–1999,
- the CPI-U-X1 and the CPI-U before that.

The script reads it from EPI's `prices.csv`, the same file `productivity-pay-gap/productivity_pay_gap.ipynb` uses.

**Outputs:**
- `oppd_rates_by_class.csv`, `oppd_real_rates.png`. Residential, commercial, industrial, commercial + industrial, and all retail: revenue, sales, customers, nominal rate, real rate, and a real index (1990 = 100).
- `oppd_residential_bill_share_of_income.csv`, `.png`. The average annual residential bill (residential revenue ÷ residential customers) as a % of:
  - Douglas County median household income (Census SAIPE; missing years 1990–92, 1994 and 1996 are filled at a constant growth rate),
  - Nebraska median household income (Census CPS),
  - Douglas County per-capita personal income (BEA).

**Breaks in the classes:**
- **2003.** EIA dropped the street-lighting and "other" columns (about 1% of OPPD sales). Those sales went into commercial and industrial.
- **2023.** About 1.3 TWh moved from industrial to commercial. Industrial sales went from 4.33 to 3.07 TWh while commercial went from 3.80 to 5.38 TWh. Use the commercial + industrial series to compare across that year.
- **Customer mix.** Commercial sales have roughly doubled since 2022. Each series averages over whoever is in the class that year, so changes in the mix move it.

## 2. `oppd_bill_burden_by_area.py`: by area and income group, 2007 to 2024

**Burden.** For each household in the ACS 1-year microdata that pays its own electric bill: last month's electricity cost × 12 ÷ household income.

**Areas.** The four Omaha quadrant PUMAs and Sarpy County. OPPD is the retail utility for all of them.

**Statistics.** Medians, 75th and 90th percentiles, and the share of households above 6%, by area and by income fifth. Each comes with a standard error from the 80 replicate weights.

**Two versions:**
- As reported.
- Scaled each year so the ACS mean bill equals EIA's average OPPD bill. People report 15–35% more than OPPD's revenue implies, and the gap is larger after 2020.

**Limits:**
- There is no 2020 data.
- The Omaha NW/SW boundaries changed in 2022.
- A one-month bill exaggerates differences between households, so the upper percentiles are too wide.

**Outputs:** `oppd_bill_burden_by_area.csv`, `oppd_bill_burden_by_income_quintile.csv`, `oppd_bill_burden_by_area.png`.

Needs `pandas`, `xlrd`, `openpyxl` and `matplotlib`, plus internet access to eia.gov, census.gov, FRED and GitHub. No API keys are needed.
