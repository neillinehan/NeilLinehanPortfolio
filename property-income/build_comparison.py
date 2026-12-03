"""Build the companion page: Mao's class categories applied to US families, compared with
rural China in 1950, with other countries, and over time.

Every number in the tables, charts and prose is read from the CSV files written by
mao_classes.py, dina_classes.py, dina_analysis.py, international_macro.py,
matched_definitions.py, shiw_analysis.py and enigh_analysis.py, and from
results/china_reference.csv, whose rows are historical figures typed in from the sources
named in each row.

Usage: python build_comparison.py <results_dir> <out.html> [--standalone] [--report-url=URL]

Without --standalone the output is the page body for publishing as an artifact (the host
adds the document skeleton) and the link to the main report goes to --report-url; with it,
a complete HTML document that links to report.html beside it.
"""
import json
import os
import sys

import numpy as np
import pandas as pd

# run with `python -I`: put this script's own folder (and nothing else) on the path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from report_style import BASE_CSS, e, p, pn, table, usd  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
OPTS = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
STANDALONE = "--standalone" in sys.argv
R = ARGS[0] if len(ARGS) > 0 else "results"
OUT = ARGS[1] if len(ARGS) > 1 else "comparison.html"
REPORT_LINK = "report.html" if STANDALONE else OPTS.get("report-url", "report.html")

sh = pd.read_csv(f"{R}/mao_class_shares_main.csv")
sh22 = pd.read_csv(f"{R}/mao_class_shares_scf2022.csv")
prof = pd.read_csv(f"{R}/mao_class_profile_main.csv").set_index("class")
cat = pd.read_csv(f"{R}/mao_china_categories_main.csv").set_index("category")
china = pd.read_csv(f"{R}/china_reference.csv")
dina = pd.read_csv(f"{R}/dina_classes.csv")
dthr = pd.read_csv(f"{R}/dina_thresholds.csv")
bea = pd.read_csv(f"{R}/bea_personal_income.csv").set_index("year")
oecd = pd.read_csv(f"{R}/oecd_household_income.csv")
ilo = pd.read_csv(f"{R}/ilo_status.csv")
mt = pd.concat([pd.read_csv(f"{R}/{f}") for f in
                ["matched_usa_2024.csv", "matched_usa_2021.csv", "matched_ita.csv", "matched_mex.csv"]])

# ---------------------------------------------------------------------------
# class groups
# ---------------------------------------------------------------------------
TOPC = ["capitalist_employer", "capitalist_financial", "landlord"]
GROUPS = {"top": TOPC, "rich": ["rich_peasant"], "middle": ["wtd_middle", "middle"], "poor": ["poor"],
          "worker": ["worker"], "none": ["nonwork_above", "retired", "other_nonwork"]}
ORDER = ["top", "rich", "middle", "poor", "worker", "none"]
GNAME = {"top": "Landlords and capitalists", "rich": "Rich peasants",
         "middle": "Middle peasants, incl. well-to-do", "poor": "Poor peasants",
         "worker": "Workers", "none": "Not working, or other"}
TOK = {"top": 1, "rich": 2, "middle": 3, "poor": 4, "worker": 5, "none": 6}
CHINA_CAT = {"top": "Landlords", "rich": "Rich peasants", "middle": "Middle peasants",
             "poor": "Poor peasants and hired labourers", "none": "Others"}
US_CAT = {"top": "Landlords (and capitalists)", "rich": "Rich peasants",
          "middle": "Middle peasants (incl. well-to-do)", "poor": "Poor peasants",
          "worker": "Workers and hired labourers", "none": "Not working (no counterpart)"}
CLASS_NAME = {
    "capitalist_employer": "Capitalist: profit from hired workers",
    "capitalist_financial": "Capitalist: dividends, interest, gains",
    "landlord": "Landlord: rent, royalties, trusts",
    "rich_peasant": "Rich peasant",
    "nonwork_above": "Not working, above the line",
    "wtd_middle": "Well-to-do middle peasant",
    "middle": "Middle peasant",
    "poor": "Poor peasant",
    "worker": "Worker",
    "retired": "Not working: retired",
    "other_nonwork": "Not working: other",
}
CLASSES = list(CLASS_NAME)

VARIANTS = [
    ("primary", "Main reading",
     "15% line (1933); profit from hired workers counted; someone works a third of a year"),
    ("line25", "25% line", "The 1950 rules' line between rich and well-to-do middle peasants"),
    ("line25_hired2", "25% line + two hired workers",
     "Also makes a rich peasant of any working family employing two or more workers (1950 rules)"),
    ("employees_by_wages", "Employees stay workers",
     "A family whose main work is a job is a worker unless over half its income is from property "
     "(1950 rule for employees)"),
    ("rules_1950", "All three 1950 rules",
     "The three rules above together: the closest match to how the 1950 land reform classified families"),
    ("rural_labour_rule", "1933 rule for working families",
     "A family that works is a rich peasant even when over half its income is exploitation, as in the "
     "1933 worked examples"),
    ("exception30", "30% exception",
     "30% line for families of five or more with at most one worker and below-median income"),
    ("no_gains", "Capital gains left out", "Realized capital gains removed from property income"),
    ("own_home_in_total", "Own home in total income",
     "Rental value of the owner-occupied home, net of costs, added to total income only (Mao's "
     "'own production')"),
    ("offset_mortgage", "Mortgage interest offset",
     "As above, and mortgage interest paid is subtracted from property income (1950 rule: "
     "exploitation suffered offsets exploitation exercised)"),
    ("offset_mortgage_rent", "Mortgage interest and rent offset", "As above, and rent paid is also subtracted"),
    ("labour_half_year", "Half-year labour test", "Someone must work 1,040 hours a year"),
    ("labour_any", "Any-work labour test", "Any paid work counts"),
]

NAME = {"AUS": "Australia", "AUT": "Austria", "BEL": "Belgium", "BGR": "Bulgaria", "BRA": "Brazil",
        "CAN": "Canada", "CHL": "Chile", "CHN": "China", "COL": "Colombia", "CRI": "Costa Rica",
        "CZE": "Czechia", "DEU": "Germany", "DNK": "Denmark", "ESP": "Spain", "EST": "Estonia",
        "FIN": "Finland", "FRA": "France", "GBR": "United Kingdom", "GRC": "Greece", "HRV": "Croatia",
        "HUN": "Hungary", "IRL": "Ireland", "ISL": "Iceland", "ITA": "Italy", "JPN": "Japan", "KOR": "Korea",
        "LTU": "Lithuania", "LUX": "Luxembourg", "LVA": "Latvia", "MEX": "Mexico", "NLD": "Netherlands",
        "NZL": "New Zealand", "POL": "Poland", "PRT": "Portugal", "ROU": "Romania", "RUS": "Russia",
        "SVK": "Slovakia", "SVN": "Slovenia", "SWE": "Sweden", "TUR": "Türkiye", "USA": "United States",
        "ZAF": "South Africa", "IND": "India", "X01": "World"}


# ---------------------------------------------------------------------------
# accessors
# ---------------------------------------------------------------------------
def S(variant, cls, col="pct_families", d=sh):
    r = d[(d.variant == variant) & (d["class"] == cls)]
    return float(r[col].iloc[0])


def GS(variant, g, col="pct_families", d=sh):
    return sum(S(variant, c, col, d) for c in GROUPS[g])


def CH(period, measure, category):
    r = china[(china.period.astype(str) == str(period)) & (china.measure == measure) & (china.category == category)]
    return float(r.value.iloc[0]) / 100


def M(country, year, defn, col="pct_hh_above_15"):
    r = mt[(mt.country == country) & (mt.year == year) & (mt.definition == defn)]
    return float(r[col].iloc[0]) if len(r) else np.nan


def L(country, year, col):
    return float(ilo[(ilo.country == country) & (ilo.year == year)][col].iloc[0])


OL = oecd[~oecd.country.isin(["EA20", "EU27_2020"])].dropna(subset=["property_received"])
LAST = OL.sort_values("year").groupby("country").tail(1).set_index("country")


def O(country, col="property_received", year=None):
    if year is None:
        return float(LAST.loc[country, col])
    r = OL[(OL.country == country) & (OL.year == year)]
    return float(r[col].iloc[0]) if len(r) else np.nan


DB = dina[dina.variant == "B_pure_property"]
DYEARS = sorted(DB.year.unique())


def DN(year, cls, col="pct_units"):
    return float(DB[(DB.year == year) & (DB["class"] == cls)][col].iloc[0])


def DABOVE(year, col="pct_units"):
    return sum(DN(year, c, col) for c in ["top", "rich_peasant", "nonwork_above"])


