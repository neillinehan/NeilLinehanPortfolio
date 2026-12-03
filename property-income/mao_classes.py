"""Mao Zedong's class scheme applied to US families in the Survey of Consumer Finances.

Sources of the rules: "How to Analyse the Classes in the Countryside" (1933) and the
"Decisions Concerning Some Problems Arising in the Agrarian Struggle" (1933), as
reissued with supplements by the Government Administration Council on 4 August 1950,
which also added urban classes (small producers, freelancers, handicraft and commercial
capitalists, employees).

In those documents a family's class depends on three facts, not one:
  1. how much of its total annual income comes from exploitation, that is from rent,
     interest, profit and the hired labour of others (the exploitation share s);
  2. whether anyone in the family does main labour for at least one third of the year
     (labour separates a rich peasant from a landlord);
  3. whether the family lives by working its own means of production or by selling its
     labour power (this separates the middle peasant, the poor peasant and the worker;
     all three have little or no exploitation income).

US translation (all choices are parameters, varied in VARIANTS):
  s        K/Y of the R4_mao definition: interest, dividends, net rent, royalties, trusts,
           passive business income, realized capital gains, and profit of an actively
           managed business that hires at least one worker, after an imputed wage for each
           working family member. Families with Y <= 0 count as having no exploitation
           share, as in scf_estimates.py.
  labour   the respondent or the spouse/partner works at least 2080/3 = 693 hours a year
           (one third of a full-time year, the 1950 rule of one person, four months).
  selling  a working member's main job is with someone else (X4106/X4706 = 1); working
           on own account means self-employed, partnership or contractor (code 2).
           Hours decide which is the family's main form of labour.

Classes, top to bottom:
  capitalist_employer   s > 50%, largest part is profit from hired workers
  capitalist_financial  s > 50%, largest part is dividends, interest and capital gains
  landlord              s > 50%, largest part is rent, royalties, trusts, passive firms
  rich_peasant          works, line < s <= 50%
  nonwork_above         does not work, line < s <= 50% (the 1950 rules class such
                        families by their former occupation; shown separately)
  wtd_middle            works mainly on own account, sells no labour, 0 < s <= line
  middle                works mainly on own account, sells no labour, s <= 0
  poor                  works mainly on own account, but also sells labour, s <= line
  worker                works mainly for someone else, s <= line
  retired               does not work, retired, s <= line
  other_nonwork         does not work (disabled, unemployed, student, homemaker, other),
                        s <= line

Usage:
    python mao_classes.py <family.parquet> <replicate_weights.dta> <out_dir> <income_year> <tag>
"""
import os
import sys

import numpy as np
import pandas as pd

import definitions as dm
from scf_estimates import Estimator, wmean, wquantile, wsum

LABOUR_HOURS = 2080 / 3

CLASSES = [
    ("capitalist_employer", "Capitalist: lives mainly on profit from hired workers"),
    ("capitalist_financial", "Capitalist: lives mainly on dividends, interest, capital gains"),
    ("landlord", "Landlord: lives mainly on rent, royalties, trusts"),
    ("rich_peasant", "Rich peasant: works, but more than the line from exploitation"),
    ("nonwork_above", "Not working, more than the line from property"),
    ("wtd_middle", "Well-to-do middle peasant: own account, slight exploitation"),
    ("middle", "Middle peasant: own account, no exploitation, sells no labour"),
    ("poor", "Poor peasant: own account, but also sells labour"),
    ("worker", "Worker: lives mainly by selling labour"),
    ("retired", "Not working: retired"),
    ("other_nonwork", "Not working: disabled, unemployed, other"),
]
CODES = [c for c, _ in CLASSES]

# Classes merged into the five categories used in the land-reform statistics
CHINA_MAP = {
    "capitalist_employer": "Landlords (and capitalists)",
    "capitalist_financial": "Landlords (and capitalists)",
    "landlord": "Landlords (and capitalists)",
    "rich_peasant": "Rich peasants",
    "wtd_middle": "Middle peasants (incl. well-to-do)",
    "middle": "Middle peasants (incl. well-to-do)",
    "poor": "Poor peasants",
    "worker": "Workers and hired labourers",
    "nonwork_above": "Not working (no counterpart)",
    "retired": "Not working (no counterpart)",
    "other_nonwork": "Not working (no counterpart)",
}

