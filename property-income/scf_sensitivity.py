"""Re-estimate the headline threshold shares under alternative assumptions.

Usage: python scf_sensitivity.py <family.parquet> <replicate_weights.dta> <out_dir>
"""
import copy
import sys

import pandas as pd

import definitions as dm
import params
import scf_estimates as se


def variants():
    base = dm.Assumptions()
    v = {"Baseline": base}

    def mod(**kw):
        a = copy.deepcopy(base)
        for key, val in kw.items():
            if key in a.trend_real:
                a.trend_real[key] = val
            else:
                setattr(a, key, val)
        return a

    v["Business capital share 25% (Smith-Yagan-Zidar-Zwick)"] = mod(bus_capital_share=0.25)
    v["Business capital share 50%"] = mod(bus_capital_share=0.50)
    v["Owner imputed wage x0.5"] = mod(owner_wage_multiple=0.5)
    v["Owner imputed wage x2"] = mod(owner_wage_multiple=2.0)
    v["Employer = 2+ hired workers (Wright)"] = mod(min_hired=2)
    v["Employer = 10+ hired workers"] = mod(min_hired=10)
    v["Gross rent-to-value x0.8"] = mod(gross_rent_scale=0.8)
    v["Gross rent-to-value x1.2"] = mod(gross_rent_scale=1.2)
    v["Rent-to-value falls with value (elasticity 0.3)"] = mod(rent_value_elasticity=0.3)
    v["Trend real house appreciation 0.5%"] = mod(housing=0.005)
    v["Trend real house appreciation 2.0%"] = mod(housing=0.020)
    v["Trend real equity appreciation 4.4% (1950-2024)"] = mod(equity=0.044)
    v["Trend real equity appreciation 2.0%"] = mod(equity=0.020)
    v["Real return in retirement accounts 2%"] = mod(retirement_total=0.02)
    v["Real return in retirement accounts 6%"] = mod(retirement_total=0.06)
    v["Business equity real appreciation 0%"] = mod(business=0.0)
    return v


if __name__ == "__main__":
    fam_path, rw_path, out_dir = sys.argv[1:4]
    fam = pd.read_parquet(fam_path).sort_values(["implicate", "yy1"]).reset_index(drop=True)
    rw = pd.read_stata(rw_path)
    est = se.Estimator(fam, rw)
    res = se.sensitivity(est, fam, variants())
    res.to_csv(f"{out_dir}/scf_sensitivity.csv", index=False)
    pd.set_option("display.width", 250, "display.max_rows", 200)
    print(res.pivot(index="variant", columns="definition", values="pct_above_15").round(3))
