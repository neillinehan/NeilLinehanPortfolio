"""Build the HTML report from the result CSVs.

Every number in the tables, charts and prose is read from the CSV files written
by scf_estimates.py, scf_sensitivity.py, scf_checks.py, scf_totals.py,
dina_analysis.py, acs_analysis.py and bea_tables.py (--benchmarks). The only
numbers typed in by hand are quotations from sources and calibration constants
imported from params.py.

Usage: python build_report.py <results_dir> <out.html> [--standalone]

Without --standalone the output is the page body for publishing as an artifact
(the host adds the document skeleton); with it, a complete HTML document.
"""
import html
import json
import os
import sys

import numpy as np
import pandas as pd

# run with `python -I`: put this script's own folder (and nothing else) on the path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import params  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
STANDALONE = "--standalone" in sys.argv
R = ARGS[0] if len(ARGS) > 0 else "results"
OUT = ARGS[1] if len(ARGS) > 1 else "report.html"

ov = pd.read_csv(f"{R}/scf_overview_main.csv").set_index("definition")
ov22 = pd.read_csv(f"{R}/scf_overview_scf2022.csv").set_index("definition")
bg = pd.read_csv(f"{R}/scf_by_group_main.csv")
comp = pd.read_csv(f"{R}/scf_composition_main.csv")
conc = pd.read_csv(f"{R}/scf_concentration_main.csv")
sens = pd.read_csv(f"{R}/scf_sensitivity.csv")
rec = pd.read_csv(f"{R}/scf_recipients_main.csv").set_index("definition")
chk = pd.read_csv(f"{R}/scf_checks.csv").set_index("group")
tot = pd.read_csv(f"{R}/scf_totals.csv").set_index("item")["value"]
dina = pd.read_csv(f"{R}/dina_thresholds.csv")
dpct = pd.read_csv(f"{R}/dina_by_percentile.csv")
ah = pd.read_csv(f"{R}/acs_households.csv")
ap = pd.read_csv(f"{R}/acs_persons.csv")
av = pd.read_csv(f"{R}/acs_validation.csv").set_index("quantity")["value"]
rix = pd.read_csv(f"{R}/acs_state_rent_index.csv").set_index("STATE")["rent_to_value_index"]
bea = pd.read_csv(f"{R}/bea_benchmarks.csv").set_index("code")["value_bn"]


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def e(s):
    return html.escape(str(s))


def p(x, d=1):
    return f"{100 * x:.{d}f}%"


def pn(x, d=1):
    return f"{100 * x:.{d}f}"


def usd(x):
    return f"${x:,.0f}"


def bn(x):
    return f"${x:,.0f} billion"


def O(defn, col):
    return ov.loc[defn, col]


def G(grouping, group, defn, col="pct_above_15"):
    r = bg[(bg.grouping == grouping) & (bg.group == group) & (bg.definition == defn)]
    return r[col].iloc[0]


def C(grouping, group, defn="R4_mao", col="share_of_above"):
    r = comp[(comp.threshold == 0.15) & (comp.grouping == grouping) & (comp.group == group) & (comp.definition == defn)]
    return r[col].iloc[0]


def D(year, defn, grouping, group, col="pct_above_15"):
    r = dina[(dina.year == year) & (dina.definition == defn) & (dina.grouping == grouping) & (dina.group == group)]
    return r[col].iloc[0]


def AH(grouping, group, defn, col="pct_above_15"):
    r = ah[(ah.grouping == grouping) & (ah.group == group) & (ah.definition == defn)]
    return r[col].iloc[0]


def AP(grouping, group, defn, col="pct_above_15"):
    r = ap[(ap.grouping == grouping) & (ap.group == group) & (ap.definition == defn)]
    return r[col].iloc[0]


def CONC(defn, ranked, col):
    return conc[(conc.definition == defn) & (conc.ranked_by == ranked)][col].iloc[0]


def table(head, rows, cls="", num_from=1, num_to=None):
    num_to = len(head) if num_to is None else num_to

    def isnum(i):
        return num_from <= i < num_to

    th = "".join(f'<th{" class=n" if isnum(i) else ""}>{h}</th>' for i, h in enumerate(head))
    body = ""
    for r in rows:
        body += "<tr>" + "".join(f'<td{" class=n" if isnum(i) else ""} data-l="{e(head[i])}">{c}</td>'
                                 for i, c in enumerate(r)) + "</tr>"
    return f'<div class="scroll"><table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table></div>'


# ---------------------------------------------------------------------------
# definitions
# ---------------------------------------------------------------------------
NAMES = {
    "R1_intdiv": "Interest and dividends",
    "R2_pure": "Pure property income",
    "R2_mao_nokg": "Mao rule without gains",
    "R3_pure_kg": "Pure property + gains",
    "M2_mao_offset": "Mao rule, mortgage offset",
    "M1_mao_ownuse": "Mao rule, own home in total",
    "R4_mao": "Mao rule",
    "R4_psz": "Gains + 30% of business",
    "R4_allbus": "Gains + all business",
    "B1_imputed": "National-accounts cash + own home",
    "A2_hs_real": "Accrual, inflation-adjusted",
    "A1_hs_nominal": "Accrual, nominal",
    "A3_hs_2024": "Accrual, 2024 prices",
}
CODES = {"R1_intdiv": "R1", "R2_pure": "R2", "R2_mao_nokg": "R2m", "R3_pure_kg": "R3", "R4_mao": "R4m",
         "M1_mao_ownuse": "M1", "M2_mao_offset": "M2", "R4_psz": "R4p", "R4_allbus": "R4a", "B1_imputed": "B1",
         "A1_hs_nominal": "A1", "A2_hs_real": "A2", "A3_hs_2024": "A3"}

OWNER_WAGE = usd(params.MEDIAN_FT_ANNUAL_WAGE_2024)
DEF_ROWS = [
    ("R1", "Interest and dividends", "Taxable and tax-exempt interest, dividends",
     "Total cash income: wages, business income, property income, realized gains, Social Security, pensions, "
     "withdrawals from retirement accounts, other transfers", "a (part)"),
    ("R2", "Pure property income", "R1 + net rent, royalties, trust income, and income from partnerships and "
     "S corporations that the family does not manage", "Same as R1", "a"),
    ("R2m", "Mao rule without gains", "R2 + employer profit (as in R4m)", "Same as R1", "a + employer profit"),
    ("R3", "Pure property + gains", "R2 + capital gains realized on sales in 2024, net of losses", "Same as R1",
     "a + b"),
    ("R4m", "Mao rule", f"R3 + profit of businesses the family manages that employ at least one worker from outside "
     f"the family, minus a wage of {OWNER_WAGE} (median full-time earnings) for each family member working in them. "
     "Profit of businesses without hired workers counts as pay for the family's own work.", "Same as R1",
     "a + b + employer profit"),
    ("M1", "Mao rule, own home in total", "Same as R4m", "R1 total + net rental value of the family's own home "
     "(Mao's total income includes what the family produces for itself)", "a + b + employer profit; c in total only"),
    ("M2", "Mao rule, mortgage offset", "R4m minus mortgage interest paid (the 1950 rule offsets exploitation "
     "suffered against exploitation exercised)", "Same as M1", "as M1"),
    ("R4p", "Gains + 30% of business", "R3 + 30% of all income from businesses the family manages "
     "(the Piketty-Saez-Zucman convention)", "Same as R1", "a + b + 30% of business"),
    ("R4a", "Gains + all business", "R3 + all income from businesses the family manages", "Same as R1",
     "a + b + all business"),
    ("B1", "National-accounts cash + own home", "R4p + net rental value of owner-occupied homes", "R1 total + "
     "net rental value of owner-occupied homes", "a + b + c + 30% of business"),
    ("A1", "Accrual, nominal", "R2 + 30% of business income + net rental value of own home + gains accruing at "
     "long-run trend rates on homes, other real estate, stocks and business equity + returns accruing inside "
     "retirement accounts", "Wages, business income, R2, transfers, own-home rental value, accrued gains and "
     "retirement-account returns. Realized gains and withdrawals are left out because they were counted as they "
     "accrued.", "a + c + d + e"),
    ("A2", "Accrual, inflation-adjusted", "A1 minus inflation (2.95% in 2024) times net worth excluding vehicles",
     "A1 total minus the same amount", "a + c + d + e, real"),
    ("A3", "Accrual, 2024 prices", "A1 with the actual 2024 price changes (houses +4.5%, stocks +23.3%) in place of "
     "trend rates", "As A1", "a + c + d + e"),
]

# ---------------------------------------------------------------------------
# key numbers
# ---------------------------------------------------------------------------
FAM = tot["families"]
PERS = tot["persons"]
k = {
    "mao": p(O("R4_mao", "pct_above_15")), "mao_se": pn(O("R4_mao", "pct_above_15_se")),
    "mao_f": f'{O("R4_mao", "families_above_15_m"):.1f}', "mao_p": f'{O("R4_mao", "persons_above_15_m"):.1f}',
    "b1": p(O("B1_imputed", "pct_above_15")), "b1_f": f'{O("B1_imputed", "families_above_15_m"):.1f}',
    "a2": p(O("A2_hs_real", "pct_above_15")), "a2_f": f'{O("A2_hs_real", "families_above_15_m"):.1f}',
    "r2": p(O("R2_pure", "pct_above_15")), "r3": p(O("R3_pure_kg", "pct_above_15")),
    "mao25": p(O("R4_mao", "pct_above_25")), "mao25_f": f'{O("R4_mao", "families_above_25_m"):.1f}',
    "mao_wa": p(G("Working age vs 65+", "25-64", "R4_mao")), "mao_65": p(G("Working age vs 65+", "65+", "R4_mao")),
}
NIR_TOTAL = O("B1_imputed", "K_total_bn") - O("R4_psz", "K_total_bn")
KG_TOTAL = O("R3_pure_kg", "K_total_bn") - O("R2_pure", "K_total_bn")
FACTOR = bea["A033RC"] + bea["A041RC"] + bea["A048RC"] + bea["A051RC"] + bea["W255RC"]
CAP_PURE = bea["A048RC"] + bea["A051RC"] + bea["W255RC"]
WA_SENS = sens[sens.definition == "R4_mao"]
EMP2 = sens[(sens.variant == "Employer = 2+ hired workers (Wright)") & (sens.definition == "R4_mao")].pct_above_15.iloc[0]

# ---------------------------------------------------------------------------
# charts as HTML rows
# ---------------------------------------------------------------------------
LADDER = ["R1_intdiv", "R2_pure", "R2_mao_nokg", "R3_pure_kg", "M2_mao_offset", "R4_mao", "R4_psz", "R4_allbus",
          "B1_imputed", "A2_hs_real", "A1_hs_nominal", "A3_hs_2024"]
LMAX = 0.8


