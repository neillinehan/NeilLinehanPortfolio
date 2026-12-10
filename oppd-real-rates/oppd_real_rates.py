"""Real OPPD electricity rates by customer class, 1990 to the latest EIA year.

What it computes
----------------
For each year and customer class, the average price OPPD charged:

    nominal price (cents per kWh) = 100 * revenue (thousand $) / sales (MWh)

That is revenue from retail customers in the class divided by the electricity they
bought. It includes every part of the bill: energy charges, demand charges, fixed
customer charges, and the fuel and purchased-power adjustment. It is not the price on
any one rate schedule.

The real price divides the nominal price by a price index and multiplies it by the index's
value in the latest year. This expresses every year in the latest year's dollars:

    real price_t = nominal price_t * CPI_latest / CPI_t

Sources
-------
* OPPD revenue, sales and customers by class: EIA Form 861, "Sales to Ultimate
  Customers", annual, utility number 14127. https://www.eia.gov/electricity/data/eia861/
* Price index: the Extended Chained CPI-U, the index EPI uses to deflate pay and
  productivity in its productivity-pay gap. It is the Chained CPI-U from 2000, the
  CPI-U-RS for 1978-1999, the CPI-U-X1 for 1967-1977 and the CPI-U before that, all
  linked into one series (EPI's realtalk R package). We read the annual values from the
  prices.csv file in EPI's productivity_pay_gap repository, the same file that
  productivity-pay-gap/productivity_pay_gap.ipynb uses.

Changes in what EIA counts as each class
----------------------------------------
* Through 2002, EIA had separate columns for public street and highway lighting and for
  "other" sales (other public authorities, railroads, interdepartmental). Starting in 2003,
  utilities put those sales in commercial or industrial. In 2001-2002 the file shows
  them in the transportation column. For OPPD they were about 1% of sales. The 2003 step in
  commercial and industrial includes this change. The "All retail" series is not affected.
* Between 2022 and 2023, about 1.3 TWh moved from industrial to commercial. Industrial sales
  fell from 4.33 to 3.07 TWh while commercial rose from 3.80 to 5.38 TWh, and the number of
  industrial customers kept falling. This is a change in how customers are classed, not a
  change in what they use. The EIA files do not say which customers moved. So commercial and
  industrial on their own are not comparable across 2022-2023. The "commercial and
  industrial" series adds the two together, and this change does not affect it.
* Every series is an average over whoever buys in that class that year. When the mix of
  customers changes, the average changes even if no tariff does. After 2022, commercial
  sales grew to about twice their 2022 level. That growth changes the commercial and the
  all-retail averages.

Run:  python oppd_real_rates.py      (downloads about 100 MB of EIA zip files the first time)
"""

import io
import re
import sys
import zipfile
import urllib.request
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"          # downloaded EIA zips (git-ignored)
OPPD_ID = 14127
EIA_PAGE = "https://www.eia.gov/electricity/data/eia861/"
EPI_PRICES = "https://raw.githubusercontent.com/Economic/productivity_pay_gap/main/data_outputs/prices.csv"
CLASSES = ["residential", "commercial", "industrial", "other", "total"]
SERIES = CLASSES + ["comm_ind"]   # comm_ind = commercial + industrial, unaffected by moves between the two


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research script)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def eia_zip_urls():
    """Year -> zip URL for every annual EIA-861 release on the EIA page (final data only)."""
    html = fetch(EIA_PAGE).decode("utf-8", "ignore")
    urls = {}
    for href in set(re.findall(r'href="((?:archive/)?zip/f861[^"]+\.zip)"', html)):
        name = Path(href).stem                      # f86190 ... f86111, f8612012 ... f8612025
        if name.endswith("er"):                     # early-release files are not validated
            continue
        digits = name[4:]
        year = int(digits) if len(digits) == 4 else (1900 + int(digits) if int(digits) >= 90 else 2000 + int(digits))
        urls[year] = EIA_PAGE + href
    return dict(sorted(urls.items()))


def read_zip(year, url):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / Path(url).name
    if not path.exists():
        print(f"  downloading {year}: {url}")
        path.write_bytes(fetch(url))
    return zipfile.ZipFile(path)


def excel_members(zf):
    return [n for n in zf.namelist() if n.lower().endswith((".xls", ".xlsx"))]


def read_member(zf, name, **kw):
    return pd.read_excel(io.BytesIO(zf.read(name)), **kw)


