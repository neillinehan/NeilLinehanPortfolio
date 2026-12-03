"""Definitions of property (capital) income and of the matching total income.

Each definition returns K (property income) and Y (total income on the same
concept) for every family-implicate row built by scf_build.py. A definition
always adds an imputed or accrued item to both K and Y, so the share K/Y is
internally consistent.

Layer codes used in labels:
  (a) realized cash property income   (b) realized capital gains
  (c) imputed net rent of owner-occupiers   (d) accrued (unrealized) holding gains
  (e) investment returns accruing inside retirement accounts
"""
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

import params
from scf_build import housing_ratios


@dataclass
class Assumptions:
    year: int = 2024                          # income year (2024 for SCF 2025, 2021 for SCF 2022)
    bus_capital_share: float = 0.30          # PSZ (2018) convention for mixed income
    owner_wage: float = params.MEDIAN_FT_ANNUAL_WAGE_2024
    owner_wage_multiple: float = 1.0          # imputed wage per working family member
    min_hired: int = 1                        # hired workers needed to count as an employer
    gross_rent_scale: float = 1.0             # scales the BEA gross rent-to-value ratio
    rent_value_elasticity: float = 0.0        # >0: rent-to-value falls with home value
    trend_real: dict = field(default_factory=lambda: dict(params.TREND_REAL))
    inflation: float = params.CPI_2024
    actual: dict = field(default_factory=lambda: {
        "housing": params.HOUSE_2024, "equity": params.EQUITY_2024,
        "business": params.BUSINESS_2024, "retirement_total": params.RETIRE_2024})


def base_income(d):
    """Non-property income that every definition shares."""
    transfers = d.ss_pension + d.ui_wc + d.child_support + d.welfare + d.other_income
    return d.wages, transfers


def exploitation_business_income(d, a):
    """Business income attributable to hired labour (Mao/Marx employer rule).

    Families whose actively managed business employs at least one worker
    outside the family count the business profit flowing to them minus an
    imputed wage for each family member working in the business. Owners of
    S and C corporations are assumed to pay themselves wages already (in
    X5702), so no wage is deducted for them. Families without hired
    workers have zero exploitation income: their business income is the
    return to their own labour and own means of production.
    """
    employer = d.hired_workers >= a.min_hired
    wage_already_paid = d.bus_form_largest.isin([3, 4])
    deduction = np.where(wage_already_paid, 0.0,
                         a.owner_wage * a.owner_wage_multiple * d.family_workers_in_bus)
    return np.where(employer, np.maximum(0.0, d.bus_mixed - deduction), 0.0)


def net_imputed_rent(d, a):
    """NIPA-consistent net imputed rent of owner-occupiers.

    gross rent (BEA space rent per dollar of Z.1 market value) minus
    intermediate inputs and depreciation (same ratios) minus the family's
    reported property tax minus its mortgage interest.
    """
    r = housing_ratios(a.year)
    v = d.home_value
    g = r["gross_rent"] * a.gross_rent_scale
    if a.rent_value_elasticity:
        # rent/value = g * (v / v_ref)^(-elasticity), renormalized to the same aggregate
        vref = 350_000.0
        rel = np.where(v > 0, (np.maximum(v, 1) / vref) ** (-a.rent_value_elasticity), 0)
        w = d.wt
        scale = (w * v).sum() / (w * v * rel).sum()
        gross = g * v * rel * scale
    else:
        gross = g * v
    costs = (r["intermediate"] + r["depreciation"]) * v + d.property_tax_reported
    return gross - costs - d.mortgage_interest


def holding_gains(d, rates):
    """Nominal accrued gains on real assets and equities at the given nominal rates."""
    return (rates["housing"] * (d.home_value + d.other_re)
            + rates["equity"] * d.equity_nonret
            + rates["business"] * d.business_equity)


def nominal(real, infl):
    return (1 + real) * (1 + infl) - 1


def for_year(year):
    """Assumptions with the year-specific prices, inflation and wage."""
    y = params.YEAR[year]
    return Assumptions(year=year, owner_wage=y["owner_wage"], inflation=y["cpi"],
                       actual={"housing": y["house"], "equity": y["equity"],
                               "business": y["business"], "retirement_total": y["retire"]})


