"""Who are the homeowners below the 15% line, and who are those above it?

Homeowners (SCF housing status: owns the home lived in) are split into those with more
than 15% of total income from property and those with 15% or less, under three
definitions of property income:

  R4_mao      Mao rule: interest, dividends, net rent, royalties, trusts, passive business
              income, realized capital gains, and profit from hired workers. The home the
              family lives in is not counted.
  B1_imputed  R4_psz (30% of own-business income instead of the employer rule) plus the net
              rental value of the family's own home (gross rental value minus maintenance,
              depreciation, property tax and mortgage interest), added to income as well.
  A2_hs_real  Accrual: B1 without realized gains, plus gains that accrue on homes, shares and
              businesses at trend rates and returns inside retirement accounts, minus
              inflation on net worth.

For each group the script estimates demographic and financial characteristics. Standard
errors combine the 999 replicate weights and the 5 implicates (scf_estimates.Estimator).

Usage:
    python homeowner_profile.py <family.parquet> <replicate_weights.dta> <out_csv> <income_year>
"""
import sys

import numpy as np
import pandas as pd

import definitions as dm
from mao_classes import classify
from scf_estimates import Estimator, make_groups, wmean, wquantile, wsum

LINE = 0.15
DEFS = [("R4_mao", "Mao rule"), ("B1_imputed", "Own home counted"), ("A2_hs_real", "Accrual, real")]


def variables(fam, defs, a):
    """Return [(key, label, kind, array)]: kind 'share' (indicator) or 'median' (value)."""
    age = fam.age.values.astype(float)
    race = fam.racecl5.values
    edcl = fam.edcl.values
    couple = fam.married.values == 1
    occ = fam.occat1.values
    y_real = defs["R3_pure_kg"][1]
    nir = np.asarray(dm.net_imputed_rent(fam, a), float)
    home = fam.home_value.values.astype(float)
    hdebt = fam.home_debt.values.astype(float)
    cls = classify(fam, defs, "R4_mao", a=a)[0]
    g = make_groups(fam, y_real)
    inc, nw = g["Income group (realized income)"], g["Net worth group"]
    ratio = np.where(y_real > 0, home / np.where(y_real > 0, y_real, 1), np.nan)
    v = [
        ("age_median", "Median age of reference person", "median", age),
        ("age_u45", "Under 45", "share", age < 45),
        ("age_45_64", "45-64", "share", (age >= 45) & (age < 65)),
        ("age_65p", "65 or older", "share", age >= 65),
        ("white", "White non-Hispanic", "share", race == 1),
        ("black", "Black non-Hispanic", "share", race == 2),
        ("hispanic", "Hispanic", "share", race == 3),
        ("asian", "Asian", "share", race == 4),
        ("other_race", "Other or multiple races", "share", race == 5),
        ("ba_plus", "Bachelor's degree or more", "share", edcl == 4),
        ("no_college", "High school or less", "share", edcl <= 2),
        ("couple", "Couple", "share", couple),
        ("single_woman", "Single woman", "share", ~couple & (fam.hhsex.values == 2)),
        ("single_man", "Single man", "share", ~couple & (fam.hhsex.values == 1)),
        ("kids", "Children at home", "share", fam.kids.values > 0),
        ("works_employee", "Works for someone else", "share", occ == 1),
        ("works_self", "Self-employed or partner", "share", occ == 2),
        ("retired", "Retired, disabled, or 65+ not working", "share", occ == 3),
        ("not_working_u65", "Other not working (under 65)", "share", occ == 4),
        ("cls_worker", "Mao class: worker", "share", cls == "worker"),
        ("cls_middle", "Mao class: middle peasant (incl. well-to-do)", "share", np.isin(cls, ["middle", "wtd_middle"])),
        ("cls_poor", "Mao class: poor peasant", "share", cls == "poor"),
        ("cls_rich", "Mao class: rich peasant", "share", cls == "rich_peasant"),
        ("cls_top", "Mao class: capitalist or landlord", "share",
         np.isin(cls, ["capitalist_employer", "capitalist_financial", "landlord"])),
        ("cls_nonwork", "Mao class: not working", "share", np.isin(cls, ["retired", "other_nonwork", "nonwork_above"])),
        ("income_median", "Median income (realized, before tax)", "median", y_real),
        ("wages_median", "Median wages and salaries", "median", fam.wages.values.astype(float)),
        ("inc_bottom40", "In bottom 40% of all families by income", "share", np.isin(inc, ["P0-20", "P20-40"])),
        ("inc_top20", "In top 20% by income", "share", np.isin(inc, ["P80-90", "P90-99", "Top 1%"])),
        ("networth_median", "Median net worth", "median", fam.networth.values.astype(float)),
        ("nw_bottom50", "In bottom half of all families by net worth", "share", np.isin(nw, ["P0-25", "P25-50"])),
        ("nw_top10", "In top 10% by net worth", "share", np.isin(nw, ["P90-99", "Top 1%"])),
        ("home_value_median", "Median home value", "median", home),
        ("home_equity_median", "Median home equity", "median", home - hdebt),
        ("home_to_income", "Median home value / income", "median", ratio),
        ("mortgage", "Has a mortgage or home loan", "share", hdebt > 0),
        ("nir_median", "Median net rental value of own home", "median", nir),
        ("nir_negative", "Net rental value of own home below zero", "share", nir < 0),
        ("other_re", "Owns other real estate", "share", fam.other_re.values > 0),
        ("business", "Owns a business", "share", fam.any_business.values > 0),
        ("retirement", "Has a retirement account", "share", fam.retirement_accts.values > 0),
        ("income_low_year", "Says 2024 income was unusually low", "share", fam.income_unusual.values == 2),
        ("income_high_year", "Says 2024 income was unusually high", "share", fam.income_unusual.values == 1),
    ]
    return v


