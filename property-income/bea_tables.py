"""Extract BEA NIPA table lines from the bulk flat files (NipaDataA.txt, SeriesRegister.txt).

Usage: python bea_tables.py <bea_dir> <table_id> [years...]
       python bea_tables.py <bea_dir> --benchmarks <out_csv> [year]
"""
import sys
import pandas as pd


def load(bea_dir):
    data = pd.read_csv(f"{bea_dir}/NipaDataA.txt", dtype=str)
    data.columns = ["code", "period", "value"]
    data["value"] = pd.to_numeric(data["value"].str.replace(",", ""), errors="coerce")
    reg = pd.read_csv(f"{bea_dir}/SeriesRegister.txt", dtype=str)
    reg.columns = ["code", "label", "metric", "calc", "scale", "tables", "parents"]
    return data, reg


def table(data, reg, table_id, years):
    rows = []
    for _, r in reg.iterrows():
        for tl in str(r["tables"]).split("|"):
            if tl.startswith(table_id + ":"):
                rows.append((int(tl.split(":")[1]), r["code"], r["label"], r["metric"]))
    rows.sort()
    out = []
    sub = data[data["period"].isin([str(y) for y in years])]
    piv = sub.pivot_table(index="code", columns="period", values="value", aggfunc="first")
    for line, code, label, metric in rows:
        vals = piv.loc[code].to_dict() if code in piv.index else {}
        out.append({"line": line, "code": code, "label": label, "metric": metric,
                    **{str(y): vals.get(str(y)) for y in years}})
    return pd.DataFrame(out)


# National-income and personal-income lines used as benchmarks in the report
BENCHMARK_CODES = {
    "A032RC": "National income (T1.12 l.1)",
    "A033RC": "Compensation of employees (T1.12 l.2)",
    "A041RC": "Proprietors' income with IVA and CCAdj (T1.12 l.9)",
    "A048RC": "Rental income of persons with CCAdj (T1.12 l.12)",
    "A051RC": "Corporate profits with IVA and CCAdj (T1.12 l.13)",
    "W255RC": "Net interest and miscellaneous payments (T1.12 l.18)",
    "A065RC": "Personal income (T2.1 l.1)",
    "W210RC": "Personal income receipts on assets (T2.1 l.13)",
    "A064RC": "Personal interest income (T2.1 l.14)",
    "B703RC": "Personal dividend income (T2.1 l.15)",
}


def benchmarks(data, year, out_csv):
    sub = data[(data["period"] == str(year)) & data["code"].isin(BENCHMARK_CODES)]
    out = pd.DataFrame({"code": sub["code"], "label": sub["code"].map(BENCHMARK_CODES),
                        "value_bn": sub["value"] / 1000, "year": year})
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[2] == "--benchmarks":
        d, _ = load(sys.argv[1])
        print(benchmarks(d, int(sys.argv[4]) if len(sys.argv) > 4 else 2024, sys.argv[3]).to_string(index=False))
        sys.exit()
    bea_dir, tid = sys.argv[1], sys.argv[2]
    years = [int(y) for y in sys.argv[3:]] or [2022, 2023, 2024, 2025]
    d, r = load(bea_dir)
    pd.set_option("display.width", 250, "display.max_colwidth", 70, "display.max_rows", 500)
    print(table(d, r, tid, years).to_string(index=False))