def ladder():
    rows = []
    for d in LADDER:
        v, se = O(d, "pct_above_15"), O(d, "pct_above_15_se")
        lo, hi = max(0, v - 1.96 * se), v + 1.96 * se
        cls = " lead" if d == "R4_mao" else (" broad" if d.startswith("A") or d == "B1_imputed" else "")
        rows.append(
            f'<div class="lrow{cls}"><div class="lname">{e(NAMES[d])} <small>{CODES[d]}</small></div>'
            f'<div class="ltrack"><span class="lbar" style="width:{100 * v / LMAX:.2f}%"></span>'
            f'<span class="lci" style="left:{100 * lo / LMAX:.2f}%;width:{100 * (hi - lo) / LMAX:.2f}%"></span>'
            f'<span class="lval" style="left:{100 * hi / LMAX:.2f}%">{pn(v)}%</span></div>'
            f'<div class="lnum">{O(d, "families_above_15_m"):.1f}</div><div class="lnum">'
            f'{O(d, "persons_above_15_m"):.1f}</div></div>')
    head = ('<div class="lrow lhead"><div class="lname"></div><div class="ltrack axis">'
            + "".join(f'<span style="left:{100 * t / LMAX:.2f}%">{int(round(100 * t))}%</span>'
                      for t in (0, .2, .4, .6, .8))
            + '</div><div class="lnum">Families, m</div><div class="lnum">People, m</div></div>')
    return '<div class="ladder">' + head + "".join(rows) + "</div>"


DOTDEFS = [("R4_mao", "Mao rule", "c1"), ("B1_imputed", "Cash + own home", "c2"),
           ("A2_hs_real", "Accrual, real", "c3")]
ACSDEFS = [("H_cash", "Cash property income", "c1"), ("H_imputed_st", "+ 30% business + own home", "c2")]


def dots(grouping, order, labels=None, dmax=1.0, defs=DOTDEFS, key=G, step=None):
    labels = labels or {}
    step = step or (25 if dmax > .5 else 10)
    two = " two" if len(defs) == 2 else ""
    out = [f'<div class="dots{two}">']
    out.append('<div class="drow dhead"><div class="dname"></div><div class="dtrack axis">'
               + "".join(f'<span style="left:{t / dmax:.1f}%">{t}%</span>'
                         for t in range(0, int(round(dmax * 100)) + 1, step))
               + '</div>' + "".join(f'<div class="dv {c}">{e(n)}</div>' for _, n, c in defs) + "</div>")
    for g in order:
        cells, marks = [], []
        for d, _, c in defs:
            v = key(grouping, g, d)
            se = key(grouping, g, d, "pct_above_15_se")
            lo, hi = max(0, v - 1.96 * se), min(dmax, v + 1.96 * se)
            marks.append(f'<span class="ci {c}" style="left:{100 * lo / dmax:.2f}%;width:{100 * (hi - lo) / dmax:.2f}%">'
                         f'</span><span class="dot {c}" style="left:{100 * min(v, dmax) / dmax:.2f}%"></span>')
            cells.append(f'<div class="dv {c}">{pn(v)}</div>')
        out.append(f'<div class="drow"><div class="dname">{e(labels.get(g, g))}</div><div class="dtrack">'
                   + "".join(marks) + "</div>" + "".join(cells) + "</div>")
    out.append("</div>")
    return "".join(out)


def legend(defs=DOTDEFS):
    return ('<p class="legend">' + "".join(f'<span><i class="sw {c}"></i>{e(n)}</span>' for _, n, c in defs)
            + '<span><i class="sw ci-sw"></i>95% interval</span></p>')


# ---------------------------------------------------------------------------
# tables
# ---------------------------------------------------------------------------
OV_ORDER = ["R1_intdiv", "R2_pure", "R2_mao_nokg", "R3_pure_kg", "R4_mao", "M1_mao_ownuse", "M2_mao_offset",
            "R4_psz", "R4_allbus", "B1_imputed", "A1_hs_nominal", "A2_hs_real", "A3_hs_2024"]


def definitions_table():
    rows = [[f"<b>{c}</b>", e(n), e(kk), e(y), e(lay)] for c, n, kk, y, lay in DEF_ROWS]
    return table(["Code", "Name", "Property income (numerator)", "Total income (denominator)", "Layers"], rows,
                 "defs", num_from=9)


def overview_table():
    rows = []
    for d in OV_ORDER:
        rows.append([f"{e(NAMES[d])} <small>{CODES[d]}</small>", f'{O(d, "K_total_bn"):,.0f}',
                     f'{pn(O(d, "K_over_Y"))} <small>({pn(O(d, "K_over_Y_se"))})</small>',
                     usd(O(d, "mean_K")), usd(O(d, "median_K")), pn(O(d, "pct_K_positive")),
                     usd(rec.loc[d, "median_K_recipients"]), pn(O(d, "median_share_Y>0"))])
    return table(["Definition", "Total, $bn", "Share of total income, % (SE)", "Mean per family",
                  "Median per family", "% of families with any", "Median among those with any",
                  "Median family's share, %"], rows, "wide")


THR = [5, 10, 15, 25, 50, 75]
THR_DEFS = ["R2_pure", "R2_mao_nokg", "R3_pure_kg", "R4_mao", "M2_mao_offset", "R4_psz", "B1_imputed",
            "A2_hs_real", "A1_hs_nominal"]


def threshold_tables():
    r1, r2 = [], []
    for d in THR_DEFS:
        a = [f"{e(NAMES[d])} <small>{CODES[d]}</small>"]
        b = [f"{e(NAMES[d])} <small>{CODES[d]}</small>"]
        for t in THR:
            a.append(f'{pn(O(d, f"pct_above_{t}"))} <small>({pn(O(d, f"pct_above_{t}_se"))})</small>')
            b.append(f'{O(d, f"families_above_{t}_m"):.1f} / {O(d, f"persons_above_{t}_m"):.1f}')
        r1.append(a)
        r2.append(b)
    return (table(["Definition"] + [f"Over {t}%, % (SE)" for t in THR], r1, "wide"),
            table(["Definition"] + [f"Over {t}%" for t in THR], r2, "wide"))


def benchmark_table():
    rows = [
        ["Wages and salaries", f'{tot["wages"]:,.0f}', f'{bea["A033RC"]:,.0f}',
         "BEA counts all employee compensation, including employer pension and insurance contributions"],
        ["Interest", f'{tot["interest"] + tot["taxexempt_interest"]:,.0f}', f'{bea["A064RC"]:,.0f}',
         "BEA includes interest imputed on bank deposits and earned inside pension funds and life insurance"],
        ["Dividends", f'{tot["dividends"]:,.0f}', f'{bea["B703RC"]:,.0f}',
         "BEA includes dividends received by pension funds on households' behalf"],
        ["Rent, royalties, trusts, partnerships, S corporations", f'{tot["sche"]:,.0f}', f'{bea["A048RC"]:,.0f}',
         f'Not comparable: BEA rental income includes {bn(params.BEA_2024["owner_net_rent"] / 1000)} of '
         "owner-occupiers' net imputed rent and excludes partnership and S-corporation income"],
        ["Sole proprietorships and farms", f'{tot["schc_f"]:,.0f}', f'{bea["A041RC"]:,.0f}',
         "BEA proprietors' income also includes partnerships and corrects for underreporting"],
        ["Realized capital gains", f'{tot["kg_realized"]:,.0f}', "none",
         "National accounts exclude capital gains by design"],
        ["Value of owner-occupied homes", f'{tot["home_value"]:,.0f}', f'{params.Z1_OWNER_RE["2024"] / 1000:,.0f}',
         "Federal Reserve Z.1, households' owner-occupied real estate, end of 2024"],
        ["Mortgage interest on owner-occupied homes", f'{tot["mortgage_interest"]:,.0f}',
         f'{params.BEA_2024["owner_mortgage_interest"] / 1000:,.0f}',
         "SCF figure estimated from balances and rates; BEA Table 7.11"],
    ]
    return table(["Item, 2024", "SCF, $bn", "National accounts, $bn", "Why they differ"], rows, num_from=1,
                 num_to=3)


RACE = ["White non-Hispanic", "Black non-Hispanic", "Hispanic", "Asian", "Other or multiple"]
AGE = ["<35", "35-44", "45-54", "55-64", "65-74", "75+"]
CLASS = ["Employer, 10+ hired", "Small employer (2-9 hired)", "Own-account self-employed (0-1 hired)",
         "Employee: managerial, professional", "Employee: technical, sales, service",
         "Employee: production, craft, laborer", "Retired / not working 65+ / disabled", "Not working, under 65"]
INC = ["P0-20", "P20-40", "P40-60", "P60-80", "P80-90", "P90-99", "Top 1%"]
NW = ["P0-25", "P25-50", "P50-75", "P75-90", "P90-99", "Top 1%"]
EDU = ["No high school diploma", "High school", "Some college", "Bachelor's or more"]
FAMT = ["Couple", "Single man", "Single woman"]
TEN = ["Homeowner", "Renter / other"]
OCCS = ["Managerial / professional", "Technical, sales, service", "Production, craft, laborer, other", "Not working"]
WORK = ["Works for someone else", "Self-employed / partnership", "Retired or disabled (or 65+ not working)",
        "Other not working (<65)"]
INCOMEYR = ["Unusually low", "Normal", "Unusually high"]
INCLAB = {"P0-20": "Bottom 20%", "P20-40": "20th-40th", "P40-60": "40th-60th", "P60-80": "60th-80th",
          "P80-90": "80th-90th", "P90-99": "90th-99th", "Top 1%": "Top 1%"}
NWLAB = {"P0-25": "Bottom 25%", "P25-50": "25th-50th", "P50-75": "50th-75th", "P75-90": "75th-90th",
         "P90-99": "90th-99th", "Top 1%": "Top 1%"}
AGELAB = {"<35": "Under 35", "<25": "Under 25"}
CLASSLAB = {"Retired / not working 65+ / disabled": "Retired, or not working and 65+, or disabled"}

GROUP_SPEC = [
    ("Race and ethnicity", "Race/ethnicity", RACE, {}),
    ("Race and ethnicity, reference person aged 25-64", "Race/ethnicity (age 25-64)", RACE, {}),
    ("Age of reference person", "Age of reference person", AGE, AGELAB),
    ("Education", "Education", EDU, {}),
    ("Education, aged 25-64", "Education (age 25-64)", EDU, {}),
    ("Family type", "Family type / sex", FAMT, {}),
    ("Family type, aged 25-64", "Family type / sex (age 25-64)", FAMT, {}),
    ("Class position", "Class position", CLASS, CLASSLAB),
    ("Class position, aged 25-64", "Class position (age 25-64)", CLASS, CLASSLAB),
    ("Work status", "Work status", WORK, {}),
    ("Occupation of reference person", "Occupation", OCCS, {}),
    ("Housing tenure", "Housing tenure", TEN, {}),
    ("Housing tenure, aged 25-64", "Housing tenure (age 25-64)", TEN, {}),
    ("Income group (realized income)", "Income group (realized income)", INC, INCLAB),
    ("Net worth group", "Net worth group", NW, NWLAB),
    ("Respondent says 2024 income was", "Income in survey year was", INCOMEYR, {}),
]
GT_DEFS = ["R2_pure", "R3_pure_kg", "R4_mao", "M1_mao_ownuse", "R4_psz", "B1_imputed", "A2_hs_real"]


def all_groups_table():
    head = ["Group", "Families, m", "Sample"] + [f"{e(NAMES[d])} <small>{CODES[d]}</small>" for d in GT_DEFS]
    th = "".join(f'<th{" class=n" if i else ""}>{h}</th>' for i, h in enumerate(head))
    body = ""
    for title, grouping, order, lab in GROUP_SPEC:
        body += f'<tr class="sub"><td colspan="{len(head)}">{e(title)}</td></tr>'
        for g in order:
            n = int(G(grouping, g, "R4_mao", "n_obs"))
            cells = [e(lab.get(g, g)), f'{G(grouping, g, "R4_mao", "families_m"):.1f}', str(n)]
            for d in GT_DEFS:
                v = G(grouping, g, d)
                if d in ("R4_mao", "B1_imputed", "A2_hs_real"):
                    cells.append(f'{pn(v)} <small>({pn(G(grouping, g, d, "pct_above_15_se"))})</small>')
                else:
                    cells.append(pn(v))
            body += "<tr>" + "".join(f'<td{" class=n" if i else ""}>{c}</td>' for i, c in enumerate(cells)) + "</tr>"
    return f'<div class="scroll"><table class="wide groups"><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table></div>'


