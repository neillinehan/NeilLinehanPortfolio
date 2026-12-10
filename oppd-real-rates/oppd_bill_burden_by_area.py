"""Electricity bills as a share of household income across OPPD's core service area, by area and year.

What it computes
----------------
The American Community Survey (ACS) asks each sampled household two things this needs:
    ELEP  - "LAST MONTH, what was the cost of electricity for this house?" (dollars)
    HINCP - household income over the past 12 months (dollars)
For each household that pays its own electric bill, the electricity burden is

    burden = 12 * ELEP / HINCP          (annual electricity cost as a share of income)

The script summarizes burden by area and year using the household weights (WGTP). Standard
errors come from the 80 replicate weights, using the Census formula
SE = sqrt(4/80 * sum_r (estimate_r - estimate)^2).

Where
-----
Public-use microdata areas (PUMAs) in Douglas County (00901-00904, the four quadrants of Omaha)
and Sarpy County (00702). OPPD is the retail electric utility in both counties, so these
households' electricity costs are OPPD bills. The rest of OPPD's territory sits in PUMAs that
mix OPPD with other utilities, so it is left out.

Boundaries: the 2000 PUMAs (used 2007-2011) and the 2010 PUMAs (2012-2021) are almost the same
in Douglas and Sarpy (checked tract by tract). The 2020 PUMAs (2022 on) moved most of the old
Northwest into a new Southwest. So 00901 and 00902 are not comparable across 2021-2022.
Douglas County as a whole and Sarpy County as a whole are comparable in every year.

Limits of the data
------------------
* ELEP is one month's bill, multiplied by 12. Households are interviewed throughout the year, so
  area medians average over the seasons. Any one household's burden has seasonal noise in it,
  though. That widens the spread (the 75th and 90th percentiles, and the share above a threshold)
  compared with what a full year of bills would show. Read changes over time in those measures,
  not their levels.
* Answers are what people recall, not meter data, and they run high. The ACS weighted mean
  annual bill in Douglas and Sarpy is 1.2-1.5 times EIA's average OPPD residential bill
  (revenue divided by customers). The script therefore gives two versions. One uses the bills
  as reported. The other multiplies every household's bill, each year, by the factor that makes
  the ACS mean equal the EIA average, as DOE's LEAD tool does. The scaled version assumes
  households over-report by the same proportion everywhere. Comparisons between areas and
  income groups depend less on that assumption than the levels do. The scaling needs the
  output of oppd_real_rates.py, so run that script first.
* Households with zero or negative income are dropped. So are households whose electricity
  is included in rent or that pay nothing.
* No 2020 file: Census did not release standard 2020 1-year ACS data. The 2025 file comes out
  in late 2026.

Run:  python oppd_bill_burden_by_area.py
"""

import io
import zipfile
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache" / "pums"
YEARS = [y for y in range(2007, 2025) if y != 2020]
AREAS = {702: "Sarpy County (Bellevue, Papillion, La Vista)",
         901: "Omaha Northwest", 902: "Omaha Southwest", 903: "Omaha Northeast", 904: "Omaha Southeast"}
GROUPS = {"Douglas County": [901, 902, 903, 904], "Douglas + Sarpy": [702, 901, 902, 903, 904]}
THRESHOLD = 0.06     # a common cutoff for a "high" energy burden (it is usually applied to all home energy)
REPS = [f"WGTP{i}" for i in range(1, 81)]


def load_year(year):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"ne_{year}.zip"
    if not path.exists():
        url = f"https://www2.census.gov/programs-surveys/acs/data/pums/{year}/1-Year/csv_hne.zip"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research script)"})
        path.write_bytes(urllib.request.urlopen(req, timeout=300).read())
    zf = zipfile.ZipFile(path)
    name = next(n for n in zf.namelist() if n.endswith(".csv"))
    keep = {"PUMA", "ELEP", "ELEFP", "HINCP", "ADJINC", "ADJUST", "WGTP", *REPS}
    d = pd.read_csv(zf.open(name), usecols=lambda c: c.upper() in keep)
    d.columns = d.columns.str.upper()                 # 2007-2010 name the replicate weights wgtp1...
    d = d.apply(pd.to_numeric, errors="coerce")       # some years write blanks as spaces
    d = d[d["PUMA"].isin(AREAS)].copy()

    # ELEP codes: through 2017, 1 = included in rent or fee, 2 = no charge or not used, 3+ = dollars.
    # From 2018 the flag ELEFP carries that (3 = a dollar amount is in ELEP).
    pays = d["ELEFP"].eq(3) if "ELEFP" in d else d["ELEP"].ge(3)
    adj = (d["ADJINC"] if "ADJINC" in d else d["ADJUST"]) / 1e6     # puts income in survey-year dollars
    d["income"] = d["HINCP"] * adj
    d["bill"] = 12 * d["ELEP"]
    d = d[pays & d["income"].gt(0) & d["WGTP"].gt(0)].copy()
    d["burden"] = d["bill"] / d["income"]
    d["year"] = year
    return d


