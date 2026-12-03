"""Mexico: matched property-income shares from INEGI's household income and expenditure
survey (ENIGH, nueva serie), household summary file concentradohogar.csv.

Building blocks (pesos per quarter, as recorded):
  cash property income   rentas = utilidad (interest, dividends, profits from shares and
                         partnerships) + arrenda (rent from property)
  labour and transfers   trabajo (wages) + otros_trab (other work income) + transfer
                         (pensions, scholarships, gifts, remittances, government benefits)
                         + otros_ing (other current income)
  self-employment        negocio (own agricultural and non-agricultural businesses)
  own home               estim_alqu, the estimated rent of the owner-occupied home
  mortgage interest      not recorded separately (cuota_viv mixes interest and principal),
                         so X3 is not computed
Weight: factor (households); people: tot_integ.

Usage: python enigh_analysis.py <out_csv> <year>=<concentradohogar.csv> [...]
"""
import sys

import numpy as np
import pandas as pd

from matched_definitions import matched, summarize


def run(out_csv, files):
    rows = []
    for year, path in files.items():
        d = pd.read_csv(path, low_memory=False)
        d.columns = [c.lstrip("﻿") for c in d.columns]
        num = lambda c: pd.to_numeric(d[c], errors="coerce").fillna(0).values
        check = num("ingtrab") + num("rentas") + num("transfer") + num("estim_alqu") + num("otros_ing")
        assert np.allclose(check, num("ing_cor"), atol=1), year
        defs = matched(num("rentas"), num("trabajo") + num("otros_trab") + num("transfer") + num("otros_ing"),
                       num("negocio"), num("estim_alqu"), np.zeros(len(d)))
        defs.pop("X3")
        rows += summarize(defs, num("factor"), num("tot_integ"), "MEX", int(year), "ENIGH")
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    out_csv = sys.argv[1]
    files = dict(a.split("=", 1) for a in sys.argv[2:])
    res = run(out_csv, files)
    pd.set_option("display.width", 220)
    print(res.pivot(index="year", columns="definition", values="pct_hh_above_15").round(3).to_string())
    print(res.pivot(index="year", columns="definition", values="K_over_Y").round(3).to_string())