BANDS = [(-np.inf, 0.0, "None or negative"), (0.0, 0.05, "0-5%"), (0.05, 0.15, "5-15%"),
         (0.15, 0.25, "15-25%"), (0.25, 0.50, "25-50%"), (0.50, np.inf, "Over 50%")]

VARIANTS = {
    # name: (definition, options)
    "primary": ("R4_mao", {}),
    "line25": ("R4_mao", {"line": 0.25}),
    "line25_hired2": ("R4_mao", {"line": 0.25, "hired_rule": True}),
    "exception30": ("R4_mao", {"exception30": True}),
    "rural_labour_rule": ("R4_mao", {"rural": True}),
    "no_gains": ("R2_mao_nokg", {}),
    "own_home_in_total": ("M1_mao_ownuse", {}),
    "offset_mortgage": ("M2_mao_offset", {}),
    "offset_mortgage_rent": ("M2_mao_offset", {"offset_rent": True}),
    "labour_half_year": ("R4_mao", {"labour_hours": 2080 / 2}),
    "labour_any": ("R4_mao", {"labour_hours": 1}),
    # 1950 supplementary decision: people who receive wages "as the whole or main source of
    # livelihood" are employees and part of the working class, however high the wage. A family
    # whose main labour is a job with someone else stays "worker" unless s > 50%.
    "employees_by_wages": ("R4_mao", {"urban_employees": True}),
    # all three 1950 rules together (25% line, two or more hired workers, employees by
    # main source): the closest match to how the 1950 land reform classified families
    "rules_1950": ("R4_mao", {"line": 0.25, "hired_rule": True, "urban_employees": True}),
}


def shares(d, defs, name, offset_rent=False):
    k, y, _, _ = defs[name]
    if offset_rent:
        k = k - d.rent_paid.values
    valid = y > 0
    s = np.where(valid, k / np.where(valid, y, 1), 0.0)
    return k, y, s


def classify(d, defs, name="R4_mao", line=0.15, top=0.50, labour_hours=LABOUR_HOURS, rural=False,
             hired_rule=False, exception30=False, offset_rent=False, urban_employees=False, a=None):
    """Return (class code array, exploitation share array, main-work array)."""
    a = a or dm.Assumptions()
    k, y, s = shares(d, defs, name, offset_rent)
    r_work = d.r_hours_year.values >= labour_hours
    s_work = d.s_hours_year.values >= labour_hours
    labours = r_work | s_work
    emp_hours = (np.where(r_work & (d.r_job.values == 1), d.r_hours_year.values, 0)
                 + np.where(s_work & (d.s_job.values == 1), d.s_hours_year.values, 0))
    own_hours = (np.where(r_work & (d.r_job.values == 2), d.r_hours_year.values, 0)
                 + np.where(s_work & (d.s_job.values == 2), d.s_hours_year.values, 0))
    own_main = labours & (own_hours > 0) & (own_hours >= emp_hours)
    sells = emp_hours > 0
    hired = np.where(d.active_business.values > 0, d.hired_workers.values, 0)
    employer = labours & (hired >= 1)

    # line per family: 30% for large, poor families with at most one working adult
    ln = np.full(len(d), line)
    if exception30:
        order = np.argsort(y, kind="stable")
        cw = np.cumsum(d.wt.values[order])
        poor_life = y < y[order][np.searchsorted(cw, cw[-1] / 2)]  # below the weighted median income
        n_work = r_work.astype(int) + s_work.astype(int)
        ln = np.where((d.persons.values >= 5) & (n_work <= 1) & poor_life, max(line, 0.30), ln)

    # largest component of exploitation income
    exploit = dm.exploitation_business_income(d, a)
    fin = d.interest.values + d.dividends.values + d.kg_realized.values
    rent = d.sche_passive.values
    comp = np.select([(exploit >= fin) & (exploit >= rent), fin >= rent],
                     ["capitalist_employer", "capitalist_financial"], "landlord")

    cls = np.empty(len(d), dtype=object)
    retired = (d.r_status.values == 50) | (d.r_status.values == 13)
    cls[:] = np.where(retired, "retired", "other_nonwork")
    cls[labours] = np.where(own_main[labours], np.where(sells[labours], "poor", "middle"), "worker")
    wtd = labours & own_main & ~sells & (s > 0)
    cls[wtd] = "wtd_middle"
    above = s > ln
    if hired_rule:
        above = above | (employer & (hired >= 2))
    cls[above & labours] = "rich_peasant"
    cls[above & ~labours] = "nonwork_above"
    if urban_employees:
        cls[above & labours & ~own_main] = "worker"
    main = s > top
    if rural:
        cls[main & ~labours] = comp[main & ~labours]
        cls[main & labours] = "rich_peasant"
    else:
        cls[main] = comp[main]
    work = np.where(~labours, "not working", np.where(employer, "employer",
                    np.where(own_main, "own account", "employee")))
    return cls, s, work


