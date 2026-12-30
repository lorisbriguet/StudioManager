import { formatMoney } from "../lib/money";
import { isDraftDocument } from "../lib/draftDocument";
import { InvoiceAmount } from "../components/invoice/InvoiceAmount";
import React, { useState, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { notify } from "../lib/notify";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { writeFile } from "@tauri-apps/plugin-fs";
import { undoable, undoableAction, batchUndo, deleteWithUndo } from "../lib/undo";
import { useConfirm } from "../lib/confirm";
import { settleDraftBeforeExport } from "../lib/confirmDraftExport";
import { sendDataFor } from "../lib/sendDate";
import { invoiceChfAmount } from "../lib/chfEquivalent";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useInvoices, useUpdateInvoice, useDeleteInvoice } from "../db/hooks/useInvoices";
import { pdfFileName } from "../lib/pdfFilename";
import { saveFileAs } from "../lib/saveFileAs";
import { orgPaths } from "../lib/orgPaths";
import { runBulkPdfExport } from "../lib/bulkPdfExport";
import { useClients } from "../db/hooks/useClients";
import { useRecurringTemplates, useCreateRecurringTemplate, useDeleteRecurringTemplate, useUpdateRecurringTemplate } from "../db/hooks/useRecurring";
import { runRecurringCheck } from "../hooks/useRecurringCheck";
import {
  SortHeader,
  type SortState,
  ContextMenu,
  type ContextMenuState,
  BulkActionBar,
  ICONS,
  PageHeader,
  SearchBar,
  Table,
  TableSkeleton,
  Button,
  EmptyState,
  QueryState,
  NoResults,
  ListSkeleton,
  Card,
  FormModal,
  FormField,
  FormGrid,
  DatePicker,
  Select,
  IconButton,
  CountBadge,
  Toggle,
  PILL,
} from "../components/ui";
import { formatDisplayDate } from "../utils/formatDate";
import { todayLocalISO, parseLocalDate } from "../utils/localDate";
import { advanceDate } from "../utils/recurringDates";
import { plural } from "../i18n/plural";
import { useT } from "../i18n/useT";
import { SavedFilterBar } from "../components/shared/SavedFilterBar";
import { useBulkSelect } from "../hooks/useBulkSelect";
import { useOpenTab } from "../hooks/useOpenTab";
import { useYearGrouping } from "../hooks/useYearGrouping";
import { useListNavigation } from "../hooks/useListNavigation";
import { invoiceStatusVariant, statusClasses } from "../lib/statusColors";
import { isCountedInvoice, isDraftReference } from "../types/invoice";
import { sortDocuments } from "../lib/documentSort";
import type { Invoice, InvoiceStatus } from "../types/invoice";
import type { RecurringFrequency } from "../types/recurring";
import type { SavedFilterData, FilterCondition, FilterableField } from "../types/saved-filter";
import { applyFilterConditions, type ConditionLogic } from "../types/saved-filter";

// Dynamic import keeps @react-pdf out of the main chunk until a PDF is needed.
const exportInvoicePdf = async (id: number) =>
  (await import("../lib/documentPdf")).exportInvoicePdf(id);

const FREQUENCIES: RecurringFrequency[] = ["monthly", "quarterly", "biannual", "annual"];

type SortKey = "reference" | "client_name" | "invoice_date" | "status" | "total";

