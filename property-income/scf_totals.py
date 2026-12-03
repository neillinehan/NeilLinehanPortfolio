"""Weighted SCF totals, used to check the survey against national benchmarks.

Each implicate is a complete copy of the population, so a total is the
weighted sum over all records divided by the number of implicates.

Usage: python scf_totals.py <family.parquet> <out_csv>
"""
import sys

import pandas as pd

ITEMS = {
    "wages": "Wages and salaries",
    "interest": "Taxable interest",
    "taxexempt_interest": "Tax-exempt interest",
    "dividends": "Dividends",
    "kg_realized": "Realized capital gains (net)",
    "sche": "Net rent, royalties, trusts, partnerships, S corporations (Schedule E)",
    "sche_active": "  of which from businesses the family manages",
    "sche_passive": "  of which passive (rent, royalties, trusts, other investments)",
    "schc_f": "Sole proprietorship and farm income (Schedules C and F)",
    "ss_pension": "Social Security and pensions",
    "ret_withdrawals": "Withdrawals from retirement accounts",
    "home_value": "Value of owner-occupied homes",
    "home_debt": "Debt secured by owner-occupied homes",
    "mortgage_interest": "Mortgage interest on owner-occupied homes (estimated)",
    "property_tax_reported": "Property tax on owner-occupied homes",
    "other_re": "Other real estate, net of its debt",
    "business_equity": "Business equity",
    "retirement_accts": "Retirement accounts",
    "equity_nonret": "Stocks and funds outside retirement accounts",
    "networth": "Net worth",
}


def main(fam_path, out_csv):
    fam = pd.read_parquet(fam_path)
    n_imp = fam.implicate.nunique()
    w = fam.wt
    rows = [{"item": c, "label": lab, "value": (w * fam[c]).sum() / n_imp / 1e9, "unit": "$bn"}
            for c, lab in ITEMS.items()]
    total_w = w.sum()
    hired = fam.hired_workers.where(fam.active_business > 0, 0)
    rows += [
        {"item": "families", "label": "Families", "value": total_w / n_imp / 1e6, "unit": "m"},
        {"item": "persons", "label": "Persons in families", "value": (w * fam.persons).sum() / n_imp / 1e6,
         "unit": "m"},
        {"item": "owner_share", "label": "Share of families owning their home",
         "value": (w * (fam.home_value > 0)).sum() / total_w, "unit": "share"},
        {"item": "employer_1plus", "label": "Share of families employing 1+ hired workers",
         "value": (w * (hired >= 1)).sum() / total_w, "unit": "share"},
        {"item": "employer_2plus", "label": "Share of families employing 2+ hired workers",
         "value": (w * (hired >= 2)).sum() / total_w, "unit": "share"},
        {"item": "employer_10plus", "label": "Share of families employing 10+ hired workers",
         "value": (w * (hired >= 10)).sum() / total_w, "unit": "share"},
    ]
    out = pd.DataFrame(rows)
    out.to_csv(out_csv, index=False)
    return out


if __name__ == "__main__":
    print(main(sys.argv[1], sys.argv[2]).to_string())