def DAGG(year):
    return float(DB[DB.year == year].aggregate_share.iloc[0])


def DTHR(year, defn, col="K_over_Y"):
    r = dthr[(dthr.year == year) & (dthr.definition == defn) & (dthr.grouping == "All tax units")]
    return float(r[col].iloc[0])


def f1(x):
    """Share for printing inside a bar: no decimals from 10%, one below."""
    return f"{100 * x:.0f}%" if x >= 0.095 else f"{100 * x:.1f}%"


# ---------------------------------------------------------------------------
# key numbers
# ---------------------------------------------------------------------------
TOP, TOP_SE = S("primary", "ALL_TOP"), S("primary", "ALL_TOP", "pct_families_se")
RICH, RICH_SE = S("primary", "rich_peasant"), S("primary", "rich_peasant", "pct_families_se")
TR = TOP + RICH
TR_VAR = {v: S(v, "ALL_TOP") + S(v, "rich_peasant") for v, _, _ in VARIANTS}
TR_LO, TR_HI = min(TR_VAR.values()), max(TR_VAR.values())
TR_LO_V = min(TR_VAR, key=TR_VAR.get)
TR_HI_V = max(TR_VAR, key=TR_VAR.get)
TR_P = S("primary", "ALL_TOP", "pct_persons") + S("primary", "rich_peasant", "pct_persons")
TR50 = TR_VAR["rules_1950"]
TR50_P = S("rules_1950", "ALL_TOP", "pct_persons") + S("rules_1950", "rich_peasant", "pct_persons")
RICH_EMP = S("employees_by_wages", "rich_peasant")
ABOVE, ABOVE_SE = S("primary", "ALL_ABOVE_LINE"), S("primary", "ALL_ABOVE_LINE", "pct_families_se")
NWA = S("primary", "nonwork_above")
WORK_W = S("primary", "worker", "pct_of_working_families")
MID_W = GS("primary", "middle", "pct_of_working_families")
NONE = GS("primary", "none")
CH_TR = CH(1950, "households", "Landlords") + CH(1950, "households", "Rich peasants")
CH_TR_P = CH(1950, "population", "Landlords") + CH(1950, "population", "Rich peasants")
CH_LAND = CH(1950, "land", "Landlords") + CH(1950, "land", "Rich peasants")
CH_MID = CH(1950, "households", "Middle peasants")
CH_POOR = CH(1950, "households", "Poor peasants and hired labourers")
CH_MP = CH_MID + CH_POOR
US_BP = cat.loc[US_CAT["top"], "share_of_business_and_property"] + cat.loc[US_CAT["rich"], "share_of_business_and_property"]
US_BPS = (cat.loc[US_CAT["top"], "share_of_business_property_stock"]
          + cat.loc[US_CAT["rich"], "share_of_business_property_stock"])
US_NW = cat.loc[US_CAT["top"], "share_of_net_worth"] + cat.loc[US_CAT["rich"], "share_of_net_worth"]
TOP_INC = sum(prof.loc[c, "share_of_income"] for c in TOPC)
TOP_NW = cat.loc[US_CAT["top"], "share_of_net_worth"]
TOP_BP = cat.loc[US_CAT["top"], "share_of_business_and_property"]
ILO_Y = 2024

K = {
    "top": p(TOP), "top_se": pn(TOP_SE), "rich": p(RICH), "rich_se": pn(RICH_SE), "tr": p(TR), "tr_p": p(TR_P),
    "tr50": p(TR50), "tr50_p": p(TR50_P), "tr_lo": p(TR_LO), "tr_hi": p(TR_HI), "rich_emp": p(RICH_EMP),
    "above": p(ABOVE), "above_se": pn(ABOVE_SE), "nwa": p(NWA), "work_w": p(WORK_W, 0), "mid_w": p(MID_W, 0),
    "worker": p(S("primary", "worker")), "middle": p(GS("primary", "middle")), "poor": p(S("primary", "poor")),
    "none": p(NONE), "ch_tr": p(CH_TR), "ch_tr_p": p(CH_TR_P), "ch_land": p(CH_LAND), "ch_mid": p(CH_MID, 0),
    "ch_poor": p(CH_POOR, 0), "ch_mp": p(CH_MP, 0), "us_bp": p(US_BP, 0), "us_bps": p(US_BPS, 0),
    "us_nw": p(US_NW, 0), "top_inc": p(TOP_INC), "top_nw": p(TOP_NW, 0), "top_bp": p(TOP_BP, 0),
}


# ---------------------------------------------------------------------------
# pieces
# ---------------------------------------------------------------------------
def tipattrs(value, label):
    return f' tabindex="0" data-v="{e(value)}" data-l="{e(label)}"'


def seg(label, sub, parts, unit):
    """One tall segmented bar. parts: list of (name, share, colour token)."""
    blocks, aria = [], []
    where = label + (" · " + sub if sub else "")
    for name, v, tok in parts:
        if v <= 0:
            continue
        blocks.append(f'<span class="b k{tok}" style="flex-grow:{v:.5f}"'
                      + tipattrs(p(v), name + " · " + where) + f"><i>{f1(v)}</i></span>")
        aria.append(f"{name} {p(v)}")
    group_label = f"{where}, share of {unit}: " + "; ".join(aria)
    return (f'<div class="seg"><div class="seg-name">{e(label)}<small>{e(sub)}</small></div>'
            f'<div class="seg-bar" role="group" aria-label="{e(group_label)}">'
            + "".join(blocks) + "</div></div>")


def keys(items):
    return ('<p class="keys">' + "".join(f'<span><i class="k{tok}"></i>{e(n)}</span>' for n, tok in items)
            + "</p>")


def class_bars():
    rows = []
    china_parts = lambda m: [(CHINA_CAT[g] if g != "none" else "Others", CH(1950, m, CHINA_CAT[g]), TOK[g])
                             for g in ORDER if g != "worker"]
    rows.append(seg("China, 1950", "rural households", china_parts("households"), "households"))
    rows.append(seg("China, 1950", "rural people", china_parts("population"), "people"))
    us = lambda v, col: [(GNAME[g], GS(v, g, col), TOK[g]) for g in ORDER]
    rows.append(seg("United States, 2024", "families · 15% line", us("primary", "pct_families"), "families"))
    rows.append(seg("United States, 2024", "families · 1950 rules", us("rules_1950", "pct_families"), "families"))
    rows.append(seg("United States, 2024", "people · 15% line", us("primary", "pct_persons"), "people"))
    rows.append(seg("United States, 2024", "working families · 15% line",
                    us("primary", "pct_of_working_families"), "working families"))
    k = keys([(GNAME["top"], 1), (GNAME["rich"], 2), (GNAME["middle"], 3),
              ("Poor peasants (China: with hired labourers)", 4), ("Workers", 5), ("Not working, or other", 6)])
    return k + '<div class="segs">' + "".join(rows) + "</div>"


def ilo_bars():
    items = [("employers", "Employers", 1), ("own_account", "Own-account workers", 3),
             ("family_workers", "Unpaid family workers", 7), ("employees", "Employees", 5)]
    rows = []
    for c, y in [("USA", 1991), ("USA", ILO_Y), ("CHN", 1991), ("CHN", ILO_Y), ("ITA", ILO_Y), ("MEX", ILO_Y),
                 ("IND", ILO_Y), ("X01", ILO_Y)]:
        rows.append(seg(NAME[c], str(y), [(n, L(c, y, col), tok) for col, n, tok in items], "employed people"))
    return keys([(n, tok) for _, n, tok in items]) + '<div class="segs">' + "".join(rows) + "</div>"


def oecd_bars():
    d = LAST.sort_values("property_received", ascending=False)
    lm = 0.30
    head = ('<div class="brow bhead"><div class="bname"></div><div class="btrack axis">'
            + "".join(f'<span style="left:{100 * t / lm:.2f}%">{int(round(100 * t))}%</span>' for t in (0, .1, .2, .3))
            + "</div></div>")
    rows = []
    for c, r in d.iterrows():
        v = r.property_received
        cls = " hl us" if c == "USA" else (" hl cn" if c == "CHN" else "")
        star = "*" if r.sector == "S1M" else ""
        parts = [f"wages {p(r.wages)}"]
        if not np.isnan(r.mixed_income):
            parts.append(f"self-employment {p(r.mixed_income)}")
        if not np.isnan(r.operating_surplus):
            parts.append(f"rental value of homes {p(r.operating_surplus)}")
        lab = f"{NAME[c]} {int(r.year)}{star}: property income; " + ", ".join(parts)
        rows.append(f'<div class="brow{cls}"><div class="bname">{e(NAME[c])}{star} <small>{int(r.year)}</small></div>'
                    f'<div class="btrack"><span class="bfill" style="width:{100 * v / lm:.2f}%"{tipattrs(p(v), lab)}></span>'
                    f'<span class="bval" style="left:{100 * v / lm:.2f}%">{pn(v)}</span></div></div>')
    return '<div class="bars">' + head + "".join(rows) + "</div>"