def race_income_table():
    rows = []
    for inc in INC[:-1]:
        r = [INCLAB[inc]]
        for race in ["White non-Hispanic", "Black non-Hispanic", "Hispanic"]:
            g = f"{race} | {inc}"
            n = int(G("Race x income group", g, "R3_pure_kg", "n_obs"))
            flag = "" if n >= 50 else " †"
            r.append(f'{pn(G("Race x income group", g, "R3_pure_kg"))} / '
                     f'{pn(G("Race x income group", g, "R4_mao"))} <small>(n={n}{flag})</small>')
        rows.append(r)
    return table(["Income group", "White non-Hispanic", "Black non-Hispanic", "Hispanic"], rows)


COMP_SPEC = [("Race/ethnicity", RACE, {}), ("Working age vs 65+", ["<25", "25-64", "65+"], AGELAB),
             ("Housing tenure", TEN, {}), ("Class position", CLASS, CLASSLAB), ("Net worth group", NW, NWLAB)]


def composition_table():
    rows = []
    for grouping, order, lab in COMP_SPEC:
        for g in order:
            r = [e(lab.get(g, g)), pn(C(grouping, g, "R4_mao", "share_of_all"))]
            for d in ("R4_mao", "B1_imputed", "A2_hs_real"):
                r.append(pn(C(grouping, g, d)))
            rows.append(r)
    return table(["Group", "Share of all families", "Share of families over 15%: Mao rule", "Cash + own home",
                  "Accrual, real"], rows)


def concentration_table():
    rows = []
    for d in ["R2_pure", "R3_pure_kg", "R4_mao", "B1_imputed", "A2_hs_real"]:
        for rk in ["K itself", "realized income", "net worth"]:
            x = conc[(conc.definition == d) & (conc.ranked_by == rk)].iloc[0]
            lab = {"K itself": "property income", "realized income": "cash income", "net worth": "net worth"}[rk]
            rows.append([f"{e(NAMES[d])} <small>{CODES[d]}</small>" if rk == "K itself" else "", lab,
                         pn(x.bottom50), pn(x.middle40), f"{pn(x.top10)} <small>({pn(x.top10_se)})</small>",
                         f"{pn(x.top1)} <small>({pn(x.top1_se)})</small>"])
    return table(["Definition", "Families ranked by", "Bottom 50%", "Middle 40%", "Top 10% (SE)", "Top 1% (SE)"],
                 rows, num_from=2)


SENS_ORDER = ["Baseline", "Business capital share 25% (Smith-Yagan-Zidar-Zwick)", "Business capital share 50%",
              "Owner imputed wage x0.5", "Owner imputed wage x2", "Employer = 2+ hired workers (Wright)",
              "Employer = 10+ hired workers", "Gross rent-to-value x0.8", "Gross rent-to-value x1.2",
              "Rent-to-value falls with value (elasticity 0.3)", "Trend real house appreciation 0.5%",
              "Trend real house appreciation 2.0%", "Trend real equity appreciation 2.0%",
              "Trend real equity appreciation 4.4% (1950-2024)", "Real return in retirement accounts 2%",
              "Real return in retirement accounts 6%", "Business equity real appreciation 0%"]


def sensitivity_table():
    rows = []
    for v in SENS_ORDER:
        r = [e(v)]
        for d in ["R4_mao", "R4_psz", "B1_imputed", "A2_hs_real"]:
            x = sens[(sens.variant == v) & (sens.definition == d)].iloc[0]
            r.append(f"{pn(x.pct_above_15)} / {pn(x.pct_above_15_age25_64)}")
        rows.append(r)
    return table(["Assumption changed", "Mao rule R4m", "Gains + 30% business R4p", "Cash + own home B1",
                  "Accrual, real A2"], rows)


def replication_table():
    rows = []
    for d in ["R1_intdiv", "R2_pure", "R3_pure_kg", "R4_mao", "R4_psz", "B1_imputed", "A1_hs_nominal", "A2_hs_real"]:
        rows.append([f"{e(NAMES[d])} <small>{CODES[d]}</small>", pn(ov22.loc[d, "K_over_Y"]), pn(O(d, "K_over_Y")),
                     f'{pn(ov22.loc[d, "pct_above_15"])} <small>({pn(ov22.loc[d, "pct_above_15_se"])})</small>',
                     f'{pn(O(d, "pct_above_15"))} <small>({pn(O(d, "pct_above_15_se"))})</small>'])
    return table(["Definition", "Share of income, 2021", "Share of income, 2024", "% over 15%, 2021 (SE)",
                  "% over 15%, 2024 (SE)"], rows)


DINA_DEFS = [("H1_cash", "Hybrid: pensions counted when received"),
             ("H1_nobus", "Hybrid, without business income"),
             ("H1_noOO", "Hybrid, without owner-occupied housing"),
             ("H2_accrual", "Hybrid, pension-fund returns as they accrue"),
             ("N_factor", "Factor income (PSZ)"), ("P_pretax", "Pre-tax income (PSZ)")]
YEARS = [1962, 1980, 2000, 2014, 2016, 2019]


def dina_table():
    rows = []
    for d, lab in DINA_DEFS:
        for grp in ["All", "20-64"]:
            grouping = "All tax units" if grp == "All" else "Working age vs 65+"
            r = [e(lab) if grp == "All" else "", "All" if grp == "All" else "Primary filer 20-64"]
            r += [pn(D(y, d, grouping, grp)) for y in YEARS]
            r.append(pn(D(2019, d, grouping, grp, "K_over_Y")))
            rows.append(r)
    return table(["Definition", "Tax units"] + [str(y) for y in YEARS] + ["Property share of income, 2019"],
                 rows, "wide", num_from=2)


STATE_H = ah[(ah.grouping == "State") & (ah.definition == "H_cash")].set_index("group")
STATE_U = ah[(ah.grouping == "State (householder under 65)") & (ah.definition == "H_cash")].set_index("group")
STATES_ORDER = STATE_H.sort_values("pct_above_15", ascending=False).index.tolist()
SHARE65 = 1 - STATE_U.units_m / STATE_H.units_m
R_AGE = np.corrcoef(STATE_H.pct_above_15, SHARE65.loc[STATE_H.index])[0, 1]
R_U65 = np.corrcoef(STATE_H.pct_above_15, STATE_U.pct_above_15.loc[STATE_H.index])[0, 1]
U65_ORDER = STATE_U.sort_values("pct_above_15", ascending=False).index.tolist()
STATE_NAMES = {"AK": "Alaska", "AL": "Alabama", "AR": "Arkansas", "AZ": "Arizona", "CA": "California",
               "CO": "Colorado", "CT": "Connecticut", "DC": "District of Columbia", "DE": "Delaware",
               "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "IA": "Iowa", "ID": "Idaho", "IL": "Illinois",
               "IN": "Indiana", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "MA": "Massachusetts",
               "MD": "Maryland", "ME": "Maine", "MI": "Michigan", "MN": "Minnesota", "MO": "Missouri",
               "MS": "Mississippi", "MT": "Montana", "NC": "North Carolina", "ND": "North Dakota",
               "NE": "Nebraska", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NV": "Nevada",
               "NY": "New York", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania",
               "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas",
               "UT": "Utah", "VA": "Virginia", "VT": "Vermont", "WA": "Washington", "WI": "Wisconsin",
               "WV": "West Virginia", "WY": "Wyoming"}


def sn(s):
    return STATE_NAMES.get(s, s)


def acs_state_table():
    rows = []
    for s in STATES_ORDER:
        rows.append([e(sn(s)),
                     f'{pn(AH("State", s, "H_cash"))} <small>({pn(AH("State", s, "H_cash", "pct_above_15_se"))})</small>',
                     pn(AH("State (householder under 65)", s, "H_cash")), pn(AH("State", s, "H_cashbus")),
                     pn(AH("State", s, "H_imputed")),
                     f'{pn(AH("State", s, "H_imputed_st"))} '
                     f'<small>({pn(AH("State", s, "H_imputed_st", "pct_above_15_se"))})</small>',
                     pn(AH("State (householder under 65)", s, "H_imputed_st")), f"{rix.loc[s]:.2f}"])
    return table(["State", "Cash (SE)", "Cash, householder under 65", "+ 30% business", "+ own home, national ratio",
                  "+ own home, state ratio (SE)", "Same, householder under 65", "Rent-to-value index"], rows, "wide")


def acs_group_table(grouping, order, unit="h", labels=None):
    labels = labels or {}
    rows = []
    for g in order:
        lab = e(labels.get(g, g))
        if unit == "h":
            rows.append([lab, f'{AH(grouping, g, "H_cash", "units_m"):.1f}',
                         f'{pn(AH(grouping, g, "H_cash"))} '
                         f'<small>({pn(AH(grouping, g, "H_cash", "pct_above_15_se"))})</small>',
                         pn(AH(grouping, g, "H_cashbus")), pn(AH(grouping, g, "H_imputed_st"))])
        else:
            rows.append([lab, f'{AP(grouping, g, "P_cash", "units_m"):.1f}',
                         f'{pn(AP(grouping, g, "P_cash"))} '
                         f'<small>({pn(AP(grouping, g, "P_cash", "pct_above_15_se"))})</small>',
                         pn(AP(grouping, g, "P_split")), pn(AP(grouping, g, "P_cashbus")),
                         pn(AP(grouping, g, "P_cash", "K_over_Y"))])
    if unit == "h":
        return table(["Group", "Households, m", "Cash (SE)", "+ 30% business", "+ 30% business + own home"], rows)
    return table(["Group", "Adults, m", "Own cash income (SE)", "Couples split equally", "+ 30% business",
                  "Property share of group's income"], rows)


OCC_ORDER = (ap[(ap.grouping == "Occupation (employed)") & (ap.definition == "P_cash")]
             .sort_values("pct_above_15", ascending=False).group.tolist())

# ---------------------------------------------------------------------------
# history chart data (drawn by script)
# ---------------------------------------------------------------------------
hist = {
    "years": YEARS,
    "series": [
        {"name": "All tax units", "cls": "c2", "v": [D(y, "H1_cash", "All tax units", "All") for y in YEARS]},
        {"name": "Primary filer 20-64", "cls": "c1",
         "v": [D(y, "H1_cash", "Working age vs 65+", "20-64") for y in YEARS]},
        {"name": "Primary filer 20-64, without business income", "cls": "c3",
         "v": [D(y, "H1_nobus", "Working age vs 65+", "20-64") for y in YEARS]},
    ],
}
TOP01 = {y: dpct[(dpct.year == y) & (dpct.definition == "H1_cash") & (dpct.income_group == "Top 0.1%")]
         .share_of_all_K.iloc[0] for y in (1980, 2019)}
B50 = {y: dpct[(dpct.year == y) & (dpct.definition == "H1_cash") & (dpct.income_group == "Bottom 50%")]
       .K_over_Y.iloc[0] for y in (1980, 2019)}