def wquantile(x, w, q):
    order = np.argsort(x)
    x, w = np.asarray(x)[order], np.asarray(w)[order]
    cw = np.cumsum(w)
    return x[np.searchsorted(cw, q * cw[-1])]


def stats(d, weight):
    w = d[weight].to_numpy()
    keep = w > 0
    b, w = d["burden"].to_numpy()[keep], w[keep]
    return {"median_burden": wquantile(b, w, 0.5),
            "p75_burden": wquantile(b, w, 0.75),
            "p90_burden": wquantile(b, w, 0.9),
            "share_above_6pct": np.average(b > THRESHOLD, weights=w),
            "median_annual_bill": wquantile(d["bill"].to_numpy()[keep], w, 0.5),
            "mean_annual_bill": np.average(d["bill"].to_numpy()[keep], weights=w),
            "median_income": wquantile(d["income"].to_numpy()[keep], w, 0.5)}


def with_se(d):
    est = stats(d, "WGTP")
    reps = pd.DataFrame([stats(d, r) for r in REPS])
    out = {"households_sampled": len(d), "households_weighted": d["WGTP"].sum(), **est}
    for k in ("median_burden", "share_above_6pct"):
        out[k + "_se"] = np.sqrt(4 / 80 * ((reps[k] - est[k]) ** 2).sum())
    return out


def summarize(data):
    rows = []
    for year, dy in data.groupby("year"):
        for code, name in AREAS.items():
            rows.append({"year": year, "area": name, "puma": code, **with_se(dy[dy.PUMA == code])})
        for name, codes in GROUPS.items():
            rows.append({"year": year, "area": name, "puma": None, **with_se(dy[dy.PUMA.isin(codes)])})
    by_area = pd.DataFrame(rows)
    by_area["boundary_vintage"] = np.select([by_area.year <= 2011, by_area.year <= 2021], ["2000", "2010"], "2020")

    # income quintiles, cut afresh each year over all of Douglas + Sarpy
    rows = []
    for year, dy in data.groupby("year"):
        cuts = [wquantile(dy["income"], dy["WGTP"], q) for q in (0.2, 0.4, 0.6, 0.8)]
        dy = dy.assign(quintile=1 + np.searchsorted(cuts, dy["income"], side="right"))
        for q, dq in dy.groupby("quintile"):
            rows.append({"year": year, "income_quintile": int(q), "income_floor": ([0] + cuts)[q - 1],
                         **with_se(dq)})
    return by_area, pd.DataFrame(rows)


def eia_scale(data):
    """Each year's factor that makes the ACS weighted mean bill (Douglas + Sarpy) equal EIA's average
    OPPD residential bill. The EIA bill comes from oppd_real_rates.py, so run that first."""
    eia = pd.read_csv(HERE / "oppd_residential_bill_share_of_income.csv", index_col="year")["avg_residential_bill"]
    acs = data.groupby("year").apply(lambda d: np.average(d["bill"], weights=d["WGTP"]))
    return (eia.reindex(acs.index) / acs).rename("eia_over_acs")


