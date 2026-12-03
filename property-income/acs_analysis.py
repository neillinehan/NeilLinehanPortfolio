"""Property income by state, sex, occupation and class of worker in the 2024
American Community Survey 1-year Public Use Microdata Sample (ACS PUMS).

What the ACS measures: one question per person aged 15+ on "interest,
dividends, net rental income, royalty income, or income from estates and
trusts" received in the past 12 months (INTP). It has no capital gains, no
imputed rent, and does not separate the components. It is used here for what
the SCF cannot give: a sample of ~1.3 million households with state
identifiers, and person-level income for each adult.

Definitions (K = property income, Y = total income on the same concept):
  household level (occupied housing units; Y = household income HINCP)
    H_cash    : K = members' INTP
    H_cashbus : K = INTP + 30% of members' self-employment income (SEMP)
    H_imputed : K = H_cashbus + net imputed rent of owner-occupiers (also added to Y)
    H_imputed_st: as H_imputed, but the owner's net rent per dollar of value is scaled by the
                state's rent-to-value index (median renter contract rent x 12 / median owner
                home value, relative to the national ratio), renormalized to the same national total
  person level (household population aged 18+; Y = the person's income PINCP)
    P_cash    : K = own INTP
    P_cashbus : K = own INTP + 30% of own SEMP
    P_split   : P_cash with a married couple's INTP and PINCP pooled and split equally

Net imputed rent = value x (BEA gross rent - intermediate - depreciation per dollar
of Z.1 value) - reported property tax - mortgage interest. The ACS reports
mortgage payments, not interest; interest is allocated in proportion to each
owner's principal-and-interest payment and scaled to the BEA national total.

Standard errors: successive-difference replication with the 80 replicate
weights, SE = sqrt(4/80 * sum_r (theta_r - theta)^2).

Usage: python acs_analysis.py <dir_with_psam_csv_files> <out_dir>
"""
import glob
import sys

import numpy as np
import pandas as pd
from scipy import sparse

import params
from scf_build import housing_ratios

REPS = [f"WGTP{i}" for i in range(1, 81)]
PREPS = [f"PWGTP{i}" for i in range(1, 81)]
HCOLS = ["SERIALNO", "STATE", "REGION", "TYPEHUGQ", "NP", "WGTP", "TEN", "VALP", "RNTP", "TAXAMT", "MRGP",
         "MRGT", "MRGI", "INSP", "SMP", "HINCP", "ADJINC", "HHT"] + REPS
PCOLS = ["SERIALNO", "SPORDER", "PWGTP", "AGEP", "SEX", "RAC1P", "HISP", "SCHL", "OCCP", "COW", "ESR",
         "INTP", "PINCP", "SEMP", "RELSHIPP", "MAR", "ADJINC"] + PREPS
THRESHOLDS = [0.10, 0.15, 0.25, 0.50]

STATES = {1: "AL", 2: "AK", 4: "AZ", 5: "AR", 6: "CA", 8: "CO", 9: "CT", 10: "DE", 11: "DC", 12: "FL",
          13: "GA", 15: "HI", 16: "ID", 17: "IL", 18: "IN", 19: "IA", 20: "KS", 21: "KY", 22: "LA",
          23: "ME", 24: "MD", 25: "MA", 26: "MI", 27: "MN", 28: "MS", 29: "MO", 30: "MT", 31: "NE",
          32: "NV", 33: "NH", 34: "NJ", 35: "NM", 36: "NY", 37: "NC", 38: "ND", 39: "OH", 40: "OK",
          41: "OR", 42: "PA", 44: "RI", 45: "SC", 46: "SD", 47: "TN", 48: "TX", 49: "UT", 50: "VT",
          51: "VA", 53: "WA", 54: "WV", 55: "WI", 56: "WY", 72: "PR"}
REGIONS = {1: "Northeast", 2: "Midwest", 3: "South", 4: "West", 9: "Puerto Rico"}
OCC = [(10, 440, "Management"), (500, 960, "Business & financial operations"),
       (1005, 1240, "Computer & mathematical"), (1305, 1560, "Architecture & engineering"),
       (1600, 1980, "Life, physical & social science"), (2001, 2060, "Community & social service"),
       (2100, 2180, "Legal"), (2205, 2555, "Education, training & library"),
       (2600, 2920, "Arts, design, entertainment, sports & media"),
       (3000, 3550, "Healthcare practitioners & technical"), (3601, 3655, "Healthcare support"),
       (3700, 3960, "Protective service"), (4000, 4160, "Food preparation & serving"),
       (4200, 4255, "Building & grounds cleaning & maintenance"), (4330, 4655, "Personal care & service"),
       (4700, 4965, "Sales & related"), (5000, 5940, "Office & administrative support"),
       (6005, 6130, "Farming, fishing & forestry"), (6200, 6950, "Construction & extraction"),
       (7000, 7640, "Installation, maintenance & repair"), (7700, 8990, "Production"),
       (9005, 9760, "Transportation & material moving"), (9800, 9830, "Military")]
