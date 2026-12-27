import { formatMoney } from "../lib/money";
import { useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { createElement } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile, mkdir, copyFile } from "@tauri-apps/plugin-fs";
import { notify } from "../lib/notify";
import { usePLData, useMonthlyData } from "../db/hooks/useFinance";
import { useInvoices } from "../db/hooks/useInvoices";
import { useExpenses } from "../db/hooks/useExpenses";
import { useClients } from "../db/hooks/useClients";
import { useBusinessProfile } from "../db/hooks/useBusinessProfile";
import { useAppStore } from "../stores/app-store";
import { useT } from "../i18n/useT";
import { ICONS, PageHeader, QueryError, DetailSkeleton, Button, Card, EmptyState, Select, SectionLabel, Callout, CARD_GAP } from "../components/ui";
import { useNavigate } from "react-router-dom";
import { useChartTheme } from "../hooks/useChartTheme";
import { getTagColor } from "../lib/tagColors";
import { useIncomes } from "../db/hooks/useIncome";
import { documentPdfStem, safeFileName, uniqueFileName } from "../lib/pdfFilename";
import type { Invoice } from "../types/invoice";
import { getMonthlyData } from "../db/queries/finance";
import { missingChfEquivalent } from "../lib/chfEquivalent";
import { logError } from "../lib/log";
import { categoryName } from "../lib/categoryName";
import { shortMonthNames } from "../lib/monthNames";

/** The export's PDF code, loaded on first use so @react-pdf stays out of the main chunk. */
async function loadExportPdfs() {
  const [{ pdf }, { buildInvoicePdf }, { PLPDF }, { InvoicesListPDF }, { ExpensesListPDF }, { IncomeListPDF }] =
    await Promise.all([
      import("@react-pdf/renderer"),
      import("../lib/documentPdf"),
      import("../components/finance/PLPDF"),
      import("../components/finance/InvoicesListPDF"),
      import("../components/finance/ExpensesListPDF"),
      import("../components/finance/IncomeListPDF"),
    ]);
  return { pdf, buildInvoicePdf, PLPDF, InvoicesListPDF, ExpensesListPDF, IncomeListPDF };
}

/** An invoice's file name in the export, the same as every other export's (an
 * invoice paid before it was numbered gets the draft name, not DRAFT-<uuid>). */
const invoiceStem = (inv: Invoice, clientName: string) =>
  documentPdfStem(
    "invoice",
    { reference: inv.reference, status: inv.status, language: inv.language, date: inv.invoice_date },
    clientName,
  ).replace(/_$/, "");

/** Let the window repaint (progress toast, spinner) between CPU-bound renders. */
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Pie-chart fill for a category: its tag colour, a CSS variable (Recharts passes it to SVG fill). */
function getPieColor(categoryName: string): string {
  return getTagColor(categoryName).text;
}

