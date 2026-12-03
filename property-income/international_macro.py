"""Macro comparisons of income from property and of employment status, across
countries and over time.

1. OECD national accounts, Table 14 (non-financial accounts by sector), households
   (S14; households plus non-profit institutions, S1M, where S14 is not published).
   Gross primary income received = compensation of employees (D1)
     + gross operating surplus (B2G: mainly the rental value of owner-occupied homes,
       and dwellings households rent to others, before depreciation)
     + gross mixed income (B3G: unincorporated businesses)
     + property income received (D4: interest, dividends and withdrawals from
       quasi-corporations, investment income of pension and insurance funds, rent on land).
   Interest paid (part of D4 uses) is reported separately so that a net share can be formed.
2. ILO modelled estimates of employment by status (ICSE-93): employees, employers,
   own-account workers, contributing family workers.
3. BEA NIPA Table 2.1, US personal income by source, 1929 onward.

Usage: python international_macro.py <oecd_t14.csv> <ilo_status.csv> <bea_dir> <out_dir>
"""
import os
import sys

import numpy as np
import pandas as pd

from bea_tables import load as load_bea


def oecd_shares(path):
    d = pd.read_csv(path)
    d = d[d.UNIT_MEASURE == "XDC"]
    v = d.pivot_table(index=["REF_AREA", "SECTOR", "TIME_PERIOD"],
                      columns=["ACCOUNTING_ENTRY", "TRANSACTION"], values="OBS_VALUE", aggfunc="first")
    v.columns = [f"{e}_{t}" for e, t in v.columns]
    v = v.reset_index()
    # households alone where published, otherwise households + NPISH
    has14 = set(v[v.SECTOR == "S14"].REF_AREA)
    v = v[((v.SECTOR == "S14") & v.REF_AREA.isin(has14)) | ((v.SECTOR == "S1M") & ~v.REF_AREA.isin(has14))]
    # some countries publish only the combined balance B2A3G (operating surplus + mixed income);
    # recover mixed income as B2A3G - B2G where B2G is published
    if "C_B2A3G" in v:
        v["C_B3G"] = v.C_B3G.fillna(v.C_B2A3G - v.C_B2G)
        both = v.C_B2A3G.fillna(v.C_B2G + v.C_B3G)
    else:
        both = v.C_B2G + v.C_B3G
    v = v.assign(both=both).dropna(subset=["C_D1", "both", "C_D4"])
    y = v.C_D1 + v.both + v.C_D4
    out = pd.DataFrame({"country": v.REF_AREA, "sector": v.SECTOR, "year": v.TIME_PERIOD.astype(int)})
    out["wages"] = v.C_D1 / y
    out["mixed_income"] = v.C_B3G / y
    out["operating_surplus"] = v.C_B2G / y
    out["property_received"] = v.C_D4 / y
    out["property_plus_surplus"] = (v.C_D4 + v.C_B2G) / y
    paid = v.get("D_D4", pd.Series(np.nan, index=v.index))
    out["interest_and_rent_paid"] = paid / y
    out["property_plus_surplus_net"] = (v.C_D4 + v.C_B2G - paid) / (y - paid)
    for t, lab in [("D41", "interest"), ("D42", "dividends"), ("D44", "pension_insurance_funds"),
                   ("D45", "land_rent")]:
        col = f"C_{t}"
        out[f"d4_{lab}"] = (v[col] / y) if col in v else np.nan
    return out.sort_values(["country", "year"]).reset_index(drop=True)


def ilo_shares(path):
    d = pd.read_csv(path)
    d = d[(d.sex == "SEX_T") & d.classif1.str.startswith("STE_ICSE93")]
    p = d.pivot_table(index=["ref_area", "time"], columns="classif1", values="obs_value", aggfunc="first")
    tot = p["STE_ICSE93_TOTAL"]
    out = pd.DataFrame({"employees": p["STE_ICSE93_1"] / tot, "employers": p["STE_ICSE93_2"] / tot,
                        "own_account": p["STE_ICSE93_3"] / tot, "family_workers": p["STE_ICSE93_5"] / tot,
                        "employed_thousands": tot}).reset_index()
    return out.rename(columns={"ref_area": "country", "time": "year"})


def bea_personal_income(bea_dir):
    data, _ = load_bea(bea_dir)
    codes = {"A033RC": "compensation", "A041RC": "proprietors", "A048RC": "rental",
             "A064RC": "interest", "B703RC": "dividends", "A577RC": "transfers", "A065RC": "personal_income"}
    sub = data[data.code.isin(codes)].copy()
    sub = sub[sub.period.str.fullmatch(r"\d{4}")]
    p = sub.pivot_table(index="period", columns="code", values="value", aggfunc="first").rename(columns=codes)
    p.index = p.index.astype(int)
    gross = p[["compensation", "proprietors", "rental", "interest", "dividends", "transfers"]].sum(axis=1)
    out = pd.DataFrame({"year": p.index})
    for c in ["compensation", "proprietors", "rental", "interest", "dividends", "transfers"]:
        out[c] = (p[c] / gross).values
    out["property"] = out.rental + out.interest + out.dividends
    out["gross_income_bn"] = (gross / 1000).values
    return out


if __name__ == "__main__":
    oecd_csv, ilo_csv, bea_dir, out_dir = sys.argv[1:5]
    os.makedirs(out_dir, exist_ok=True)
    o = oecd_shares(oecd_csv)
    o.to_csv(f"{out_dir}/oecd_household_income.csv", index=False)
    i = ilo_shares(ilo_csv)
    i.to_csv(f"{out_dir}/ilo_status.csv", index=False)
    b = bea_personal_income(bea_dir)
    b.to_csv(f"{out_dir}/bea_personal_income.csv", index=False)
    pd.set_option("display.width", 220, "display.max_rows", 100)
    last = o.sort_values("year").groupby("country").tail(1)
    print(last[["country", "sector", "year", "wages", "mixed_income", "operating_surplus", "property_received",
                "property_plus_surplus", "property_plus_surplus_net"]].round(3).to_string(index=False))
    print(b.iloc[::10].round(3).to_string(index=False))