def matched_dots():
    cols = [("USA", 2024, "us", "US"), ("ITA", 2022, "it", "Italy"), ("MEX", 2024, "mx", "Mexico")]
    labels = mt.drop_duplicates("definition").set_index("definition").label
    dmax = 0.70
    out = ['<div class="dots">', '<div class="drow dhead"><div class="dname"></div><div class="dtrack axis">'
           + "".join(f'<span style="left:{100 * t / dmax:.2f}%">{int(round(100 * t))}%</span>'
                     for t in (0, .1, .2, .3, .4, .5, .6, .7))
           + "</div>" + "".join(f'<div class="dv"><i class="sw {c}"></i> {n}</div>' for _, _, c, n in cols) + "</div>"]
    for code in ["X1", "X2", "X3", "X4", "X5"]:
        marks, cells = [], []
        for country, year, c, n in cols:
            v = M(country, year, code)
            if np.isnan(v):
                cells.append('<div class="dv">–</div>')
                continue
            marks.append(f'<span class="dot {c}" style="left:{100 * v / dmax:.2f}%"'
                         f'{tipattrs(p(v), f"{n} {year}: {code} {labels[code]}")}></span>')
            cells.append(f'<div class="dv">{pn(v)}</div>')
        out.append(f'<div class="drow"><div class="dname"><b>{code}</b> {e(labels[code])}</div>'
                   f'<div class="dtrack">{"".join(marks)}</div>{"".join(cells)}</div>')
    out.append("</div>")
    return "".join(out)


def details(summary, inner):
    return f"<details><summary>{e(summary)}</summary>{inner}</details>"


# ---------------------------------------------------------------------------
# tables
# ---------------------------------------------------------------------------
def rules_table():
    rows = [
        ("Landlord", "Owns land, does not work (or only incidentally), and lives by exploitation: mainly rent, "
         "also money-lending and hired labour.",
         "More than half of income from rent, interest, dividends, capital gains and profit on hired labour; "
         "rent, royalties and trusts the largest part.", ["landlord"]),
        ("Capitalist (1950 urban rules)", "Owns capital, employs workers or clerks, and takes profit as "
         "“the whole or main source of income”.",
         "More than half of income from those sources; profit on hired workers the largest part.",
         ["capitalist_employer"]),
        ("Capitalist or landlord living on investments", "Money-lending is landlord income in the 1933 rules; "
         "interest and profit are both exploitation.",
         "More than half from those sources; dividends, interest and capital gains the largest part.",
         ["capitalist_financial"]),
        ("Rich peasant", "Someone in the family does main labour for at least a third of the year (four months), "
         "but exploitation exceeds 15% of total income (1933); 25%, or two or more long-term hired workers "
         "(1950).", "Respondent or partner works at least 693 hours a year (a third of a full-time year); 15-50% "
         "of income from property and hired labour.", ["rich_peasant"]),
        ("Well-to-do middle peasant", "Works own land; exploits a little, but no more than 15% of total income "
         "(up to 30% for large, poor families, if “the masses do not oppose”).",
         "Works mainly in own business, sells no labour, property share above 0 and at most 15%.", ["wtd_middle"]),
        ("Middle peasant", "Works own land and tools; generally neither exploits others nor sells labour.",
         "Works mainly in own business, sells no labour, no net property income.", ["middle"]),
        ("Poor peasant", "Owns little land or few tools; rents land and sells part of its labour.",
         "Works mainly in own business, but someone also works for an employer.", ["poor"]),
        ("Worker (hired labourer; employee)", "Owns essentially no means of production and lives wholly or "
         "mainly by selling labour. The 1950 rules add that employees on high salaries (“engineers, "
         "professors, experts”) are classed with ordinary employees.",
         "Main work is a job for an employer; property share at most 15%.", ["worker"]),
        ("(no category)", "Mao's rules class people who do not work by their former occupation.",
         "No one works a third of a year: retired, disabled, unemployed, students, homemakers.",
         ["nonwork_above", "retired", "other_nonwork"]),
    ]
    body = []
    for name, mao, us, cl in rows:
        v = sum(S("primary", c) for c in cl)
        se = f' <small>({pn(S("primary", cl[0], "pct_families_se"))})</small>' if len(cl) == 1 else ""
        body.append([f"<b>{e(name)}</b>", e(mao), e(us), f"{pn(v)}{se}"])
    return table(["Class", "Mao's test (1933 rules, reissued with supplements in 1950)",
                  "Test applied to US families", "% of US families (SE)"], body, "stack defs", num_from=3)


def class_table():
    rows = []
    for c in CLASSES:
        r = prof.loc[c]
        rows.append([e(CLASS_NAME[c]), f"{pn(r.pct_families)} <small>({pn(r.pct_families_se)})</small>",
                     f'{S("primary", c, "families_m"):.1f}', pn(S("primary", c, "pct_persons")),
                     f"{pn(r.share_of_income)} <small>({pn(r.share_of_income_se)})</small>",
                     f"{pn(r.share_of_net_worth)} <small>({pn(r.share_of_net_worth_se)})</small>",
                     pn(r.share_of_business_and_property), usd(r.median_income), usd(r.median_net_worth),
                     pn(r.pct_65plus, 0)])
    return table(["Class", "% of families (SE)", "Families, m", "% of people", "% of all income (SE)",
                  "% of net worth (SE)", "% of business & investment property", "Median income",
                  "Median net worth", "% aged 65+"], rows, "stack")


def variants_table():
    rows = []
    for v, name, desc in VARIANTS:
        lead = ' class="lead"' if v == "primary" else ""
        rows.append([f"<b{lead}>{e(name)}</b><br><small>{e(desc)}</small>", pn(S(v, "ALL_TOP")),
                     pn(S(v, "rich_peasant")), f"<b>{pn(TR_VAR[v])}</b>", pn(S(v, "nonwork_above")),
                     pn(GS(v, "middle")), pn(S(v, "poor")), pn(S(v, "worker")),
                     pn(S(v, "retired") + S(v, "other_nonwork"))])
    return table(["Reading of the rules", "Capitalists and landlords", "Rich peasants", "Sum of the two",
                  "Not working, above the line", "Middle peasants (incl. well-to-do)", "Poor peasants", "Workers",
                  "Not working, below the line"], rows, "stack")


def china_table():
    rows = []
    for g in ORDER:
        if g == "none":
            ch = [CH(1950, m, "Others") for m in ("households", "population", "land")]
            name = "Others (China) / not working (US)"
        elif g == "worker":
            ch = [None, None, None]
            name = "Workers (US); in China counted with poor peasants"
        else:
            ch = [CH(1950, m, CHINA_CAT[g]) for m in ("households", "population", "land")]
            name = CHINA_CAT[g] if g != "top" else "Landlords (US: and capitalists)"
        cu = cat.loc[US_CAT[g]]
        us_bp = f'{pn(cu.share_of_business_and_property)} <small>({pn(cu.share_of_business_and_property_se)})</small>'
        rows.append([e(name)] + [pn(x) if x is not None else "–" for x in ch]
                    + [pn(GS("primary", g)), pn(GS("primary", g, "pct_persons")),
                       pn(GS("primary", g, "pct_of_working_families")) if g != "none" else "–",
                       us_bp, pn(cu.share_of_business_property_stock), pn(cu.share_of_net_worth)])
    return table(["Category", "China 1950: % of rural households", "% of rural people", "% of cultivated land",
                  "US 2024: % of families", "% of people", "% of working families",
                  "% of business & investment property (SE)", "% of that plus corporate stock",
                  "% of net worth"], rows, "stack")


def dina_table():
    rows = []
    for y in [1962, 1966, 1970, 1975, 1980, 1984, 1990, 1995, 2000, 2005, 2010, 2015, 2019]:
        rows.append([str(y), pn(DAGG(y)), pn(DABOVE(y)), pn(DN(y, "top")), pn(DN(y, "rich_peasant")),
                     pn(DN(y, "nonwork_above")), pn(DN(y, "rich_peasant", "pct_working_units")),
                     pn(DABOVE(y, "share_of_property_income"), 0), pn(DN(y, "top", "share_of_property_income"), 0)])
    return table(["Year", "Property income, % of all income", "% of units above 15%",
                  "of which: over 50% (top)", "of which: works (rich peasants)", "of which: not working",
                  "Rich peasants, % of working units", "% of property income to units above 15%",
                  "% to units over 50%"], rows, "wide")


