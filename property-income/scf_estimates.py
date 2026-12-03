"""Estimate the size and distribution of property income from the SCF, with
standard errors that combine sampling error (999 bootstrap replicate weights,
first implicate) and imputation error (variance across the 5 implicates):
SE = sqrt(sampling variance + (1 + 1/5) * imputation variance), as in the
SCF codebook macro MEANIT.

Usage:
    python scf_estimates.py <family.parquet> <replicate_weights.dta> <out_dir>
"""
import os
import sys

import numpy as np
import pandas as pd

import definitions as defs_mod

THRESHOLDS = [0.05, 0.10, 0.15, 0.25, 0.50, 0.75]

RACE = {1: "White non-Hispanic", 2: "Black non-Hispanic", 3: "Hispanic", 4: "Asian",
        5: "Other or multiple"}
AGE = {1: "<35", 2: "35-44", 3: "45-54", 4: "55-64", 5: "65-74", 6: "75+"}
EDUC = {1: "No high school diploma", 2: "High school", 3: "Some college", 4: "Bachelor's or more"}
OCC1 = {1: "Works for someone else", 2: "Self-employed / partnership", 3: "Retired or disabled (or 65+ not working)",
        4: "Other not working (<65)"}
OCC2 = {1: "Managerial / professional", 2: "Technical, sales, service", 3: "Production, craft, laborer, other",
        4: "Not working"}


# ----------------------------------------------------------------------
# weighted statistics that accept a weight vector (n,) or matrix (n, R)
# ----------------------------------------------------------------------
def _w(W, mask):
    m = mask.astype(float)
    return W * (m[:, None] if W.ndim == 2 else m)


def wsum(W, x, mask):
    return np.asarray(x * mask, float) @ W


def wmean(W, x, mask):
    return wsum(W, x, mask) / wsum(W, np.ones(len(x)), mask)


def wratio(W, k, y, mask):
    return wsum(W, k, mask) / wsum(W, y, mask)


def wquantile(W, x, mask, q=0.5):
    order = np.argsort(x, kind="stable")
    xs = x[order]
    Wm = _w(W, mask)[order]
    cw = np.cumsum(Wm, axis=0)
    tot = cw[-1]
    idx = (cw >= q * tot).argmax(axis=0)
    return xs[idx]


class Estimator:
    def __init__(self, fam, rw):
        fam = fam.sort_values(["implicate", "yy1"]).reset_index(drop=True)
        self.fam = fam
        self.idx = [np.where(fam.implicate.values == m)[0] for m in range(1, 6)]
        n = [len(i) for i in self.idx]
        assert len(set(n)) == 1, n
        ids1 = fam.yy1.values[self.idx[0]]
        for i in self.idx[1:]:
            assert (fam.yy1.values[i] == ids1).all()
        rw = rw.set_index("yy1").loc[ids1]
        R = rw[[f"wt1b{r}" for r in range(1, 1000)]].fillna(0).clip(lower=0).values
        M = rw[[f"mm{r}" for r in range(1, 1000)]].fillna(0).clip(lower=0).values
        self.R = R * M
        self.W = [fam.wt.values[i] for i in self.idx]

    def stat(self, fn, *arrays):
        """fn(W, *arrays_for_one_implicate) -> scalar (or (R,) array for matrix W)."""
        ests = np.array([fn(self.W[m], *[a[self.idx[m]] for a in arrays]) for m in range(5)], float)
        point = ests.mean()
        imp_var = ests.var(ddof=1)
        reps = np.asarray(fn(self.R, *[a[self.idx[0]] for a in arrays]), float)
        reps = reps[np.isfinite(reps)]
        samp_var = reps.var(ddof=1) if len(reps) > 10 else np.nan
        return point, float(np.sqrt(samp_var + 1.2 * imp_var))

    def point(self, fn, *arrays):
        return float(np.mean([fn(self.W[m], *[a[self.idx[m]] for a in arrays]) for m in range(5)]))


# ----------------------------------------------------------------------
# groups
# ----------------------------------------------------------------------
def pct_groups(values, w, cuts, labels):
    """Assign weighted percentile groups within one implicate."""
    order = np.argsort(values, kind="stable")
    cw = np.cumsum(w[order]) / w.sum()
    g = np.empty(len(values), dtype=object)
    pos = np.searchsorted(np.array(cuts[1:-1]), cw, side="right")
    g[order] = np.array(labels, dtype=object)[pos]
    return g