COW = {1: "Employee, private for-profit", 2: "Employee, private non-profit", 3: "Government employee",
       4: "Government employee", 5: "Government employee", 6: "Self-employed, not incorporated",
       7: "Self-employed, incorporated", 8: "Unpaid family worker"}


def read(pattern, cols):
    parts = [pd.read_csv(p, usecols=cols, engine="pyarrow") for p in sorted(glob.glob(pattern))]
    return pd.concat(parts, ignore_index=True)


def occupation(occp):
    out = np.full(len(occp), "", dtype=object)
    o = pd.to_numeric(occp, errors="coerce").fillna(-1).values
    for lo, hi, lab in OCC:
        out[(o >= lo) & (o <= hi)] = lab
    return out


def education(schl):
    s = pd.to_numeric(schl, errors="coerce").fillna(0).values
    return np.select([s <= 15, s <= 17, s <= 20, s == 21, s >= 22],
                     ["Less than high school", "High school / GED", "Some college / associate",
                      "Bachelor's", "Graduate / professional"], "")


def race(rac1p, hisp):
    r = rac1p.values
    return np.where(hisp.values != 1, "Hispanic (any race)",
                    np.select([r == 1, r == 2, r == 6], ["White, non-Hispanic", "Black, non-Hispanic",
                                                         "Asian, non-Hispanic"], "Other or multiple, non-Hispanic"))


def agegroup(age):
    a = age.values
    return np.select([a < 35, a < 45, a < 55, a < 65, a < 75], ["Under 35", "35-44", "45-54", "55-64", "65-74"],
                     "75+")


def wmedian(x, w):
    o = np.argsort(x)
    cw = np.cumsum(w[o])
    return x[o][np.searchsorted(cw, cw[-1] / 2)]


def state_rent_index(h):
    """Median contract rent x 12 / median home value by state, relative to the nation."""
    renter = (h.TEN.values == 3) & (h.RNTP.fillna(0).values > 0)
    owner = h.TEN.isin([1, 2]).values & (h.VALP.fillna(0).values > 0)
    w, rent, val, st = h.WGTP.values, h.RNTP.fillna(0).values, h.VALP.fillna(0).values, h.STATE.values
    nat = wmedian(rent[renter], w[renter]) / wmedian(val[owner], w[owner])
    idx = {}
    for s_ in np.unique(st):
        r_, o_ = renter & (st == s_), owner & (st == s_)
        idx[s_] = (wmedian(rent[r_], w[r_]) / wmedian(val[o_], w[o_])) / nat
    return idx


def build(src):
    h = read(f"{src}/psam_hus*.csv", HCOLS)
    h = h[(h.TYPEHUGQ == 1) & (h.NP > 0) & (h.WGTP > 0)].copy()
    p = read(f"{src}/psam_pus*.csv", PCOLS)
    p = p[p.SERIALNO.isin(h.SERIALNO)].copy()           # household population only
    adj = p.ADJINC / 1e6
    for c in ("INTP", "PINCP", "SEMP"):
        p[c] = p[c].fillna(0) * adj
    h["HINCP"] = h.HINCP.fillna(0) * h.ADJINC / 1e6

    agg = p.groupby("SERIALNO")[["INTP", "SEMP", "PINCP"]].sum()
    h = h.join(agg, on="SERIALNO")
    head = p[p.RELSHIPP == 20].set_index("SERIALNO")
    for c in ("AGEP", "SEX", "RAC1P", "HISP", "SCHL", "OCCP", "COW", "ESR"):
        h["hh_" + c] = h.SERIALNO.map(head[c])

    # net imputed rent of owner-occupiers
    r = housing_ratios(2024)
    owner = h.TEN.isin([1, 2]).values
    v = np.where(owner, h.VALP.fillna(0), 0.0)
    tax = np.where(owner, h.TAXAMT.fillna(0), 0.0)
    ins = h.INSP.fillna(0).values
    pay = 12 * h.MRGP.fillna(0).values - np.where(h.MRGT == 1, tax, 0) - np.where(h.MRGI == 1, ins, 0)
    pay = np.maximum(pay, 0) + 12 * h.SMP.fillna(0).values
    pay = np.where(owner, pay, 0.0)
    lam = 1e6 * params.BEA_2024["owner_mortgage_interest"] / (h.WGTP * pay).sum()
    h["mort_int"] = lam * pay
    h["prop_tax"] = tax
    h["home_value"] = v
    net_ratio = r["gross_rent"] - r["intermediate"] - r["depreciation"]
    h["nir"] = np.where(owner, net_ratio * v - tax - h.mort_int, 0.0)
    idx = h.STATE.map(state_rent_index(h)).values
    renorm = (h.WGTP * v).sum() / (h.WGTP * v * idx).sum()
    h["rent_index"] = idx * renorm
    h["nir_st"] = np.where(owner, net_ratio * v * h.rent_index - tax - h.mort_int, 0.0)
    h.attrs["interest_scale"] = lam

    # married couples: pool and split equally for P_split
    spouse = p.RELSHIPP.isin([21, 23])
    couple_ids = set(p.SERIALNO[spouse])
    in_couple = p.SERIALNO.isin(couple_ids) & p.RELSHIPP.isin([20, 21, 23])
    pooled = p[in_couple].groupby("SERIALNO")[["INTP", "PINCP"]].sum() / 2
    p["INTP_split"] = np.where(in_couple, p.SERIALNO.map(pooled.INTP), p.INTP)
    p["PINCP_split"] = np.where(in_couple, p.SERIALNO.map(pooled.PINCP), p.PINCP)
    p = p[p.AGEP >= 18].copy()
    return h, p


