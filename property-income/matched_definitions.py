"""Definitions of property income that can be computed the same way in the US Survey of
Consumer Finances, the Italian Survey on Household Income and Wealth (SHIW) and the
Mexican household income survey (ENIGH).

None of the foreign surveys records realized capital gains or the hired workers of a
family business, so these definitions leave out gains and the Mao employer rule.

  X1  rent, interest and dividends (and other cash property income)
      / total income without capital gains or own-home rental value
  X2  X1 plus the gross rental value of the family's own home, added to both
  X3  X2 net of mortgage interest paid, subtracted from both (the Bank of Italy's
      own "property income" concept)
  X4  X1 plus 30% of self-employment income (the Piketty-Saez-Zucman convention)
  X5  X1 plus all self-employment income (upper bound)

Usage: python matched_definitions.py <scf_family.parquet> <income_year> <out_csv>
"""
import sys

import numpy as np
import pandas as pd

from scf_build import housing_ratios

THRESHOLDS = [0.05, 0.10, 0.15, 0.25, 0.50]
LABELS = {
    "X1": "Rent, interest, dividends",
    "X2": "+ own home's rental value",
    "X3": "+ own home, net of mortgage interest",
    "X4": "+ 30% of self-employment income",
    "X5": "+ all self-employment income",
}


def matched(cash_k, labour_and_transfers, self_emp, own_rent, mortgage_int):
    """Return {code: (K, Y)} from the five building blocks (arrays, one per household)."""
    y0 = labour_and_transfers + self_emp + cash_k
    return {
        "X1": (cash_k, y0),
        "X2": (cash_k + own_rent, y0 + own_rent),
        "X3": (cash_k + own_rent - mortgage_int, y0 + own_rent - mortgage_int),
        "X4": (cash_k + 0.3 * self_emp, y0),
        "X5": (cash_k + self_emp, y0),
    }


def summarize(defs, w, persons, country, year, source):
    """Aggregate share, median share and share of households and people above each threshold."""
    rows = []
    for code, (k, y) in defs.items():
        k, y = np.asarray(k, float), np.asarray(y, float)
        valid = y > 0
        s = np.where(valid, k / np.where(valid, y, 1), -np.inf)
        r = {"country": country, "year": year, "source": source, "definition": code, "label": LABELS[code],
             "K_over_Y": (w * k).sum() / (w * y).sum()}
        order = np.argsort(s)
        cw = np.cumsum(w[order]) / w.sum()
        r["median_share"] = max(0.0, float(s[order][np.searchsorted(cw, 0.5)]))
        for t in THRESHOLDS:
            r[f"pct_hh_above_{int(t * 100)}"] = (w * (s > t)).sum() / w.sum()
            r[f"pct_persons_above_{int(t * 100)}"] = (w * persons * (s > t)).sum() / (w * persons).sum()
        rows.append(r)
    return rows


def scf_rows(fam_path, year):
    f = pd.read_parquet(fam_path)
    r = housing_ratios(year)
    cash = f.interest + f.dividends + f.sche_passive
    lab_tr = (f.wages + f.ss_pension + f.ui_wc + f.child_support + f.welfare + f.other_income
              + f.ret_withdrawals)
    own_rent = r["gross_rent"] * f.home_value
    defs = matched(cash.values, lab_tr.values, f.bus_mixed.values, own_rent.values, f.mortgage_interest.values)
    rows = []
    # each implicate is a full copy of the sample: average the five estimates
    per_imp = [pd.DataFrame(summarize({k: (v[0][m], v[1][m]) for k, v in defs.items()}, f.wt.values[m],
                                      f.persons.values[m], "USA", year, "SCF"))
               for m in [(f.implicate == i).values for i in range(1, 6)]]
    out = pd.concat(per_imp).groupby(["country", "year", "source", "definition", "label"], as_index=False).mean()
    return out


if __name__ == "__main__":
    fam_path, year, out_csv = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    res = scf_rows(fam_path, year)
    res.to_csv(out_csv, index=False)
    pd.set_option("display.width", 220)
    print(res.round(3).to_string(index=False))