def oppd_1990_1998(zf):
    """1990-1998: one record per utility, with sales by class in up to two state slots.

    Slot columns k = 1..6 are Schedule IV columns B-G: residential, commercial, industrial,
    public street and highway lighting, other, total.
    """
    for name in excel_members(zf):
        df = read_member(zf, name)
        if {"UTILCODE", "UTILNAME", "REV1_1"} <= set(df.columns):  # TYP3 holds extra state slots for utilities in >2 states
            rows = df[pd.to_numeric(df["UTILCODE"], errors="coerce") == OPPD_ID]
            assert len(rows) == 1, f"{name}: {len(rows)} OPPD rows"
            r = rows.iloc[0]
            out = {}
            for var, col in [("revenue_k", "REV"), ("sales_mwh", "MWH"), ("customers", "CONSUM")]:
                v = [sum(float(r.get(f"{col}{s}_{k}", 0) or 0) for s in (1, 2)) for k in range(1, 7)]
                out.update({f"{c}_{var}": x for c, x in zip(
                    ["residential", "commercial", "industrial", "lighting", "oth", "total"], v)})
            for var in ("revenue_k", "sales_mwh", "customers"):
                out[f"other_{var}"] = out.pop(f"lighting_{var}") + out.pop(f"oth_{var}")
            return out
    raise ValueError("no record type 1 file found")


def oppd_1999_on(zf, year):
    """1999 onward: one row per utility, state and part. The class blocks are (revenue, sales, customers)."""
    if year >= 2012:
        names = [n for n in excel_members(zf) if re.search(r"Sales_Ult_Cust_\d{4}\.xlsx?$", n)]
        sheet = "States"
    else:
        names = [n for n in excel_members(zf) if re.search(r"(^|/)file2[^/]*\.xls$", n, re.I)]
        sheet = 0
    assert len(names) == 1, f"{year}: sales files {names}"
    df = read_member(zf, names[0], sheet_name=sheet, header=None)
    head = df.head(3).fillna("").astype(str)

    # the first class column is the first header cell starting with "res" (RESREV, Res Revenue, RESIDENTIAL)
    start = min(j for j in range(df.shape[1]) for i in range(3) if head.iat[i, j].strip().lower().startswith("res"))
    id_col = 0 if start == 3 else 1
    blocks = (df.shape[1] - start) // 3      # 6 blocks in 1999-2000, 5 from 2001
    labels = (["residential", "commercial", "industrial", "lighting", "oth", "total"] if blocks == 6
              else ["residential", "commercial", "industrial", "other", "total"])

    rows = df[pd.to_numeric(df[id_col], errors="coerce") == OPPD_ID]
    assert len(rows) == 1, f"{year}: {len(rows)} OPPD rows"
    vals = pd.to_numeric(rows.iloc[0, start:start + 3 * blocks], errors="coerce").fillna(0).to_numpy()
    out = {}
    for b, lab in enumerate(labels):
        for v, var in enumerate(("revenue_k", "sales_mwh", "customers")):
            out[f"{lab}_{var}"] = vals[3 * b + v]
    if blocks == 6:
        for var in ("revenue_k", "sales_mwh", "customers"):
            out[f"other_{var}"] = out.pop(f"lighting_{var}") + out.pop(f"oth_{var}")
    return out


def build_oppd():
    records = []
    for year, url in eia_zip_urls().items():
        zf = read_zip(year, url)
        rec = oppd_1990_1998(zf) if year <= 1998 else oppd_1999_on(zf, year)
        rec["year"] = year
        records.append(rec)
    df = pd.DataFrame(records).set_index("year").sort_index()
    # the class columns must add up to EIA's total
    for var in ("revenue_k", "sales_mwh"):
        parts = df[[f"{c}_{var}" for c in CLASSES if c != "total"]].sum(axis=1)
        gap = (parts - df[f"total_{var}"]).abs() / df[f"total_{var}"]
        assert (gap < 0.001).all(), f"{var} classes do not sum to total:\n{gap[gap >= 0.001]}"
    return df


def build_cpi():
    p = pd.read_csv(io.BytesIO(fetch(EPI_PRICES)))
    return p[p.frequency == "annual"].set_index("year")["c_cpi_u"].rename("c_cpi_u_extended")