def gsum(G, x, W):
    """Group sums of x under the full weight and each replicate weight: (groups, 81)."""
    return (G @ sparse.diags(np.asarray(x, float))) @ W


def stats(groups, defs, W, unit):
    """groups: name -> label array; defs: name -> (K, Y); W: (n, 81) full + replicate weights."""
    rows = []
    n = W.shape[0]
    for gname, lab in groups.items():
        lab = np.asarray(lab).astype(str)
        cats = sorted(c for c in pd.unique(lab) if c not in ("", "nan", "None"))
        code = pd.Series(lab).map({c: i for i, c in enumerate(cats)}).fillna(-1).astype(int).values
        keep = code >= 0
        G = sparse.csr_matrix((np.ones(keep.sum()), (code[keep], np.nonzero(keep)[0])), shape=(len(cats), n))
        den = G @ W
        for dname, (k, y) in defs.items():
            valid = y > 0
            s = np.where(valid, k / np.where(valid, y, 1), -1.0)
            sk, sy = gsum(G, k, W), gsum(G, y, W)
            est = {"K_over_Y": sk / sy, "mean_K": sk / den, "pct_K_positive": gsum(G, k > 0, W) / den}
            for t in THRESHOLDS:
                est[f"pct_above_{int(t*100)}"] = gsum(G, s > t, W) / den
            for i, c in enumerate(cats):
                r = {"unit": unit, "definition": dname, "grouping": gname, "group": c,
                     "sample_n": int((code == i).sum()), "units_m": den[i, 0] / 1e6}
                for key, m in est.items():
                    r[key] = m[i, 0]
                    if key != "mean_K":
                        r[key + "_se"] = np.sqrt(4 / 80 * ((m[i, 1:] - m[i, 0]) ** 2).sum())
                r["units_above_15_m"] = est["pct_above_15"][i, 0] * den[i, 0] / 1e6
                rows.append(r)
    return rows


def household_tables(h):
    W = h[["WGTP"] + REPS].to_numpy(float)
    k0, y0 = h.INTP.values, h.HINCP.values
    kb = k0 + 0.3 * h.SEMP.values
    defs = {"H_cash": (k0, y0), "H_cashbus": (kb, y0), "H_imputed": (kb + h.nir.values, y0 + h.nir.values),
            "H_imputed_st": (kb + h.nir_st.values, y0 + h.nir_st.values)}
    age = h.hh_AGEP
    under65 = age.values < 65
    st = h.STATE.map(STATES).values
    hht = h.HHT.values
    employed = h.hh_ESR.isin([1, 2, 4, 5]).values
    order = np.argsort(h.HINCP.values, kind="stable")
    cw = np.empty(len(h))
    cw[order] = np.cumsum(h.WGTP.values[order]) / h.WGTP.sum()
    inc_rank = cw
    groups = {
        "All": np.full(len(h), "All households"),
        "Region": h.REGION.map(REGIONS).values,
        "State": st,
        "State (householder under 65)": np.where(under65, st, ""),
        "Householder race/ethnicity": race(h.hh_RAC1P, h.hh_HISP),
        "Householder age": agegroup(age),
        "Householder working age vs 65+": np.where(under65, "Under 65", "65+"),
        "Household type": np.select([hht == 1, np.isin(hht, [2, 4, 5]), np.isin(hht, [3, 6, 7])],
                                    ["Married couple", "Man, no spouse present", "Woman, no spouse present"], ""),
        "Household type (householder under 65)": np.where(
            under65, np.select([hht == 1, np.isin(hht, [2, 4, 5]), np.isin(hht, [3, 6, 7])],
                               ["Married couple", "Man, no spouse present", "Woman, no spouse present"], ""), ""),
        "Householder education": education(h.hh_SCHL),
        "Householder occupation (employed)": np.where(employed, occupation(h.hh_OCCP), ""),
        "Householder class of worker (employed)": np.where(employed, h.hh_COW.map(COW).fillna("").values, ""),
        "Tenure": np.select([h.TEN == 1, h.TEN == 2, h.TEN.isin([3, 4])],
                            ["Owner with mortgage", "Owner free and clear", "Renter / no cash rent"], ""),
        "Household income group": np.select([inc_rank <= .2, inc_rank <= .4, inc_rank <= .6, inc_rank <= .8,
                                             inc_rank <= .95], ["P0-20", "P20-40", "P40-60", "P60-80", "P80-95"],
                                            "Top 5%"),
    }
    return stats(groups, defs, W, "household")