def run(fam_path, rw_path, out_dir, year, tag):
    fam = pd.read_parquet(fam_path).sort_values(["implicate", "yy1"]).reset_index(drop=True)
    rw = pd.read_stata(rw_path)
    est = Estimator(fam, rw)
    a = dm.for_year(year)
    defs = dm.compute(fam, a)
    ones = np.ones(len(fam), bool)
    persons = fam.persons.values.astype(float)
    k_main, y_main, _, _ = defs["R4_mao"]
    nw = fam.networth.values.astype(float)
    # means of production held directly (own businesses, investment real estate) and
    # including corporate stock held directly, in funds or in retirement accounts
    mop = (fam.business_equity + fam.other_re).values.astype(float)
    mop_stock = mop + fam.equity_total.values.astype(float)
    os.makedirs(out_dir, exist_ok=True)

    # ---------------- class shares under every variant ----------------
    rows = []
    for vname, (dname, opts) in VARIANTS.items():
        cls, s, work = classify(fam, defs, dname, a=a, **opts)
        labours = work != "not working"
        for code in CODES + ["ALL_ABOVE_LINE", "ALL_TOP"]:
            if code == "ALL_ABOVE_LINE":
                m = np.isin(cls, ["capitalist_employer", "capitalist_financial", "landlord", "rich_peasant",
                                  "nonwork_above"])
            elif code == "ALL_TOP":
                m = np.isin(cls, ["capitalist_employer", "capitalist_financial", "landlord"])
            else:
                m = cls == code
            r = {"variant": vname, "definition": dname, "class": code,
                 "n_obs": int(m[est.idx[0]].sum())}
            r["pct_families"], r["pct_families_se"] = est.stat(wmean, m.astype(float), ones)
            r["families_m"] = est.point(lambda W, x, mm: wsum(W, x, mm) / 1e6, m.astype(float), ones)
            r["pct_persons"] = est.point(lambda W, p, x: wsum(W, p * x, np.ones(len(p), bool))
                                         / wsum(W, p, np.ones(len(p), bool)), persons, m.astype(float))
            r["persons_m"] = est.point(lambda W, p, x: wsum(W, p * x, np.ones(len(p), bool)) / 1e6,
                                       persons, m.astype(float))
            r["pct_of_working_families"] = est.point(
                lambda W, x, l: wsum(W, x, l) / wsum(W, np.ones(len(x)), l), m.astype(float), labours)
            rows.append(r)
    shares_df = pd.DataFrame(rows)
    shares_df.to_csv(f"{out_dir}/mao_class_shares_{tag}.csv", index=False)

    # ---------------- profile of each class (primary variant) ----------------
    cls, s, work = classify(fam, defs, "R4_mao", a=a)
    prof = []
    white = (fam.racecl5.values == 1).astype(float)
    black = (fam.racecl5.values == 2).astype(float)
    hisp = (fam.racecl5.values == 3).astype(float)
    old = (fam.age.values >= 65).astype(float)
    owner = (fam.home_value.values > 0).astype(float)
    hired = np.where(fam.active_business.values > 0, fam.hired_workers.values, 0)
    for code in CODES:
        m = cls == code
        r = {"class": code, "label": dict(CLASSES)[code], "n_obs": int(m[est.idx[0]].sum())}
        r["pct_families"], r["pct_families_se"] = est.stat(wmean, m.astype(float), ones)
        r["share_of_income"], r["share_of_income_se"] = est.stat(
            lambda W, y, mm: wsum(W, y, mm) / wsum(W, y, np.ones(len(y), bool)), y_main, m)
        r["share_of_property_income"] = est.point(
            lambda W, k, mm: wsum(W, k, mm) / wsum(W, k, np.ones(len(k), bool)), k_main, m)
        r["share_of_net_worth"], r["share_of_net_worth_se"] = est.stat(
            lambda W, x, mm: wsum(W, x, mm) / wsum(W, x, np.ones(len(x), bool)), nw, m)
        for nm, x in [("share_of_business_and_property", mop), ("share_of_business_property_stock", mop_stock)]:
            r[nm] = est.point(lambda W, x, mm: wsum(W, x, mm) / wsum(W, x, np.ones(len(x), bool)), x, m)
        r["median_income"] = est.point(wquantile, y_main, m)
        r["median_net_worth"] = est.point(wquantile, nw, m)
        r["median_share"] = est.point(wquantile, s, m)
        r["aggregate_share"] = est.point(lambda W, k, y, mm: wsum(W, k, mm) / wsum(W, y, mm), k_main, y_main, m)
        r["mean_persons"] = est.point(wmean, persons, m)
        for nm, x in [("pct_white", white), ("pct_black", black), ("pct_hispanic", hisp), ("pct_65plus", old),
                      ("pct_homeowner", owner), ("pct_employer", (hired >= 1).astype(float))]:
            r[nm] = est.point(wmean, x, m)
        for wk in ["employee", "own account", "employer", "not working"]:
            r[f"work_{wk.replace(' ', '_')}"] = est.point(wmean, (work == wk).astype(float), m)
        prof.append(r)
    pd.DataFrame(prof).to_csv(f"{out_dir}/mao_class_profile_{tag}.csv", index=False)

    # ---------------- exploitation-share bands within each class ----------------
    band = np.empty(len(fam), dtype=object)
    for lo, hi, lab in BANDS:
        band[(s > lo) & (s <= hi)] = lab
    band[s <= 0] = "None or negative"
    xt = []
    for code in CODES + ["ALL"]:
        m = ones if code == "ALL" else (cls == code)
        tot = est.point(lambda W, mm: wsum(W, np.ones(len(mm)), mm), m)
        for _, _, lab in BANDS:
            xt.append({"class": code, "band": lab,
                       "pct_of_all_families": est.point(wmean, ((band == lab) & m).astype(float), ones),
                       "pct_within_class": est.point(lambda W, b, mm: wsum(W, b, mm) / wsum(W, np.ones(len(b)), mm),
                                                     (band == lab).astype(float), m)})
    pd.DataFrame(xt).to_csv(f"{out_dir}/mao_class_bands_{tag}.csv", index=False)

    # ---------------- merged into the land-reform categories ----------------
    china_cls = np.array([CHINA_MAP[c] for c in cls], dtype=object)
    labours = work != "not working"
    rows = []
    for cat in dict.fromkeys(CHINA_MAP.values()):
        m = china_cls == cat
        r = {"category": cat}
        r["pct_families"], r["pct_families_se"] = est.stat(wmean, m.astype(float), ones)
        r["pct_persons"] = est.point(lambda W, p, x: wsum(W, p * x, np.ones(len(p), bool))
                                     / wsum(W, p, np.ones(len(p), bool)), persons, m.astype(float))
        r["pct_of_working_families"], r["pct_of_working_families_se"] = est.stat(
            lambda W, x, l: wsum(W, x, l) / wsum(W, np.ones(len(x)), l), m.astype(float), labours)
        r["pct_of_working_persons"] = est.point(
            lambda W, p, x, l: wsum(W, p * x, l) / wsum(W, p, l), persons, m.astype(float), labours)
        r["share_of_net_worth"] = est.point(
            lambda W, x, mm: wsum(W, x, mm) / wsum(W, x, np.ones(len(x), bool)), nw, m)
        r["share_of_income"] = est.point(
            lambda W, y, mm: wsum(W, y, mm) / wsum(W, y, np.ones(len(y), bool)), y_main, m)
        for nm, x in [("share_of_business_and_property", mop), ("share_of_business_property_stock", mop_stock)]:
            r[nm], r[nm + "_se"] = est.stat(
                lambda W, x, mm: wsum(W, x, mm) / wsum(W, x, np.ones(len(x), bool)), x, m)
        rows.append(r)
    pd.DataFrame(rows).to_csv(f"{out_dir}/mao_china_categories_{tag}.csv", index=False)
    return shares_df


if __name__ == "__main__":
    fam_path, rw_path, out_dir, year, tag = sys.argv[1:6]
    out = run(fam_path, rw_path, out_dir, int(year), tag)
    pd.set_option("display.width", 220, "display.max_rows", 300)
    print(out[out.variant == "primary"].round(4).to_string())