def class_position(f):
    hired = f.hired_workers.values
    occ1, occ2 = f.occat1.values, f.occat2.values
    active = f.active_business.values == 1
    cls = np.full(len(f), "Other", dtype=object)
    cls[occ1 == 4] = "Not working, under 65"
    cls[occ1 == 3] = "Retired / not working 65+ / disabled"
    cls[(occ1 == 1) & (occ2 == 3)] = "Employee: production, craft, laborer"
    cls[(occ1 == 1) & (occ2 == 2)] = "Employee: technical, sales, service"
    cls[(occ1 == 1) & (occ2 == 1)] = "Employee: managerial, professional"
    own = ((occ1 == 2) | active) & (hired <= 1) & (occ1 != 3) & (occ1 != 4)
    cls[own] = "Own-account self-employed (0-1 hired)"
    cls[(hired >= 2) & (hired <= 9)] = "Small employer (2-9 hired)"
    cls[hired >= 10] = "Employer, 10+ hired"
    return cls


def make_groups(fam, y_realized):
    g = {}
    g["All families"] = np.full(len(fam), "All", dtype=object)
    g["Race/ethnicity"] = fam.racecl5.map(RACE).values
    g["Age of reference person"] = fam.agecl.map(AGE).values
    g["Working age vs 65+"] = np.where(fam.age < 25, "<25", np.where(fam.age < 65, "25-64", "65+"))
    g["Education"] = fam.edcl.map(EDUC).values
    fam_type = np.where(fam.married == 1, "Couple", np.where(fam.hhsex == 1, "Single man", "Single woman"))
    g["Family type / sex"] = fam_type
    g["Work status"] = fam.occat1.map(OCC1).values
    g["Occupation"] = fam.occat2.map(OCC2).values
    g["Class position"] = class_position(fam)
    g["Housing tenure"] = np.where(fam.owner == 1, "Homeowner", "Renter / other")
    inc = np.empty(len(fam), dtype=object)
    nw = np.empty(len(fam), dtype=object)
    for m in range(1, 6):
        i = np.where(fam.implicate.values == m)[0]
        inc[i] = pct_groups(y_realized[i], fam.wt.values[i], [0, .2, .4, .6, .8, .9, .99, 1],
                            ["P0-20", "P20-40", "P40-60", "P60-80", "P80-90", "P90-99", "Top 1%"])
        nw[i] = pct_groups(fam.networth.values[i], fam.wt.values[i], [0, .25, .5, .75, .9, .99, 1],
                           ["P0-25", "P25-50", "P50-75", "P75-90", "P90-99", "Top 1%"])
    g["Income group (realized income)"] = inc
    g["Net worth group"] = nw
    g["Race x working age"] = np.where(fam.age.between(25, 64), g["Race/ethnicity"].astype(str) + " | 25-64",
                                       g["Race/ethnicity"].astype(str) + " | other ages")
    g["Race x income group"] = g["Race/ethnicity"].astype(str) + " | " + inc.astype(str)
    wa = fam.age.between(25, 64).values
    for base in ["Race/ethnicity", "Education", "Family type / sex", "Class position", "Housing tenure"]:
        g[base + " (age 25-64)"] = np.where(wa, g[base], None)
    g["Income in survey year was"] = fam.income_unusual.map({1: "Unusually high", 2: "Unusually low",
                                                              3: "Normal"}).values
    return g


# ----------------------------------------------------------------------
# main tables
# ----------------------------------------------------------------------
def overview(est, defs, fam):
    rows = []
    ones = np.ones(len(fam), bool)
    persons = fam.persons.values.astype(float)
    for name, (k, y, label, layers) in defs.items():
        valid = y > 0
        s = np.where(valid, k / np.where(valid, y, 1), np.nan)
        r = {"definition": name, "label": label, "layers": layers}
        r["K_total_bn"] = est.point(lambda W, k, m: wsum(W, k, m) / 1e9, k, ones)
        r["Y_total_bn"] = est.point(lambda W, y, m: wsum(W, y, m) / 1e9, y, ones)
        r["K_over_Y"], r["K_over_Y_se"] = est.stat(wratio, k, y, ones)
        r["mean_K"], r["mean_K_se"] = est.stat(wmean, k, ones)
        r["median_K"], r["median_K_se"] = est.stat(wquantile, k, ones)
        r["p90_K"] = est.point(lambda W, x, m: wquantile(W, x, m, 0.9), k, ones)
        r["p99_K"] = est.point(lambda W, x, m: wquantile(W, x, m, 0.99), k, ones)
        r["mean_K_per_person"] = r["K_total_bn"] * 1e9 / est.point(lambda W, p, m: wsum(W, p, m), persons, ones)
        r["pct_K_positive"], r["pct_K_positive_se"] = est.stat(wmean, (k > 0).astype(float), ones)
        r["median_share_Y>0"] = est.point(lambda W, x, m: wquantile(W, x, m), np.nan_to_num(s, nan=0), valid)
        r["pct_Y_nonpositive"] = est.point(wmean, (~valid).astype(float), ones)
        for t in THRESHOLDS:
            ind = (np.nan_to_num(s, nan=-1) > t).astype(float)
            p, se = est.stat(wmean, ind, ones)
            r[f"pct_above_{int(t*100)}"], r[f"pct_above_{int(t*100)}_se"] = p, se
            r[f"families_above_{int(t*100)}_m"] = est.point(lambda W, x, m: wsum(W, x, m) / 1e6, ind, ones)
            r[f"persons_above_{int(t*100)}_m"] = est.point(lambda W, x, m: wsum(W, x, m) / 1e6, ind * persons, ones)
        rows.append(r)
    return pd.DataFrame(rows)