def bea_table():
    rows = []
    for y in [1929, 1933, 1940, 1945, 1950, 1960, 1970, 1980, 1984, 1990, 2000, 2007, 2010, 2015, 2019, 2021,
              2024, int(bea.index.max())]:
        if y not in bea.index:
            continue
        r = bea.loc[y]
        rows.append([str(y), pn(r.compensation), pn(r.proprietors), pn(r.rental), pn(r.interest), pn(r.dividends),
                     pn(r.transfers), f"<b>{pn(r.property)}</b>"])
    rows = list({r[0]: r for r in rows}.values())
    return table(["Year", "Pay of employees", "Self-employment", "Rent", "Interest", "Dividends",
                  "Government and other transfers", "Rent + interest + dividends"], rows, "wide")


def matched_table():
    rows = []
    sel = ([("USA", 2024), ("USA", 2021)] + [("ITA", y) for y in sorted(mt[mt.country == "ITA"].year.unique(),
                                                                       reverse=True)]
           + [("MEX", y) for y in sorted(mt[mt.country == "MEX"].year.unique(), reverse=True)])
    for c, y in sel:
        rows.append([f"{NAME[c]} {y}"] + [pn(M(c, y, d)) if not np.isnan(M(c, y, d)) else "–"
                                          for d in ["X1", "X2", "X3", "X4", "X5"]]
                    + [pn(M(c, y, "X1", "K_over_Y")), pn(M(c, y, "X1", "pct_hh_above_50"))])
    return table(["Survey year", "X1", "X2", "X3", "X4", "X5", "X1: property income as % of all income",
                  "X1: % of households over 50%"], rows, "wide")


def oecd_table():
    rows = []
    for c, r in LAST.sort_values("property_received", ascending=False).iterrows():
        f = lambda x: pn(x) if not np.isnan(x) else "–"
        rows.append([f"{NAME[c]}{'*' if r.sector == 'S1M' else ''}", str(int(r.year)), f(r.wages), f(r.mixed_income),
                     f(r.operating_surplus), f"<b>{f(r.property_received)}</b>", f(r.d4_interest), f(r.d4_dividends),
                     f(r.d4_pension_insurance_funds), f(r.interest_and_rent_paid)])
    return table(["Country", "Year", "Pay of employees", "Self-employment", "Rental value of homes",
                  "Property income received", "of which interest", "of which distributed company income",
                  "of which pension and insurance funds", "Interest and land rent paid"], rows, "wide")


def oecd_time_table():
    years = [1995, 2000, 2007, 2015]
    rows = []
    for c in ["USA", "GBR", "ITA", "FRA", "JPN", "KOR", "CAN", "AUS", "NLD", "SWE", "ESP", "ZAF", "CHN"]:
        vals = [O(c, year=y) for y in years]
        rows.append([f"{NAME[c]}{'*' if LAST.loc[c, 'sector'] == 'S1M' else ''}"]
                    + [pn(v) if not np.isnan(v) else "–" for v in vals]
                    + [f"{pn(O(c))} <small>({int(LAST.loc[c, 'year'])})</small>"])
    return table(["Country"] + [str(y) for y in years] + ["Latest"], rows, "narrow")


def ilo_table():
    rows = []
    for c in ["USA", "CHN", "ITA", "MEX", "IND", "JPN", "DEU", "GBR", "FRA", "KOR", "BRA", "ZAF", "X01"]:
        for y in [1991, ILO_Y]:
            rows.append([f"{NAME.get(c, c)} {y}", pn(L(c, y, "employees")), pn(L(c, y, "employers")),
                         pn(L(c, y, "own_account")), pn(L(c, y, "family_workers")),
                         f'{L(c, y, "employed_thousands") / 1000:,.1f}'])
    return table(["Country and year", "Employees", "Employers", "Own-account workers", "Unpaid family workers",
                  "Employed, millions"], rows, "")


# ---------------------------------------------------------------------------
# chart data for the two line charts
# ---------------------------------------------------------------------------
def series():
    yrs = [int(y) for y in DYEARS]
    dser = {
        "x": yrs, "x0": 1960, "x1": 2020, "ymax": 0.25, "yticks": [0, .05, .1, .15, .2, .25],
        "xticks": [1960, 1970, 1980, 1990, 2000, 2010, 2020], "xticksNarrow": [1960, 1980, 2000, 2020],
        "aria": "Share of US tax units with more than 15 percent of income from property, 1962 to 2019",
        "series": [
            {"name": "All tax units above 15%", "c": "--ink", "w": 2.5, "label": True,
             "v": [round(DABOVE(y), 4) for y in yrs]},
            {"name": "Works, 15-50% (rich peasants)", "c": "--k2", "w": 2.5, "label": True,
             "v": [round(DN(y, "rich_peasant"), 4) for y in yrs]},
            {"name": "Over 50% (landlords and capitalists)", "c": "--k1", "w": 2.5, "label": True,
             "v": [round(DN(y, "top"), 4) for y in yrs]},
        ]}
    b = bea.loc[1929:]
    bser = {
        "x": [int(y) for y in b.index], "x0": 1929, "x1": int(b.index.max()), "ymax": 0.25,
        "yticks": [0, .05, .1, .15, .2, .25],
        "xticks": [1930, 1950, 1970, 1990, 2010], "xticksNarrow": [1930, 1970, 2010],
        "aria": "Rent, interest and dividends as a share of US personal income, 1929 onward",
        "series": [
            {"name": "Rent + interest + dividends", "c": "--k1", "w": 2.5, "label": True,
             "v": [round(v, 4) for v in b.property]},
            {"name": "Interest", "c": "--k3", "w": 2, "label": False, "v": [round(v, 4) for v in b.interest]},
            {"name": "Dividends", "c": "--k5", "w": 2, "label": False, "v": [round(v, 4) for v in b.dividends]},
        ]}
    return {"dinafig": dser, "beafig": bser}


def line_keys(spec):
    return ('<p class="keys">' + "".join(f'<span><i class="ln" style="--c:var({s["c"]})"></i>{e(s["name"])}</span>'
                                         for s in spec["series"]) + "</p>")