def main():
    oppd = build_oppd()
    cpi = build_cpi()
    base_year = int(min(oppd.index.max(), cpi.index.max()))
    df = oppd.join(cpi, how="left")
    df = df[df.index <= base_year]
    df["cpi_to_base"] = cpi.loc[base_year] / df["c_cpi_u_extended"]

    for var in ("revenue_k", "sales_mwh", "customers"):
        df[f"comm_ind_{var}"] = df[f"commercial_{var}"] + df[f"industrial_{var}"]
    for c in SERIES:
        rev, mwh = df[f"{c}_revenue_k"], df[f"{c}_sales_mwh"]
        df[f"{c}_nominal_cents_kwh"] = (100 * rev / mwh).where(mwh > 0)
        df[f"{c}_real_cents_kwh"] = df[f"{c}_nominal_cents_kwh"] * df["cpi_to_base"]
        df[f"{c}_real_index_1990"] = 100 * df[f"{c}_real_cents_kwh"] / df.loc[df.index.min(), f"{c}_real_cents_kwh"]

    # "other" (lighting and public authorities) is a separate class only through 2002
    for col in [c for c in df.columns if c.startswith("other_")]:
        df.loc[df.index >= 2003, col] = pd.NA

    df.round(4).to_csv(HERE / "oppd_rates_by_class.csv")

    summary = df[[f"{c}_{k}" for c in ["residential", "commercial", "industrial", "comm_ind", "total"]
                  for k in ("nominal_cents_kwh", "real_cents_kwh")]].round(2)
    summary.columns = [c.replace("_cents_kwh", "") for c in summary.columns]
    print(f"cents per kWh; real = {base_year} dollars, Extended Chained CPI-U (EPI)")
    print(summary.to_string())
    plot(df, base_year)
    affordability(df)


