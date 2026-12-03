"""Build a family-level file of labor, transfer and property income from the SCF.

Reads the full public SCF data set (pYYi6.dta) and the summary extract
(rscfpYYYY.dta), and writes one row per family-implicate with every income
component needed for the capital-income definitions in definitions.py.

All income amounts are in current dollars of the income year (2024 for the
2025 survey). Asset values are as of the interview (2025).

Usage:
    python scf_build.py <full_public.dta> <summary_extract.dta> <out.parquet>
"""
import sys

import numpy as np
import pandas as pd

import params

FULL_VARS = """
y1 yy1 x42001 x7001 x4106 x7650 x7362 x8022
x5702 x5704 x5706 x5708 x5710 x5712 x5714 x5716 x5718 x5720 x5722 x5724 x5729
x6558 x6566 x6574 x6464 x6465 x6469 x6470 x6474 x6475 x6479 x6480
x6965 x6966 x6971 x6972 x6977 x6978 x6983 x6984
x3103 x3104 x3105 x3111 x3211 x3113 x3114 x3115 x3116 x3117 x3213 x3214 x3215 x3216 x3217
x3119 x3219 x3128 x3228 x3129 x3229 x3132 x3232 x3335 x3337
x3401 x3410 x3414 x3454 x3418 x3422 x3430
x1729 x1730 x1829 x1830 x2009 x2010 x2019 x2020
x805 x905 x1005 x816 x916 x1016 x1103 x1108 x1111 x1114 x1119 x1122 x1125 x1130 x1133
x721 x722
x4100 x4110 x4111 x4700 x4706 x4710 x4711 x708 x709
""".split()

SUMMARY_VARS = """
y1 yy1 wgt hhsex age agecl educ edcl married kids lf racecl4 racecl5 occat1 occat2 indcat
houses mrthel homeeq oresre nnresre bus actbus nonactbus retqliq equity deq reteq
stocks stmutf comutf omutf liq cds nmmf bond savbnd cashli othma othfin fin nfin vehic othnfin
asset debt networth housecl hbus farmbus kgtotal kghouse kgore kgbus kgstmf
""".split()


def mconv(freq):
    """Monthly conversion factor for SCF frequency codes (SCF macro MCONV)."""
    f = freq
    return ((f == 2) * 52 / 12 + (f == 3) * 26 / 12 + (f == 4) + (f == 5) / 3 + (f == 6) / 12
            + (f == 11) / 6 + (f == 12) / 2 + (f == 31) * 2 + (f == 23) * 13 / 12
            + (f == 24) * 52 / (6 * 12))


def annual_from_freq(amount, freq):
    """Annualize an amount reported with an SCF frequency code.

    Codes outside MCONV (varies, every two years, other) are treated as annual,
    except -1 (none) which gives zero.
    """
    m = mconv(freq) * 12
    m = np.where(m > 0, m, np.where(freq == 25, 0.5, np.where(freq == -1, 0.0, 1.0)))
    return np.maximum(0, amount) * m


def zero_codes(s, codes):
    """Replace SCF special codes (e.g. -1 'nothing', -9 'negative, suppressed') by zero."""
    return s.where(~s.isin(codes), 0.0)


def housing_ratios(year=2024):
    """Per-dollar-of-value ratios for owner-occupied housing from BEA and Z.1."""
    b = params.YEAR[year]["bea"]
    value = 1e6 * sum(params.YEAR[year]["z1_owner_re"]) / 2  # average stock during the year
    gross = 1e6 * b["owner_space_rent"]
    intermediate = 1e6 * (b["owner_space_rent"] - b["owner_gva"])
    # BEA counts FISIM on mortgages as intermediate consumption; we subtract the
    # monetary mortgage interest each family reports, so FISIM is removed here to
    # avoid charging it twice.
    intermediate_ex_fisim = intermediate - 1e6 * b["owner_fisim"]
    cfc = 1e6 * b["owner_cfc"]
    return {
        "gross_rent": gross / value,
        "intermediate": intermediate_ex_fisim / value,
        "depreciation": cfc / value,
        "value_2024_avg": value,
    }


