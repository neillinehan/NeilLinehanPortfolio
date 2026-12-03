"""Direct SCF tests of the illustrative claims in the earlier literature review.

The review reasoned from a "median homeowner" and a "typical middle-aged owner
with a 401(k)". Here the same questions are answered from the microdata, with
replicate-weight standard errors, using the definitions in definitions.py.

Usage: python scf_checks.py <family.parquet> <rw.dta> <out_csv>
"""
import sys

import numpy as np
import pandas as pd

import definitions as defs_mod
from scf_estimates import Estimator, wmean, wquantile


def share(k, y):
    valid = y > 0
    return np.where(valid, k / np.where(valid, y, 1), -1.0)


def main(fam_path, rw_path, out_csv):
    fam = pd.read_parquet(fam_path).sort_values(["implicate", "yy1"]).reset_index(drop=True)
    est = Estimator(fam, pd.read_stata(rw_path))
    d = defs_mod.compute(fam, defs_mod.for_year(2024))
    owner = fam.home_value.values > 0
    age = fam.age.values
    has_ret = fam.retirement_accts.values > 0
    mid = (age >= 35) & (age <= 64)
    groups = {
        "Homeowners": owner,
        "Homeowners with a mortgage": owner & (fam.home_debt.values > 0),
        "Homeowners without a mortgage": owner & (fam.home_debt.values <= 0),
        "Homeowners 35-64 with a retirement account": owner & mid & has_ret,
        "Renters 35-64 with a retirement account": ~owner & mid & has_ret,
        "All families 35-64": mid,
    }
    nir = d["B1_imputed"][0] - d["R4_psz"][0]
    rows = []
    for gname, m in groups.items():
        r = {"group": gname}
        r["families_m"] = est.point(lambda W, x, mm: (W * mm if W.ndim == 1 else W * mm[:, None]).sum(axis=0) / 1e6,
                                    np.ones(len(m)), m)
        r["median_home_value"] = est.point(wquantile, fam.home_value.values, m)
        r["median_net_imputed_rent"], r["median_net_imputed_rent_se"] = est.stat(wquantile, nir, m)
        r["pct_net_imputed_rent_negative"] = est.point(wmean, (nir < 0).astype(float), m)
        for name in ("R4_mao", "B1_imputed", "A2_hs_real", "A1_hs_nominal"):
            k, y = d[name][0], d[name][1]
            s = share(k, y)
            r[f"{name}_median_share"], r[f"{name}_median_share_se"] = est.stat(wquantile, s, m)
            r[f"{name}_pct_above_15"], r[f"{name}_pct_above_15_se"] = est.stat(wmean, (s > .15).astype(float), m)
        # housing alone: net imputed rent / (realized income + net imputed rent)
        s_h = share(nir, d["B1_imputed"][1])
        r["housing_only_median_share"], r["housing_only_median_share_se"] = est.stat(wquantile, s_h, m)
        r["housing_only_pct_above_15"] = est.point(wmean, (s_h > .15).astype(float), m)
        # housing with real trend appreciation, measured as in A2: nominal trend gain on the home
        # minus inflation on home equity (so the erosion of mortgage debt counts as a gain)
        a = defs_mod.for_year(2024)
        g_nom = defs_mod.nominal(a.trend_real["housing"], a.inflation)
        hg = g_nom * fam.home_value.values - a.inflation * (fam.home_value.values - fam.home_debt.values)
        s_hr = share(nir + hg, d["B1_imputed"][1] + hg)
        r["housing_real_median_share"], r["housing_real_median_share_se"] = est.stat(wquantile, s_hr, m)
        r["housing_real_pct_above_15"] = est.point(wmean, (s_hr > .15).astype(float), m)
        rows.append(r)
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    pd.set_option("display.width", 250, "display.max_columns", 40)
    print(main(*sys.argv[1:4]).T)