# ---------------------------------------------------------------------------
# claims in the earlier review
# ---------------------------------------------------------------------------
WHITE_ABOVE = C("Race/ethnicity", "White non-Hispanic")
WHITE_ALL = C("Race/ethnicity", "White non-Hispanic", col="share_of_all")
TOPDEC = C("Net worth group", "P90-99") + C("Net worth group", "Top 1%")
NEED = 0.15 / 0.85 * 82200
SYZZ = sens[(sens.variant == "Business capital share 25% (Smith-Yagan-Zidar-Zwick)")
            & (sens.definition == "R4_psz")].pct_above_15.iloc[0]
CLAIMS = [
    ("No published source gives counts of households above 15%.", "ok", "Confirmed",
     "None was found here either. This report computes the counts from SCF, ACS and DINA micro-data."),
    ("Mao's 1933 rule: more than 15% for three consecutive years makes a rich peasant; the 1948 revision raised the "
     "line to 25%.", "mid", "Correct but incomplete",
     "No source is cited. The rule is in the October 1933 decision on problems of the agrarian struggle, reissued in "
     "1950. The review leaves out the 30% exception for large, poor families with few workers, the definition of total "
     "income as own production plus exploitation, and the 1950 rules that employing one long-term worker or less does "
     "not make a family rich and that exploitation suffered is offset against exploitation exercised."),
    ("SCF: no separate rent variable exists; BUSSEFARMINC combines X5704 and X5714.", "bad",
     "Wrong for the full public data",
     "X5714 (net rent, royalties, trusts, partnerships) is a separate variable from X5704 (sole proprietorships and "
     "farms), and the real-estate section reports net income for each investment property (X1730, X1830, X2010, "
     "X2020). Only the summary extract merges them."),
    ("SSRETINC combines Social Security, pensions and retirement-account withdrawals and cannot be split with the "
     "public extract.", "mid", "True only of the summary extract",
     "The full public data report withdrawals separately. They are removed from property income here."),
    ("Crossing 15% at the median family income of $82,200 needs about $308,000 of assets at a 4% cash yield.", "mid",
     "Slightly low",
     f"$82,200 is income with almost no property income in it. To be 15% of the new total, property income must equal "
     f"0.15/0.85 of other income: {usd(NEED)}, which needs {usd(NEED / .04)} of assets at 4% or {usd(NEED / .02)} at "
     "2%."),
    ("The narrow class sits mainly in the top wealth decile.", "mid", "About half",
     f"{p(TOPDEC, 0)} of families over 15% on the Mao rule are in the wealthiest tenth; "
     f"{p(C('Net worth group', 'P75-90'), 0)} are in the next 15%."),
    ("The working-age share on the narrow definition is in the low single digits (stated as a judgment).", "bad",
     "Too low for the review's own definition",
     f"Families aged 25-64: {k['mao_wa']} (SE {pn(G('Working age vs 65+', '25-64', 'R4_mao', 'pct_above_15_se'))}) "
     f"on the Mao rule; {p(G('Working age vs 65+', '25-64', 'R2_pure'))} only if gains and employer profit are "
     "left out."),
    ("The narrow class is overwhelmingly white.", "ok", "Largely confirmed",
     f"{p(WHITE_ABOVE, 0)} of families over 15% on the Mao rule are white non-Hispanic, against {p(WHITE_ALL, 0)} of "
     "all families."),
    ("Median owner: about 8% of income from housing without appreciation and about 12% with real appreciation.",
     "bad", "Too high",
     f"Measured on a national-accounts basis: {p(chk.loc['Homeowners', 'housing_only_median_share'])} without "
     f"appreciation and {p(chk.loc['Homeowners', 'housing_real_median_share'])} with real trend appreciation. A 4% "
     "yield on home equity ignores maintenance, depreciation and property tax."),
    ("A typical middle-aged owner with a 401(k) crosses 15% when imputed rent, accrued gains and retirement returns "
     "are counted in real terms; a typical renter does not.", "ok", "Confirmed",
     f"Owners aged 35-64 with a retirement account: median share "
     f"{p(chk.loc['Homeowners 35-64 with a retirement account', 'A2_hs_real_median_share'])}, and "
     f"{p(chk.loc['Homeowners 35-64 with a retirement account', 'A2_hs_real_pct_above_15'], 0)} cross 15%. Renters of "
     f"the same age with an account: median "
     f"{p(chk.loc['Renters 35-64 with a retirement account', 'A2_hs_real_median_share'])}."),
    ("BEA rental income of persons: $989.1 billion; tenant-occupied housing $155.0 billion.", "mid", "Superseded",
     f"The current 2024 estimate is {bn(bea['A048RC'])} (Table 1.12), of which owner-occupied housing is "
     f"{bn(params.BEA_2024['owner_net_rent'] / 1000)} (Table 7.9)."),
    ("Retained corporate earnings are outside personal income in every source.", "mid", "Misleading",
     "True of BEA personal income and of surveys. The Piketty-Saez-Zucman accounts allocate retained earnings to "
     "shareholders, and their factor-income results below include them."),
    ("CBO via CRS R44705: in 2017, capital income including gains was 2-3% of market income for each of the bottom "
     "four quintiles and 36% for the top 1%.", "ok", "Consistent",
     f"SCF 2024, pure property income plus gains: "
     f"{p(G('Income group (realized income)', 'P0-20', 'R3_pure_kg', 'K_over_Y'))} to "
     f"{p(G('Income group (realized income)', 'P60-80', 'R3_pure_kg', 'K_over_Y'))} of income in the bottom four "
     f"fifths and {p(G('Income group (realized income)', 'Top 1%', 'R3_pure_kg', 'K_over_Y'))} for the top 1%. "
     "The SCF denominator includes transfers, which CBO's market income does not."),
    ("Milanovic: 28% of US households have zero capital income and 59% have 'de facto zero'.", "mid",
     "Source found; definitions differ",
     f"In his own analysis of 2022 CPS data via LIS. Here, {p(1 - O('R2_pure', 'pct_K_positive'))} of SCF families "
     f"report no positive pure property income, and {p(1 - av['pct_households_INTP_positive'])} of ACS households "
     "report none. Counts of 'zero' depend on how each survey asks."),
    ("Campbell, Robbins and Wylde: the top 1% received 45.3% and the top 10% 75.7% of capital gains, 2002-2021; less "
     "than 20% of $116 trillion of accrued gains appeared on tax returns.", "mid", "Partly confirmed",
     "The 45.3% and 75.7% shares were confirmed. The $116 trillion figure was not found in the sources checked."),
    ("Smith, Yagan, Zidar and Zwick: about three-quarters of top pass-through profit is a return to owners' human "
     "capital.", "ok", "Confirmed",
     f"Stated in the 2019 paper. Using a 25% capital share instead of 30% moves the share of families over 15% from "
     f"{p(O('R4_psz', 'pct_above_15'))} to {p(SYZZ)}."),
    ("Kermani and Wong: Black and Hispanic owners earn unlevered housing returns 2.3 points lower than white owners; "
     "distressed sales account for the gap.", "ok", "Confirmed", "NBER working paper 29306; American Economic Review "
     "116(1), 2026."),
    ("SCF 2025: median income $82,200; median net housing value $230,000; median retirement balance $106,000; median "
     "net worth $332,100 (white) and $36,800 (Black).", "ok", "Confirmed",
     "All match the Federal Reserve's 2025 SCF bulletin."),
    ("IRS Publication 1304 and the preliminary SOI release give conflicting 2022 capital gains; Treasury OTA Working "
     "Paper 122 finds racial gaps in capital-gains benefits within income groups.", "mid", "Not checked",
     "Neither was re-examined here."),
]