# ---------------------------------------------------------------------------
# page
# ---------------------------------------------------------------------------
PAGE_CSS = """
/* VOICE the main report's statistical briefing, for a reader comparing societies
   IDEA one ladder of classes in one set of colours on every chart: red lives from others' labour
        or property, grey works its own means, blue sells its labour, pale does not work
   TYPE and LAYOUT as the main report */
:root{--k1:#d0100a;--k2:#ec8073;--k3:#6b7378;--k4:#a9cdf0;--k5:#1f5f99;--k6:#eef1f3;--k7:#c4cacd;
--i1:#ffffff;--i2:#121212;--i3:#ffffff;--i4:#121212;--i5:#ffffff;--i6:#121212;--i7:#121212;
--us:#d0100a;--it:#1f5f99;--mx:#00a07c}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--k1:#ff5d52;--k2:#9c3b34;--k3:#8a949a;--k4:#2d5d80;
--k5:#78b6ec;--k6:#1f2d35;--k7:#4f5a61;--i1:#ffffff;--i2:#ffffff;--i3:#ffffff;--i4:#ffffff;--i5:#121212;
--i6:#ffffff;--i7:#ffffff;--us:#ff5d52;--it:#4f8fe0;--mx:#2fae8e}}
:root[data-theme="dark"]{--k1:#ff5d52;--k2:#9c3b34;--k3:#8a949a;--k4:#2d5d80;--k5:#78b6ec;--k6:#1f2d35;--k7:#4f5a61;
--i1:#ffffff;--i2:#ffffff;--i3:#ffffff;--i4:#ffffff;--i5:#121212;--i6:#ffffff;--i7:#ffffff;
--us:#ff5d52;--it:#4f8fe0;--mx:#2fae8e}
.k1{--c:var(--k1);--t:var(--i1)}.k2{--c:var(--k2);--t:var(--i2)}.k3{--c:var(--k3);--t:var(--i3)}
.k4{--c:var(--k4);--t:var(--i4)}.k5{--c:var(--k5);--t:var(--i5)}.k6{--c:var(--k6);--t:var(--i6)}
.k7{--c:var(--k7);--t:var(--i7)}
table.narrow{max-width:720px}
.keys{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px;color:var(--muted);margin:10px 0 4px;max-width:none}
.keys span{display:inline-flex;align-items:center;gap:7px}
.keys i{display:inline-block;width:12px;height:12px;border-radius:3px;background:var(--c)}
.keys i.ln{width:18px;height:3px;border-radius:2px}
.segs{margin-top:6px;border-top:1px solid var(--ink)}
.seg{display:grid;grid-template-columns:minmax(150px,230px) minmax(0,1fr);gap:4px 16px;align-items:center;padding:8px 0;border-bottom:1px solid var(--rule)}
.seg-name{font-size:15px;line-height:1.25}
.seg-name small{display:block;font-size:13px}
.seg-bar{display:flex;gap:2px;height:28px}
.b{flex:1 1 0;min-width:3px;border-radius:4px;display:flex;align-items:center;padding:0 5px;background:var(--c);color:var(--t);cursor:default}
.b i{flex:none;font-style:normal;font-size:13px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.b i.off{display:none}
.b:hover{filter:brightness(1.12)}
.b:focus-visible,.bfill:focus-visible,.dot:focus-visible,.fig:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.tip{position:fixed;z-index:20;pointer-events:none;display:none;background:var(--bg);color:var(--ink);border:1px solid var(--rule);box-shadow:0 4px 14px rgba(0,0,0,.18);padding:8px 10px;font-size:13px;line-height:1.35;max-width:280px}
.tip .tv{font-weight:600;font-size:15px}
.tip .tl{color:var(--muted)}
.tip .tr{display:flex;align-items:baseline;gap:7px}
.tip .tr i{display:inline-block;width:14px;height:3px;border-radius:2px;background:var(--c);transform:translateY(-3px)}
.bars{margin-top:8px;max-width:820px}
.brow{display:grid;grid-template-columns:minmax(120px,170px) minmax(0,1fr);gap:10px;align-items:center;min-height:24px}
.bname{font-size:14px;line-height:1.2}
.brow.hl .bname{font-weight:600}
.btrack{position:relative;height:24px;margin-right:44px}
.btrack.axis{height:18px}
.btrack.axis span{position:absolute;transform:translateX(-50%);font-size:13px;color:var(--muted)}
.btrack.axis span:first-child{transform:none}
.bhead{border-bottom:1px solid var(--ink);margin-bottom:4px}
.bfill{position:absolute;left:0;top:5px;bottom:5px;background:var(--k7);border-radius:0 4px 4px 0}
.brow.us .bfill{background:var(--us)}
.brow.cn .bfill{background:var(--k5)}
.bval{position:absolute;top:50%;transform:translateY(-50%);margin-left:6px;font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
.dot.us,.sw.us{background:var(--us)}.dot.it,.sw.it{background:var(--it)}.dot.mx,.sw.mx{background:var(--mx)}
.dot{cursor:default}
.dot::after{content:"";position:absolute;inset:-6px;border-radius:50%}
.dhead .dv{white-space:nowrap}
.dv{color:var(--ink)}
.fig{outline:none}
.fig .hit{cursor:crosshair}
.findings{counter-reset:f;list-style:none;padding:0;max-width:86ch}
.findings li{counter-increment:f;position:relative;padding-left:34px;margin-bottom:12px}
.findings li::before{content:counter(f);position:absolute;left:0;top:1px;width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--bg);font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center}
b.lead{color:var(--red)}
table.defs td:nth-child(2),table.defs td:nth-child(3){min-width:220px}
@media(max-width:600px){.seg{grid-template-columns:minmax(0,1fr)}.brow{grid-template-columns:minmax(92px,110px) minmax(0,1fr)}
.btrack.axis span:nth-child(even){display:none}
.stack td:first-child::before{display:none}.stack td:first-child{font-weight:600;padding-bottom:4px}
.stack td:first-child small{font-weight:400}}
"""

SCRIPT = """
(() => {
  const tip = document.createElement('div');
  tip.className = 'tip';
  document.body.appendChild(tip);
  const place = (x, y) => {
    tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = Math.max(8, x - w - 14);
    if (top + h > window.innerHeight - 8) top = Math.max(8, y - h - 14);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  };
  const fill = rows => {
    tip.replaceChildren();
    rows.forEach(r => {
      const d = document.createElement('div');
      if (r.c) {
        d.className = 'tr';
        const k = document.createElement('i');
        k.style.setProperty('--c', 'var(' + r.c + ')');
        d.appendChild(k);
      }
      const v = document.createElement('span');
      v.className = 'tv';
      v.textContent = r.v;
      d.appendChild(v);
      if (r.l) {
        const l = document.createElement('span');
        l.className = 'tl';
        l.textContent = (r.c ? ' ' : '') + r.l;
        if (!r.c) l.style.display = 'block';
        d.appendChild(l);
      }
      tip.appendChild(d);
    });
  };
  const hide = () => { tip.style.display = 'none'; };
  document.querySelectorAll('[data-v]').forEach(el => {
    const rows = () => [{v: el.dataset.v, l: el.dataset.l}];
    el.addEventListener('pointermove', ev => { fill(rows()); place(ev.clientX, ev.clientY); });
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); fill(rows()); place(r.left + r.width / 2, r.bottom); });
    el.addEventListener('blur', hide);
  });

  // a share printed inside a block only when it fits
  const fit = () => document.querySelectorAll('.b').forEach(b => {
    const i = b.querySelector('i');
    if (!i) return;
    i.classList.remove('off');
    if (i.offsetWidth > b.clientWidth - 8) i.classList.add('off');
  });
  new ResizeObserver(fit).observe(document.body);

  const pct = v => (Math.round(v * 1000) / 10).toFixed(1) + '%';
  const lineChart = (box, S) => {
    let idx = S.x.length - 1, on = false;
    const m = {l: 42, r: 54, t: 12, b: 28};
    const geo = () => {
      const W = box.clientWidth, H = box.clientHeight;
      return {W, H, X: v => m.l + (v - S.x0) / (S.x1 - S.x0) * (W - m.l - m.r),
              Y: v => m.t + (1 - v / S.ymax) * (H - m.t - m.b)};
    };
    const draw = () => {
      const {W, H, X, Y} = geo();
      if (!W) return;
      let g = '';
      S.yticks.forEach(t => {
        g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--rule)" stroke-width="1"/>`;
        g += `<text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`;
      });
      (W < 520 ? S.xticksNarrow : S.xticks).forEach(t => {
        g += `<text x="${X(t)}" y="${H - 8}" text-anchor="middle">${t}</text>`;
      });
      S.series.forEach(se => {
        const pts = se.v.map((v, j) => v === null ? null : `${X(S.x[j]).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean);
        g += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(${se.c})" stroke-width="${se.w}" stroke-linejoin="round" stroke-linecap="round"/>`;
        if (se.label) {
          const n = se.v.length - 1;
          g += `<text x="${X(S.x[n]) + 7}" y="${Y(se.v[n]) + 4}">${pct(se.v[n])}</text>`;
        }
      });
      if (on) {
        const xx = X(S.x[idx]);
        g += `<line x1="${xx}" x2="${xx}" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" stroke-width="1"/>`;
        S.series.forEach(se => {
          const v = se.v[idx];
          if (v !== null) g += `<circle cx="${xx}" cy="${Y(v)}" r="4.5" fill="var(${se.c})" stroke="var(--bg)" stroke-width="2"/>`;
        });
      }
      g += `<rect class="hit" x="${m.l}" y="${m.t}" width="${Math.max(0, W - m.l - m.r)}" height="${Math.max(0, H - m.t - m.b)}" fill="transparent"/>`;
      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${S.aria}">${g}</svg>`;
    };
    const readout = (x, y) => {
      fill([{v: String(S.x[idx])}].concat(S.series.map(se => ({v: se.v[idx] === null ? 'n/a' : pct(se.v[idx]), l: se.name, c: se.c}))));
      place(x, y);
    };
    const nearest = cx => {
      const {X} = geo();
      let best = 0, bd = Infinity;
      S.x.forEach((v, j) => { const d = Math.abs(X(v) - cx); if (d < bd) { bd = d; best = j; } });
      return best;
    };
    box.addEventListener('pointermove', ev => {
      const r = box.getBoundingClientRect();
      on = true; idx = nearest(ev.clientX - r.left); draw(); readout(ev.clientX, ev.clientY);
    });
    box.addEventListener('pointerleave', () => { on = false; draw(); hide(); });
    const kb = () => { const r = box.getBoundingClientRect(); const {X} = geo(); draw(); readout(r.left + X(S.x[idx]), r.top + 20); };
    box.addEventListener('focus', () => { on = true; kb(); });
    box.addEventListener('blur', () => { on = false; draw(); hide(); });
    box.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        idx = Math.min(S.x.length - 1, Math.max(0, idx + (ev.key === 'ArrowRight' ? 1 : -1)));
        on = true; kb(); ev.preventDefault();
      }
    });
    new ResizeObserver(draw).observe(box);
  };
  const specs = JSON.parse(document.getElementById('series').textContent);
  Object.entries(specs).forEach(([id, S]) => lineChart(document.getElementById(id), S));
})();
"""