export function InvoicesPage() {
  const t = useT();
  const invoicesQuery = useInvoices();
  const { data: invoices } = invoicesQuery;
  const { data: clients } = useClients();
  const { data: templates } = useRecurringTemplates();
  const navigate = useNavigate();
  const openTab = useOpenTab();
  const updateInvoice = useUpdateInvoice();
  const deleteInvoice = useDeleteInvoice();
  const createTemplate = useCreateRecurringTemplate();
  const deleteTemplate = useDeleteRecurringTemplate();
  const updateTemplate = useUpdateRecurringTemplate();
  const [search, setSearch] = useState("");
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState<Invoice & { client_name: string }> | null>(null);
  const [sort, setSort] = useState<SortState<SortKey>>({ key: "reference", dir: "desc" });
  const [showRecurring, setShowRecurring] = useState(false);
  const [generatingNow, setGeneratingNow] = useState(false);
  const qc = useQueryClient();

  const handleGenerateNow = async () => {
    setGeneratingNow(true);
    try {
      // runRecurringCheck toasts and refetches by itself when it generates;
      // only the "nothing due" case needs feedback here.
      const generated = await runRecurringCheck(qc);
      if (generated === 0) notify.info(t.recurring_none_due);
    } finally {
      setGeneratingNow(false);
    }
  };
  const [activeFilterId, setActiveFilterId] = useState<number | null>(null);
  const [filterConditions, setFilterConditions] = useState<FilterCondition[]>([]);
  const [filterLogic, setFilterLogic] = useState<ConditionLogic>("and");

  const applyFilter = useCallback((filters: SavedFilterData) => {
    if (typeof filters.search === "string") setSearch(filters.search);
    if (filters.sort && typeof filters.sort === "object") setSort(filters.sort as SortState<SortKey>);
    setFilterConditions(filters.conditions ?? []);
    setFilterLogic(filters.conditionLogic ?? "and");
  }, []);

  const invoiceFields = useMemo<FilterableField[]>(() => [
    { key: "reference", label: t.reference, type: "string" },
    { key: "client_name", label: t.client, type: "string" },
    { key: "status", label: t.status, type: "select", options: [
      { value: "draft", label: t.draft },
      { value: "sent", label: t.sent },
      { value: "paid", label: t.paid },
      { value: "overdue", label: t.overdue },
      { value: "cancelled", label: t.cancelled },
    ]},
    { key: "total", label: t.amount, type: "number" },
  ], [t]);

  const clientsMap = useMemo(() => new Map(clients?.map((c) => [c.id, c.name]) ?? []), [clients]);

  const enriched = useMemo(() => {
    return (invoices ?? []).map((inv) => ({
      ...inv,
      client_name: clientsMap.get(inv.client_id) ?? inv.client_id,
    }));
  }, [invoices, clientsMap]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    let rows = q
      ? enriched.filter(
          (inv) =>
            inv.reference.toLowerCase().includes(q) ||
            inv.client_name.toLowerCase().includes(q) ||
            inv.status.includes(q)
        )
      : enriched;
    rows = applyFilterConditions(rows, filterConditions, filterLogic);
    return sortDocuments(rows, sort.key, sort.dir);
  }, [enriched, search, sort, filterConditions, filterLogic]);

  const bulk = useBulkSelect(filtered);

  const bulkMarkPaid = useCallback(() => {
    const ids = [...bulk.selected] as number[];
    // A draft marked paid gets its number (see documentHooks): it can't be
    // undone back to draft, so the undo only restores the others.
    const prevStates = ids.flatMap((id) => {
      const inv = enriched.find((i) => i.id === id);
      return inv?.status === "draft" ? [] : [{ id, status: inv?.status, paid_date: inv?.paid_date }];
    });
    const today = todayLocalISO();
    ids.forEach((id) => updateInvoice.mutate({ id, data: { status: "paid" as InvoiceStatus, paid_date: today } }));
    if (prevStates.length > 0) undoable(t.bulk_updated, async () => {
      await Promise.all(
        prevStates.map((prev) =>
          updateInvoice.mutateAsync({ id: prev.id, data: { status: prev.status as InvoiceStatus, paid_date: prev.paid_date } })
        )
      );
    });
    bulk.clearSelection();
  }, [bulk, updateInvoice, enriched, t]);

  // Only drafts can be marked sent: anything later would go back to "sent".
  const selectedDrafts = useMemo(
    () => enriched.filter((d) => bulk.selected.has(d.id) && d.status === "draft"),
    [bulk.selected, enriched]
  );
  const bulkMarkSent = useCallback(async () => {
    const drafts = selectedDrafts;
    const dataFor = await sendDataFor(drafts);
    if (!dataFor) return;
    bulk.clearSelection();
    // One at a time, each numbered after the previous one is saved. A send
    // that assigns a number adds no undo step and clears the history (undo
    // would free the number), so there is usually no Undo toast; any other
    // undo steps fold into one.
    const action = await batchUndo(t.bulk_updated, async () => {
      for (const inv of drafts) {
        try {
          await updateInvoice.mutateAsync({ id: inv.id, data: await dataFor(inv) });
        } catch {
          // the mutation's error toast already told the user
        }
      }
    });
    if (action) undoableAction(t.bulk_updated, action);
  }, [bulk, selectedDrafts, updateInvoice, t]);

  // Only drafts (DRAFT- reference) are deletable — invoices that ever had
  // a real reference must be cancelled instead
  const selectionHasNonDraft = useMemo(
    () =>
      ([...bulk.selected] as number[]).some((id) => {
        const inv = enriched.find((i) => i.id === id);
        return inv !== undefined && !isDraftReference(inv.reference);
      }),
    [bulk.selected, enriched]
  );

  const confirm = useConfirm();
  const confirmCancel = (reference: string) =>
    confirm({
      title: t.confirm_cancel_invoice.replace("{ref}", reference),
      message: t.confirm_cancel_invoice_message,
      confirmLabel: t.cancel_invoice,
      cancelLabel: t.keep_invoice,
      tone: "danger",
    });
  const deleteSelection = useBulkDelete("invoices", (id: number) => deleteInvoice.mutateAsync(id));
  const bulkDelete = () => {
    if (selectionHasNonDraft) {
      notify.warning(t.invoice_delete_only_drafts);
      return;
    }
    void deleteSelection([...bulk.selected] as number[], bulk.clearSelection);
  };

  const { expandedYears, groupedByYear, toggleYear } = useYearGrouping(
    filtered,
    useCallback((inv: (typeof filtered)[0]) => inv.invoice_date, [])
  );

  // Keyboard row navigation over the visible (expanded) rows.
  const visibleRows = useMemo(
    () => groupedByYear.flatMap(([year, rows]) => (expandedYears.has(year) ? rows : [])),
    [groupedByYear, expandedYears]
  );
  const rowIdxById = useMemo(
    () => new Map(visibleRows.map((r, i) => [r.id, i])),
    [visibleRows]
  );
  const openInvoice = useCallback((inv: Invoice) => navigate(`/invoices/${inv.id}/edit`), [navigate]);
  const { focusIdx } = useListNavigation({
    items: visibleRows,
    onOpen: openInvoice,
    onMenu: useCallback((inv: (typeof visibleRows)[0], pos: { x: number; y: number }) => setCtxMenu({ ...pos, item: inv }), []),
  });

  // PDF generation runs for seconds; the actions live in the context menu,
  // which can't show a spinner — so guard per-invoice against double-fire
  // (ref: no re-render needed) and surface progress via a loading toast.
  const busyPdfIds = useRef<Set<number>>(new Set());

  const handleDownloadPdf = async (inv: Invoice & { client_name: string }) => {
    if (busyPdfIds.current.has(inv.id)) return;
    busyPdfIds.current.add(inv.id);
    try {
      await doDownloadPdf(inv);
    } finally {
      busyPdfIds.current.delete(inv.id);
    }
  };

  /** Sends one draft, after asking for its date. False when the user cancels. */
  const sendInvoice = async (inv: Invoice): Promise<boolean> => {
    const dataFor = await sendDataFor([inv]);
    if (!dataFor) return false;
    await updateInvoice.mutateAsync({ id: inv.id, data: await dataFor(inv) });
    return true;
  };
  // A failed send is reported by the mutation's own error toast.
  const markSent = (inv: Invoice) => void sendInvoice(inv).catch(() => {});

  const settleDraft = (inv: Invoice) => settleDraftBeforeExport(inv, () => sendInvoice(inv));

  const doDownloadPdf = async (inv: Invoice & { client_name: string }) => {
    if (!(await settleDraft(inv))) return;
    await notify.progress(
      t.generating_pdf,
      (async () => {
        const result = await exportInvoicePdf(inv.id);
        if (!result) throw new Error(t.invoice_not_found);
        return saveFileAs(pdfFileName(result.fileStem), result.bytes);
      })(),
      { success: (saved) => (saved ? t.pdf_downloaded : null), error: t.failed_to_generate_pdf }
    );
  };

  const handleEmailPdf = async (inv: Invoice & { client_name: string }) => {
    if (busyPdfIds.current.has(inv.id)) return;
    busyPdfIds.current.add(inv.id);
    try {
      await doEmailPdf(inv);
    } finally {
      busyPdfIds.current.delete(inv.id);
    }
  };

  const doEmailPdf = async (inv: Invoice & { client_name: string }) => {
    if (!(await settleDraft(inv))) return;
    await notify.progress(
      t.generating_pdf,
      (async () => {
        const result = await exportInvoicePdf(inv.id);
        if (!result) throw new Error(t.invoice_not_found);
        const { root } = await orgPaths();
        const tempPath = `${root}/temp_${pdfFileName(result.fileStem)}`;
        await writeFile(tempPath, result.bytes);

        await invoke("share_pdf_via_mail", {
          path: tempPath,
          to: result.client.email ?? "",
          subject: result.reference,
        });
      })(),
      { success: null, error: t.error_email_pdf }
    );
  };

  const bulkExportPdfs = async () => {
    const docs = ([...bulk.selected] as number[])
      .map((id) => enriched.find((i) => i.id === id))
      .filter((i): i is (typeof enriched)[number] => i !== undefined);
    await runBulkPdfExport({
      docs,
      busyIds: busyPdfIds.current,
      t,
      generate: (d) => exportInvoicePdf(d.id),
      notFoundMessage: t.invoice_not_found,
      logLabel: "invoice",
      onDone: bulk.clearSelection,
    });
  };

  // "Make recurring..." modal — the single canonical creation flow for
  // recurring templates (opened from the invoice context menu).
  const [recurringInv, setRecurringInv] = useState<(Invoice & { client_name: string }) | null>(null);
  const [recFrequency, setRecFrequency] = useState<RecurringFrequency>("monthly");
  const [recNextDue, setRecNextDue] = useState("");
  const [recNextDueTouched, setRecNextDueTouched] = useState(false);

  // Default next_due: one period after the invoice date, advanced until it is
  // strictly in the future — converting an old invoice must not pre-fill a
  // past date, or the catch-up loop in useRecurringCheck would generate one
  // surprise draft per elapsed period on the next launch.
  const defaultNextDue = (inv: Invoice, f: RecurringFrequency) => {
    const anchorDay = parseLocalDate(inv.invoice_date).getDate();
    const today = todayLocalISO();
    let due = advanceDate(inv.invoice_date, f, anchorDay);
    while (due <= today) due = advanceDate(due, f, anchorDay);
    return due;
  };

  const openMakeRecurring = (inv: Invoice & { client_name: string }) => {
    setRecFrequency("monthly");
    setRecNextDue(defaultNextDue(inv, "monthly"));
    setRecNextDueTouched(false);
    setRecurringInv(inv);
  };

  const handleRecFrequencyChange = (f: RecurringFrequency) => {
    setRecFrequency(f);
    // Keep the default in sync with the period as long as the user has not
    // edited the date manually.
    if (!recNextDueTouched && recurringInv) {
      setRecNextDue(defaultNextDue(recurringInv, f));
    }
  };

  const confirmMakeRecurring = async () => {
    if (!recurringInv || !recNextDue) return;
    // A manually chosen past date triggers the catch-up loop (one draft per
    // elapsed period) — legitimate for intentional backfill, so warn, don't block.
    if (recNextDue < todayLocalISO()) {
      const proceed = await confirm({
        title: t.recurring_past_date_title,
        message: t.recurring_past_date_warning,
        confirmLabel: t.create,
      });
      if (!proceed) return;
    }
    createTemplate.mutate(
      {
        base_invoice_id: recurringInv.id,
        client_id: recurringInv.client_id,
        frequency: recFrequency,
        next_due: recNextDue,
        active: 1,
      },
      {
        onSuccess: () => {
          notify.success(t.template_created);
          setRecurringInv(null);
          setShowRecurring(true);
        },
      }
    );
  };

  // Row-level one-click "mark paid today" with undo, matching the status
  // dropdown and bulk actions. No undo when coming from draft: reverting to
  // draft is forbidden (the real reference is already assigned).
  const markPaidToday = (inv: Invoice & { client_name: string }) => {
    const prevStatus = inv.status;
    const prevPaidDate = inv.paid_date;
    updateInvoice.mutate(
      { id: inv.id, data: { status: "paid", paid_date: todayLocalISO() } },
      {
        onSuccess: () => {
          if (prevStatus !== "draft") {
            undoable(t.status_updated, () =>
              updateInvoice.mutateAsync({
                id: inv.id,
                data: { status: prevStatus, paid_date: prevPaidDate },
              })
            );
          }
        },
      }
    );
  };

  const handleGenerateReminder = (inv: Invoice & { client_name: string }) => {
    const newCount = (inv.reminder_count ?? 0) + 1;
    const today = todayLocalISO();
    updateInvoice.mutate(
      { id: inv.id, data: { reminder_count: newCount, last_reminder_date: today } },
      {
        onSuccess: () => {
          notify.success(t.reminder_generated);
          navigate(`/invoices/${inv.id}/preview`);
        },
      }
    );
  };

  const header = (
    <PageHeader title={t.invoices}>
      <Button
        variant="secondary"
        icon={ICONS.recurring}
        onClick={() => setShowRecurring(!showRecurring)}
        className={showRecurring ? "border-accent text-accent-text bg-accent-light" : ""}
      >
        {t.recurring}
        {(templates?.length ?? 0) > 0 && (
          <CountBadge value={templates?.length ?? 0} className="ml-1" />
        )}
      </Button>
      <Button icon={ICONS.add} onClick={() => navigate("/invoices/new")}>
        {t.new_invoice}
      </Button>
    </PageHeader>
  );

  const clearFilters = () => {
    setSearch("");
    setFilterConditions([]);
    setActiveFilterId(null);
  };

  return (
    <div>
      {header}

      {/* Recurring templates panel */}
      {showRecurring && (
        <Card className="mb-4">
          <Card.Header
            title={t.recurring_invoices}
            onClose={() => setShowRecurring(false)}
            action={
              <Button
                variant="secondary"
                icon={ICONS.generateNow}
                loading={generatingNow}
                onClick={handleGenerateNow}
              >
                {t.generate_now}
              </Button>
            }
          />
          {templates === undefined ? (
            <ListSkeleton size="sm" rows={2} />
          ) : templates.length === 0 ? (
            <EmptyState size="sm" icon={ICONS.recurring} message={t.no_recurring_templates} hint={t.recurring_empty_hint} />
          ) : (
            <Table>
              <Table.Head>
                <Table.Th>{t.base_invoice}</Table.Th>
                <Table.Th>{t.client}</Table.Th>
                <Table.Th numeric>{t.amount}</Table.Th>
                <Table.Th>{t.frequency}</Table.Th>
                <Table.Th>{t.next_due}</Table.Th>
                <Table.Th>{t.status}</Table.Th>
                <Table.ActionsTh />
              </Table.Head>
              <Table.Body>
                {templates.map((tmpl) => {
                  const baseInv = invoices?.find((i) => i.id === tmpl.base_invoice_id);
                  return (
                  <Table.Row key={tmpl.id}>
                    <Table.Td>
                      {baseInv ? (isDraftReference(baseInv.reference) ? t.draft : baseInv.reference) : `#${tmpl.base_invoice_id}`}
                    </Table.Td>
                    <Table.Td>{clientsMap.get(tmpl.client_id) ?? tmpl.client_id}</Table.Td>
                    <Table.Td numeric>
                      {baseInv ? formatMoney(baseInv.chf_equivalent ?? baseInv.total, "CHF") : "—"}
                    </Table.Td>
                    <Table.Td>
                      <Select
                        value={tmpl.frequency}
                        aria-label={t.frequency}
                        onChange={(e) =>
                          updateTemplate.mutate({ id: tmpl.id, data: { frequency: e.target.value as RecurringFrequency } })
                        }
                        fullWidth={false}
                      >
                        {FREQUENCIES.map((f) => (
                          <option key={f} value={f}>{t[f] ?? f}</option>
                        ))}
                      </Select>
                    </Table.Td>
                    <Table.Td muted>{formatDisplayDate(tmpl.next_due)}</Table.Td>
                    <Table.Td>
                      <Toggle
                        size="sm"
                        checked={!!tmpl.active}
                        onChange={(on) => updateTemplate.mutate({ id: tmpl.id, data: { active: on ? 1 : 0 } })}
                        ariaLabel={t.active}
                      />
                    </Table.Td>
                    <Table.Actions>
                      <IconButton
                        size="xs"
                        icon={ICONS.delete}
                        label={t.delete_template}
                        tone="danger"
                        onClick={() => deleteWithUndo(deleteTemplate, tmpl.id, t.template_deleted)}
                      />
                    </Table.Actions>
                  </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          )}
        </Card>
      )}

      <SearchBar
        value={search}
        onChange={(v) => { setSearch(v); setActiveFilterId(null); setFilterConditions([]); }}
        placeholder={t.search_invoices}
        className="mb-4 w-64"
      />
      <SavedFilterBar
        page="invoices"
        currentFilters={{ search, sort, conditions: filterConditions, conditionLogic: filterLogic }}
        onApply={applyFilter}
        activeFilterId={activeFilterId}
        onActiveChange={setActiveFilterId}
        fields={invoiceFields}
      />

      <QueryState query={invoicesQuery} skeleton={<TableSkeleton columns={7} />} errorMessage={t.load_error_invoices}>
      {(all) => (
      <Table>
        <Table.Head>
          <Table.SelectAll all={bulk.isAllSelected} some={bulk.selected.size > 0} onToggle={bulk.toggleAll} label={t.select_all} />
          <SortHeader label={t.reference} sortKey="reference" current={sort} onSort={setSort} />
          <SortHeader label={t.client} sortKey="client_name" current={sort} onSort={setSort} />
          <SortHeader label={t.date} sortKey="invoice_date" current={sort} onSort={setSort} />
          <SortHeader label={t.status} sortKey="status" current={sort} onSort={setSort} />
          <SortHeader label={t.amount} sortKey="total" current={sort} onSort={setSort} align="right" />
          <Table.ActionsTh />
        </Table.Head>
        <Table.Body>
            {groupedByYear.map(([year, yearInvoices]) => {
              const isOpen = expandedYears.has(year);
              // What the P&L counts: no drafts, no cancelled invoices.
              const yearTotal = yearInvoices.reduce((s, i) => isCountedInvoice(i) ? s + invoiceChfAmount(i) : s, 0);
              return (
                <React.Fragment key={year}>
                  <Table.Group
                    colSpan={7}
                    label={year}
                    count={plural(yearInvoices.length, t.invoices_count_one, t.invoices_count_other)}
                    total={formatMoney(yearTotal, "CHF")}
                    open={isOpen}
                    onToggle={() => toggleYear(year)}
                  />
                  {isOpen &&
                    yearInvoices.map((inv) => (
                      <Table.Row
                        key={inv.id}
                        data-list-row
                        focused={rowIdxById.get(inv.id) === focusIdx}
                        selected={bulk.selected.has(inv.id)}
                        onOpen={() => openInvoice(inv)}
                        onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, item: inv }); }}
                      >
                        <Table.Select checked={bulk.selected.has(inv.id)} onToggle={(shift) => bulk.toggleItem(inv.id, shift)} label={t.select_row.replace("{name}", inv.reference)} />
                        <Table.Td>{inv.reference.startsWith("DRAFT") ? t.draft : inv.reference}</Table.Td>
                        <Table.Td>{inv.client_name}</Table.Td>
                        <Table.Td muted>{formatDisplayDate(inv.invoice_date)}</Table.Td>
                        <Table.Td>
                          <Select
                            value={inv.status}
                            aria-label={`${t.status}: ${inv.reference.startsWith("DRAFT") ? t.draft : inv.reference}`}
                            onChange={async (e) => {
                              const status = e.target.value as InvoiceStatus;
                              if (status === "cancelled" && !(await confirmCancel(inv.reference))) return;
                              if (status === "sent" && inv.status === "draft") return markSent(inv);
                              const prevStatus = inv.status;
                              const prevPaidDate = inv.paid_date;
                              const data: Record<string, unknown> = { status };
                              if (status === "paid") data.paid_date = todayLocalISO();
                              updateInvoice.mutate(
                                { id: inv.id, data },
                                {
                                  // Leaving draft numbers the invoice: no undo back to draft.
                                  onSuccess: () => {
                                    if (prevStatus === "draft") return;
                                    undoable(t.status_updated, () =>
                                      updateInvoice.mutateAsync({
                                        id: inv.id,
                                        data: { status: prevStatus, paid_date: prevPaidDate },
                                      })
                                    );
                                  },
                                }
                              );
                            }}
                            variant="bare"
                            fullWidth={false}
                            className={`${PILL} ${statusClasses(invoiceStatusVariant(inv.status), inv.status)}`}
                          >
                            {inv.status === "draft" && <option value="draft">{t.draft}</option>}
                            <option value="sent">{t.sent}</option>
                            <option value="paid">{t.paid}</option>
                            {/* Late only after its due date, as in the daily overdue check. */}
                            {(inv.status === "overdue" || (!!inv.due_date && inv.due_date < todayLocalISO())) && (
                              <option value="overdue">{t.overdue}</option>
                            )}
                            {/* A draft is deleted, not cancelled: it has no number yet. */}
                            {!isDraftDocument(inv) && <option value="cancelled">{t.cancelled}</option>}
                          </Select>
                        </Table.Td>
                        <Table.Td numeric className="font-medium">
                          <InvoiceAmount invoice={inv} />
                        </Table.Td>
                        <Table.Actions>
                          <IconButton
                            size="xs"
                            icon={ICONS.more}
                            label={t.more_actions}
                            onClick={(e) => setCtxMenu({ x: e.clientX, y: e.clientY, item: inv })}
                          />
                        </Table.Actions>
                      </Table.Row>
                    ))}
                </React.Fragment>
              );
            })}
            {filtered.length === 0 && (
              <Table.Empty colSpan={7}>
                {all.length === 0 ? (
                  <EmptyState
                    message={t.no_invoices_yet}
                    icon={ICONS.invoice}
                    action={
                      <Button icon={ICONS.add} onClick={() => navigate("/invoices/new")}>
                        {t.new_invoice}
                      </Button>
                    }
                  />
                ) : (
                  <NoResults message={t.no_matching_invoices} onClear={clearFilters} />
                )}
              </Table.Empty>
            )}
        </Table.Body>
      </Table>
      )}
      </QueryState>
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={[
            { label: t.edit, icon: ICONS.edit, onClick: () => navigate(`/invoices/${ctxMenu.item.id}/edit`) },
            { label: t.preview_pdf, icon: ICONS.preview, onClick: () => navigate(`/invoices/${ctxMenu.item.id}/preview`) },
            { label: t.download_pdf, icon: ICONS.download, onClick: () => handleDownloadPdf(ctxMenu.item) },
            { label: t.email_pdf, icon: ICONS.email, onClick: () => handleEmailPdf(ctxMenu.item) },
            { label: t.open_in_new_tab, icon: ICONS.newTab, onClick: () => void openTab(`/invoices/${ctxMenu.item.id}/edit`, ctxMenu.item.reference.startsWith("DRAFT") ? t.draft : ctxMenu.item.reference) },
            { label: "", divider: true, onClick: () => {} },
            ...(ctxMenu.item.status === "draft" ? [{ label: t.mark_sent, icon: ICONS.send, onClick: () => markSent(ctxMenu.item) }] : []),
            ...(ctxMenu.item.status !== "paid" && ctxMenu.item.status !== "cancelled" ? [{ label: t.mark_paid, icon: ICONS.markPaid, onClick: () => markPaidToday(ctxMenu.item) }] : []),
            ...(ctxMenu.item.status !== "draft" && ctxMenu.item.status !== "cancelled" ? [{ label: t.make_recurring, icon: ICONS.recurring, onClick: () => openMakeRecurring(ctxMenu.item) }] : []),
            ...(ctxMenu.item.status === "overdue" ? [{ label: t.generate_reminder, icon: ICONS.reminder, onClick: () => handleGenerateReminder(ctxMenu.item) }] : []),
            ...(isDraftReference(ctxMenu.item.reference) ? [
              { label: "", divider: true, onClick: () => {} },
              { label: t.delete, icon: ICONS.delete, danger: true, onClick: () => deleteWithUndo(deleteInvoice, ctxMenu.item.id, t.toast_invoice_deleted) },
            ] : []),
          ]}
        />
      )}
      <BulkActionBar
        count={bulk.count}
        onClear={bulk.clearSelection}
        actions={[
          { label: t.mark_paid, icon: ICONS.markPaid, onClick: bulkMarkPaid },
          ...(selectedDrafts.length > 0 ? [{ label: t.mark_sent, icon: ICONS.send, onClick: bulkMarkSent }] : []),
          { label: t.export_pdfs, icon: ICONS.download, onClick: bulkExportPdfs },
          ...(selectionHasNonDraft ? [] : [{ label: t.delete, icon: ICONS.delete, onClick: bulkDelete, danger: true }]),
        ]}
      />
      <FormModal
        open={recurringInv !== null}
        onClose={() => setRecurringInv(null)}
        title={t.create_recurring}
        size="sm"
        submitLabel={t.create}
        onSubmit={() => void confirmMakeRecurring()}
        submitDisabled={!recNextDue}
        submitting={createTemplate.isPending}
      >
        <FormGrid cols={1}>
          <FormField label={t.frequency}>
            <Select
              autoFocus
              value={recFrequency}
              onChange={(e) => handleRecFrequencyChange(e.target.value as RecurringFrequency)}
            >
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>{t[f] ?? f}</option>
              ))}
            </Select>
          </FormField>
          <FormField label={t.next_due}>
            <DatePicker
              value={recNextDue || null}
              onChange={(v) => { setRecNextDue(v ?? ""); setRecNextDueTouched(true); }}
            />
          </FormField>
        </FormGrid>
      </FormModal>
    </div>
  );
}