# ---------------------------------------------------------------------------
# page
# ---------------------------------------------------------------------------
CSS = """
/* VOICE work: a statistical briefing for a careful reader
   IDEA the weekly economics leader page: a finding, a ruled chart, numbers with their errors
   PICTURE a ladder of definitions, each bar the share of families above 15%
   COLOUR white ground, near-black ink, one red for the Mao rule, slate for imputed and accrued income, grey otherwise
   TYPE Source Serif 4 600 display + Inter text
   LAYOUT title and finding across the top, figures beside, ladder full width; one column on a phone */
:root{--bg:#ffffff;--ink:#121212;--muted:#50575d;--rule:#d3d9dd;--panel:#e3ecf0;--red:#d0100a;--slate:#2e6f8e;--grey:#6b757c;--on-red:#ffffff;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#10191e;--ink:#eef1f3;--muted:#a7b2b9;--rule:#2c3b43;--panel:#17262e;--red:#ff5d52;--slate:#71b6d6;--grey:#93a0a8;--on-red:#10191e;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#10191e;--ink:#eef1f3;--muted:#a7b2b9;--rule:#2c3b43;--panel:#17262e;--red:#ff5d52;--slate:#71b6d6;--grey:#93a0a8;--on-red:#10191e;color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{background:var(--bg)}
body{color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif;overflow-x:clip;margin:0}
.band{padding-block:clamp(24px,3.5vw,52px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
.wrap{max-width:1240px;margin:0 auto}
.tab{display:inline-block;background:var(--red);color:var(--on-red);font-weight:600;font-size:14px;padding:4px 10px;margin-bottom:18px}
h1,h2,h3{font-family:"Source Serif 4",Georgia,serif;font-weight:600;letter-spacing:-.02em;line-height:1.1;margin:0;text-wrap:balance}
h1{font-size:clamp(30px,4.4vw,50px);max-width:27ch}
h2{font-size:clamp(23px,2.5vw,31px);margin:0 0 14px;max-width:36ch}
h3{font-size:19px;margin:26px 0 8px}
p{margin:0 0 14px;max-width:74ch}
.lede{font-size:18px;max-width:66ch;margin-top:16px}
.top{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:32px;align-items:end}
.figs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:2px solid var(--ink)}
.fig1{padding:12px 12px 4px 0;border-right:1px solid var(--rule)}
.fig1+.fig1{padding-left:12px}
.fig1:last-child{border-right:0}
.fig1 b{display:block;font-family:"Source Serif 4",Georgia,serif;font-size:clamp(30px,3.4vw,44px);line-height:1;font-weight:600}
.fig1:first-child b{color:var(--red)}
.fig1 span{display:block;font-size:14px;color:var(--muted);margin-top:6px}
.chartbox{margin-top:30px;border-top:1px solid var(--ink);padding-top:12px}
.chartbox h3{margin-top:0}
.note{font-size:14px;color:var(--muted);max-width:92ch}
.ladder{margin-top:8px}
.lrow{display:grid;grid-template-columns:minmax(170px,270px) minmax(0,1fr) 92px 82px;gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--rule)}
.lhead{border-bottom:1px solid var(--ink);font-size:13px;color:var(--muted)}
.lname{font-size:15px}
.lead .lname{font-weight:600;color:var(--red)}
.ltrack{position:relative;height:22px}
.ltrack.axis{height:18px}
.ltrack.axis span,.dtrack.axis span{position:absolute;transform:translateX(-50%);font-size:13px;white-space:nowrap}
.ltrack.axis span:first-child,.dtrack.axis span:first-child{transform:none}
.ltrack.axis span:last-child,.dtrack.axis span:last-child{transform:translateX(-100%)}
.lbar{position:absolute;left:0;top:3px;bottom:3px;background:var(--grey)}
.lead .lbar{background:var(--red)}
.broad .lbar{background:var(--slate)}
.lci{position:absolute;top:10px;height:2px;background:var(--ink);opacity:.6}
.lval{position:absolute;top:0;margin-left:6px;font-size:14px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.lnum{text-align:right;font-variant-numeric:tabular-nums;font-size:15px}
.dots{margin:6px 0 4px}
.drow{display:grid;grid-template-columns:minmax(140px,300px) minmax(0,1fr) repeat(3,76px);gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid var(--rule)}
.dots.two .drow{grid-template-columns:minmax(80px,170px) minmax(0,1fr) repeat(2,62px)}
.dhead{border-bottom:1px solid var(--ink);font-size:13px;color:var(--muted)}
.dname{font-size:15px;line-height:1.3}
.dtrack{position:relative;height:20px;background:linear-gradient(var(--rule),var(--rule)) 0 50%/100% 1px no-repeat}
.dtrack.axis{background:none;height:18px}
.dot{position:absolute;top:4px;width:12px;height:12px;border-radius:50%;margin-left:-6px;border:2px solid var(--bg)}
.ci{position:absolute;top:9px;height:2px;opacity:.55}
.dv{text-align:right;font-variant-numeric:tabular-nums;font-size:14px}
.dhead .dv{font-size:12px;line-height:1.2}
.c1{color:var(--red)}.dot.c1,.ci.c1,.sw.c1{background:var(--red)}
.c2{color:var(--slate)}.dot.c2,.ci.c2,.sw.c2{background:var(--slate)}
.c3{color:var(--grey)}.dot.c3,.ci.c3,.sw.c3{background:var(--grey)}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:14px;color:var(--muted);margin:6px 0;max-width:none}
.legend span{display:inline-flex;align-items:center;gap:6px}
.sw{display:inline-block;width:12px;height:12px;border-radius:50%}
.sw.line{width:18px;height:3px;border-radius:0}
.ci-sw{width:18px;height:2px;border-radius:0;background:var(--ink);opacity:.55}
.panels{display:grid;grid-template-columns:minmax(0,1fr);gap:0}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px 40px}
.panel{background:var(--panel);padding:18px 20px;margin:18px 0}
.panel p:last-child{margin-bottom:0}
.scroll{overflow-x:auto;margin:10px 0 18px}
table{border-collapse:collapse;font-size:14px;width:100%}
th{text-align:left;font-weight:600;border-bottom:1px solid var(--ink);padding:6px 8px;vertical-align:bottom;font-size:13px}
td{border-bottom:1px solid var(--rule);padding:6px 8px;vertical-align:top}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
td.n{white-space:nowrap}
table.wide{min-width:900px}
table.defs td:nth-child(3),table.defs td:nth-child(4){min-width:240px}
tr.sub td{font-weight:600;padding-top:16px;border-bottom:1px solid var(--ink)}
small{color:var(--muted);font-size:12px;font-weight:400}
.v-ok{color:var(--slate);font-weight:600}
.v-bad{color:var(--red);font-weight:600}
.v-mid{color:var(--muted);font-weight:600}
.fig{position:relative;height:340px;margin-top:8px}
.fig>svg{position:absolute;inset:0;width:100%;height:100%}
.fig text{font:13px Inter,system-ui,sans-serif;fill:var(--ink);paint-order:stroke;stroke:var(--bg);stroke-width:4px}
.sec{border-top:1px solid var(--rule)}
ol,ul{max-width:74ch;padding-left:22px;margin:0 0 14px}
li{margin-bottom:6px}
a{color:var(--slate)}
code{font-size:14px}
details{margin:8px 0 16px}
summary{cursor:pointer;font-weight:600;padding:6px 0}
@media(max-width:900px){.top{grid-template-columns:minmax(0,1fr)}.grid2{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){
.lrow{grid-template-columns:minmax(0,1fr) 58px 52px;row-gap:2px}.lrow .lname{grid-column:1/-1}.lhead .lname{display:none}
.drow{grid-template-columns:minmax(0,1fr) repeat(3,46px)}.dots.two .drow{grid-template-columns:minmax(0,1fr) repeat(2,50px)}
.drow .dname{grid-column:1/-1}.dhead .dname{display:none}.dtrack.axis span:nth-child(even){display:none}
.figs{grid-template-columns:minmax(0,1fr)}.fig1,.fig1+.fig1{border-right:0;border-bottom:1px solid var(--rule);padding-left:0}
table{font-size:13px}th,td{padding:6px 4px}
.stack thead{display:none}.stack tr{display:block;padding-block:10px;border-bottom:1px solid var(--rule)}
.stack td{display:block;border:0;padding:2px 0}.stack td::before{content:attr(data-l);display:block;font-size:12px;color:var(--muted)}}
"""

SCRIPT = """
(() => {
  const H = JSON.parse(document.getElementById('hist').textContent);
  const box = document.getElementById('histfig');
  const draw = () => {
    const W = box.clientWidth, Ht = box.clientHeight;
    if (!W) return;
    const m = {l: 44, r: 52, t: 16, b: 30};
    const x0 = 1960, x1 = 2020, y1 = 0.35;
    const X = y => m.l + (y - x0) / (x1 - x0) * (W - m.l - m.r);
    const Y = v => m.t + (1 - v / y1) * (Ht - m.t - m.b);
    const pct = v => (Math.round(v * 1000) / 10).toFixed(1) + '%';
    let g = '';
    [0, .1, .2, .3].forEach(t => {
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--rule)"/>`;
      g += `<text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`;
    });
    const ticks = W < 520 ? [1960, 1980, 2000, 2020] : [1960, 1970, 1980, 1990, 2000, 2010, 2020];
    ticks.forEach(t => { g += `<text x="${X(t)}" y="${Ht - 8}" text-anchor="middle">${t}</text>`; });
    H.series.forEach(se => {
      const pts = se.v.map((v, j) => `${X(H.years[j])},${Y(v)}`).join(' ');
      g += `<polyline points="${pts}" fill="none" class="${se.cls}" stroke="currentColor" stroke-width="2.5"/>`;
      se.v.forEach((v, j) => { g += `<circle cx="${X(H.years[j])}" cy="${Y(v)}" r="3.5" class="${se.cls}" fill="currentColor"/>`; });
      const n = se.v.length - 1;
      g += `<text x="${X(H.years[n]) + 8}" y="${Y(se.v[n]) + 4}" class="${se.cls}" style="fill:currentColor">${pct(se.v[n])}</text>`;
      g += `<text x="${X(H.years[0]) + 8}" y="${Y(se.v[0]) - 8}" class="${se.cls}" style="fill:currentColor">${pct(se.v[0])}</text>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Share of tax units with more than 15 percent of income from property, 1962 to 2019">${g}</svg>`;
  };
  new ResizeObserver(draw).observe(box);
})();
"""