def build(full_path, summary_path, year=2024):
    full = pd.read_stata(full_path, columns=FULL_VARS, convert_categoricals=False)
    summ = pd.read_stata(summary_path, columns=SUMMARY_VARS, convert_categoricals=False)
    df = full.merge(summ, on=["y1", "yy1"], how="inner", validate="1:1")
    assert len(df) == len(full) == len(summ)
    df = df.astype({c: float for c in df.columns if c not in ("y1", "yy1")})
    # y1 = 10 * yy1 + implicate; cast first, yy1 is stored as a 16-bit integer
    y1 = df.y1.astype("int64")
    yy1 = df.yy1.astype("int64")
    out = pd.DataFrame({"y1": y1, "yy1": yy1})
    out["implicate"] = (y1 - 10 * yy1).astype(int)
    assert out.implicate.between(1, 5).all()
    out["wt"] = df.x42001                      # weight within an implicate
    out["persons"] = df.x7001.clip(lower=1)    # people in the primary economic unit

    # ------------------------------------------------------------------
    # Reported income, 2024 dollars (codes: -1 nothing, -2 negative
    # inferred, -9 negative and total negative in public data)
    # ------------------------------------------------------------------
    out["wages"] = df.x5702.clip(lower=0)
    out["schc_f"] = zero_codes(df.x5704, [-1, -2, -9])          # sole prop + farm (Sch. C/F)
    out["flag_neg_suppressed"] = ((df.x5704 == -9) | (df.x5714 == -9) | (df.x5724 == -9)
                                  | (df.x5729 == -9)).astype(int)
    out["interest"] = df.x5706.clip(lower=0) + df.x5708.clip(lower=0)
    out["taxexempt_interest"] = df.x5706.clip(lower=0)
    out["dividends"] = df.x5710.clip(lower=0)
    out["kg_realized"] = zero_codes(df.x5712, [-1])
    out["sche"] = zero_codes(df.x5714, [-1, -9])                # Sch. E: rent, royalty, trust, pass-through
    out["ui_wc"] = df.x5716.clip(lower=0)
    out["child_support"] = df.x5718.clip(lower=0)
    out["welfare"] = df.x5720.clip(lower=0)
    out["ss_pension"] = df.x5722.clip(lower=0)                  # Social Security, DB pensions, annuities
    out["other_income"] = zero_codes(df.x5724, [-9])
    out["x5729"] = df.x5729
    out["income_unusual"] = df.x7650                            # 1 high, 2 low, 3 normal
    # withdrawals from IRAs and account-type pensions (SCF macro PENACCTWD)
    wd = (df.x6558.clip(lower=0) + df.x6566.clip(lower=0) + df.x6574.clip(lower=0))
    for a, f in [("x6464", "x6465"), ("x6469", "x6470"), ("x6474", "x6475"), ("x6479", "x6480"),
                 ("x6965", "x6966"), ("x6971", "x6972"), ("x6977", "x6978"), ("x6983", "x6984")]:
        wd = wd + np.maximum(0, df[a] * mconv(df[f]) * 12)
    out["ret_withdrawals"] = wd

    # ------------------------------------------------------------------
    # Split Schedule E income into an active-business part and a passive
    # part (rent, royalties, trusts, passive partnerships) using the
    # asset-section detail on each property and business.
    # ------------------------------------------------------------------
    pos = lambda s: zero_codes(s, [-1]).clip(lower=0)
    rent_evidence = pos(df.x1730) + pos(df.x1830) + pos(df.x2010) + pos(df.x2020)
    passive_bus_evidence = (pos(df.x3410) + pos(df.x3414) + pos(df.x3454) + pos(df.x3418)
                            + pos(df.x3430))  # x3422 (C corporations) pays dividends, not Sch. E
    passthrough_forms = [1, 3, 11]  # partnership, S corporation, LP/LLP/LLC
    act_pt = np.zeros(len(df))
    has_act_pt = np.zeros(len(df), dtype=bool)
    for form, share, prof in [("x3119", "x3128", "x3132"), ("x3219", "x3228", "x3232")]:
        is_pt = df[form].isin(passthrough_forms)
        has_act_pt |= is_pt.values
        act_pt += np.where(is_pt, np.maximum(0, df[prof] * df[share] / 10000), 0)
    act_pt += pos(df.x3337)  # remaining actively managed businesses (form unknown)
    has_act_pt |= (df.x3337 > 0).values
    denom = rent_evidence + passive_bus_evidence + act_pt
    share_active = np.where(denom > 0, act_pt / denom.where(denom > 0, 1), np.where(has_act_pt, 1.0, 0.0))
    out["sche_active_share"] = share_active
    out["sche_active"] = out.sche * share_active
    out["sche_passive"] = out.sche * (1 - share_active)
    out["rent_evidence"] = rent_evidence

    # mixed income from businesses the family actively manages
    out["bus_mixed"] = out.schc_f + out.sche_active

    # ------------------------------------------------------------------
    # Employer status (hiring of labour) from the actively managed
    # business grid: workers in the business minus family members in it
    # ------------------------------------------------------------------
    hired = np.zeros(len(df))
    famw = np.zeros(len(df))
    form_largest = df.x3119.values
    for wk, fams in [("x3111", ["x3113", "x3114", "x3115", "x3116", "x3117"]),
                     ("x3211", ["x3213", "x3214", "x3215", "x3216", "x3217"])]:
        nfam = sum((df[f] == 1).astype(int) for f in fams)
        workers = df[wk].clip(lower=0)
        h = np.where(workers > 0, np.maximum(0, workers - np.maximum(nfam, 1)), 0)
        hired = np.maximum(hired, h)
        famw = np.maximum(famw, np.where(workers > 0, np.maximum(nfam, 1), 0))
    out["hired_workers"] = hired
    out["family_workers_in_bus"] = famw
    out["active_business"] = (df.x3104 == 1).astype(int)
    out["any_business"] = ((df.x3103 == 1) | (df.x3401 == 1)).astype(int)
    out["bus_form_largest"] = form_largest
    out["self_employed_job"] = df.x4106.isin([2, 3]).astype(int)  # R self-employed in main job

    # ------------------------------------------------------------------
    # Owner-occupied housing: value, debt, mortgage interest, property tax
    # ------------------------------------------------------------------
    out["home_value"] = df.houses.clip(lower=0)
    out["home_debt"] = df.mrthel.clip(lower=0)
    rate = lambda r: np.where(r == -1, 0.0, np.where(r > 0, r / 10000.0, np.nan))
    bal_rate = [(df.x805, rate(df.x816)), (df.x905, rate(df.x916)), (df.x1005, rate(df.x1016)),
                (df.x1108 * (df.x1103 == 1), rate(df.x1111)),
                (df.x1119 * (df.x1114 == 1), rate(df.x1122)),
                (df.x1130 * (df.x1125 == 1), rate(df.x1133))]
    default_rate = params.YEAR[year]["mortgage_rate"]  # BEA effective rate on mortgage debt (HzRfMortInt)
    raw_bal = sum(np.maximum(0, b) for b, _ in bal_rate)
    raw_int = sum(np.maximum(0, b) * np.where(np.isnan(r), default_rate, r) for b, r in bal_rate)
    eff = np.where(raw_bal > 0, raw_int / np.where(raw_bal > 0, raw_bal, 1), default_rate)
    out["mortgage_interest"] = out.home_debt * eff
    ptax = annual_from_freq(df.x721, df.x722)
    out["property_tax_reported"] = np.where(out.home_value > 0, ptax, 0)

    # ------------------------------------------------------------------
    # Assets used for accrual (holding-gain) calculations, interview values
    # ------------------------------------------------------------------
    out["other_re"] = df.oresre.clip(lower=0) + df.nnresre.clip(lower=0)
    out["business_equity"] = df.bus.clip(lower=0)
    out["retirement_accts"] = df.retqliq.clip(lower=0)
    out["equity_total"] = df.equity.clip(lower=0)
    out["equity_in_retirement"] = df.reteq.clip(lower=0)
    out["equity_nonret"] = (df.equity - df.reteq).clip(lower=0)
    out["vehicles"] = df.vehic.clip(lower=0)
    out["networth"] = df.networth
    out["assets"] = df.asset
    out["debt"] = df.debt
    out["fin_assets"] = df.fin
    out["unrealized_kg_stock"] = df.kgtotal   # accumulated unrealized gains (value minus basis)

    # ------------------------------------------------------------------
    # Work of the respondent (r_) and spouse or partner (s_), used for
    # Mao's labour tests: status (X4100/X4700: 11-17 working, 50 retired,
    # 52 disabled, 90 unpaid family worker), main job type (X4106/X4706:
    # 1 works for someone else, 2 self-employed, partnership or contractor)
    # and hours in a normal year (hours per week x weeks per year).
    # ------------------------------------------------------------------
    for p, (st, job, hrs, wks) in {"r": ("x4100", "x4106", "x4110", "x4111"),
                                   "s": ("x4700", "x4706", "x4710", "x4711")}.items():
        out[f"{p}_status"] = df[st]
        out[f"{p}_job"] = df[job]
        out[f"{p}_hours_year"] = df[hrs].clip(lower=0) * df[wks].clip(lower=0)
    out["rent_paid"] = annual_from_freq(zero_codes(df.x708, [-1]), df.x709)

    # demographics
    for c in ["hhsex", "age", "agecl", "educ", "edcl", "married", "kids", "lf", "racecl4",
              "racecl5", "occat1", "occat2", "indcat", "housecl", "hbus"]:
        out[c] = df[c]
    out["owner"] = (df.housecl == 1).astype(int)
    return out


if __name__ == "__main__":
    full_path, summary_path, out_path = sys.argv[1:4]
    year = int(sys.argv[4]) if len(sys.argv) > 4 else 2024
    res = build(full_path, summary_path, year)
    res.to_parquet(out_path, index=False)
    print(f"wrote {len(res):,} rows to {out_path}")
    print(housing_ratios(year))
