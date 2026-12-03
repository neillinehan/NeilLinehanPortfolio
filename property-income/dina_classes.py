"""Mao-style classes in the Piketty-Saez-Zucman distributional national accounts, 1962-2019.

The DINA files have no hours, job type or hired-worker counts, so the scheme in
mao_classes.py is translated with income composition alone, for tax units:

  exploitation share s   property income / total income (H1_cash concept of
                         dina_analysis.py), with owner-occupied housing removed
                         from the numerator and kept in the denominator (the
                         1950 rule counts own use in total income only).
                         Variant A counts 30% of unincorporated business income as
                         property income (the PSZ convention); variant B counts
                         none of it (pure property income).
  labour                 labour income (employee compensation + labour part of
                         mixed income) at least 693 hours at that year's federal
                         minimum wage: the least a person could earn working one
                         third of a full-time year.
  own account            labour part of mixed income >= employee compensation.
  sells labour           employee compensation > 0.

Classes: top (s > 50%), rich peasant (works, 15% < s <= 50%), not working above
15%, middle peasant (own account, no wages), poor peasant (own account main, some
wages), worker (wages main), retired (65+, not working), other not working.

Usage: python dina_classes.py <dir_with_usdinaYYYY.dta> <out_csv> [years...]
"""
import os
import sys

import numpy as np
import pandas as pd

from dina_analysis import load_units

# Federal minimum wage in force for most of each year (US Department of Labor history)
MIN_WAGE = {}
for yrs, w in [(range(1961, 1963), 1.15), (range(1963, 1967), 1.25), (range(1967, 1968), 1.40),
               (range(1968, 1974), 1.60), (range(1974, 1975), 2.00), (range(1975, 1976), 2.10),
               (range(1976, 1978), 2.30), (range(1978, 1979), 2.65), (range(1979, 1980), 2.90),
               (range(1980, 1981), 3.10), (range(1981, 1990), 3.35), (range(1990, 1991), 3.80),
               (range(1991, 1997), 4.25), (range(1997, 1998), 4.75), (range(1998, 2008), 5.15),
               (range(2008, 2009), 5.85), (range(2009, 2010), 6.55), (range(2010, 2020), 7.25)]:
    for y in yrs:
        MIN_WAGE[y] = w
LABOUR_HOURS = 2080 / 3

CLASSES = ["top", "rich_peasant", "nonwork_above", "middle", "poor", "worker", "retired", "other_nonwork"]


def classify(u, year, with_bus):
    own_share = u.ownermort / (u.ownermort + u.rentalmort).replace(0, np.nan)
    oo = u.fkhoumain + u.fkmor * own_share.fillna(0)
    k1 = u.fkhou + u.fkequ + u.fkfix + u.fkbus + u.fkdeb
    y = u.flemp + u.flmil + u.plcon + u.plben + k1
    k = k1 - oo - (0 if with_bus else u.fkbus)
    y = y if with_bus else y  # business income stays in total income either way
    valid = y > 0
    s = np.where(valid, k / y.where(valid, 1), 0.0)
    labour = (u.flemp + u.flmil).values
    floor = MIN_WAGE[year] * LABOUR_HOURS
    works = labour >= floor
    own_main = works & (u.flmil.values > 0) & (u.flmil.values >= u.flemp.values)
    sells = u.flemp.values > 0
    cls = np.where(u.old.values > 0, "retired", "other_nonwork").astype(object)
    cls[works] = np.where(own_main[works], np.where(sells[works], "poor", "middle"), "worker")
    cls[(s > 0.15) & works] = "rich_peasant"
    cls[(s > 0.15) & ~works] = "nonwork_above"
    cls[s > 0.50] = "top"
    return cls, works, k.values, y.values


def run(dina_dir, out_csv, years):
    rows = []
    for year in years:
        u = load_units(os.path.join(dina_dir, f"usdina{year}.dta"))
        w = u.w.values
        for variant, with_bus in [("A_with_30pct_business", True), ("B_pure_property", False)]:
            cls, works, k, y = classify(u, year, with_bus)
            agg = (w * k).sum() / (w * y).sum()
            for c in CLASSES:
                m = cls == c
                rows.append({"year": year, "variant": variant, "class": c,
                             "pct_units": w[m].sum() / w.sum(),
                             "pct_working_units": w[m & works].sum() / w[works].sum(),
                             # the class's share of all property income, and property income as
                             # a share of all income (the same for every class in a year)
                             "share_of_property_income": (w * k)[m].sum() / (w * k).sum(),
                             "aggregate_share": agg})
        print(year, "done", flush=True)
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    dina_dir, out_csv = sys.argv[1:3]
    years = [int(y) for y in sys.argv[3:]] or [1962, 1964] + list(range(1966, 2020))
    res = run(dina_dir, out_csv, years)
    pd.set_option("display.width", 200)
    print(res[res.variant == "A_with_30pct_business"].pivot(index="year", columns="class",
                                                            values="pct_units").round(3).to_string())
