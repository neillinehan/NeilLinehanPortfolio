"""Capital-income shares and thresholds in the Piketty-Saez-Zucman Distributional
National Accounts micro-files (one synthetic record per adult; incomes add up
to national income).

Unit: tax unit (the adults sharing an `id`), weight dweghttaxu / 1e5.
Definitions (K / Y, both on the same concept):
  F_fiscal  : tax-return capital income incl. realized gains / fiscal income
  N_factor  : factor capital income (incl. imputed rent, retained earnings,
              pension-fund returns, 30% of mixed income, net of interest paid,
              plus production taxes on capital) / factor income
  N_noOO    : N_factor without owner-occupied housing (net rent and its mortgage interest)
  N_noOO_pen: N_noOO also without investment income of pension funds
  P_pretax  : pre-tax capital income / pre-tax income (pensions on a benefit basis)
  H1_cash   : capital income = housing + equity + interest + business asset income
              - interest paid (no pension-fund income, no taxes allocated to capital);
              total = employee compensation + labor part of mixed income
              - social contributions + all social-insurance and pension benefits + capital.
              Pensions and Social Security count as non-property income when received.
  H1_noOO   : H1_cash without owner-occupied housing (net of its mortgage interest)
  H1_nobus  : H1_cash with the capital share of unincorporated business income
              reclassified as labour income (pure property income)
  H2_accrual: H1_cash + investment income of pension and insurance funds, with private
              pension benefits replaced by private pension contributions (accrual basis);
              Social Security, DI and UI stay on a benefit basis

Usage: python dina_analysis.py <dir_with_usdinaYYYY.dta> <out_dir> [years...]
"""
import sys

import numpy as np
import pandas as pd

COLS = ["id", "dweghttaxu", "age", "ageprim", "old", "married", "female", "fiinc", "fiwag", "fibus",
        "firen", "fiint", "fidiv", "fikgi", "fainc", "flinc", "fkinc", "fkhoumain", "fkmor", "fkpen",
        "ownermort", "rentalmort", "ptinc", "pkinc", "hweal", "fkequ", "fkfix", "fkbus", "fkhou", "fkdeb",
        "flemp", "flmil", "plcon", "plben", "wagpen", "ssinc_oa", "plobe"]
THRESHOLDS = [0.05, 0.10, 0.15, 0.25, 0.50]


def load_units(path):
    d = pd.read_stata(path, columns=COLS, convert_categoricals=False)
    sums = d.groupby("id")[[c for c in COLS if c not in ("id", "dweghttaxu", "age", "ageprim", "old",
                                                         "married", "female")]].sum()
    first = d.groupby("id")[["dweghttaxu", "ageprim", "married", "old"]].first()
    # sex is only meaningful for single filers
    fem = d.groupby("id").female.max()
    u = sums.join(first).join(fem)
    u["w"] = u.dweghttaxu / 1e5
    return u


def definitions(u):
    own_share = u.ownermort / (u.ownermort + u.rentalmort).replace(0, np.nan)
    own_mort_int = (u.fkmor * own_share.fillna(0))
    oo = u.fkhoumain + own_mort_int          # owner-occupied housing net of its mortgage interest
    kf = u.firen + u.fiint + u.fidiv + u.fikgi
    k1 = u.fkhou + u.fkequ + u.fkfix + u.fkbus + u.fkdeb
    y1 = u.flemp + u.flmil + u.plcon + u.plben + k1
    k2 = k1 + u.fkpen
    # accrual basis for private pensions: keep their contributions, drop their benefits
    y2 = u.flemp + u.flmil + (u.plcon + u.wagpen) + (u.ssinc_oa + u.plobe) + k2
    return {
        "F_fiscal": (kf, u.fiinc),
        "N_factor": (u.fkinc, u.fainc),
        "N_noOO": (u.fkinc - oo, u.fainc - oo),
        "N_noOO_pen": (u.fkinc - oo - u.fkpen, u.fainc - oo - u.fkpen),
        "P_pretax": (u.pkinc, u.ptinc),
        "H1_cash": (k1, y1),
        "H1_noOO": (k1 - oo, y1 - oo),
        "H1_nobus": (k1 - u.fkbus, y1),
        "H2_accrual": (k2, y2),
    }