def spread(values, gap):
    """End-of-line label positions: the same order as the values, at least `gap` apart."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    pos = [None] * len(values)
    last = -float("inf")
    for i in order:
        pos[i] = max(values[i], last + gap)
        last = pos[i]
    return pos


def plot(df, base_year):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    series = [("residential", "Residential", "#257de0"),
              ("commercial", "Commercial", "#f47230"),
              ("industrial", "Industrial", "#00b894"),
              ("comm_ind", "Commercial + industrial", "#6a4ce2"),
              ("total", "All retail customers", "#191919")]
    fig, ax = plt.subplots(figsize=(9, 5.4), dpi=200)
    ends = [df[f"{key}_real_cents_kwh"].iloc[-1] for key, _, _ in series]
    for (key, label, color), ypos in zip(series, spread(ends, 0.45)):
        y = df[f"{key}_real_cents_kwh"]
        ax.plot(df.index, y, color=color, lw=2, ls=":" if key == "comm_ind" else "--" if key == "total" else "-", label=label)
        ax.annotate(f"{label}  {y.iloc[-1]:.1f}¢", (df.index[-1], ypos), xytext=(6, 0),
                    textcoords="offset points", va="center", fontsize=8.5, color="#191919")
    ax.set_xlim(df.index.min(), df.index.max() + 7)
    ax.set_ylim(0, None)
    ax.set_ylabel(f"cents per kWh, {base_year} dollars", color="#666666")
    ax.set_title(f"OPPD average revenue per kWh by customer class, {df.index.min()}–{base_year}, "
                 "inflation-adjusted", loc="left", fontsize=11)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.grid(axis="y", color="#e5e5e5", lw=0.8)
    ax.tick_params(colors="#666666")
    ax.legend(frameon=False, fontsize=8.5, loc="lower left")
    fig.text(0.01, 0.01,
             "Revenue ÷ kWh sold by class (EIA Form 861, utility 14127), deflated by the Extended Chained CPI-U "
             "used in EPI's productivity-pay gap.\n2003: street lighting and public authorities folded into "
             "commercial/industrial. 2023: ~1.3 TWh reclassified from industrial to commercial.",
             fontsize=7, color="#666666")
    fig.tight_layout(rect=(0, 0.06, 1, 1))
    fig.savefig(HERE / "oppd_real_rates.png")


# ── Electricity bills as a share of income ─────────────────────────────────────────────
# The ratios are unitless: dollars of bill per dollar of income in the same year. Prices cancel
# out, so no CPI is needed. Douglas County (Omaha) is where most of OPPD's customers live.
INCOME_SERIES = {
    "MHINE31055A052NCEN": "douglas_median_hh_income",   # Census SAIPE; 1989, 1993, 1995, 1997 on
    "MEHOINUSNEA646N": "nebraska_median_hh_income",     # Census CPS ASEC; small state sample, noisy
    "PCPI31055": "douglas_per_capita_personal_income",  # BEA; mean income per resident
}


def fred_csv(series_id):
    raw = pd.read_csv(io.BytesIO(fetch(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}")))
    s = pd.to_numeric(raw.iloc[:, 1], errors="coerce")
    s.index = pd.to_datetime(raw.iloc[:, 0]).dt.year
    return s


def affordability(rates):
    df = pd.DataFrame(index=rates.index)
    df["residential_customers"] = rates["residential_customers"]
    # average annual bill per residential customer (one customer is roughly one dwelling, so one household)
    df["avg_residential_bill"] = 1000 * rates["residential_revenue_k"] / rates["residential_customers"]
    df["avg_residential_kwh"] = 1000 * rates["residential_sales_mwh"] / rates["residential_customers"]
    for sid, name in INCOME_SERIES.items():
        df[name] = fred_csv(sid).reindex(df.index)

    # SAIPE has no estimates for 1990-92, 1994 and 1996. Fill them by interpolating linearly in
    # logs, which means a constant growth rate between the years on either side. No year after
    # the last estimate is filled.
    col = "douglas_median_hh_income"
    s = fred_csv("MHINE31055A052NCEN").dropna()
    years = range(s.index.min(), s.index.max() + 1)
    filled = (s.reindex(years).pipe(lambda x: x.apply("log")).interpolate().pipe(lambda x: x.apply("exp")))
    df[col + "_interpolated"] = ~df.index.isin(s.index) & df.index.isin(list(years))
    df[col] = filled.reindex(df.index)

    df["bill_pct_douglas_median_hh_income"] = 100 * df["avg_residential_bill"] / df["douglas_median_hh_income"]
    df["bill_pct_nebraska_median_hh_income"] = 100 * df["avg_residential_bill"] / df["nebraska_median_hh_income"]
    df["bill_pct_douglas_per_capita_income"] = 100 * df["avg_residential_bill"] / df["douglas_per_capita_personal_income"]
    df.round(4).to_csv(HERE / "oppd_residential_bill_share_of_income.csv")

    show = df[["avg_residential_bill", "avg_residential_kwh", "bill_pct_douglas_median_hh_income",
               "bill_pct_nebraska_median_hh_income", "bill_pct_douglas_per_capita_income"]].round(2)
    show.columns = ["bill $", "kWh", "% Douglas median HH", "% NE median HH", "% Douglas per-capita"]
    print("\nAverage annual OPPD residential bill as a share of income")
    print(show.to_string())
    plot_affordability(df)


def plot_affordability(df):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    series = [("bill_pct_douglas_per_capita_income", "Per-capita personal income (mean, per resident)", "#f47230", "-"),
              ("bill_pct_douglas_median_hh_income", "Median household income", "#257de0", "-")]
    fig, ax = plt.subplots(figsize=(9, 5.4), dpi=200)
    ends = [df[key].dropna().iloc[-1] for key, *_ in series]
    for (key, label, color, ls), ypos in zip(series, spread(ends, 0.09)):
        y = df[key].dropna()
        ax.plot(y.index, y, color=color, lw=2, ls=ls, label=label)
        ax.annotate(f"{y.iloc[-1]:.2f}% ({y.index[-1]})", (y.index[-1], ypos), xytext=(6, 0),
                    textcoords="offset points", va="center", fontsize=8.5, color="#191919")
    interp = df.index[df["douglas_median_hh_income_interpolated"]]
    ax.scatter(interp, df.loc[interp, "bill_pct_douglas_median_hh_income"], s=18, facecolor="white",
               edgecolor="#257de0", zorder=3, label="Median income interpolated (no Census estimate)")
    ax.set_xlim(df.index.min(), df.index.max() + 4)
    ax.set_ylim(0, None)
    ax.set_ylabel("average annual residential bill, % of income", color="#666666")
    ax.set_title(f"Average OPPD residential bill as a share of Douglas County income, "
                 f"{df.index.min()}–{df.index.max()}", loc="left", fontsize=11)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.grid(axis="y", color="#e5e5e5", lw=0.8)
    ax.tick_params(colors="#666666")
    ax.legend(frameon=False, fontsize=8.5, loc="lower left")
    fig.text(0.01, 0.01,
             "Bill = OPPD residential revenue ÷ residential customers (EIA Form 861). Median household income: Census SAIPE. "
             "Per-capita personal\nincome: BEA; it counts benefits, transfers and imputed rent, and compares a household's "
             "bill with one resident's income, so its level is not a household burden.",
             fontsize=7, color="#666666")
    fig.tight_layout(rect=(0, 0.06, 1, 1))
    fig.savefig(HERE / "oppd_residential_bill_share_of_income.png")


if __name__ == "__main__":
    sys.exit(main())