def main(fam_path, rw_path, out_csv, year):
    fam = pd.read_parquet(fam_path).sort_values(["implicate", "yy1"]).reset_index(drop=True)
    est = Estimator(fam, pd.read_stata(rw_path))
    a = dm.for_year(year)
    defs = dm.compute(fam, a)
    owner = fam.owner.values == 1
    ones = np.ones(len(fam))
    var = variables(fam, defs, a)

    groups = [("All homeowners", "all", owner)]
    for dname, dlabel in DEFS:
        k, y = defs[dname][0], defs[dname][1]
        s = np.where(y > 0, k / np.where(y > 0, y, 1), -1.0)
        above = s > LINE
        groups += [(dlabel, "at or below 15%", owner & ~above), (dlabel, "above 15%", owner & above)]

    rows = []
    for dlabel, side, m in groups:
        base = {"definition": dlabel, "group": side, "n_obs": int(m[est.idx[0]].sum())}
        p, se = est.stat(wmean, m.astype(float), owner)
        rows.append({**base, "variable": "pct_of_homeowners", "label": "Share of homeowners", "value": p, "se": se})
        rows.append({**base, "variable": "families_m", "label": "Families, millions", "se": np.nan,
                     "value": est.point(lambda W, x, mm: wsum(W, x, mm) / 1e6, ones, m)})
        for key, label, kind, arr in var:
            if kind == "share":
                p, se = est.stat(wmean, np.asarray(arr, float), m)
            else:
                x = np.asarray(arr, float)
                ok = m & np.isfinite(x)
                p, se = est.stat(wquantile, np.nan_to_num(x), ok)
            rows.append({**base, "variable": key, "label": label, "value": p, "se": se})
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)

    # share above the line in four cells: whether the reference person works, and whether
    # the family still owes on its home (mortgage interest is subtracted from the home's
    # rental value in B1 and A2; wages enter total income but not property income)
    works = np.isin(fam.occat1.values, [1, 2])
    owes = fam.home_debt.values > 0
    cells = [("Works, owes on home", works & owes), ("Works, home paid off", works & ~owes),
             ("Does not work, owes on home", ~works & owes), ("Does not work, home paid off", ~works & ~owes)]
    crow = []
    for cname, cm in cells:
        m = owner & cm
        r = {"cell": cname, "n_obs": int(m[est.idx[0]].sum())}
        r["pct_of_homeowners"], r["pct_of_homeowners_se"] = est.stat(wmean, m.astype(float), owner)
        for dname, dlabel in DEFS:
            k, y = defs[dname][0], defs[dname][1]
            above = (np.where(y > 0, k / np.where(y > 0, y, 1), -1.0) > LINE).astype(float)
            r[f"{dname}_pct_above"], r[f"{dname}_pct_above_se"] = est.stat(wmean, above, m)
        crow.append(r)
    pd.DataFrame(crow).to_csv(out_csv.replace(".csv", "_cells.csv"), index=False)
    return out


if __name__ == "__main__":
    fam_path, rw_path, out_csv, year = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
    res = main(fam_path, rw_path, out_csv, year)
    wide = res.pivot_table(index=["variable", "label"], columns=["definition", "group"], values="value",
                           sort=False)
    pd.set_option("display.width", 250, "display.max_columns", 20, "display.max_rows", 200)
    print(wide.round(3).to_string())