def by_group(est, defs, groups, which, with_se=True):
    rows = []
    for gname, garr in groups.items():
        labels = [l for l in pd.unique(garr) if l is not None and str(l) != "nan"]
        for lab in sorted(labels, key=str):
            mask = (garr == lab)
            if mask.sum() < 25:
                continue
            for name in which:
                k, y, label, _ = defs[name]
                valid = y > 0
                s = np.where(valid, k / np.where(valid, y, 1), np.nan)
                r = {"grouping": gname, "group": lab, "definition": name,
                     "n_obs": int(mask[est.idx[0]].sum())}
                r["pop_share"] = est.point(lambda W, m: wsum(W, np.ones(len(m)), m) / W.sum(axis=0), mask)
                r["families_m"] = est.point(lambda W, m: wsum(W, np.ones(len(m)), m) / 1e6, mask)
                r["share_of_all_K"] = est.point(lambda W, k, m: wsum(W, k, m) / wsum(W, k, np.ones(len(m), bool)), k, mask)
                if with_se:
                    r["K_over_Y"], r["K_over_Y_se"] = est.stat(wratio, k, y, mask)
                    r["median_K"], r["median_K_se"] = est.stat(wquantile, k, mask)
                else:
                    r["K_over_Y"] = est.point(wratio, k, y, mask)
                    r["median_K"] = est.point(wquantile, k, mask)
                r["mean_K"] = est.point(wmean, k, mask)
                r["mean_Y"] = est.point(wmean, y, mask)
                for t in THRESHOLDS:
                    ind = (np.nan_to_num(s, nan=-1) > t).astype(float)
                    if with_se and t in (0.15, 0.25, 0.50):
                        r[f"pct_above_{int(t*100)}"], r[f"pct_above_{int(t*100)}_se"] = est.stat(wmean, ind, mask)
                    else:
                        r[f"pct_above_{int(t*100)}"] = est.point(wmean, ind, mask)
                rows.append(r)
    return pd.DataFrame(rows)


def concentration(est, defs, fam, y_ref):
    """Share of each definition's K received by top 1%, top 10%, bottom 50% when
    families are ranked by K itself, by realized total income, and by net worth."""
    rows = []
    nw = fam.networth.values
    for name, (k, y, label, _) in defs.items():
        for rank_name, rank_var in [("K itself", k), ("realized income", y_ref), ("net worth", nw)]:
            r = {"definition": name, "ranked_by": rank_name}
            for gl, lo, hi in [("bottom50", 0, .5), ("middle40", .5, .9), ("top10", .9, 1), ("top1", .99, 1)]:
                def f(W, k, rv, lo=lo, hi=hi):
                    order = np.argsort(rv, kind="stable")
                    Wo = W[order]
                    cw = np.cumsum(Wo, axis=0) / Wo.sum(axis=0)
                    sel = (cw > lo) & (cw <= hi + 1e-12)
                    ko = k[order]
                    num = (Wo * sel * (ko[:, None] if W.ndim == 2 else ko)).sum(axis=0)
                    den = (Wo * (ko[:, None] if W.ndim == 2 else ko)).sum(axis=0)
                    return num / den
                r[gl], r[gl + "_se"] = est.stat(f, k, rank_var)
            rows.append(r)
    return pd.DataFrame(rows)