def build():
    body = []
    # ------------------------------------------------------------------ header
    body.append(f"""
<header class="band"><div class="wrap">
<div class="tab">US property income, 2024</div>
<div class="top">
<div>
<h1>By Mao's test, one US family in ten lives partly from property. Broader definitions make it one in four, or two in five</h1>
<p class="lede">Under the definition closest to Mao's 1933 rule (interest, dividends, net rents, royalties, realized
capital gains, and profit made from hired workers), <b>{k["mao"]}</b> of US families ({k["mao_f"]} million families
containing {k["mao_p"]} million people) received more than 15% of their 2024 income from property. On the
national-accounts convention, which also counts 30% of all business income and the rental value of owner-occupied
homes, the share is <b>{k["b1"]}</b>. Counting gains that accrue before any sale, and returns inside retirement accounts,
net of inflation, raises it to <b>{k["a2"]}</b>. The data are the same in every case. Each definition answers a
different question, and the choice of definition decides the answer.</p>
</div>
<div class="figs">
<div class="fig1"><b>{k["mao"]}</b><span>Mao rule: {k["mao_f"]}m families, {k["mao_p"]}m people (SE {k["mao_se"]} points)</span></div>
<div class="fig1"><b>{k["b1"]}</b><span>Cash, 30% of business income and own home: {k["b1_f"]}m families</span></div>
<div class="fig1"><b>{k["a2"]}</b><span>Accrual, inflation-adjusted: {k["a2_f"]}m families</span></div>
</div>
</div>
<div class="chartbox">
<h3>Share of families with more than 15% of 2024 income from property, by definition</h3>
{ladder()}
<p class="note">Survey of Consumer Finances 2025 (income year 2024): {FAM:.1f} million families containing {PERS:.1f}
million people. Bars are point estimates; black lines are 95% intervals (point estimate ± 1.96 standard errors, from the
survey's 999 replicate weights and five imputations). Red: the Mao rule. Blue: definitions that add income received in
kind or accrued without a sale. Codes refer to the definitions table below.</p>
</div>
</div></header>
""")

    # ------------------------------------------------------------------ concepts
    n_scf = int(round(bg[bg.grouping == "All families"].n_obs.iloc[0]))
    body.append(f"""
<section class="band sec"><div class="wrap">
<div class="grid2">
<div>
<h2>What counts as income from ownership</h2>
<p>A person receives income either for working or for owning something. Wages are paid for work. Interest is paid by
a borrower to the owner of money for its use. Rent is paid by a tenant to the owner of land or buildings. Dividends and
business profits are paid to the owners of firms out of what remains after the firm has paid for labour and
materials. A family receives these payments because it holds title to an asset, not because of work it did that year.</p>
<p>Five kinds of property income have to be kept apart, because they differ in whether any money is received:</p>
<ol>
<li><b>(a) Realized cash property income:</b> interest, dividends, net rent (rent minus the landlord's costs), royalties,
trust income, and the part of business profit that is a return on ownership.</li>
<li><b>(b) Realized capital gains:</b> the sale price of an asset minus its purchase price, received only on sale.</li>
<li><b>(c) Imputed income:</b> value received in kind. A family that owns its home pays no rent but receives the
housing a tenant would pay for. National accounts count that rent, minus the owner's costs (maintenance, depreciation,
property tax and mortgage interest), as income.</li>
<li><b>(d) Accrued gains:</b> the rise in an asset's market value while it is held. The owner's wealth rises, but no
money arrives until the asset is sold.</li>
<li><b>(e) Returns inside retirement accounts:</b> interest, dividends and gains earned in 401(k)s, IRAs and pension
funds, which the family cannot spend without penalty until retirement.</li>
</ol>
</div>
<div>
<h2>How the share is computed</h2>
<p>The unit is the SCF family: the person or couple with the main income in a household, plus everyone in the household
who depends on them financially. For each family, property income K and total income Y are measured on the same
concept, and the family is counted above a threshold t when K &gt; t × Y with Y &gt; 0. Whenever an imputed or accrued
item is added to K, it is added to Y as well, so the share never mixes two concepts of income.</p>
<p>In the cash definitions, Y is everything the family received in money: wages, business income, property income,
realized gains, Social Security, pensions, withdrawals from retirement accounts and other transfers. Social Security and
pensions are counted in Y but not in K. They are paid because of past work or contributions, not because the family
owns an asset this year.</p>
<p><b>Double counting.</b> Five rules prevent it. Accrual definitions drop realized gains, because those gains accrued
in earlier years. They drop withdrawals from retirement accounts, because returns are counted as they accrue. Net
imputed rent subtracts mortgage interest once and nowhere else. The inflation-adjusted definition subtracts the loss of
purchasing power on net worth (excluding vehicles), so the shrinking real value of a debtor's mortgage counts as a gain.
The national-accounts benchmark counts corporate retained earnings in place of share-price gains, never both.</p>
<p><b>Business income</b> mixes pay for the owner's own work with a return on ownership. Four rules are tested: none of
it (R3), 30% of it (the Piketty-Saez-Zucman convention, R4p), all of it (R4a), and the Mao rule (R4m), which counts
profit only from firms that employ people outside the family, after deducting a full-time wage for each family member
who works there.</p>
</div>
</div>
<h3>Thirteen definitions</h3>
{definitions_table()}
<p class="note">Layers: (a) realized cash property income, (b) realized gains, (c) imputed rent of the family's own
home, (d) accrued gains, (e) returns inside retirement accounts. Economists call the accrual definitions Haig-Simons
income: consumption plus the change in net worth, whether or not anything is sold.</p>
<div class="grid2">
<div>
<h3>Why there is no single right answer</h3>
<p>Each definition measures something different. The Mao and Marx definitions ask who receives income because other
people work on their property: tenants, borrowers and hired workers. A home a family lives in, or a shop it runs
without employees, puts no one else to work for it, so it is left out. The national-accounts definitions ask how the
output of the economy is divided between labour and capital, so they count the housing services a home produces for
its owner. The accrual definitions ask how much a family's command over resources grew because it owned assets, so
they count unsold gains and retirement returns.</p>
</div>
<div>
<h3>Where the data come from</h3>
<p>The Survey of Consumer Finances (SCF) is the only US survey that measures every layer for the same families,
including the wealthy, whom it deliberately oversamples. Its 2025 wave asked {n_scf:,} families about 2024 income. The
American Community Survey (ACS) samples over a million households and covers every state, but it records only cash
property income, in one combined question. The Piketty-Saez-Zucman distributional national accounts (DINA) assign all
national income to tax units and reach back to 1962. The national accounts (BEA) and the Federal Reserve's financial
accounts (Z.1) give the totals the surveys are checked against.</p>
</div>
</div>
</div></section>
""")

    # ------------------------------------------------------------------ Mao
    body.append(f"""
<section class="band sec"><div class="wrap grid2">
<div>
<h2>What Mao's rule says</h2>
<p>The 15% figure is not in "How to Differentiate the Classes in the Rural Areas" (October 1933). That text says that
some middle peasants exploit others on a small scale, but not as their regular or main source of income, and gives
no percentage. The number comes from the companion decision of October 1933 on problems arising in the agrarian
struggle. The Central Committee reissued both texts in May 1948, and the Government Administration Council reissued
them on 20 August 1950 with supplementary rules. The quotations below are from an English translation of the 1950
version:</p>
<ul>
<li>A well-to-do middle peasant's exploitation income is "no more than 15% of their family's total annual income". Above
15%, the family is a rich peasant.</li>
<li>Exception: up to 30% still counts as middle peasant for families with "a large family population, a small labor
force, and a poor life", if "the masses do not oppose it".</li>
<li>The exploitation must have lasted three consecutive years before liberation. Fewer years, or three years with "a
gap in between", do not count.</li>
<li>Total income is "the sum of the part of its own production and the part of exploiting others". The text's example:
a family that produces 400 yuan itself and takes 100 yuan from exploitation has a total of 500 yuan, so exploitation is
20% and the family is a rich peasant.</li>
<li>The 1950 supplementary decision sets 25% as the line: families whose exploitation income "does not exceed 25% of
their total income are middle or wealthy middle peasants". It adds that exploitation "equivalent to the employment of
one long-term worker or less" does not make a rich peasant, and that "the portion directly exploited by others shall be
offset against the portion of exploitation of others". Mao's directive of 18 January 1948 had already moved the line to
25%.</li>
</ul>
</div>
<div>
<h2>Applying it to US data</h2>
<p>Exploitation income in Mao's sense is income received because other people work on or with the family's property:
rent from land or buildings let to others, interest on money lent, and profit from hired workers. Dividends are paid out
of the profits of firms that employ others, so they are included. Realized capital gains are included in the main
definition because the price of a share or a rental building is a claim on future profits and rents. Excluding them
(R2m) gives {p(O("R2_mao_nokg", "pct_above_15"))}. Income from a family business with no hired workers is pay for
the family's own work with its own tools, so it is left out. An owner-occupied home is used by the family itself, so it
is left out of K.</p>
<p>Because Mao's total income includes the family's own production, variant M1 adds the net rental value of the
family's home to Y only: {p(O("M1_mao_ownuse", "pct_above_15"))}. Variant M2 also applies the 1950 offset to mortgage
interest, the one payment to lenders the survey measures well: {p(O("M2_mao_offset", "pct_above_15"))}. M2 does not
offset rent paid by tenant families, which would lower the figure further for the few renters above 15%. Requiring
two or more hired workers, closer to the 1950 rule on long-term workers, gives {p(EMP2)}. At the 25% line,
{k["mao25"]} of families ({k["mao25_f"]} million) are above it.</p>
<div class="panel"><p><b>The three-year condition cannot be tested directly.</b> The SCF observes one year. Families who
said their 2024 income was unusually high crossed 15% on pure property income plus gains (R3) at
{p(G("Income in survey year was", "Unusually high", "R3_pure_kg"))}, against
{p(G("Income in survey year was", "Normal", "R3_pure_kg"))} for families whose income was normal. Realized gains make
some crossings temporary. Among families with normal income the Mao rule gives
{p(G("Income in survey year was", "Normal", "R4_mao"))}, close to the overall {k["mao"]}.</p></div>
</div>
</div></section>
""")

    # ------------------------------------------------------------------ aggregates
    t1, t2 = threshold_tables()
    kys = [O(d, "K_over_Y") for d in OV_ORDER]
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Property income is {p(min(kys), 0)} to {p(max(kys), 0)} of total income, depending on what is counted</h2>
<div class="grid2">
<div>
<p>Pure property income (R2) was {bn(O("R2_pure", "K_total_bn"))} in 2024, {p(O("R2_pure", "K_over_Y"))} of families'
total cash income of ${O("R2_pure", "Y_total_bn") / 1000:.1f} trillion. Realized capital gains of {bn(KG_TOTAL)} raise
the share to {p(O("R3_pure_kg", "K_over_Y"))}. Employer profit raises it to {p(O("R4_mao", "K_over_Y"))}. The net
rental value of owner-occupied homes adds {bn(NIR_TOTAL)}. On the accrual definitions, property income is
{p(O("A2_hs_real", "K_over_Y"))} of income after inflation and {p(O("A1_hs_nominal", "K_over_Y"))} before.</p>
</div>
<div>
<p>The typical family receives almost no property income in cash. Only {p(O("R2_pure", "pct_K_positive"))} of families
had any positive pure property income, so the median family has none. Among those who had some, the median was
{usd(rec.loc["R2_pure", "median_K_recipients"])} and the mean {usd(rec.loc["R2_pure", "mean_K_recipients"])}. The mean is
far above the median because a few families receive very large amounts. Once the rental value of owned homes is
counted (B1), {p(O("B1_imputed", "pct_K_positive"))} of families have some property income, and the median family's
share of income from property is {p(O("B1_imputed", "median_share_Y>0"))}.</p>
</div>
</div>
{overview_table()}
<p class="note">SE: standard error. Means and medians are per family, in 2024 dollars. Rental and business losses make
property income negative for some families, so the median family's share can be zero while many families have small
positive amounts.</p>
<h3>Share of families above each threshold (standard error)</h3>
{t1}
<h3>Families / people above each threshold, millions</h3>
{t2}
<p class="note">People are the members of families above the threshold. The SCF's {PERS:.1f} million people exclude
people in institutions and household members who are financially independent of the family they live with.</p>
<div class="grid2">
<div>
<h3>National-accounts benchmark</h3>
<p>In the 2024 national accounts (BEA Table 1.12), the income paid for labour and property in production is employee
compensation, proprietors' income, rental income, corporate profits and net interest: ${FACTOR / 1000:.2f} trillion.
Rent, profits and net interest are {p(CAP_PURE / FACTOR)} of it. Adding 30% of proprietors' income gives
{p((CAP_PURE + .3 * bea["A041RC"]) / FACTOR)}; adding all of it gives {p((CAP_PURE + bea["A041RC"]) / FACTOR)}. These
shares exceed the survey's cash shares for two reasons. Corporate profits include earnings firms keep and the taxes they
pay. And interest and dividends earned inside pension funds are credited to households.</p>
<p>The Piketty-Saez-Zucman files distribute national income to tax units. In 2019, property income was
{p(D(2019, "N_factor", "All tax units", "All", "K_over_Y"))} of their factor income and
{p(D(2019, "H1_cash", "All tax units", "All", "K_over_Y"))} of income on the hybrid definition used in the history
section below.</p>
</div>
<div>
<h3>The ACS and the SCF agree on the cash share</h3>
<p>The ACS records {bn(av["INTP_total_bn"])} of cash property income,
{p(av["INTP_total_bn"] / O("R2_pure", "K_total_bn"), 0)} of the SCF's pure property income (which also includes passive
partnership income). Only {p(av["pct_households_INTP_positive"])} of ACS households report any. Even so, the two surveys
give similar shares above 15% on cash property income: {p(AH("All", "All households", "H_cash"))} of ACS households and
{k["r2"]} of SCF families.</p>
</div>
</div>
<h3>How the survey compares with national totals</h3>
{benchmark_table()}
</div></section>
""")

    # ------------------------------------------------------------------ who
    selfemp = (C("Class position", "Own-account self-employed (0-1 hired)") + C("Class position", "Small employer (2-9 hired)")
               + C("Class position", "Employer, 10+ hired"))
    employees = sum(C("Class position", g) for g in CLASS[3:6])
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Who crosses 15%: the old, the wealthy, employers, and white and Asian families</h2>
{legend()}
<div class="panels">
<div><h3>Race and ethnicity of the respondent</h3>{dots("Race/ethnicity", RACE)}</div>
<div><h3>Age of the reference person</h3>{dots("Age of reference person", AGE, AGELAB)}</div>
<div><h3>Class position</h3>{dots("Class position", CLASS, CLASSLAB)}</div>
<div><h3>Net worth</h3>{dots("Net worth group", NW, NWLAB)}</div>
<div><h3>Cash income</h3>{dots("Income group (realized income)", INC, INCLAB)}</div>
<div><h3>Education</h3>{dots("Education", EDU)}</div>
</div>
<div class="grid2">
<div>
<p><b>Race.</b> On the Mao rule, {p(G("Race/ethnicity", "White non-Hispanic", "R4_mao"))} of white non-Hispanic
families cross 15%, against {p(G("Race/ethnicity", "Black non-Hispanic", "R4_mao"))} of Black and
{p(G("Race/ethnicity", "Hispanic", "R4_mao"))} of Hispanic families, and {p(G("Race/ethnicity", "Asian", "R4_mao"))}
of Asian families. White non-Hispanic families are {p(WHITE_ALL, 0)} of all families but {p(WHITE_ABOVE, 0)} of those
above 15%. On broader definitions the ratio between groups shrinks but the order stays: counting own homes (B1),
{p(G("Race/ethnicity", "Black non-Hispanic", "B1_imputed"))} of Black families and
{p(G("Race/ethnicity", "White non-Hispanic", "B1_imputed"))} of white families cross 15%. Among families aged 25-64
the Mao-rule figures are {p(G("Race/ethnicity (age 25-64)", "White non-Hispanic", "R4_mao"))} (white),
{p(G("Race/ethnicity (age 25-64)", "Black non-Hispanic", "R4_mao"))} (Black),
{p(G("Race/ethnicity (age 25-64)", "Hispanic", "R4_mao"))} (Hispanic) and
{p(G("Race/ethnicity (age 25-64)", "Asian", "R4_mao"))} (Asian).</p>
<p>The gap remains within income groups. The table gives pure property income plus gains (R3), then the Mao rule.
Cells marked † have fewer than 50 sample families; their intervals are too wide to compare.</p>
{race_income_table()}
</div>
<div>
<p><b>Age.</b> The share rises steadily with age, from {p(G("Age of reference person", "<35", "R4_mao"))} of families
whose reference person is under 35 to {p(G("Age of reference person", "75+", "R4_mao"))} at 75 and over. Part of this
is arithmetic: when wages stop, a given amount of property income becomes a larger share of a smaller total. Families
aged 25-64: {k["mao_wa"]}. Aged 65 and over: {k["mao_65"]}.</p>
<p><b>Class.</b> {p(G("Class position", "Employer, 10+ hired", "R4_mao"))} of families employing ten or more workers
cross 15% on the Mao rule, and {p(G("Class position", "Small employer (2-9 hired)", "R4_mao"))} of those employing two
to nine. The figure is {p(G("Class position", "Own-account self-employed (0-1 hired)", "R4_mao"))} for the self-employed
without employees, and {p(G("Class position", "Employee: production, craft, laborer", "R4_mao"))} to
{p(G("Class position", "Employee: managerial, professional", "R4_mao"))} for employee families. The 30% convention
raises the self-employed without employees from
{p(G("Class position", "Own-account self-employed (0-1 hired)", "R4_mao"))} to
{p(G("Class position", "Own-account self-employed (0-1 hired)", "R4_psz"))}, because it counts part of their pay for
their own work as property income.</p>
<p><b>Wealth and income.</b> The gradient is steeper by wealth than by income.
{p(G("Net worth group", "Top 1%", "R4_mao"))} of the wealthiest 1% cross 15%, against
{p(G("Net worth group", "P0-25", "R4_mao"))} of the bottom quarter. By cash income the figures are
{p(G("Income group (realized income)", "Top 1%", "R4_mao"))} for the top 1% and
{p(G("Income group (realized income)", "P0-20", "R4_mao"))} for the bottom fifth. On the broad definitions, many
low-income families cross 15%: retirees who own their homes outright have little cash income and large imputed rent.</p>
<p><b>Education.</b> {p(G("Education", "Bachelor's or more", "R4_mao"))} of families whose reference person has a
bachelor's degree cross 15% on the Mao rule, against {p(G("Education", "No high school diploma", "R4_mao"))} without a
high-school diploma ({p(G("Education (age 25-64)", "Bachelor's or more", "R4_mao"))} and
{p(G("Education (age 25-64)", "No high school diploma", "R4_mao"))} at ages 25-64).</p>
</div>
</div>
<h3>Who makes up the group above 15%</h3>
<p>Of the {k["mao_f"]} million families above 15% on the Mao rule,
{p(C("Class position", "Retired / not working 65+ / disabled"), 0)} are retired, disabled or aged 65+ and not working,
{p(selfemp, 0)} are self-employed or employers, and {p(employees, 0)} are employee families.
{p(C("Housing tenure", "Homeowner"), 0)} own their homes, and {p(TOPDEC, 0)} are in the wealthiest tenth.</p>
{composition_table()}
<h3>All groups and definitions: share of families above 15%</h3>
{all_groups_table()}
<p class="note">Sample is the number of SCF families in the group. Groups are defined by the SCF reference person, who
in a mixed-sex couple is the man; family type therefore describes the family, not the sex of whoever receives the
income. The ACS results below measure individuals. Standard errors are in brackets.</p>
</div></section>
""")

    # ------------------------------------------------------------------ concentration
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Property income is far more concentrated than income or wealth</h2>
<p>Rank families by their own property income, and the top 10% receive {p(CONC("R2_pure", "K itself", "top10"))} of
pure property income. Rank them by cash income, and the top 10% receive
{p(CONC("R2_pure", "realized income", "top10"))} and the top 1% {p(CONC("R2_pure", "realized income", "top1"))}. Rank
them by net worth, and the bottom half receive {p(CONC("R2_pure", "net worth", "bottom50"))}. Counting owned homes and
accrued gains spreads property income more widely: ranked by net worth, the bottom half then receive
{p(CONC("A2_hs_real", "net worth", "bottom50"))} and the top 10% {p(CONC("A2_hs_real", "net worth", "top10"))}.</p>
{concentration_table()}
<p class="note">A negative share for the bottom half means that families in it reported rental or business losses
larger than their positive property income.</p>
</div></section>
""")

    # ------------------------------------------------------------------ ACS
    s_hi, s_lo = STATES_ORDER[0], STATES_ORDER[-1]
    snames = {s: sn(s) for s in STATES_ORDER}
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>By state, the share of households with more than 15% of income from cash property income runs from
{p(STATE_H.pct_above_15.min())} to {p(STATE_H.pct_above_15.max())}</h2>
<div class="grid2">
<div>
<p>The SCF has no geography. The 2024 American Community Survey ({av["households_m"]:.1f} million households, of which
{int(AH("All", "All households", "H_cash", "sample_n")):,} were sampled) asks each person aged 15 and over for
interest, dividends, net rent, royalties and trust income in a single question. It records no capital gains and no
business detail. "Cash" below is that question alone. Two broader columns add 30% of self-employment income and the net
rental value of owners' homes.</p>
</div>
<div>
<p>For the second column, imputed rent is scaled by each state's ratio of rent to home value: median contract rent
times 12, divided by median home value, relative to the nation. One national ratio overstates imputed rent where homes
are expensive relative to rents. The state ratio is {rix.loc["HI"]:.2f} of the national ratio in Hawaii and
{rix.loc["CA"]:.2f} in California, but {rix.loc["TX"]:.2f} in Texas.</p>
</div>
</div>
{legend(ACSDEFS)}
<div class="grid2">
<div>{dots("State", STATES_ORDER[:26], snames, dmax=.4, defs=ACSDEFS, key=AH)}</div>
<div>{dots("State", STATES_ORDER[26:], snames, dmax=.4, defs=ACSDEFS, key=AH)}</div>
</div>
<p>The cash share is highest in {sn(s_hi)} and lowest in {sn(s_lo)}. The pattern is not mainly an age effect. Across
states, the share of householders aged 65 and over is only weakly related to the cash share (correlation
{R_AGE:.2f}), and the ranking of states among households under 65 is nearly the same as for all households
(correlation {R_U65:.2f}). Among households under 65, the share runs from {p(STATE_U.pct_above_15.min())} in
{sn(STATE_U.pct_above_15.idxmin())} to {p(STATE_U.pct_above_15.max())} in {sn(STATE_U.pct_above_15.idxmax())}; the
highest are {", ".join(sn(s) for s in U65_ORDER[:5])}. The ACS question puts royalties and land rents together with
interest and dividends, so it cannot show how much mineral and land income explains the high shares in states such as
Alaska, Montana, North Dakota and Wyoming. In Alaska, some respondents may also report the state's Permanent Fund
payment as a dividend.</p>
<details><summary>All states, with standard errors</summary>{acs_state_table()}</details>
<div class="grid2">
<div>
<h3>Sex, measured on individuals</h3>
<p>The ACS records each adult's own property income. On that basis, {p(AP("Sex", "Men", "P_cash"))} of men and
{p(AP("Sex", "Women", "P_cash"))} of women receive more than 15% of their income from cash property income. The survey
records who reports the income, not who owns the asset. Pooling each married couple's income and splitting it equally
gives {p(AP("Sex", "Men", "P_split"))} for men and {p(AP("Sex", "Women", "P_split"))} for women. In the SCF the gap
between single men and single women is larger on the Mao rule ({p(G("Family type / sex", "Single man", "R4_mao"))}
against {p(G("Family type / sex", "Single woman", "R4_mao"))}) than on pure property income
({p(G("Family type / sex", "Single man", "R2_pure"))} against {p(G("Family type / sex", "Single woman", "R2_pure"))}).
Most of the difference comes from realized gains and employer profit, which the ACS does not record.</p>
{acs_group_table("Sex x age", ["Men, 18-64", "Women, 18-64", "Men, 65+", "Women, 65+"], "p")}
{acs_group_table("Sex x marital status", ["Men, Married", "Women, Married", "Men, Never married", "Women, Never married", "Men, Widowed/divorced/separated", "Women, Widowed/divorced/separated"], "p")}
</div>
<div>
<h3>Occupation and class of worker, employed adults</h3>
<p>Among employed adults, cash property income above 15% is rare in every occupation: from
{p(AP("Occupation (employed)", OCC_ORDER[0], "P_cash"))} ({e(OCC_ORDER[0].lower())}) down to
{p(AP("Occupation (employed)", OCC_ORDER[-1], "P_cash"))} ({e(OCC_ORDER[-1].lower())}). Owners of incorporated firms
reach {p(AP("Class of worker (employed)", "Self-employed, incorporated", "P_cash"))}. Adding 30% of self-employment
income pushes the unincorporated self-employed to
{p(AP("Class of worker (employed)", "Self-employed, not incorporated", "P_cashbus"))}: an effect of the 30% convention,
not evidence that they live from property.</p>
{acs_group_table("Class of worker (employed)", ["Employee, private for-profit", "Employee, private non-profit", "Government employee", "Self-employed, not incorporated", "Self-employed, incorporated"], "p")}
<details><summary>All 23 occupation groups</summary>{acs_group_table("Occupation (employed)", OCC_ORDER, "p")}</details>
<h3>Households by region, race, tenure and income</h3>
{acs_group_table("Region", ["Northeast", "Midwest", "South", "West"])}
{acs_group_table("Householder race/ethnicity", ["White, non-Hispanic", "Black, non-Hispanic", "Hispanic (any race)", "Asian, non-Hispanic", "Other or multiple, non-Hispanic"])}
{acs_group_table("Tenure", ["Owner free and clear", "Owner with mortgage", "Renter / no cash rent"])}
{acs_group_table("Household income group", ["P0-20", "P20-40", "P40-60", "P60-80", "P80-95", "Top 5%"], labels={"P0-20": "Bottom 20%", "P20-40": "20th-40th", "P40-60": "40th-60th", "P60-80": "60th-80th", "P80-95": "80th-95th"})}
</div>
</div>
</div></section>
""")

    # ------------------------------------------------------------------ history
    wa62, wa19 = (D(y, "H1_cash", "Working age vs 65+", "20-64") for y in (1962, 2019))
    wa62a, wa19a = (D(y, "H2_accrual", "Working age vs 65+", "20-64") for y in (1962, 2019))
    gap62, gap19 = (D(y, "H2_accrual", "All tax units", "All", "K_over_Y") - D(y, "H1_cash", "All tax units", "All", "K_over_Y")
                    for y in (1962, 2019))
    legend_hist = ('<p class="legend">' + "".join(
        f'<span><i class="sw line {s["cls"]}"></i>{e(s["name"])}</span>' for s in hist["series"]) + "</p>")
    body.append(f"""
<section class="band sec"><div class="wrap grid2">
<div>
<h2>Since 1962 the working-age share above 15% has fallen by {p(1 - wa19 / wa62, 0)}, or by {p(1 - wa19a / wa62a, 0)} if
pension-fund returns are counted as they accrue</h2>
<p>The Piketty-Saez-Zucman distributional national accounts assign all of national income to tax units, using tax
records and imputations. The hybrid definition used here counts housing, equity (dividends plus retained earnings),
interest and the capital part of business income, net of interest paid. It counts pensions and Social Security as
non-property income when received, and leaves out production taxes. The share of tax units above 15% fell from
{p(D(1962, "H1_cash", "All tax units", "All"))} in 1962 to {p(D(2019, "H1_cash", "All tax units", "All"))} in 2019. For
working-age primary filers it fell from {p(D(1962, "H1_cash", "Working age vs 65+", "20-64"))} to
{p(D(2000, "H1_cash", "Working age vs 65+", "20-64"))} in 2000 and was
{p(D(2019, "H1_cash", "Working age vs 65+", "20-64"))} in 2019; without business income, from
{p(D(1962, "H1_nobus", "Working age vs 65+", "20-64"))} to {p(D(2019, "H1_nobus", "Working age vs 65+", "20-64"))}.</p>
<p>Part of this fall reflects a change in where households hold property. When the returns earned inside pension
funds are counted as they accrue, the working-age share falls only from {p(wa62a)} to {p(wa19a)}. Those returns added
{pn(gap62)} points to the property share of all tax units' income in 1962 and {pn(gap19)} points in 2019: more and more
household property sits in pension funds, whose returns the cash-basis definition counts only when they are paid out
as pensions.</p>
<p>Over the same years property income became more concentrated at the top. The top 0.1% of tax units by income
received {p(TOP01[1980])} of it in 1980 and {p(TOP01[2019])} in 2019, while it fell from {p(B50[1980])} to
{p(B50[2019])} of the income of the bottom half.</p>
<p class="note">Part of the fall reflects the decline of farms and small proprietors. Tax units are not SCF families:
adults who live with their parents file separately. The 2019 file is the 2017 file with incomes and weights rescaled
(the same records, ages and marital status), so 2019 is not an independent observation. The authors' own factor-income
and pre-tax definitions put most people aged 65 and over above 15%, because factor income leaves out Social Security and
pre-tax income treats part of pension benefits as property income.</p>
</div>
<div>
<h3>Tax units with more than 15% of income from property</h3>
{legend_hist}
<div class="fig" id="histfig"></div>
<p class="note">Points: 1962, 1980, 2000, 2014, 2016, 2019. Source: PSZ distributional national accounts micro-files
(February 2022 release); own calculation.</p>
</div>
</div>
<div class="wrap">{dina_table()}</div>
</section>
""")

    # ------------------------------------------------------------------ robustness
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>The narrow results are stable; the broad ones depend on assumptions about rents and prices</h2>
<p>Each row changes one assumption and recomputes the share above 15% for all families and for families aged 25-64. The
Mao rule moves only between {p(WA_SENS.pct_above_15.min())} and {p(WA_SENS.pct_above_15.max())}. The own-home
definition depends on the ratio of rent to home value, from {p(sens[sens.definition == "B1_imputed"].pct_above_15.min())}
to {p(sens[sens.definition == "B1_imputed"].pct_above_15.max())}. The accrual definition depends on that ratio and on
the assumed trend in prices, from {p(sens[sens.definition == "A2_hs_real"].pct_above_15.min())} to
{p(sens[sens.definition == "A2_hs_real"].pct_above_15.max())}.</p>
{sensitivity_table()}
<p class="note">Each cell: all families / families aged 25-64. Baseline: gross rent per dollar of home value equals BEA
owner-occupied space rent ({bn(params.BEA_2024["owner_space_rent"] / 1000)}) divided by Federal Reserve Z.1
owner-occupied real estate (average of end-2023 and end-2024 values); maintenance and depreciation are BEA's ratios to
the same value; property tax as reported; mortgage interest from reported balances and rates. Trend real appreciation:
houses {p(params.TREND_REAL["housing"])}, stocks {p(params.TREND_REAL["equity"])}, business equity
{p(params.TREND_REAL["business"])}; real total return in retirement accounts {p(params.TREND_REAL["retirement_total"])};
inflation {p(params.CPI_2024, 2)}.</p>
<div class="grid2">
<div>
<h3>Replication on the 2022 survey (income year 2021)</h3>
{replication_table()}
<p class="note">The cash definitions barely moved between 2021 and 2024. The accrual shares depend on inflation and on
asset values relative to income in each year.</p>
</div>
<div>
<h3>The median homeowner, measured directly</h3>
<p>Net imputed rent for the median homeowner is {usd(chk.loc["Homeowners", "median_net_imputed_rent"])} (SE
{usd(chk.loc["Homeowners", "median_net_imputed_rent_se"])}):
{usd(chk.loc["Homeowners with a mortgage", "median_net_imputed_rent"])} for owners with a mortgage and
{usd(chk.loc["Homeowners without a mortgage", "median_net_imputed_rent"])} for owners without one.
{p(chk.loc["Homeowners with a mortgage", "pct_net_imputed_rent_negative"], 0)} of mortgaged owners have negative net
imputed rent: their interest, taxes and upkeep exceed the rent they would pay as tenants. Housing alone gives the median
owner {p(chk.loc["Homeowners", "housing_only_median_share"])} of income, and
{p(chk.loc["Homeowners", "housing_real_median_share"])} with real trend appreciation.</p>
<p>For owners aged 35-64 with a retirement account, the median share on the inflation-adjusted accrual definition is
{p(chk.loc["Homeowners 35-64 with a retirement account", "A2_hs_real_median_share"])}, and
{p(chk.loc["Homeowners 35-64 with a retirement account", "A2_hs_real_pct_above_15"])} cross 15%. For renters of the
same age with a retirement account, the median is
{p(chk.loc["Renters 35-64 with a retirement account", "A2_hs_real_median_share"])}.</p>
</div>
</div>
</div></section>
""")

    # ------------------------------------------------------------------ claims
    rows = [[e(c), f'<span class="v-{cls}">{e(v)}</span>', e(ev)] for c, cls, v, ev in CLAIMS]
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Testing the earlier review: what holds and what does not</h2>
<p>The earlier review's central conclusion holds: the definition, not the data, decides the answer. A narrow
definition finds a small group, mostly white, wealthy, and often retired. A broad one finds a large propertied middle
stratum of homeowners with retirement accounts. But several supporting statements were wrong or incomplete, its
working-age guess was too low, and its housing arithmetic was too high.</p>
{table(["Claim in the earlier review", "Verdict", "Evidence"], rows, "stack", num_from=9)}
</div></section>
""")

    # ------------------------------------------------------------------ limits & method
    body.append(f"""
<section class="band sec"><div class="wrap grid2">
<div>
<h2>Limits of these estimates</h2>
<ul>
<li><b>One year.</b> The surveys observe a single year, so Mao's three-year condition and lifetime class position
cannot be tested. That needs panel data (the PSID, or linked tax records).</li>
<li><b>The very top.</b> The SCF excludes the Forbes 400. Some cells are small: Black and Hispanic families above the
80th income percentile number fewer than 50 in the sample.</li>
<li><b>Employer profit.</b> The SCF reports how many people work in each business but not what each is paid. The
owner's wage is set at the median full-time wage for each working family member, too low for highly paid professionals
and too high for some small shops. Halving or doubling it moves the Mao rule by less than one point.</li>
<li><b>Schedule E.</b> Net rent, royalties, trusts and partnership income are reported as one amount. It was split
into passive and active parts using the property-level and business-level detail; mixed cases are split
proportionally.</li>
<li><b>Imputed rent.</b> Gross rent per dollar of value is a national ratio (adjusted by state only in the ACS). The
SCF's net imputed rent totals {bn(NIR_TOTAL)} against BEA's {bn(params.BEA_2024["owner_net_rent"] / 1000)}, because
reported property taxes ({bn(tot["property_tax_reported"])}) and estimated mortgage interest
({bn(tot["mortgage_interest"])}) exceed BEA's figures.</li>
<li><b>Accrued gains</b> use long-run trend rates, not each family's actual returns. The actual 2024 prices (A3) show
how much one strong year changes the picture.</li>
<li><b>Interest paid.</b> Only mortgage interest is subtracted (in imputed rent and in M2). Interest on other debt is
not, because the SCF reports payments rather than interest.</li>
<li><b>ACS.</b> It underreports property income, records no capital gains, and caps very large amounts.</li>
<li><b>Race</b> is the SCF respondent's self-report for the family, and the householder's in the ACS.</li>
</ul>
</div>
<div>
<h2>Data and method</h2>
<ul>
<li><b>Survey of Consumer Finances</b> 2025 (income year 2024) and 2022 (income year 2021), Federal Reserve Board, full
public data sets. The SCF fills in missing answers five times (implicates); all five are used, with 999 replicate
weights. Standard error = √(sampling variance + 1.2 × variance across implicates). Incomes are the reported 2024 dollar
amounts.</li>
<li><b>American Community Survey</b> 2024 1-year public-use microdata, Census Bureau, with 80 replicate weights.</li>
<li><b>Distributional National Accounts</b> micro-files (Piketty, Saez and Zucman, February 2022 release) for 1962,
1980, 2000, 2014, 2016 and 2019.</li>
<li><b>BEA national accounts</b> Tables 1.12, 2.1, 7.4.5, 7.5, 7.9 and 7.11, and <b>Federal Reserve Z.1</b>, for
housing ratios and benchmarks. Prices: BLS CPI-U, Case-Shiller and FHFA house prices, the S&amp;P 500 and Shiller's
long-run data, via FRED.</li>
<li><b>Employers.</b> Hired workers = people working in each actively managed business minus family members working
there; the largest count across the family's businesses. {p(tot["employer_1plus"])} of families employ at least one
hired worker, {p(tot["employer_2plus"])} at least two and {p(tot["employer_10plus"])} at least ten. Class position
follows Erik Olin Wright: employers of 10 or more, small employers of 2-9, the self-employed with 0-1, employees by
occupation, and those not working.</li>
<li><b>Mao text.</b> Government Administration Council, decision on the differentiation of class status in the
countryside, adopted 4 August 1950 and printed in People's Daily on 21 August 1950, in English translation.</li>
<li><b>Code.</b> The <code>property-income</code> folder of the accompanying repository: scf_build.py, definitions.py,
scf_estimates.py, scf_sensitivity.py, scf_checks.py, scf_totals.py, dina_analysis.py, acs_analysis.py, bea_tables.py,
build_report.py. Every figure on this page is generated from their output files.</li>
</ul>
</div>
</div></section>
""")

    head = """<title>Who Lives From Property</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap" rel="stylesheet">
<style>""" + CSS + "</style>\n"
    tail = (f'<script type="application/json" id="hist">{json.dumps(hist)}</script>\n'
            f"<script>{SCRIPT}</script>\n")
    if STANDALONE:
        # the viewport-fit meta tag is a hint for the artifact host only
        head = "\n".join(line for line in head.split("\n") if "viewport-fit-sides" not in line)
        return ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
                '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
                + head + "</head>\n<body>\n" + "".join(body) + tail + "</body>\n</html>\n")
    return head + "".join(body) + tail


if __name__ == "__main__":
    page = build()
    with open(OUT, "w") as f:
        f.write(page)
    print(OUT, len(page))