def main():
    data = pd.concat([load_year(y) for y in YEARS], ignore_index=True)
    scale = eia_scale(data)
    scaled = data.assign(bill=data["bill"] * data["year"].map(scale),
                         burden=data["burden"] * data["year"].map(scale))

    outputs = {}
    for basis, d in (("ACS as reported", data), ("scaled to EIA average OPPD bill", scaled)):
        by_area, by_q = summarize(d)
        for t in (by_area, by_q):
            t.insert(1, "bill_basis", basis)
            t["eia_over_acs"] = t["year"].map(scale)
        outputs[basis] = (by_area, by_q)
    pd.concat([v[0] for v in outputs.values()]).round(5).to_csv(HERE / "oppd_bill_burden_by_area.csv", index=False)
    pd.concat([v[1] for v in outputs.values()]).round(5).to_csv(
        HERE / "oppd_bill_burden_by_income_quintile.csv", index=False)

    print("EIA average OPPD residential bill / ACS mean reported bill (Douglas + Sarpy):")
    print(scale.round(3).to_string())
    pct = lambda s: (100 * s).round(2)
    for basis, (by_area, by_q) in outputs.items():
        t = by_area.pivot(index="year", columns="area", values="median_burden")
        print(f"\nMedian household electricity burden, % of income [{basis}]")
        print(pct(t[list(AREAS.values()) + list(GROUPS)]).to_string())
        t = by_q.pivot(index="year", columns="income_quintile", values="median_burden")
        print(f"\nMedian burden by income quintile, Douglas + Sarpy, % of income [{basis}]")
        print(pct(t).to_string())
    plot(*outputs["scaled to EIA average OPPD bill"])


def plot(by_area, by_q):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(1, 2, figsize=(13, 6.2), dpi=200, sharey=False)

    # left: median burden by area
    ax = axes[0]
    colors = {"Omaha Northeast": "#ec4647", "Omaha Southeast": "#f47230", "Omaha Southwest": "#257de0",
              "Omaha Northwest": "#00b894", AREAS[702]: "#6a4ce2"}
    for name, color in colors.items():
        s = by_area[by_area.area == name].set_index("year")
        for lo, hi in ((2007, 2019), (2021, 2021), (2022, 2030)):        # gaps at 2020 and the 2022 boundary change
            part = s.loc[lo:hi]
            ax.plot(part.index, 100 * part.median_burden, color=color, lw=2, marker="o", ms=3,
                    label=name if lo == 2007 else None)
            ax.fill_between(part.index, 100 * (part.median_burden - 1.96 * part.median_burden_se),
                            100 * (part.median_burden + 1.96 * part.median_burden_se), color=color, alpha=0.08, lw=0)
    ax.axvline(2021.5, color="#999999", lw=0.8, ls="--")
    ax.text(2021.6, ax.get_ylim()[1] * 0.98, "new area\nboundaries", fontsize=7, color="#666666", va="top")
    ax.set_title("Median household: annual electricity cost, % of income", loc="left", fontsize=10)
    ax.legend(frameon=False, fontsize=7.5, loc="upper center", bbox_to_anchor=(0.5, -0.07), ncol=3)

    # right: median burden by income quintile
    ax = axes[1]
    qcolors = ["#ec4647", "#f47230", "#f2a600", "#00b894", "#257de0"]
    qnames = ["Lowest fifth of incomes", "Second fifth", "Middle fifth", "Fourth fifth", "Highest fifth"]
    for q in range(1, 6):
        s = by_q[by_q.income_quintile == q].set_index("year")
        for lo, hi in ((2007, 2019), (2021, 2030)):
            part = s.loc[lo:hi]
            ax.plot(part.index, 100 * part.median_burden, color=qcolors[q - 1], lw=2, marker="o", ms=3,
                    label=qnames[q - 1] if lo == 2007 else None)
    ax.set_title("Median household within each fifth of household income", loc="left", fontsize=10)
    ax.legend(frameon=False, fontsize=7.5, loc="upper center", bbox_to_anchor=(0.5, -0.07), ncol=3)

    for ax in axes:
        for s in ("top", "right"):
            ax.spines[s].set_visible(False)
        ax.grid(axis="y", color="#e5e5e5", lw=0.8)
        ax.tick_params(colors="#666666", labelsize=8)
        ax.set_xlim(2006.5, 2024.5)
        ax.set_ylim(0, None)
        ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}%"))
    fig.suptitle("Electricity cost as a share of household income, OPPD households in Douglas and Sarpy counties, "
                 "2007–2024", x=0.01, ha="left", fontsize=11)
    fig.text(0.01, 0.01,
             "ACS 1-year microdata: last month's electricity cost × 12 ÷ household income; households paying their own bill, "
             "income > 0. Bills scaled each year so the ACS mean equals EIA's\naverage OPPD residential bill "
             "(ACS reports run 20–50% high). Shading: 95% interval from replicate weights. No 2020 data. "
             "One-month bills overstate the spread across households.",
             fontsize=7, color="#666666")
    fig.tight_layout(rect=(0, 0.05, 1, 0.95))
    fig.savefig(HERE / "oppd_bill_burden_by_area.png")


if __name__ == "__main__":
    main()