def compute(d, a=None):
    """Return a dict name -> (K, Y, label, layers)."""
    a = a or Assumptions()
    wages, transfers = base_income(d)
    intdiv = d.interest + d.dividends
    pure = intdiv + d.sche_passive                         # layer (a) without business
    kg = d.kg_realized                                     # layer (b)
    bus = d.bus_mixed
    exploit = exploitation_business_income(d, a)
    nir = net_imputed_rent(d, a)                           # layer (c)
    y_realized = wages + bus + intdiv + d.sche_passive + kg + transfers + d.ret_withdrawals

    trend_nom = {k: nominal(v, a.inflation) for k, v in a.trend_real.items()}
    gains_trend = holding_gains(d, trend_nom)              # layer (d), trend
    gains_2024 = holding_gains(d, a.actual)                # layer (d), 2024 prices
    ret_trend = trend_nom["retirement_total"] * d.retirement_accts   # layer (e)
    ret_2024 = a.actual["retirement_total"] * d.retirement_accts
    nw_real = d.networth - d.vehicles                      # base for inflation loss

    k_bus = a.bus_capital_share * bus
    y_accr = wages + bus + intdiv + d.sche_passive + transfers + nir   # no realized gains, no withdrawals

    defs = {}

    def add(name, k, y, label, layers):
        defs[name] = (np.asarray(k, float), np.asarray(y, float), label, layers)

    add("R1_intdiv", intdiv, y_realized, "Interest and dividends", "a (part)")
    add("R2_pure", pure, y_realized,
        "Interest, dividends, net rent, royalties, trusts, passive business", "a")
    add("R3_pure_kg", pure + kg, y_realized, "R2 + realized capital gains", "a+b")
    add("R4_mao", pure + kg + exploit, y_realized,
        "R3 + profit from hired labour (Mao/Marx employer rule)", "a+b (+employer profit)")
    add("R4_psz", pure + kg + k_bus, y_realized,
        "R3 + 30% of own-business income (PSZ convention)", "a+b (+30% mixed)")
    add("R4_allbus", pure + kg + bus, y_realized,
        "R3 + all own-business income (upper bound)", "a+b (+100% mixed)")
    add("R2_mao_nokg", pure + exploit, y_realized,
        "R2 + profit from hired labour, no capital gains", "a (+employer profit)")
    add("B1_imputed", pure + kg + k_bus + nir, y_realized + nir,
        "R4_psz + net imputed rent of owner-occupiers", "a+b+c")
    # Mao (1933/1950): "total annual income of the whole family" = own production + exploitation
    # income, so own-use housing belongs in the denominator but not in the numerator.
    add("M1_mao_ownuse", pure + kg + exploit, y_realized + nir,
        "R4_mao numerator; own-use housing (net imputed rent) counted in total income only",
        "a+b (+employer profit) / Y+c")
    # 1950 calculation standard: exploitation suffered is offset against exploitation exercised.
    # Only mortgage interest paid is observed, so only it is offset.
    add("M2_mao_offset", pure + kg + exploit - d.mortgage_interest, y_realized + nir,
        "M1 with mortgage interest paid offset against exploitation income",
        "a+b (+employer profit) - mortgage interest / Y+c")
    add("A1_hs_nominal", pure + k_bus + nir + gains_trend + ret_trend,
        y_accr + gains_trend + ret_trend,
        "Haig-Simons, nominal: cash property income + imputed rent + trend accrued gains + retirement accrual",
        "a+c+d+e (nominal, trend)")
    k_a1 = pure + k_bus + nir + gains_trend + ret_trend
    infl_loss = a.inflation * nw_real
    add("A2_hs_real", k_a1 - infl_loss, y_accr + gains_trend + ret_trend - infl_loss,
        "Haig-Simons, real: A1 minus inflation loss on net worth", "a+c+d+e (real, trend)")
    add("A3_hs_2024", pure + k_bus + nir + gains_2024 + ret_2024,
        y_accr + gains_2024 + ret_2024,
        "Haig-Simons, nominal, actual 2024 asset prices", "a+c+d+e (nominal, 2024)")
    return defs