export function FinancesPage() {
  const t = useT();
  const [year, setYear] = useState(new Date().getFullYear());
  const navigate = useNavigate();
  const plQuery = usePLData(year);
  const { data: pl } = plQuery;
  const { data: monthly } = useMonthlyData(year);
  const { data: invoices } = useInvoices();
  const { data: expenses } = useExpenses();
  const { data: incomes } = useIncomes();
  const { data: clients } = useClients();
  const { data: profile } = useBusinessProfile();
  const chart = useChartTheme();
  const exportLang = useAppStore((s) => s.exportLanguage);
  const lang = useAppStore((s) => s.language);
  const months = shortMonthNames(lang);
  const [exporting, setExporting] = useState(false);

  const exportForTrustee = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const basePath = await save({
        title: t.trustee_export_title.replace("{year}", String(year)),
        defaultPath: `Comptabilite_${year}`,
      });
      if (!basePath) return;
      const { pdf, buildInvoicePdf, PLPDF, InvoicesListPDF, ExpensesListPDF, IncomeListPDF } = await loadExportPdfs();

      await mkdir(basePath, { recursive: true });
      await mkdir(`${basePath}/factures`, { recursive: true });
      await mkdir(`${basePath}/factures/justificatifs`, { recursive: true });
      await mkdir(`${basePath}/depenses`, { recursive: true });
      await mkdir(`${basePath}/depenses/justificatifs`, { recursive: true });
      await mkdir(`${basePath}/revenus`, { recursive: true });
      await mkdir(`${basePath}/revenus/justificatifs`, { recursive: true });

      // Export P&L as PDF
      if (pl && profile) {
        const monthlyData = await getMonthlyData(year);
        const plDoc = createElement(PLPDF, { year, pl, monthly: monthlyData, profile, lang: exportLang });
        const plBlob = await pdf(plDoc as never).toBlob();
        const plBytes = new Uint8Array(await plBlob.arrayBuffer());
        await writeFile(`${basePath}/${safeFileName(`${profile.owner_name.toUpperCase()} - ${year} - Comptabilite`)}.pdf`, plBytes);
      }

      // Export invoices list PDF + individual invoice PDFs. Drafts are not
      // bookkeeping records — exclude them; cancelled invoices keep their
      // real reference and stay listed so the numbered sequence is complete.
      const yearInvoices =
        invoices?.filter((inv) => inv.invoice_date.startsWith(String(year)) && inv.status !== "draft") ?? [];
      const clientNames: Record<string, string> = {};
      for (const c of clients ?? []) clientNames[c.id] = c.name;

      if (profile) {
        // Invoices summary PDF
        const invListDoc = createElement(InvoicesListPDF, { year, invoices: yearInvoices, clientNames, profile, lang: exportLang });
        const invListBlob = await pdf(invListDoc as never).toBlob();
        await writeFile(`${basePath}/factures/factures_${year}.pdf`, new Uint8Array(await invListBlob.arrayBuffer()));
      }

      // Individual invoice PDFs. The PDF stored when the invoice left draft
      // is copied as is, so the trustee gets the document the client got
      // (not one redrawn with today's profile and client data). Only an
      // invoice without a readable stored PDF is rendered, like every other
      // export (template, contact, billing address, VOID overlay). Rendering
      // stays sequential on purpose: @react-pdf renders are CPU-bound and
      // concurrent renders have wedged before (the mark-sent soft-lock).
      // A toast counts the invoices, and each one yields to the UI so the
      // window keeps repainting during a long year.
      let invoicePdfsFailed = 0;
      const invoiceNames = new Set<string>();
      const invoiceProgress = (done: number) =>
        t.export_invoice_progress
          .replace("{done}", String(done))
          .replace("{total}", String(yearInvoices.length));
      await notify.progress(invoiceProgress(0), async (update) => {
        for (const [i, inv] of yearInvoices.entries()) {
          update(invoiceProgress(i + 1));
          await yieldToUi();
          try {
            if (inv.pdf_path) {
              const name = uniqueFileName(invoiceStem(inv, clientNames[inv.client_id] ?? ""), "pdf", invoiceNames);
              try {
                await copyFile(inv.pdf_path, `${basePath}/factures/justificatifs/${name}`);
                continue;
              } catch (e) {
                // Stored file moved or deleted: render it instead, under the same name.
                logError("Trustee export: stored invoice PDF unreadable, rendering", inv.reference, e);
                invoiceNames.delete(name.toLowerCase());
              }
            }
            const built = await buildInvoicePdf(inv.id, { withReminder: false });
            if (!built) throw new Error(t.invoice_not_found);
            const name = uniqueFileName(invoiceStem(inv, built.client.name), "pdf", invoiceNames);
            await writeFile(`${basePath}/factures/justificatifs/${name}`, built.bytes);
          } catch (e) {
            // One bad invoice must not abort the export, but a silent omission
            // would leave a bookkeeping folder that looks complete and is not.
            invoicePdfsFailed++;
            logError("Trustee export: invoice PDF failed", inv.reference, e);
          }
        }
      }, { success: null, error: t.export_failed });
      if (invoicePdfsFailed > 0) {
        notify.warning(t.export_invoices_failed.replace("{count}", String(invoicePdfsFailed)));
      }

      // Export expenses list PDF + copy receipts
      const yearExpenses = expenses?.filter((exp) => exp.invoice_date.startsWith(String(year))) ?? [];

      if (profile) {
        const expListDoc = createElement(ExpensesListPDF, { year, expenses: yearExpenses, profile, lang: exportLang });
        const expListBlob = await pdf(expListDoc as never).toBlob();
        await writeFile(`${basePath}/depenses/depenses_${year}.pdf`, new Uint8Array(await expListBlob.arrayBuffer()));
      }

      let receiptsSkipped = 0;
      const copyReceipt = async (from: string, dir: string, stem: string, used: Set<string>) => {
        try {
          const base = from.split(/[/\\]/).pop() ?? "";
          const ext = base.includes(".") ? base.split(".").pop()! : "pdf";
          await copyFile(from, `${basePath}/${dir}/justificatifs/${uniqueFileName(stem, ext, used)}`);
        } catch {
          // Receipt file missing, or its stored path is outside the fs scope
          receiptsSkipped++;
        }
      };

      const expenseNames = new Set<string>();
      for (const exp of yearExpenses) {
        if (exp.receipt_path) {
          await copyReceipt(exp.receipt_path, "depenses", `${exp.reference}_${exp.supplier}`, expenseNames);
        }
      }

      // Other income (the P&L counts it as revenue): list PDF + receipts.
      const yearIncomes = incomes?.filter((inc) => inc.date.startsWith(String(year))) ?? [];

      if (profile) {
        const incListDoc = createElement(IncomeListPDF, { year, incomes: yearIncomes, profile, lang: exportLang });
        const incListBlob = await pdf(incListDoc as never).toBlob();
        await writeFile(`${basePath}/revenus/revenus_${year}.pdf`, new Uint8Array(await incListBlob.arrayBuffer()));
      }

      const incomeNames = new Set<string>();
      for (const inc of yearIncomes) {
        if (inc.receipt_path) {
          await copyReceipt(inc.receipt_path, "revenus", `${inc.reference}_${inc.source}`, incomeNames);
        }
      }
      if (receiptsSkipped > 0) {
        notify.warning(t.export_receipts_skipped.replace("{count}", String(receiptsSkipped)));
      }

      notify.success(t.exported_to.replace("{path}", basePath));
    } catch (e) {
      notify.error(t.export_failed, e);
    } finally {
      setExporting(false);
    }
  };

  if (pl === undefined) {
    return (
      <div>
        <PageHeader title={t.finances} />
        {plQuery.isError ? (
          <QueryError message={t.load_error_finances} onRetry={plQuery.refetch} retrying={plQuery.isFetching} />
        ) : (
          <DetailSkeleton />
        )}
      </div>
    );
  }

  // First run: no financial data at all — guide instead of empty charts.
  if (invoices !== undefined && expenses !== undefined && invoices.length === 0 && expenses.length === 0) {
    return (
      <div>
        <PageHeader title={t.finances} />
        <EmptyState
          message={t.first_run_finances}
          icon={ICONS.finances}
          action={
            <Button icon={ICONS.add} onClick={() => navigate("/invoices/new")}>
              {t.new_invoice}
            </Button>
          }
        />
      </div>
    );
  }

  const chartData = monthly?.map((m, i) => ({
    name: months[i],
    revenue: m.revenue,
    expenses: m.expenses,
  })) ?? [];

  const pieData = pl
    ? [...pl.operating_expenses, ...pl.social_charge_categories]
        .filter((c) => c.total > 0)
        .map((c) => ({ name: c.category_code, value: c.total, label: categoryName(c, lang) }))
    : [];

  // Counted foreign-currency invoices without a CHF equivalent fall back to
  // their raw total in every aggregate — surface the data problem loudly.
  const missingChfCount = (invoices ?? []).filter(
    (inv) =>
      inv.invoice_date.startsWith(String(year)) &&
      inv.status !== "draft" &&
      inv.status !== "cancelled" &&
      missingChfEquivalent(inv.currency ?? "CHF", inv.chf_equivalent ?? 0)
  ).length;

  return (
    <div>
      <PageHeader title={t.finances}>
        <Select
          value={year}
          aria-label={t.year}
          onChange={(e) => setYear(Number(e.target.value))}
          fullWidth={false}
        >
          {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </Select>
        <Button icon={ICONS.export} loading={exporting} onClick={exportForTrustee}>{t.export_trustee}</Button>
      </PageHeader>

      {missingChfCount > 0 && (
        <Callout tone="warning" className="mb-4">
          {t.chf_equivalent_missing_banner.replace("{count}", String(missingChfCount))}
        </Callout>
      )}

      {/* Monthly revenue vs expenses chart */}
      <SectionLabel className="mb-2">{t.finances_overview}</SectionLabel>
      <Card className="mb-4">
        <Card.Header
          title={t.revenue_vs_expenses}
          action={
            <ChartLegend
              items={[
                { label: t.revenue_label, color: "var(--color-chart-2)" },
                { label: t.expenses_label, color: "var(--color-chart-4)" },
              ]}
            />
          }
        />
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={chartData} barGap={2}>
            <CartesianGrid strokeDasharray="3 3" stroke={chart.gridStroke} />
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: chart.tickFill }} />
            <YAxis tick={{ fontSize: 11, fill: chart.tickFill }} />
            <Tooltip
              formatter={(value, name) => [formatMoney(Number(value ?? 0), "CHF"), name]}
              contentStyle={chart.tooltipStyle}
              itemStyle={chart.pieItemStyle}
              cursor={{ fill: chart.cursorFill }}
            />
            <Bar dataKey="revenue" fill="var(--color-chart-2)" radius={[3, 3, 0, 0]} name={t.revenue_label} />
            <Bar dataKey="expenses" fill="var(--color-chart-4)" radius={[3, 3, 0, 0]} name={t.expenses_label} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <SectionLabel className="mb-2">{t.finances_breakdown}</SectionLabel>
      <div className={`grid grid-cols-2 ${CARD_GAP}`}>
        {/* Expense breakdown pie chart */}
        <Card>
          <Card.Header title={t.expense_breakdown} />
          {pieData.length === 0 ? (
            <EmptyState size="sm" icon={ICONS.expense} message={t.no_expenses_in_year.replace("{year}", String(year))} />
          ) : (
          <>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  dataKey="value"
                  stroke="none"
                >
                  {pieData.map((d, i) => (
                    <Cell key={i} fill={getPieColor(d.name)} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, _, entry) => [
                    formatMoney(Number(value ?? 0), "CHF"),
                    (entry as { payload: { label: string } }).payload.label,
                  ]}
                  contentStyle={chart.tooltipStyle}
                  itemStyle={chart.pieItemStyle}
                />
              </PieChart>
            </ResponsiveContainer>
            <ChartLegend className="mt-2 justify-center" items={pieData.map((d) => ({ label: d.name, color: getPieColor(d.name) }))} />
          </>
          )}
        </Card>

        {/* P&L statement */}
        {pl && (
          <Card>
            <Card.Header title={t.profit_loss} />
            <div className="space-y-1">
              <PLLine label={t.revenue} value={pl.revenue} bold />
              {pl.other_income > 0 && (
                <>
                  <PLLine label={`  ${t.invoiced_revenue}`} value={pl.invoice_revenue} />
                  <PLLine label={`  ${t.other_income}`} value={pl.other_income} />
                </>
              )}

              {pl.operating_expenses.map((cat) => (
                <PLLine
                  key={cat.category_code}
                  label={`${cat.category_code} - ${categoryName(cat, lang)}`}
                  value={-cat.total}
                  negative
                />
              ))}
              <PLLine
                label={t.total_operating}
                value={-pl.total_operating}
                negative
                bold
                border
              />
              <PLLine label={t.operating_net} value={pl.operating_net} bold />
              <PLLine label={t.social_charges} value={-pl.social_charges} negative />

              <div className="border-t-2 border-[var(--color-border)] mt-2 pt-2">
                <PLLine label={t.net_result} value={pl.net_result} bold large />
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

/** The coloured dots that name a chart's series. */
function ChartLegend({ items, className = "" }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-1.5 text-xs">
          <div className="dot" style={{ backgroundColor: item.color }} />
          <span className="text-muted">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function PLLine({
  label,
  value,
  bold,
  negative,
  border,
  large,
}: {
  label: string;
  value: number;
  bold?: boolean;
  negative?: boolean;
  border?: boolean;
  large?: boolean;
}) {
  return (
    <div
      className={`flex justify-between py-1 ${
        border ? "border-t border-[var(--color-border-divider)] pt-2" : ""
      }`}
    >
      <span className={`text-xs ${bold ? "font-semibold" : "text-muted"}`}>
        {label}
      </span>
      <span
        className={`${large ? "text-sm" : "text-xs"} ${bold ? "font-semibold" : ""} ${
          negative && value < 0 ? "text-danger-text" : ""
        }`}
      >
        {formatMoney(value, "CHF")}
      </span>
    </div>
  );
}
