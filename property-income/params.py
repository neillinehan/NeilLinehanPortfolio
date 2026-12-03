"""Calibration parameters for the property-income analysis.

Every number here is taken from a named primary source (see SOURCES) or is an
explicit assumption that the sensitivity analysis varies. Income refers to
calendar year 2024, the reference year of the 2025 Survey of Consumer Finances.
"""

# ---------------------------------------------------------------------------
# Owner-occupied housing account, 2024 (BEA NIPA, $ millions)
# ---------------------------------------------------------------------------
BEA_2024 = {
    # Table 7.4.5, line 3: imputed rental of owner-occupied nonfarm housing
    "owner_space_rent": 2_383_327,
    # Table 7.4.5, line 9: gross housing value added, owner-occupied
    "owner_gva": 2_108_048,
    # Table 7.11, line 16: monetary interest paid on owner-occupied housing
    "owner_mortgage_interest": 477_232,
    # Table 7.9, line 9: rental income of persons, owner-occupied nonfarm (with CCAdj)
    "owner_net_rent": 834_817,
    # Table 7.9, line 1: rental income of persons with CCAdj (all)
    "rental_income_persons": 1_067_564,
    # Table 7.5, line 19 (B2607C): consumption of fixed capital, owner-occupied housing
    "owner_cfc": 629_512,
    # Table 7.11, line 88 (W307RC): imputed interest paid on owner-occupied housing
    # (FISIM on mortgages; BEA moves it from interest to intermediate consumption)
    "owner_fisim": 86_254,
    # Table 7.11, line 104 (W318RC): net interest, owner-occupied housing
    "owner_net_interest": 388_803,
}

# Financial Accounts of the United States (Z.1), table B.101.h / S.14,
# households' owner-occupied real estate at market value ($ millions)
Z1_OWNER_RE = {"2023": 44_742_853, "2024": 46_891_453}

# ---------------------------------------------------------------------------
# Prices and returns
# ---------------------------------------------------------------------------
CPI_2024 = 0.0295          # CPI-U annual average 2024 / 2023 (BLS via FRED CPIAUCNS)
HOUSE_2024 = 0.045         # 2024 house-price change: midpoint of Case-Shiller national
                           # Dec/Dec (4.0%) and FHFA all-transactions Q4/Q4 (5.4%)
EQUITY_2024 = 0.233        # S&P 500 price change, end-2023 to end-2024 (FRED SP500)
RETIRE_2024 = 0.15         # assumption: 2024 total return on a ~65/35 retirement portfolio
BUSINESS_2024 = 0.045      # assumption: private business equity revalued like real estate

# Long-run ("trend") real appreciation rates used for the accrual definitions
TREND_REAL = {
    "housing": 0.014,      # FHFA all-transactions HPI deflated by CPI, 1975Q4-2024Q4: 1.35%/yr;
                           # Case-Shiller national 1987-2024: 1.54%/yr
    "equity": 0.030,       # Shiller S&P composite real price growth: 1871-2024 2.6%/yr,
                           # 1926-2024 3.3%/yr (1950-2024 4.4%/yr is the high variant)
    "business": 0.014,     # assumption: same as real estate
    "retirement_total": 0.040,  # assumption: real total return on retirement accounts
}

# Median usual weekly earnings, full-time wage and salary workers, 2024
# (BLS CPS, FRED LES1252881500Q, mean of four quarters = $1,159.5) x 52
MEDIAN_FT_ANNUAL_WAGE_2024 = 1159.5 * 52

# Gross rent and cost ratios applied to SCF home values are computed in
# scf_build.housing_ratios() from the numbers above.

SOURCES = {
    "BEA NIPA": "apps.bea.gov/national/Release/TXT/NipaDataA.txt (Tables 7.4.5, 7.5, 7.9, 7.11)",
    "Z.1": "federalreserve.gov/releases/z1 (S.14 household balance sheet, LM155035015)",
    "FRED": "CPIAUCNS, USSTHPI, CSUSHPINSA, SP500, LES1252881500Q",
    "Shiller": "shillerdata.com ie_data.xls",
}

# ---------------------------------------------------------------------------
# Year-specific values, so the same code can run on the 2022 SCF (income 2021)
# ---------------------------------------------------------------------------
YEAR = {
    2024: {
        "bea": BEA_2024,
        "z1_owner_re": (Z1_OWNER_RE["2023"], Z1_OWNER_RE["2024"]),
        "cpi": CPI_2024, "house": HOUSE_2024, "equity": EQUITY_2024,
        "retire": RETIRE_2024, "business": BUSINESS_2024,
        "owner_wage": MEDIAN_FT_ANNUAL_WAGE_2024, "mortgage_rate": 0.039,
    },
    2021: {
        "bea": {"owner_space_rent": 1_869_405, "owner_gva": 1_605_897, "owner_mortgage_interest": 358_907,
                "owner_net_rent": 599_952, "owner_cfc": 516_354, "owner_fisim": 70_630},
        "z1_owner_re": (32_257_641, 39_128_668),
        "cpi": 0.0470,      # CPI-U annual average 2021 / 2020
        "house": 0.185,     # Case-Shiller national Dec/Dec 18.9%, FHFA Q4/Q4 18.0%
        "equity": 0.269,    # S&P 500 price change 2021
        "retire": 0.17,     # assumption, ~65/35 portfolio in 2021
        "business": 0.185,  # assumption: like real estate
        "owner_wage": 997.5 * 52,  # BLS median weekly earnings, full-time, 2021 average
        "mortgage_rate": 0.036,
    },
}