def person_tables(p):
    W = p[["PWGTP"] + PREPS].to_numpy(float)
    k0, y0 = p.INTP.values, p.PINCP.values
    defs = {"P_cash": (k0, y0), "P_cashbus": (k0 + 0.3 * p.SEMP.values, y0),
            "P_split": (p.INTP_split.values, p.PINCP_split.values)}
    sex = np.where(p.SEX.values == 1, "Men", "Women")
    working = p.AGEP.values < 65
    mar = p.MAR.values
    marital = np.select([mar == 1, mar == 5], ["Married", "Never married"], "Widowed/divorced/separated")
    employed = p.ESR.isin([1, 2, 4, 5]).values
    occ = np.where(employed, occupation(p.OCCP), "")
    cow = np.where(employed, p.COW.map(COW).fillna("").values, "")
    groups = {
        "All": np.full(len(p), "All adults 18+"),
        "Sex": sex,
        "Sex x age": np.char.add(np.char.add(sex.astype(str), ", "), np.where(working, "18-64", "65+")),
        "Sex x marital status": np.char.add(np.char.add(sex.astype(str), ", "), marital.astype(str)),
        "Age": agegroup(p.AGEP),
        "Race/ethnicity": race(p.RAC1P, p.HISP),
        "Education": education(p.SCHL),
        "Occupation (employed)": occ,
        "Class of worker (employed)": cow,
        "Sex x class of worker (employed)": np.where(cow != "", np.char.add(np.char.add(sex.astype(str), ", "),
                                                                            cow.astype(str)), ""),
    }
    return stats(groups, defs, W, "person")


def validation(h, p):
    w, pw = h.WGTP.values, p.PWGTP.values
    own = h.TEN.isin([1, 2]).values
    return pd.DataFrame([
        ("households_m", w.sum() / 1e6), ("adults_18plus_m", pw.sum() / 1e6),
        ("household_income_total_bn", (w * h.HINCP).sum() / 1e9),
        ("INTP_total_bn", (w * h.INTP).sum() / 1e9), ("SEMP_total_bn", (w * h.SEMP).sum() / 1e9),
        ("owner_share", (w * own).sum() / w.sum()),
        ("home_value_total_bn", (w * h.home_value).sum() / 1e9),
        ("property_tax_total_bn", (w * h.prop_tax).sum() / 1e9),
        ("mortgage_interest_total_bn", (w * h.mort_int).sum() / 1e9),
        ("interest_share_of_PI_payment", h.attrs["interest_scale"]),
        ("net_imputed_rent_total_bn", (w * h.nir).sum() / 1e9),
        ("net_imputed_rent_state_adjusted_total_bn", (w * h.nir_st).sum() / 1e9),
        ("pct_households_INTP_positive", (w * (h.INTP > 0)).sum() / w.sum()),
    ], columns=["quantity", "value"])


if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    h, p = build(src)
    validation(h, p).to_csv(f"{out}/acs_validation.csv", index=False)
    (h.groupby(h.STATE.map(STATES)).rent_index.first().rename("rent_to_value_index")
     .to_csv(f"{out}/acs_state_rent_index.csv"))
    pd.DataFrame(household_tables(h)).to_csv(f"{out}/acs_households.csv", index=False)
    pd.DataFrame(person_tables(p)).to_csv(f"{out}/acs_persons.csv", index=False)
    print(validation(h, p).to_string(index=False))