def composition(est, defs, groups, which, threshold=0.15, groupings=None):
    """Who is above the threshold: share of above-threshold families in each group,
    compared with the group's share of all families."""
    rows = []
    groupings = groupings or ["Race/ethnicity", "Age of reference person", "Working age vs 65+", "Education",
                              "Family type / sex", "Class position", "Income group (realized income)",
                              "Net worth group", "Housing tenure"]
    for name in which:
        k, y, _, _ = defs[name]
        valid = y > 0
        above = valid & (k > threshold * np.where(valid, y, 0))
        for gname in groupings:
            garr = groups[gname]
            for lab in sorted([l for l in pd.unique(garr) if str(l) != "nan"], key=str):
                mask = garr == lab
                f = lambda W, a, m: wsum(W, (a & m).astype(float), np.ones(len(m), bool)) / wsum(W, a.astype(float), np.ones(len(m), bool))
                p, se = est.stat(f, above, mask)
                rows.append({"definition": name, "threshold": threshold, "grouping": gname, "group": lab,
                             "share_of_above": p, "share_of_above_se": se,
                             "share_of_all": est.point(lambda W, m: wsum(W, np.ones(len(m)), m) / W.sum(axis=0), mask)})
    return pd.DataFrame(rows)


def recipients(est, defs, which):
    rows = []
    for name in which:
        k, y, _, _ = defs[name]
        pos = k > 0
        r = {"definition": name}
        r["median_K_recipients"], r["median_K_recipients_se"] = est.stat(wquantile, k, pos)
        r["mean_K_recipients"] = est.point(wmean, k, pos)
        rows.append(r)
    return pd.DataFrame(rows)


def sensitivity(est, fam, variants, which=("R4_mao", "R4_psz", "B1_imputed", "A1_hs_nominal", "A2_hs_real")):
    rows = []
    ones = np.ones(len(fam), bool)
    wa = (fam.age.values >= 25) & (fam.age.values <= 64)
    for vname, a in variants.items():
        defs = defs_mod.compute(fam, a)
        for name in which:
            k, y, label, _ = defs[name]
            valid = y > 0
            s = np.where(valid, k / np.where(valid, y, 1), np.nan)
            r = {"variant": vname, "definition": name}
            r["K_over_Y"] = est.point(wratio, k, y, ones)
            for t in (0.15, 0.25, 0.50):
                ind = (np.nan_to_num(s, nan=-1) > t).astype(float)
                r[f"pct_above_{int(t*100)}"], r[f"pct_above_{int(t*100)}_se"] = est.stat(wmean, ind, ones)
                r[f"pct_above_{int(t*100)}_age25_64"] = est.point(wmean, ind, wa)
            rows.append(r)
    return pd.DataFrame(rows)


def run(fam_path, rw_path, out_dir, assumptions=None, tag="main", groups_defs=None, se_groups=True):
    fam = pd.read_parquet(fam_path)
    fam = fam.sort_values(["implicate", "yy1"]).reset_index(drop=True)
    rw = pd.read_stata(rw_path)
    est = Estimator(fam, rw)
    defs = defs_mod.compute(fam, assumptions)
    y_real = defs["R3_pure_kg"][1]
    groups = make_groups(fam, y_real)
    os.makedirs(out_dir, exist_ok=True)
    ov = overview(est, defs, fam)
    ov.to_csv(f"{out_dir}/scf_overview_{tag}.csv", index=False)
    which = groups_defs or ["R2_pure", "R3_pure_kg", "R4_mao", "M1_mao_ownuse", "R4_psz", "B1_imputed",
                            "A1_hs_nominal", "A2_hs_real"]
    bg = by_group(est, defs, groups, which, with_se=se_groups)
    bg.to_csv(f"{out_dir}/scf_by_group_{tag}.csv", index=False)
    conc = concentration(est, {k: defs[k] for k in ["R2_pure", "R3_pure_kg", "R4_mao", "R4_psz", "B1_imputed",
                                                    "A1_hs_nominal", "A2_hs_real"]}, fam, y_real)
    conc.to_csv(f"{out_dir}/scf_concentration_{tag}.csv", index=False)
    comp = pd.concat([composition(est, defs, groups, which, t) for t in (0.15, 0.50)])
    comp.to_csv(f"{out_dir}/scf_composition_{tag}.csv", index=False)
    rec = recipients(est, defs, list(defs))
    rec.to_csv(f"{out_dir}/scf_recipients_{tag}.csv", index=False)
    return ov, bg, conc


if __name__ == "__main__":
    fam_path, rw_path, out_dir = sys.argv[1:4]
    year = int(sys.argv[4]) if len(sys.argv) > 4 else 2024
    tag = sys.argv[5] if len(sys.argv) > 5 else "main"
    ov, bg, conc = run(fam_path, rw_path, out_dir, assumptions=defs_mod.for_year(year), tag=tag)
    pd.set_option("display.width", 250, "display.max_columns", 60)
    print(ov.T)