def build():
    sp = series()
    body = []
    # numbers used in several places
    d62, d19 = DABOVE(1962), DABOVE(2019)
    peak_y = max(DYEARS, key=DABOVE)
    t62, t19, tpk = DN(1962, "top"), DN(2019, "top"), DN(peak_y, "top")
    r62, r19 = DN(1962, "rich_peasant"), DN(2019, "rich_peasant")
    ts62, ts19 = DN(1962, "top", "share_of_property_income"), DN(2019, "top", "share_of_property_income")
    as62, as19 = DABOVE(1962, "share_of_property_income"), DABOVE(2019, "share_of_property_income")
    nopen62, nopen19 = DTHR(1962, "N_noOO_pen"), DTHR(2019, "N_noOO_pen")
    wpen62, wpen19 = DTHR(1962, "N_noOO"), DTHR(2019, "N_noOO")
    int_pk_y = int(bea.loc[1946:].interest.idxmax())
    int_lo_y = int(bea.loc[2000:].interest.idxmin())
    by = int(bea.index.max())
    us_d4, cn_d4 = O("USA"), O("CHN")
    nbs = {r.category: r.value / 100 for r in china[china.period.astype(str) == "2024"].itertuples()
           if r.measure == "income_share"}
    above21, top21 = S("primary", "ALL_ABOVE_LINE", d=sh22), S("primary", "ALL_TOP", d=sh22)
    nwa65 = prof.loc["nonwork_above", "pct_65plus"]
    ch54_pop = CH(1954, "population", "Former landlords and rich peasants")
    ch54_land = CH(1954, "land", "Former landlords and rich peasants")

    # ------------------------------------------------------------------ header
    body.append(f"""
<header class="band"><div class="wrap">
<div class="tab">Classes, countries and years</div>
<p class="back">A companion to <a href="{e(REPORT_LINK)}">Who Lives From Property in the United States</a>, which
sets out the definitions and data used here.</p>
<div class="top">
<div>
<h1>By Mao's rules, the top of US society is about the size rural China's was in 1950. Below it, the US has wage
workers where China had peasants</h1>
<p class="lede">Mao Zedong's rules for assigning class in China's land reform look at two facts about a family: how
much of its income comes from what he called exploitation (rent, interest, and profit from other people's labour),
and whether it works, and for whom. Applied to the Federal Reserve's 2025 Survey of Consumer Finances,
<b>{K["top"]}</b> of US families live mainly on such income (his capitalists and landlords) and <b>{K["rich"]}</b>
work but take more than 15% of their income from it (his rich peasants): <b>{K["tr"]}</b> together, against
<b>{K["ch_tr"]}</b> of rural households classed as landlords or rich peasants in 1950. Below that line the two
populations differ in kind. In 1950, {K["ch_mp"]} of rural Chinese households were middle or poor peasants farming
land they owned or rented. In the US, {K["work_w"]} of working families live by selling their labour, and
{K["mid_w"]} work their own business without hiring or being hired.</p>
</div>
<div class="figs">
<div class="fig1"><b>{K["tr"]}</b><span>US families living mainly or substantially on property and hired labour,
2024 ({K["tr_lo"]} to {K["tr_hi"]} under other readings of the rules)</span></div>
<div class="fig1"><b>{K["ch_tr"]}</b><span>Rural Chinese households classed landlord or rich peasant, 1950 (official
estimate)</span></div>
<div class="fig1"><b>{K["work_w"]}</b><span>US working families that live by selling their labour; {K["ch_poor"]} of
rural Chinese households were poor peasants or hired labourers</span></div>
</div>
</div>
<div class="chartbox">
<h3>Mao's classes: rural China before land reform, and the United States in 2024</h3>
{class_bars()}
<p class="note">China: official estimate for 1950 (class position in the three years before land reform), from
regional class proportions applied to national farm totals; the source merges poor peasants with hired labourers.
United States: Survey of Consumer Finances 2025, income year 2024. "15% line" is the 1933 rule; "1950 rules" adds the
25% line, the two-hired-workers rule and the rule that salaried employees are workers. "Not working" means no one in
the family works a third of a full-time year; it includes the {K["nwa"]} of families who get 15-50% of their income
from property. Hover or tab to a block for its value; every number is in the tables below.</p>
</div>
</div></header>
""")

    # ------------------------------------------------------------------ findings
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>What the comparisons show</h2>
<ol class="findings">
<li><b>The group living from property is small wherever it is measured the same way.</b> Counting only rent,
interest and dividends, {p(M("USA", 2024, "X1"))} of US households get more than 15% of their income from property,
against {p(M("ITA", 2022, "X1"))} in Italy and {p(M("MEX", 2024, "X1"))} in Mexico. The national totals differ more
({p(us_d4)}, {p(O("ITA"))} and {p(O("MEX"))} of household income before taxes and transfers), because they include
income earned inside pension and insurance funds, and because most property income goes to few households.</li>
<li><b>The definition still decides the answer.</b> Adding the rent that owner-occupiers would otherwise pay for
their own homes moves the US from {p(M("USA", 2024, "X1"))} to {p(M("USA", 2024, "X2"))} and Italy from
{p(M("ITA", 2022, "X1"))} to {p(M("ITA", 2022, "X2"))}. Adding 30% of self-employment income instead gives
{p(M("USA", 2024, "X4"))}, {p(M("ITA", 2022, "X4"))} and {p(M("MEX", 2024, "X4"))}: almost the same in all three.</li>
<li><b>In the US the group has shrunk while its share of property income has grown.</b> In 1962, {p(d62)} of tax
units got more than 15% of their income from rent, interest and company profits, and {p(t62)} got more than half,
taking {p(ts62, 0)} of all such income. By 2019 the figures were {p(d19)} and {p(t19)}, and the second group took
{p(ts19, 0)}.</li>
<li><b>By Mao's categories,</b> {K["top"]} of US families are capitalists or landlords, {K["rich"]} rich peasants,
{K["middle"]} middle peasants, {K["poor"]} poor peasants and {K["worker"]} workers; {K["none"]} do not work, mostly
because they are retired. Applying the 1950 rule that salaried employees belong to the working class cuts the rich
peasants to {K["rich_emp"]}.</li>
<li><b>Against China in 1950, the top is similar and everything below it is different.</b> Landlords and rich
peasants were {K["ch_tr"]} of rural households; capitalists, landlords and rich peasants are {K["tr"]} of US families
({K["tr50"]} by the 1950 rules). But {K["ch_mid"]} of rural Chinese households were middle peasants working their
own land, against {K["middle"]} of US families working their own business without hiring or being hired.</li>
<li><b>Ownership of productive property is at least as concentrated in the US.</b> Landlords and rich peasants held
{K["ch_land"]} of China's farmland by the official estimate (about 20-30% by later research). In the US the top
groups hold {K["us_bp"]} of the business assets and investment property that families own.</li>
<li><b>China today is a society of employees and the self-employed, with little property income.</b> In {ILO_Y},
{p(L("CHN", ILO_Y, "employees"), 0)} of employed people in China were employees and
{p(L("CHN", ILO_Y, "own_account"), 0)} worked on their own account (US: {p(L("USA", ILO_Y, "employees"), 0)} and
{p(L("USA", ILO_Y, "own_account"), 0)}). Property income was {p(cn_d4)} of household income in China's national
accounts ({int(LAST.loc["CHN", "year"])}), against {p(us_d4)} in the US.</li>
</ol>
</div></section>
""")

    # ------------------------------------------------------------------ Mao's categories
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Mao's categories, and three corrections to the labels</h2>
<p>The labels "rich middle class", "well-to-do middle class" and "poor middle class" do not match Mao's scheme in
three ways.</p>
<ol>
<li><b>They are peasant categories, not a middle class.</b> "Rich middle class" is his <i>rich peasant</i>,
"well-to-do middle class" is the <i>well-to-do middle peasant</i>, and "poor middle class" is the <i>poor
peasant</i>. The three-way split resembles his 1926 division of the "petty bourgeoisie" into those with surplus
money or grain, those who are self-supporting, and those whose living standard is falling, but that essay gives no
income percentages. The percentages belong to the 1933 rules for the countryside.</li>
<li><b>Only the top of the ladder is defined by a percentage.</b> The line between rich peasant and well-to-do
middle peasant is 15% of total income (1933), raised to 25% in the 1950 rules, which add that a family whose
exploitation equals two or more long-term hired workers "can generally be regarded" as rich peasants. Above that, the
rules for the countryside and for towns differ. In the countryside, labour separates the landlord from the rich
peasant: a family in which someone does main labour for at least a third of the year is not a landlord, even when
exploitation is "part or most" of its livelihood. The 1950 rules for towns call a person a capitalist when profit from
hired workers or clerks is "the whole or main source of income", with no test of the owner's own labour. The main
reading here applies the town rule to all property income, so any family with more than half its income from
property counts as a capitalist or landlord whether or not it works; the table of readings below also shows the
countryside rule.</li>
<li><b>Middle peasant, poor peasant and worker are not separated by a percentage at all.</b> They are separated by
what the family owns and whether it sells its labour. The middle peasant works its own land and tools and neither
hires nor is hired (beyond small amounts). The poor peasant has too little land or too few tools, and rents land or
sells part of its labour. The worker owns almost nothing and lives by selling labour.</li>
</ol>
<p>"Total income" in Mao's rules is what the family produces itself plus its income from exploitation. Here the
exploitation share is the Mao rule of the main report: interest, dividends, net rent, royalties, trusts, passive
business income and realized capital gains, plus the profit of a business the family runs that employs at least one
hired worker, after paying each working family member a full-time wage, all divided by total income. One year of
income is observed, not Mao's three.</p>
{rules_table()}
</div></section>
""")

    # ------------------------------------------------------------------ US classes
    cf = prof.loc["capitalist_financial"]
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>US families by class: who they are and what they own</h2>
<ul>
<li>The {K["top"]} of families who live mainly on property (standard error {K["top_se"]} points) receive
{K["top_inc"]} of all income and hold {K["top_nw"]} of net worth and {K["top_bp"]} of the business assets and
investment property that families own.</li>
<li>Most of those living mainly on investments are old and do not work: no one works in
{p(cf.work_not_working, 0)} of these families, and {p(cf.pct_65plus, 0)} are headed by someone 65 or older.</li>
<li>{p(prof.loc["rich_peasant", "work_employee"], 0)} of the rich peasants have a job with an employer as their main
work and own no business with hired workers: salaried people with large investment income. The 1950 rules put
anyone whose main livelihood is wages in the working class, however high the wage. Counted that way, rich peasants
are {K["rich_emp"]} of families.</li>
<li>The labels describe a family's relation to work and property, not its standard of living. US middle peasants
(self-employed, no employees) have a median income of {usd(prof.loc["middle", "median_income"])}, below workers'
{usd(prof.loc["worker", "median_income"])}. US poor peasants, usually one partner self-employed and the other
employed, have {usd(prof.loc["poor", "median_income"])}.</li>
<li>{K["nwa"]} of families do not work and get 15-50% of their income from property; {p(nwa65, 0)} of them are
65 or older. Mao's categories have no place for retired savers.</li>
</ul>
{class_table()}
<h3>How much the counts depend on the reading of the rules</h3>
<p>Every number below is a percentage of US families in 2024. The sum of capitalists, landlords and rich peasants runs
from {K["tr_lo"]} to {K["tr_hi"]}. The capitalist and landlord count depends only on which families get more than
half their income from property, so the lines, the labour tests and the hired-worker rule leave it unchanged. It moves
when the measure of income changes (capital gains, the own home, offsets), and when working families are classed by
the countryside rule, which cuts it from {p(S("primary", "ALL_TOP"))} to {p(S("rural_labour_rule", "ALL_TOP"))} by
moving working families into the rich peasants.</p>
{variants_table()}
</div></section>
""")

    # ------------------------------------------------------------------ China
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>China in 1950 and the United States today</h2>
{china_table()}
<p class="note">Chinese categories as published; US categories merged to match (capitalists with landlords,
well-to-do with other middle peasants). Business and investment property = family businesses plus real estate other
than the home. Stock includes shares held through funds and retirement accounts.</p>
<div class="grid2">
<div>
<h3>What the comparison can show</h3>
<ul>
<li><b>The top is of similar size.</b> {K["ch_tr"]} of rural households and {K["ch_tr_p"]} of rural people were
landlords or rich peasants. {K["tr"]} of US families and {K["tr_p"]} of US people are capitalists, landlords or rich
peasants by the 15% line; {K["tr50"]} and {K["tr50_p"]} by the 1950 rules.</li>
<li><b>Ownership is concentrated in both.</b> The official estimate gives Chinese landlords and rich peasants
{K["ch_land"]} of cultivated land; in 1947 Mao put their holdings at "70 to 80 per cent of all the land".
Research using provincial land-reform
records (Long Denggao and He Guoqing, 2018) puts it near 30% in the south and 20% in the north. In the US the top
groups hold {K["us_bp"]} of family-owned business assets and investment property, {K["us_bps"]} including corporate
stock, and {K["us_nw"]} of net worth.</li>
<li><b>The base is different.</b> China had a large class that worked its own means of production:
{K["ch_mid"]} of households were middle peasants. Its US counterpart is {K["middle"]} of families. Most Chinese poor
peasants owned or rented some land; US workers own no business and sell all of their labour.</li>
<li><b>After land reform,</b> former landlords and rich peasants were {p(ch54_pop)} of the rural population
and held {p(ch54_land)} of the land (1954 survey).</li>
</ul>
</div>
<div>
<h3>What it cannot show</h3>
<ul>
<li><b>The Chinese numbers are partly a policy outcome.</b> Land reform ran under a ceiling: in 1948 Mao wrote that
the scope of attack "should generally not exceed about 8 per cent of the rural households or about 10 per cent of the
rural population". Being classed a landlord meant losing land and, in many villages, violence and execution. Work
teams and village meetings assigned classes, so the counts record decisions, not only measurements.</li>
<li><b>They are estimates.</b> The national shares were calculated by applying regional class proportions to 1950
farm totals, and the archive marks them "for internal reference only".</li>
<li><b>The units differ.</b> China counts rural households over three years; the US counts all families, including
the {K["none"]} who do not work, over one year.</li>
<li><b>The assets differ.</b> Land was nearly the whole of productive wealth in the Chinese countryside. US families
also own businesses through shares and pension funds, and much productive capital belongs to pension funds,
foreigners and governments rather than to families.</li>
</ul>
</div>
</div>
<h3>China today</h3>
<p>China's statistics office publishes no counts by these classes. In its 2024 household survey, wages were
{p(nbs["Wages"])} of disposable income per person, net income from own businesses {p(nbs["Net business income"])},
net property income {p(nbs["Net property income"])} (including the rental value of owner-occupied homes) and net
transfers {p(nbs["Net transfer income"])}. Employment status shows the gap in structure most directly:</p>
{ilo_bars()}
<p class="note">ILO modelled estimates (ICSE-93 status in employment). Own-account workers work for themselves and
employ no one, the nearest modern equivalent of the middle peasant. The US counts the owners of incorporated
businesses as employees, which understates its employers and own-account workers.</p>
{details("Employment status for more countries", ilo_table())}
</div></section>
""")

    # ------------------------------------------------------------------ over time
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Over time in the United States</h2>
<p>The Survey of Consumer Finances covers 2021 and 2024 with the same questions: {p(above21)} of families were
above Mao's line in 2021 and {K["above"]} in 2024. The capitalist and landlord share fell from {p(top21)} to
{K["top"]} (standard errors about 0.2 points each), in part because 2021 was a year of unusually large capital
gains. For a longer view, the distributional national accounts of Piketty, Saez and Zucman
divide all national income among tax units (a single adult or a married couple, with dependants, as on a tax return)
for 1962-2019. They record no hours of work and no hired workers, so only part of Mao's test can be applied: property
income here is rent, interest and company profits (paid out or kept by the company), without self-employment income,
capital gains or owner-occupied homes; a unit "works" if its pay reaches a third of a full-time year at the federal
minimum wage.</p>
<div class="grid2">
<div class="chartbox">
<h3>Share of tax units with more than 15% of income from property, 1962-2019</h3>
{line_keys(sp["dinafig"])}
<div class="fig" id="dinafig" tabindex="0" aria-label="{e(sp["dinafig"]["aria"])}. Use the left and right arrow keys to read each year."></div>
<p class="note">Distributional national accounts micro-files (1963 and 1965 are not available). Over 50% is Mao's
capitalist or landlord; 15-50% while working is the rich peasant; the gap between the black line and the other two
is units that do not work.</p>
</div>
<div class="chartbox">
<h3>Rent, interest and dividends as a share of personal income, 1929-{by}</h3>
{line_keys(sp["beafig"])}
<div class="fig" id="beafig" tabindex="0" aria-label="{e(sp["beafig"]["aria"])}. Use the left and right arrow keys to read each year."></div>
<p class="note">Bureau of Economic Analysis, national accounts table 2.1. Personal income here is pay, self-employment
income, rent, interest, dividends and transfers received, before taxes. It includes income earned inside pension
funds and the rental value of owner-occupied homes, net of costs.</p>
</div>
</div>
<p>Property income is the value of what is owned multiplied by what it pays each year. Interest rates rose until 1981
and then fell for four decades: interest was {p(bea.loc[int_pk_y, "interest"])} of personal income in {int_pk_y} and
{p(bea.loc[int_lo_y, "interest"])} in {int_lo_y}. The share of tax units above the line also peaked in {peak_y}, at
{p(DABOVE(peak_y))}, and fell to {p(d19)} in 2019. Falling interest cannot be the whole explanation: by 2019 interest
was back near its 1962 share of personal income ({p(bea.loc[2019, "interest"])} against
{p(bea.loc[1962, "interest"])}), while the count above the line was less than half its 1962 level of {p(d62)}. The
units living mainly on property fell from {p(tpk)} in {peak_y} to {p(t19)}, and working units above the line from
{p(r62)} in 1962 to {p(r19)}.</p>
<p>The fall in numbers is not a fall in the weight of property. In the same accounts, all income from capital
other than owner-occupied housing (including the capital part of self-employment income) was {p(wpen62)} of national
income in 1962 and {p(wpen19)} in 2019. Without the investment income of pension funds, which families cannot spend
until they retire, it was {p(nopen62)} and {p(nopen19)}: pension funds took over a growing part. The property income that families receive directly became more concentrated: units living
mainly on it took {p(ts62, 0)} of it in 1962 and {p(ts19, 0)} in 2019, and units above 15% took {p(as62, 0)} and
{p(as19, 0)}. The national total in personal income, which includes pension funds, is back to
{p(bea.loc[by, "property"])}, close to its 1929 level of {p(bea.loc[1929, "property"])}.</p>
{details("Numbers for both charts", dina_table() + bea_table())}
</div></section>
""")

    # ------------------------------------------------------------------ other countries
    oldest_ita = int(mt[mt.country == "ITA"].year.min())
    body.append(f"""