def wq(x, w, q=0.5):
    o = np.argsort(x)
    cw = np.cumsum(w[o]) / w.sum()
    return x[o][np.searchsorted(cw, q)]


def tabulate(u, year):
    rows = []
    w = u.w.values
    agecat = pd.cut(u.ageprim, [0, 44, 64, 200], labels=["20-44", "45-64", "65+"]).astype(str).values
    work = np.where(u.ageprim >= 65, "65+", "20-64")
    sex = np.where(u.married == 1, "Married couple", np.where(u.female == 1, "Single woman", "Single man"))
    sex_wa = np.where(u.ageprim >= 65, "65+ (excluded)", sex)
    groups = {"All tax units": np.full(len(u), "All", dtype=object), "Age of primary filer": agecat,
              "Working age vs 65+": work, "Filing unit / sex": sex,
              "Filing unit / sex (primary filer 20-64)": sex_wa}
    for name, (k, y) in definitions(u).items():
        k, y = k.values, y.values
        valid = y > 0
        s = np.where(valid, k / np.where(valid, y, 1), np.nan)
        for gname, garr in groups.items():
            garr = np.asarray(garr).astype(str)
            for lab in sorted(pd.unique(garr)):
                m = garr == lab
                r = {"year": year, "definition": name, "grouping": gname, "group": lab,
                     "tax_units_m": w[m].sum() / 1e6,
                     "K_over_Y": (w[m] * k[m]).sum() / (w[m] * y[m]).sum(),
                     "mean_K": (w[m] * k[m]).sum() / w[m].sum(),
                     "median_K": wq(k[m], w[m]),
                     "pct_K_positive": (w[m] * (k[m] > 0)).sum() / w[m].sum()}
                for t in THRESHOLDS:
                    ind = np.nan_to_num(s[m], nan=-1) > t
                    r[f"pct_above_{int(t*100)}"] = (w[m] * ind).sum() / w[m].sum()
                    r[f"units_above_{int(t*100)}_m"] = (w[m] * ind).sum() / 1e6
                rows.append(r)
    return rows


def by_percentile(u, year):
    """Capital share of income by percentile of the matching total income."""
    rows = []
    w = u.w.values
    for name, (k, y) in definitions(u).items():
        k, y = k.values, y.values
        o = np.argsort(y)
        cw = np.cumsum(w[o]) / w.sum()
        bins = [0, .5, .9, .99, .999, 1.0]
        labs = ["Bottom 50%", "Middle 40%", "P90-99", "P99-99.9", "Top 0.1%"]
        pos = np.searchsorted(np.array(bins[1:-1]), cw, side="right")
        for i, lab in enumerate(labs):
            sel = o[pos == i]
            valid = y[sel] > 0
            s = np.where(valid, k[sel] / np.where(valid, y[sel], 1), np.nan)
            rows.append({"year": year, "definition": name, "income_group": lab,
                         "K_over_Y": (w[sel] * k[sel]).sum() / (w[sel] * y[sel]).sum(),
                         "share_of_all_K": (w[sel] * k[sel]).sum() / (w * k).sum(),
                         "pct_above_15": (w[sel] * (np.nan_to_num(s, nan=-1) > .15)).sum() / w[sel].sum()})
    return rows


if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    years = [int(y) for y in sys.argv[3:]] or [2019]
    allrows, pct = [], []
    for yr in years:
        u = load_units(f"{src}/usdina{yr}.dta")
        allrows += tabulate(u, yr)
        pct += by_percentile(u, yr)
        print(yr, "done")
    pd.DataFrame(allrows).to_csv(f"{out}/dina_thresholds.csv", index=False)
    pd.DataFrame(pct).to_csv(f"{out}/dina_by_percentile.csv", index=False)
