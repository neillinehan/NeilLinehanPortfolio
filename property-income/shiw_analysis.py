"""Italy: matched property-income shares from the Bank of Italy's Survey on Household
Income and Wealth (SHIW), historical archive 1977-2022 (version used: published 27
October 2025).

Building blocks (household level, euros, after income taxes, as the SHIW records them):
  cash property income   YCA1 actual rents received + YCF1 interest on deposits
                         + YCF2 interest on government securities + YCF3 income from other
                         securities. Financial income is imputed by the Bank of Italy from
                         reported holdings at average market yields net of withholding tax.
  labour and transfers   YL payroll income + YT pensions and net transfers
  self-employment        YM
  own home               YCA2 imputed rent of the owner-occupied home (self-assessed)
  mortgage interest      YCF4 interest paid on mortgages and real-estate loans
Financial income (YCF) is recorded from 1987, so X1-X5 start in 1987.

Usage: python shiw_analysis.py <dir with rfam.dta, peso.dta, comp.dta> <out_csv>
"""
import os
import sys

import pandas as pd

from matched_definitions import matched, summarize


def run(stata_dir, out_csv):
    rf = pd.read_stata(os.path.join(stata_dir, "rfam.dta"), convert_categoricals=False)
    pe = pd.read_stata(os.path.join(stata_dir, "peso.dta"), convert_categoricals=False)
    comp = pd.read_stata(os.path.join(stata_dir, "comp.dta"), columns=["nquest", "anno", "nord"],
                         convert_categoricals=False)
    n = comp.groupby(["nquest", "anno"]).size().rename("persons").reset_index()
    d = rf.merge(pe, on=["nquest", "anno"], how="inner").merge(n, on=["nquest", "anno"], how="left")
    rows = []
    for year, g in d[d.anno >= 1987].groupby("anno"):
        g = g.fillna({c: 0 for c in ["yca1", "yca2", "ycf1", "ycf2", "ycf3", "ycf4", "yl", "yt", "ym"]})
        cash = g.yca1 + g.ycf1 + g.ycf2 + g.ycf3
        defs = matched(cash.values, (g.yl + g.yt).values, g.ym.values, g.yca2.values, g.ycf4.values)
        rows += summarize(defs, g.peso.values, g.persons.fillna(1).values, "ITA", int(year), "SHIW")
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    res = run(sys.argv[1], sys.argv[2])
    pd.set_option("display.width", 220)
    print(res.pivot(index="year", columns="definition", values="pct_hh_above_15").round(3).to_string())
    print(res.pivot(index="year", columns="definition", values="K_over_Y").round(3).to_string())