<section class="band sec"><div class="wrap">
<h2>Other countries</h2>
<p>Surveys of individual households that record property income in enough detail to repeat the US calculation are
public for Italy (the Bank of Italy's Survey on Household Income and Wealth) and Mexico (the national household income
and expenditure survey, ENIGH). Neither records capital gains or the workers a family business hires, so the
comparison uses five definitions that can be computed the same way in all three surveys.</p>
<div class="chartbox">
<h3>Share of households with more than 15% of income from property, five definitions</h3>
{matched_dots()}
<p class="note">US: Survey of Consumer Finances 2025 (income year 2024), before tax. Italy: 2022, after income tax,
with interest and dividends estimated by the Bank of Italy from each household's holdings at average market yields.
Mexico: 2024, incomes as households report them. X3 needs mortgage interest, which the Mexican survey does not record
separately.</p>
</div>
<p>Over time, the Italian share above 15% on the cash definition (X1) was {p(M("ITA", oldest_ita, "X1"))} in
{oldest_ita} and {p(M("ITA", 1998, "X1"))} in 1998, fell to {p(M("ITA", 2004, "X1"))} by 2004, and was
{p(M("ITA", 2022, "X1"))} in 2022. The Bank of Italy calculates interest and dividends from each household's holdings
at average yields rather than asking for them, so this series moves with interest rates as well as with holdings,
and Italian interest rates were far lower after 2000 than in the 1980s and 1990s. Counting homes (X2) the share rose
from {p(M("ITA", oldest_ita, "X2"))} to {p(M("ITA", 2022, "X2"))}.</p>
{details("Numbers by country and survey year", matched_table())}
<h3>Property income in the national accounts, about 40 countries</h3>
<p>National accounts measure the total income of all households in a country, but not how it is divided among them.
The bars show property income received by households (interest, dividends and other company income paid out, rent on
land, and the investment income of pension and insurance funds credited to households) as a share of their income
from work and property before taxes and transfers.</p>
<div class="chartbox">
{oecd_bars()}
<p class="note">OECD national accounts, table 14, households (* households and non-profit institutions together).
Latest year available for each country. Income from work and property = pay of employees + self-employment income +
rental value of homes and other housing surplus + property income received. China records self-employment income as
pay of employees; this leaves the property share unaffected.</p>
</div>
<h3>Over time in the national accounts</h3>
{oecd_time_table()}
<p class="note">Property income received, % of household income from work and property.</p>
{details("All countries: every part of household income", oecd_table())}
</div></section>
""")

    # ------------------------------------------------------------------ limits & method
    body.append(f"""
