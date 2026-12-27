import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

// 3-28: the finances chart names its series, and an empty year keeps its layout.

const data = vi.hoisted(() => ({ operating: [] as unknown[], tooltips: [] as { formatter: (v: number, n: string, e: unknown) => unknown }[] }));
vi.mock("recharts", () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const None = () => null;
  return {
    ResponsiveContainer: Box, BarChart: Box, PieChart: Box, Pie: Box,
    Bar: None, XAxis: None, YAxis: None, CartesianGrid: None, Cell: None,
    Tooltip: (p: { formatter: (v: number, n: string, e: unknown) => unknown }) => { data.tooltips.push(p); return null; },
  };
});
vi.mock("../db/hooks/useFinance", () => ({
  usePLData: () => ({ data: { revenue: 0, invoice_revenue: 0, other_income: 0, operating_expenses: data.operating, social_charge_categories: [], total_operating: 0, operating_net: 0, social_charges: 0, net_result: 0 } }),
  useMonthlyData: () => ({ data: [{ revenue: 1, expenses: 2 }] }),
}));
vi.mock("../db/hooks/useInvoices", () => ({ useInvoices: () => ({ data: [{ id: 1, invoice_date: "2020-01-01", status: "paid" }] }) }));
vi.mock("../db/hooks/useExpenses", () => ({ useExpenses: () => ({ data: [] }) }));
vi.mock("../db/hooks/useIncome", () => ({ useIncomes: () => ({ data: [] }) }));
vi.mock("../db/hooks/useClients", () => ({ useClients: () => ({ data: [] }) }));
vi.mock("../db/hooks/useBusinessProfile", () => ({ useBusinessProfile: () => ({ data: undefined }) }));

import { FinancesPage } from "../pages/FinancesPage";
import { useAppStore } from "../stores/app-store";
import { uiLabels } from "../i18n/ui";

const t = uiLabels.EN;
const rent = { category_code: "LO", name_fr: "Loyer", name_en: "Rent", total: 100 };
const show = () => render(<MemoryRouter><FinancesPage /></MemoryRouter>);
beforeEach(() => { data.operating = [rent]; data.tooltips = []; useAppStore.setState({ language: "EN" }); });
afterEach(cleanup);

describe("finances chart", () => {
  it("has a legend beside its title", () => {
    show();
    const header = screen.getByRole("heading", { name: t.revenue_vs_expenses }).parentElement!;
    expect(within(header).getByText(t.revenue_label)).toBeInTheDocument();
    expect(within(header).getByText(t.expenses_label)).toBeInTheDocument();
  });

  it("names each amount in the tooltip", () => {
    show();
    expect(data.tooltips[0].formatter(12, t.revenue_label, {})).toEqual([expect.stringContaining("12.00"), t.revenue_label]);
  });

  it("writes the categories in the app's language", () => {
    show();
    expect(screen.getByText("LO - Rent")).toBeInTheDocument();
    cleanup();
    useAppStore.setState({ language: "FR" });
    show();
    expect(screen.getByText("LO - Loyer")).toBeInTheDocument();
  });

  it("keeps the breakdown card in a year without expenses", () => {
    data.operating = [];
    show();
    expect(screen.getByRole("heading", { name: t.expense_breakdown })).toBeInTheDocument();
    expect(screen.getByText(t.no_expenses_in_year.replace("{year}", String(new Date().getFullYear())))).toBeInTheDocument();
  });
});