<section class="band sec"><div class="wrap grid2">
<div>
<h2>Limits of these comparisons</h2>
<ul>
<li><b>Translation.</b> Mao's tests were written for farming families. Here "main labour" is at least 693 hours a
year by the respondent or partner; selling labour is a main job with an employer; hired workers are the people working
in a family business who are not family members; the owner's own wage is set at the median full-time wage. Each choice
is varied in the table of readings above.</li>
<li><b>One year.</b> Mao's rules use three consecutive years. A single year counts families with an unusual year,
such as a large capital gain, as living from property.</li>
<li><b>China 1950.</b> Official estimates, made under a political ceiling, of rural households only. The later
research cited revises the land shares, not the household counts.</li>
<li><b>Italy and Mexico.</b> No capital gains, no profit from hired workers, after-tax Italian incomes, and estimated
Italian interest and dividends. The Mexican 2018 survey could not be downloaded and is left out.</li>
<li><b>National accounts</b> count income households do not receive in cash: returns inside pension and insurance
funds, and in some countries the income owners take out of unincorporated firms that keep separate accounts.</li>
<li><b>Survey coverage.</b> On the cash definition (X1) the surveys find property income equal to
{p(M("USA", 2024, "X1", "K_over_Y"))} of income in the US (2024), {p(M("ITA", 2022, "X1", "K_over_Y"))} in Italy
(2022) and {p(M("MEX", 2024, "X1", "K_over_Y"))} in Mexico (2024); the national accounts give
{p(O("USA", year=2024))}, {p(O("ITA", year=2022))} and {p(O("MEX", year=2024))}. Part of the gap is the
national accounts' wider definition; part is income the surveys miss, above all at the top. This page does not
measure the two parts, and they differ by country, so a gap of a point or two between countries' survey shares is
not reliable evidence of a real difference.</li>
<li><b>ILO status</b> figures are modelled estimates that fill gaps in national labour-force surveys.</li>
<li><b>The 1962-2019 series</b> has no hours, so the labour test uses pay; units with low pay count as not
working.</li>
</ul>
</div>
<div>
<h2>Data and method</h2>
<ul>
<li><b>US classes:</b> Survey of Consumer Finances 2025 and 2022 (Federal Reserve Board), full public data, five
implicates and 999 replicate weights; standard error = √(sampling variance + 1.2 × variance across implicates).</li>
<li><b>China:</b> class table for 1950 in Long Denggao and He Guoqing (2018), <i>Dongnan Xueshu</i> no. 4, reproducing
the 1949-1952 economic archives of the People's Republic; Mao Zedong, "The Present Situation and Our Tasks" (1947) and
1948 speeches on land reform; 1954 farm-household survey as cited by Long and He; National Bureau of Statistics,
household income release for 2024. The rules: Government Administration Council decision of 4 August 1950 on class
status in the countryside, in English translation.</li>
<li><b>US over time:</b> Piketty-Saez-Zucman distributional national accounts micro-files, 1962-2019; BEA national
accounts table 2.1.</li>
<li><b>Other countries:</b> Bank of Italy, Survey on Household Income and Wealth, historical archive 1977-2022
(financial income from 1987); INEGI, ENIGH 2016, 2020, 2022 and 2024, household summary files; OECD national accounts
table 14; ILO modelled estimates of employment by status.</li>
<li><b>Code:</b> mao_classes.py, dina_classes.py, international_macro.py, matched_definitions.py, shiw_analysis.py,
enigh_analysis.py and build_comparison.py in the <code>property-income</code> folder. Every figure on this page is
generated from their output files.</li>
</ul>
</div>
</div></section>
""")

    head = """<title>Class and Property Compared</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap" rel="stylesheet">
<style>""" + BASE_CSS + PAGE_CSS + "</style>\n"
    tail = (f'<script type="application/json" id="series">{json.dumps(sp, separators=(",", ":"))}</script>\n'
            f"<script>{SCRIPT}</script>\n")
    if STANDALONE:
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
