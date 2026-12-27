import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { ListTodo } from "lucide-react";
import { isUntranslatedActivity } from "../lib/activityNudge";
import { ICONS, ICON_SIZE, Button, Callout, ConfirmButton, DatePicker, Input, PageHeader, Select, FormField, FieldError, FormLayout, FormGrid, FormActions, Popover, Textarea } from "../components/ui";
import { deleteWithUndo } from "../lib/undo";
import { MENU_ITEM } from "../components/ui/Dropdown";
import * as v from "../lib/validate";
import { notify } from "../lib/notify";
import { isDraftDocument } from "../lib/draftDocument";
import { qrPayerOverLimit, shouldRenderQrBill } from "../components/invoice/qr-bill";
import { addDays, format } from "date-fns";
import { formatDisplayDate } from "../utils/formatDate";
import { useT } from "../i18n/useT";
import { useInvoice, useCreateInvoice, useUpdateInvoice, useDeleteInvoice } from "../db/hooks/useInvoices";
import { useInvoiceTemplates, useDefaultTemplate } from "../db/hooks/useInvoiceTemplates";
import { useQueryClient } from "@tanstack/react-query";
import { useClients, useClientContacts, useClientAddresses } from "../db/hooks/useClients";
import { useProjectsByClient } from "../db/hooks/useProjects";
import { useTasksByProject } from "../db/hooks/useTasks";
import { getInvoiceLineItems } from "../db/queries/invoices";
import { useBusinessProfile } from "../db/hooks/useBusinessProfile";
import { getQuote, getQuoteLineItems, updateQuote } from "../db/queries/quotes";
import { getProject } from "../db/queries/projects";
import { useActivities } from "../db/hooks/useActivities";
import type { Activity } from "../types/activity";
import { makeLineItem, useLineItemForm, toPersistedLineItems, unitShortLabel, round2, computeTotals } from "../lib/lineItems";
import { LineItemsTable } from "../components/shared/LineItemsTable";
import { GlobalRateControl, TemplateField } from "../components/shared/DocumentFields";
import { currencies, exchangeRateDay, getExchangeRate, toCHF, type Currency } from "../lib/exchangeRate";
import { useTabStore } from "../stores/tab-store";
import { useUnsavedChangesWarning } from "../hooks/useUnsavedChangesWarning";
import { confirmIfDirty } from "../lib/dirty-guard";
import { pickableClients, type Client } from "../types/client";
import { qk } from "../db/queryKeys";
import { useKeepCurrent } from "../hooks/useKeepCurrent";
import { useChangedOrMount } from "../hooks/useChanged";

// Phase 2 E2 — inline validation (additive; only fields with rules appear in
// the schema, the rest are unvalidated). "line_items" has no schema rules —
// it is a region-level check performed in save() (at least one line with a
// description and an amount) whose message renders under LineItemsTable.
// chf_equivalent is validated only while its input exists (currency !== CHF):
// save() simply omits the value for CHF, and numberPositive passes empty.
type InvoiceField = "client_id" | "invoice_date" | "chf_equivalent" | "line_items";

const invoiceSchema: v.FormSchema<InvoiceField> = {
  client_id: [v.required],
  invoice_date: [v.required, v.dateValid],
  chf_equivalent: [v.numberPositive],
};

const QR_PAYER_WARNING = {
  name: "qr_payer_name_too_long",
  address: "qr_payer_address_too_long",
  city: "qr_payer_city_too_long",
} as const;

/** The stored money facts of a loaded invoice: editing it must never rewrite them. */
function moneySnapshot(inv: {
  reference: string; status: string;
  currency?: string | null; exchange_rate?: number | null; chf_equivalent?: number | null; total: number;
}) {
  return {
    currency: (inv.currency ?? "CHF") as Currency,
    exchange_rate: inv.exchange_rate ?? 1,
    chf_equivalent: inv.chf_equivalent ?? inv.total,
    // A draft's rate is not a fact yet: it follows the date and the total.
    draft: isDraftDocument(inv),
  };
}

export function InvoiceFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = !!id;
  const invoiceId = Number(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fromQuoteId = Number(searchParams.get("from_quote")) || null;
  // "New invoice" from a project page: prefill client, project and language
  const fromProjectId = (!fromQuoteId && Number(searchParams.get("project"))) || null;

  const t = useT();
  const updateActiveTab = useTabStore((s) => s.updateActiveTab);
  const { data: existingInvoice } = useInvoice(isEdit ? invoiceId : 0);
  const { data: clients } = useClients();
  const { data: profile } = useBusinessProfile();
  const { data: activityList } = useActivities();
  const createInvoice = useCreateInvoice();
  const updateInvoice = useUpdateInvoice();
  const deleteInvoice = useDeleteInvoice();
  const queryClient = useQueryClient();

  // Track whether the user has made any changes to the form
  const [formDirty, setFormDirty] = useState(false);
  const formLoadedRef = useRef(false);
  const markDirty = useCallback(() => {
    if (formLoadedRef.current) setFormDirty(true);
  }, []);
  useUnsavedChangesWarning(formDirty);

  // Phase 2 E2 — field errors (blur -> validate, change -> clear, submit -> block)
  const [errors, setErrors] = useState<Partial<Record<InvoiceField, string>>>({});
  const setFieldError = (field: InvoiceField, msg: string | null) =>
    setErrors((e) => {
      const next = { ...e };
      if (msg) next[field] = msg;
      else delete next[field];
      return next;
    });
  const clearError = (field: InvoiceField) => setFieldError(field, null);

  const { data: invoiceTemplates } = useInvoiceTemplates();
  const { data: defaultTemplate } = useDefaultTemplate();
  const [templateId, setTemplateId] = useState<number | null>(null);

  const [clientId, setClientId] = useState("");
  const [contactId, setContactId] = useState<number | null>(null);
  const [billingAddressId, setBillingAddressId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  // Per-invoice language: defaults to the client's, then stored as chosen
  const [language, setLanguage] = useState<Client["language"]>("FR");
  const [invoiceDate, setInvoiceDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [activity, setActivity] = useState("");
  const [activityId, setActivityId] = useState<number | null>(null);
  const [assignment, setAssignment] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [currency, setCurrency] = useState<Currency>("CHF");
  const [exchangeRate, setExchangeRate] = useState(1);
  const [chfManualOverride, setChfManualOverride] = useState(false);
  const [chfEquivalent, setChfEquivalent] = useState(0);
  // The currency a CHF equivalent was typed for: with no rate to replace it,
  // the typed value stays (a ref, read when the rate request ends).
  const typedChfFor = useRef<Currency | null>(null);
  const [discountRate, setDiscountRate] = useState(0);
  // Snapshot of the loaded invoice's stored money facts. While `currency`
  // matches this snapshot, the [currency] effect re-asserts the stored
  // exchange_rate/chf_equivalent instead of fetching today's rate — editing
  // an old invoice must never rewrite its historical financials.
  // Set when an invoice loads, never cleared.
  const [loadedInvoice, setLoadedInvoice] = useState<ReturnType<typeof moneySnapshot> | null>(null);

  const {
    items, setItems, sensors, lineItemIds, handleDragEnd,
    addItem: _addItemBase, removeItem, updateItem,
  } = useLineItemForm();
  void _addItemBase;

  const [useGlobalRate, setUseGlobalRate] = useState(false);
  const [globalRate, setGlobalRate] = useState<number>(0);
  const [globalUnit, setGlobalUnit] = useState<string>("hours");
  const globalRateRef = useRef<number>(0);
  useKeepCurrent(globalRateRef, globalRate);
  const useGlobalRateRef = useRef(false);
  useKeepCurrent(useGlobalRateRef, useGlobalRate);
  const globalUnitRef = useRef<string>("hours");
  useKeepCurrent(globalUnitRef, globalUnit);

  const addItem = useCallback(() => {
    const rate = useGlobalRateRef.current ? globalRateRef.current : null;
    const unit = useGlobalRateRef.current ? globalUnitRef.current : null;
    setItems((prev) => [...prev, makeLineItem({ rate, unit, amount: rate ? round2(rate * 1) : 0 })]);
  }, [setItems]);

  const applyGlobalRate = useCallback((rate: number, unit?: string) => {
    const u = unit ?? globalUnitRef.current;
    setItems((prev) => prev.map((item) => ({
      ...item,
      rate,
      unit: u,
      amount: round2(rate * item.quantity),
    })));
  }, [setItems]);

  // Hydrate the form during render, once per loaded invoice (the effect below
  // fetches the line items). One snapshot feeds both the setters and
  // loadedInvoice, so the currency and CHF checks agree with the form.
  if (useChangedOrMount(existingInvoice, invoiceId) && existingInvoice) {
    const snapshot = moneySnapshot(existingInvoice);
    setLoadedInvoice(snapshot);
    setClientId(existingInvoice.client_id);
    setContactId(existingInvoice.contact_id);
    setBillingAddressId(existingInvoice.billing_address_id);
    setProjectId(existingInvoice.project_id);
    setLanguage(existingInvoice.language === "EN" ? "EN" : "FR");
    setInvoiceDate(existingInvoice.invoice_date);
    setActivity(existingInvoice.activity);
    setActivityId(existingInvoice.activity_id ?? null);
    setAssignment(existingInvoice.assignment);
    setPoNumber(existingInvoice.po_number ?? "");
    setNotes(existingInvoice.notes);
    setCurrency(snapshot.currency);
    setExchangeRate(snapshot.exchange_rate);
    setChfEquivalent(snapshot.chf_equivalent);
    setDiscountRate(existingInvoice.discount_rate ?? 0);
    if (existingInvoice.currency && existingInvoice.currency !== "CHF" && !snapshot.draft) {
      setChfManualOverride(true); // preserve user's manually set CHF equivalent
    }
    if ("template_id" in existingInvoice) {
      setTemplateId((existingInvoice as { template_id?: number | null }).template_id ?? null);
    }
  }

  useEffect(() => {
    if (existingInvoice) {
      formLoadedRef.current = false;
      getInvoiceLineItems(invoiceId).then((lineItems) => {
        if (lineItems.length > 0) {
          setItems(
            lineItems.map((li) => makeLineItem({
              designation: li.designation,
              rate: li.rate,
              unit: li.unit,
              quantity: li.quantity,
              amount: li.amount,
            }))
          );
        }
      }).catch((e) => {
        notify.error(t.failed_load_line_items, e);
      }).finally(() => {
        // Allow a tick for React to settle before arming dirty tracking
        setTimeout(() => { formLoadedRef.current = true; }, 0);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate-once per loaded invoice; adding t.* would re-hydrate (and clobber edits) on locale switch. setItems is a stable setState.
  }, [existingInvoice, invoiceId]);

  // Update tab label with invoice reference
  useEffect(() => {
    if (isEdit && existingInvoice?.reference) {
      const label = existingInvoice.reference.startsWith("DRAFT") ? t.draft : existingInvoice.reference;
      updateActiveTab(`/invoices/${invoiceId}/edit`, label);
    }
  }, [existingInvoice?.reference, isEdit, invoiceId, t.draft, updateActiveTab]);

  // Default activity for new invoices
  // Only when activities load, so clearing the field does not re-fill it.
  if (useChangedOrMount(activityList, isEdit, fromQuoteId)
    && !isEdit && !activity && activityId === null && !fromQuoteId && activityList && activityList.length > 0) {
    setActivityId(activityList[0].id);
  }

  // Pre-select default template for new invoices
  if (!isEdit && !templateId && defaultTemplate) {
    setTemplateId(defaultTemplate.id);
  }

  // Arm dirty tracking for new invoices (no existing data to load)
  useEffect(() => {
    if (!isEdit && !fromQuoteId && !fromProjectId) {
      setTimeout(() => { formLoadedRef.current = true; }, 0);
    }
  }, [isEdit, fromQuoteId, fromProjectId]);

  // Pre-fill from a project (once clients are loaded, for language and discount)
  // Keyed on the project: "New invoice" from another project while the form
  // stays mounted pre-fills again.
  const projectPrefilledRef = useRef<typeof fromProjectId | null>(null);
  useEffect(() => {
    if (!fromProjectId || isEdit || !clients || projectPrefilledRef.current === fromProjectId) return;
    projectPrefilledRef.current = fromProjectId;
    formLoadedRef.current = false;
    getProject(fromProjectId).then((project) => {
      if (!project) return;
      const client = clients.find((c) => c.id === project.client_id);
      setClientId(project.client_id);
      setProjectId(project.id);
      setLanguage(client?.language ?? "FR");
      setDiscountRate(client?.has_discount ? client.discount_rate : 0);
    }).catch((e) => {
      notify.error(t.load_error_project, e);
    }).finally(() => {
      setTimeout(() => { formLoadedRef.current = true; }, 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pre-fill once per source project; t.* is only read in the error path
  }, [fromProjectId, isEdit, clients]);

  // Pre-fill from quote when converting
  useEffect(() => {
    if (!fromQuoteId || isEdit) return;
    formLoadedRef.current = false;
    (async () => {
      const quote = await getQuote(fromQuoteId);
      if (!quote) return;
      setClientId(quote.client_id);
      setProjectId(quote.project_id);
      setLanguage(quote.language === "EN" ? "EN" : "FR");
      setBillingAddressId(quote.billing_address_id ?? null);
      setActivity(quote.activity);
      setActivityId(quote.activity_id ?? null);
      setAssignment(quote.assignment);
      setNotes(quote.notes);
      // Carry over the discount agreed on the quote, not the client's current setting
      setDiscountRate(quote.discount_rate ?? 0);
      const lineItems = await getQuoteLineItems(fromQuoteId);
      if (lineItems.length > 0) {
        setItems(
          lineItems.map((li) => makeLineItem({
            designation: li.designation,
            rate: li.rate,
            unit: li.unit,
            quantity: li.quantity,
            amount: li.amount,
          }))
        );
      }
      setTimeout(() => { formLoadedRef.current = true; }, 0);
    })().catch((e) => {
      notify.error(t.failed_load_line_items, e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pre-fill once per source quote; adding t.* would re-run the pre-fill (and clobber edits) on locale switch. setItems is a stable setState.
  }, [fromQuoteId, isEdit]);

  const activityName = (a: Activity) => (language === "FR" ? a.name_fr : a.name_en);
  // Newly computed money values are rounded at every boundary — these are
  // what save() persists, and invoices are legal documents.
  const { subtotal, discountAmount, total } = computeTotals(items, discountRate);

  // When the currency or the date changes: an issued invoice in its stored
  // currency re-asserts its stored exchange_rate/chf_equivalent (historical
  // facts captured at invoice time, never today's rate); CHF needs no rate;
  // any other currency, and any draft, fetches the rate of the invoice date
  // (effect below).
  const keepsStoredRate = !!loadedInvoice && !loadedInvoice.draft && currency === loadedInvoice.currency;
  if (useChangedOrMount(currency, invoiceDate)) {
    if (loadedInvoice && keepsStoredRate) {
      setExchangeRate(loadedInvoice.exchange_rate);
      if (loadedInvoice.currency !== "CHF") {
        setChfEquivalent(loadedInvoice.chf_equivalent);
        setChfManualOverride(true);
      } else {
        setChfManualOverride(false);
      }
    } else if (currency === "CHF") {
      setExchangeRate(1);
      setChfManualOverride(false);
    }
  }
  useEffect(() => {
    if (keepsStoredRate || currency === "CHF") return;
    let cancelled = false;
    getExchangeRate(currency, invoiceDate).then((rate) => {
      if (cancelled) return;
      const stored = loadedInvoice?.draft && currency === loadedInvoice.currency ? loadedInvoice : null;
      const typed = typedChfFor.current === currency;
      // A draft saved with no rate holds a CHF equivalent typed earlier.
      const typedEarlier = !!stored && !(stored.exchange_rate > 0) && stored.chf_equivalent > 0;
      if (rate === null && (typed || typedEarlier)) {
        notify.warning(t.chf_equivalent_kept);
        setExchangeRate(stored?.exchange_rate ?? 0);
        if (!typed && stored) setChfEquivalent(stored.chf_equivalent);
        setChfManualOverride(true);
        return;
      }
      typedChfFor.current = null;
      if (rate === null && stored && stored.exchange_rate > 0) {
        // Offline while editing a draft: keep its stored rate, so the CHF
        // amount still follows the total, and say the rate may be old.
        notify.warning(t.exchange_rate_kept);
        setExchangeRate(stored.exchange_rate);
        setChfManualOverride(false);
        return;
      }
      if (rate === null) {
        // No trustworthy live rate (offline / API down). Never book the
        // face value as CHF: zero the equivalent so a wrong figure is
        // impossible to miss, and force manual mode so the auto-calc
        // effect cannot recompute it from a stale exchangeRate. Also zero
        // exchangeRate itself so the persisted exchange_rate metadata is
        // as loud as the UI (it could otherwise hold 1 or a stale
        // different-currency rate); safe because override is on, so the
        // auto-calc effect never divides by it.
        notify.warning(t.exchange_rate_unavailable);
        setExchangeRate(0);
        setChfEquivalent(0);
        setChfManualOverride(true);
        return;
      }
      setExchangeRate(rate);
      setChfManualOverride(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately runs on a currency or date change only (see comments above); adding t.* would refetch the rate on locale switch
  }, [currency, invoiceDate]);

  // Auto-calc CHF equivalent when total or exchange rate changes (unless manually overridden).
  // An issued invoice in its stored foreign currency keeps its chf_equivalent: it is a
  // historical fact, re-asserted by the currency effect, never recomputed here.
  if (useChangedOrMount(total, exchangeRate, currency, chfManualOverride)
    && !(keepsStoredRate && currency !== "CHF")
    && !chfManualOverride) {
    setChfEquivalent(currency === "CHF" ? total : toCHF(total, exchangeRate));
  }

  const rateDay = currency !== "CHF" && !keepsStoredRate && !chfManualOverride && exchangeRate > 0
    ? exchangeRateDay(invoiceDate) : null;
  const rateSource = rateDay
    ? t.invoice_rate_source.replace("{rate}", String(exchangeRate)).replace("{currency}", currency).replace("{date}", formatDisplayDate(rateDay))
    : undefined;

  const { data: clientContacts } = useClientContacts(clientId);
  const { data: clientAddresses } = useClientAddresses(clientId);
  const { data: clientProjects } = useProjectsByClient(clientId);

  // Fill in the client's only address on a new document, or once the client
  // is picked by hand. An existing document keeps what it is stored with, so
  // the form never shows an address the database doesn't hold.
  // Only when the address list loads, so deselecting does not re-select.
  const [autoSelectAddress, setAutoSelectAddress] = useState(!isEdit);
  if (useChangedOrMount(clientAddresses)
    && autoSelectAddress && clientAddresses && clientAddresses.length === 1 && !billingAddressId) {
    setBillingAddressId(clientAddresses[0].id);
  }

  // What the PDF would lack. Said in the form, before the invoice goes out.
  const missingProfile = profile
    ? [
        !profile.owner_name?.trim() && t.name,
        !(profile.address?.trim() && profile.postal_code?.trim() && profile.city?.trim()) && t.address,
        !profile.iban?.trim() && t.iban,
      ].filter(Boolean)
    : [];
  const client = clients?.find((c) => c.id === clientId);
  const template = invoiceTemplates?.find((tmpl) => tmpl.id === templateId);
  // A draft paid to a QR-IBAN has no payment part yet, but gets one once it is
  // numbered: check it as an issued invoice.
  const payerIssue = client && profile
    && shouldRenderQrBill({ currency, reference: "" }, profile, template ? !!template.show_qr_bill : true)
    ? qrPayerOverLimit(client, clientAddresses?.find((a) => a.id === billingAddressId))
    : null;
  const { data: projectTasks } = useTasksByProject(projectId ?? 0);

  const availableTasks = projectTasks ?? [];

  /** The preview takes the form's place in history, so its back arrow skips the form. */
  const goAfterSave = (dest: "list" | "preview", invoiceId: number) => {
    if (dest === "preview") navigate(`/invoices/${invoiceId}/preview`, { replace: true });
    else navigate("/invoices");
  };

  const save = async (dest: "list" | "preview" = "list") => {
    // Phase 2 E2 — field-level validation replaces the old toast branches
    // (toasts remain the backstop for DB failures via onError below).
    const errs = v.validateForm<InvoiceField>(
      {
        client_id: clientId,
        invoice_date: invoiceDate,
        // The CHF-equivalent input only exists for foreign currencies; for
        // CHF the value is omitted so numberPositive passes it as empty.
        ...(currency !== "CHF" ? { chf_equivalent: chfEquivalent } : {}),
      },
      invoiceSchema
    );
    // Region-level line-items rule: at least one line that actually bills
    // something — a description plus a non-zero amount (amount covers both
    // rate*quantity and the direct flat-amount entry the table supports).
    if (!items.some((i) => i.designation.trim() && i.amount > 0)) {
      errs.line_items = t.line_items_required;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    // Payment terms: the invoice's own stored terms on edit, profile default on create.
    const paymentTermsDays =
      existingInvoice?.payment_terms_days || profile?.default_payment_terms_days || 30;
    // On edit, keep the stored due date unless the invoice date was changed.
    const dueDate =
      isEdit && existingInvoice?.due_date && invoiceDate === existingInvoice.invoice_date
        ? existingInvoice.due_date
        : format(addDays(new Date(invoiceDate), paymentTermsDays), "yyyy-MM-dd");
    const lineItems = toPersistedLineItems(items);

    try {
      if (isEdit) {
        updateInvoice.mutate(
          {
            id: invoiceId,
            data: {
              client_id: clientId,
              project_id: projectId,
              contact_id: contactId,
              billing_address_id: billingAddressId,
              language,
              ...(() => {
                const selected = activityId !== null ? activityList?.find((a) => a.id === activityId) : undefined;
                return {
                  activity: (selected ? activityName(selected) : activity).trim(),
                  activity_id: selected ? selected.id : null,
                };
              })(),
              assignment,
              invoice_date: invoiceDate,
              due_date: dueDate,
              subtotal,
              discount_applied: discountRate > 0 ? 1 : 0,
              discount_rate: discountRate,
              discount_label: discountRate > 0 ? "Rabais culturel" : "",
              total,
              po_number: poNumber || null,
              notes,
              currency,
              exchange_rate: exchangeRate,
              chf_equivalent: chfEquivalent,
              template_id: templateId,
            },
            lineItems,
          },
          {
            onSuccess: () => {
              setFormDirty(false);
              notify.success(t.invoice_updated);
              goAfterSave(dest, invoiceId);
            },
          }
        );
      } else {
        const reference = `DRAFT-${crypto.randomUUID()}`;
        createInvoice.mutate(
          {
            data: {
              reference,
              client_id: clientId,
              project_id: projectId,
              contact_id: contactId,
              billing_address_id: billingAddressId,
              status: "draft",
              language,
              ...(() => {
                const selected = activityId !== null ? activityList?.find((a) => a.id === activityId) : undefined;
                return {
                  activity: (selected ? activityName(selected) : activity).trim(),
                  activity_id: selected ? selected.id : null,
                };
              })(),
              assignment,
              invoice_date: invoiceDate,
              due_date: dueDate,
              payment_terms_days: paymentTermsDays,
              subtotal,
              discount_applied: discountRate > 0 ? 1 : 0,
              discount_rate: discountRate,
              discount_label: discountRate > 0 ? "Rabais culturel" : "",
              total,
              po_number: poNumber || null,
              paid_date: null,
              pdf_path: null,
              from_quote_id: fromQuoteId,
              notes,
              currency,
              exchange_rate: exchangeRate,
              chf_equivalent: chfEquivalent,
              reminder_count: 0,
              last_reminder_date: null,
              template_id: templateId,
            },
            lineItems,
          },
          {
            onSuccess: async (invoiceId) => {
              if (fromQuoteId) {
                await updateQuote(fromQuoteId, { converted_to_invoice_id: invoiceId });
                queryClient.invalidateQueries({ queryKey: qk.quotes.all });
              }
              setFormDirty(false);
              notify.success(fromQuoteId ? t.quote_converted : t.invoice_created);
              goAfterSave(dest, invoiceId);
            },
          }
        );
      }
    } catch (e) {
      notify.error(t.error_save_invoice, e);
    }
  };

  return (
    <div>
      <PageHeader
        title={isEdit ? t.edit_invoice : t.new_invoice}
        back={async () => { if (await confirmIfDirty("/invoices")) navigate("/invoices"); }}
      />

      {/* Dirty tracking: text fields bubble their change events up to this div.
          Select is a custom dropdown that sends no DOM event, so each Select's
          onChange calls markDirty() itself. */}
      <FormLayout onChange={markDirty}>
        {existingInvoice && !isDraftDocument(existingInvoice) && existingInvoice.status !== "cancelled" && (
          <Callout tone="warning">{t.invoice_issued_warning}</Callout>
        )}
        {missingProfile.length > 0 && (
          <Callout
            tone="warning"
            action={
              <Button variant="outline" onClick={async () => { if (await confirmIfDirty("/profile")) navigate("/profile"); }}>
                {t.business_profile}
              </Button>
            }
          >
            {t.invoice_profile_incomplete.replace("{fields}", missingProfile.join(", "))}
          </Callout>
        )}
        {/* Template selector */}
        {invoiceTemplates && invoiceTemplates.length > 0 && (
          <FormGrid cols={2}>
            <TemplateField
              templates={invoiceTemplates}
              value={templateId}
              onChange={(id) => { markDirty(); setTemplateId(id); }}
            />
          </FormGrid>
        )}

        <FormGrid cols={2}>
          <FormField label={t.client} required error={errors.client_id}>
            <Select
              value={clientId}
              onChange={(e) => { markDirty();
                setClientId(e.target.value);
                setContactId(null);
                setBillingAddressId(null);
                setAutoSelectAddress(true);
                setProjectId(null);
                // User picked a (new) client: derive discount and language from that client
                const newClient = clients?.find((c) => c.id === e.target.value);
                setLanguage(newClient?.language ?? "FR");
                setDiscountRate(newClient?.has_discount ? newClient.discount_rate : 0);
                clearError("client_id");
              }}
              onBlur={() => setFieldError("client_id", v.validateField(clientId, invoiceSchema.client_id))}
            >
              <option value="">{t.select_client}</option>
              {pickableClients(clients, clientId).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </FormField>
          <FormField label={t.intended_for}>
            <Select
              value={contactId ?? ""}
              onChange={(e) => { markDirty(); setContactId(e.target.value ? Number(e.target.value) : null); }}
            >
              <option value="">{t.none}</option>
              {clientContacts?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.first_name} {c.last_name}{c.role ? ` — ${c.role}` : ""}
                </option>
              ))}
            </Select>
          </FormField>
          {clientId && (
            <FormField
              label={t.billing_address}
              hint={payerIssue && (
                <span className="text-[var(--color-warning-text)] inline-flex items-center gap-1">
                  <ICONS.warning size={ICON_SIZE.control} className="shrink-0" />
                  {t[QR_PAYER_WARNING[payerIssue.field]].replace("{max}", String(payerIssue.max))}
                </span>
              )}
            >
              <Select
                value={billingAddressId ?? ""}
                onChange={(e) => { markDirty(); setBillingAddressId(e.target.value ? Number(e.target.value) : null); }}
              >
                <option value="">{t.main_address}</option>
                {clientAddresses?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}{a.billing_name ? ` — ${a.billing_name}` : ""}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <FormField label={t.project_optional}>
            <Select
              value={projectId ?? ""}
              onChange={(e) => { markDirty(); setProjectId(e.target.value ? Number(e.target.value) : null); }}
            >
              <option value="">{t.none}</option>
              {clientProjects?.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </FormField>
          <FormField label={t.language}>
            <Select
              value={language}
              onChange={(e) => { markDirty(); setLanguage(e.target.value === "EN" ? "EN" : "FR"); }}
            >
              <option value="FR">{t.french}</option>
              <option value="EN">{t.english}</option>
            </Select>
          </FormField>
          <FormField label={t.date} required error={errors.invoice_date}>
            <DatePicker
              value={invoiceDate || null}
              onChange={(d) => { markDirty(); setInvoiceDate(d ?? ""); clearError("invoice_date"); }}
              onBlur={(d) => setFieldError("invoice_date", v.validateField(d ?? "", invoiceSchema.invoice_date))}
            />
          </FormField>
          <FormField
            label={t.activity}
            hint={
              // The EN invoice would print the French name — nudge at the moment of harm
              language === "EN" &&
              (() => {
                const selected = activityList?.find((a) => a.id === activityId);
                return selected && isUntranslatedActivity(selected) ? (
                  <span className="text-[var(--color-warning-text)] inline-flex items-center gap-1">
                    <ICONS.warning size={ICON_SIZE.control} /> {t.activity_untranslated}
                  </span>
                ) : null;
              })()
            }
          >
            <Select
              value={activityId !== null ? String(activityId) : activity ? "legacy" : ""}
              onChange={(e) => { markDirty();
                setActivityId(e.target.value === "legacy" || e.target.value === "" ? null : Number(e.target.value));
              }}
            >
              {(activityList ?? []).map((a) => (
                <option key={a.id} value={String(a.id)}>{activityName(a)}</option>
              ))}
              {activityId === null && activity && (
                <option value="legacy">{activity}</option>
              )}
              {activityId === null && !activity && <option value="" />}
            </Select>
          </FormField>
          <FormField label={t.assignment}>
            <Input
              value={assignment}
              onChange={(e) => setAssignment(e.target.value)}
              placeholder={t.description_work}
            />
          </FormField>
          <FormField label={t.po_number}>
            <Input
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
              placeholder="e.g. PO-12345"
            />
          </FormField>
          <FormField label={t.currency}>
            <Select
              value={currency}
              onChange={(e) => { markDirty(); setCurrency(e.target.value as Currency); }}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </FormField>
          {currency !== "CHF" && (
            <FormField label={t.chf_equivalent} error={errors.chf_equivalent} hint={rateSource}>
              <Input
                numeric
                step="0.01"
                unit="CHF"
                value={chfEquivalent}
                onChange={(e) => {
                  setChfEquivalent(Number(e.target.value));
                  setChfManualOverride(true);
                  typedChfFor.current = currency;
                  clearError("chf_equivalent");
                }}
                onBlur={() => setFieldError("chf_equivalent", v.validateField(String(chfEquivalent), invoiceSchema.chf_equivalent))}
              />
            </FormField>
          )}
        </FormGrid>

        {/* Global rate toggle */}
        <GlobalRateControl
          currency={currency}
          enabled={useGlobalRate}
          rate={globalRate}
          unit={globalUnit}
          onEnabledChange={(checked) => {
            setUseGlobalRate(checked);
            if (checked && globalRate > 0) {
              applyGlobalRate(globalRate);
            }
          }}
          onRateChange={(rate) => {
            setGlobalRate(rate);
            applyGlobalRate(rate);
          }}
          onUnitChange={(unit) => { markDirty();
            setGlobalUnit(unit);
            if (globalRate > 0) applyGlobalRate(globalRate, unit);
          }}
        />

        <LineItemsTable
          items={items}
          lineItemIds={lineItemIds}
          sensors={sensors}
          onDragEnd={(...a) => { handleDragEnd(...a); markDirty(); }}
          onAdd={() => { addItem(); markDirty(); clearError("line_items"); }}
          onRemove={(...a) => { removeItem(...a); markDirty(); clearError("line_items"); }}
          onUpdate={(...a) => { updateItem(...a); markDirty(); clearError("line_items"); }}
          subtotal={subtotal}
          discountRate={discountRate}
          discountAmount={discountAmount}
          total={total}
          currency={currency}
          hideRate={useGlobalRate}
          globalRateLabel={useGlobalRate && globalRate > 0 ? t.all_items_at_rate.replace("{rate}", String(globalRate)).replace("{currency}", currency).replace("{unit}", unitShortLabel(globalUnit)) : undefined}
          headerActions={
            <div className="flex items-center gap-2">
              {availableTasks.length > 0 && (
                <Button
                  variant="outline"
                  icon={ListTodo}
                  onClick={() => {
                    const existingDesignations = new Set(items.map((i) => i.designation));
                    const newTasks = availableTasks.filter(
                      (tk) => !existingDesignations.has(tk.title)
                    );
                    if (newTasks.length === 0) {
                      notify.info(t.all_tasks_added);
                      return;
                    }
                    const newItems = newTasks.map((tk) => makeLineItem({
                      designation: tk.title,
                    }));
                    const nonEmpty = items.filter((i) => i.designation.trim());
                    setItems(nonEmpty.length > 0 ? [...nonEmpty, ...newItems] : newItems);
                    markDirty();
                    clearError("line_items");
                  }}
                  className="text-accent-text hover:underline"
                >
                  {t.add_tasks}
                </Button>
              )}
            </div>
          }
          renderDesignation={(item, i) => (
            <DesignationInput
              value={item.designation}
              onChange={(v: string) => { updateItem(i, "designation", v); markDirty(); clearError("line_items"); }}
              tasks={availableTasks}
            />
          )}
        />

        {/* Phase 2 E2 — summary error for the line-items region (not per-cell) */}
        {errors.line_items && (
          <FieldError className="mt-0">
            {errors.line_items}
          </FieldError>
        )}

        <FormField label={t.notes}>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>

        <FormActions
          destructive={
            isEdit && existingInvoice?.status === "draft" ? (
              <ConfirmButton
                label={t.delete}
                icon={ICONS.delete}
                question={t.confirm_delete_named.replace("{name}", existingInvoice.reference)}
                onConfirm={() =>
                  deleteWithUndo(deleteInvoice, invoiceId, t.toast_invoice_deleted, () => {
                    setFormDirty(false);
                    navigate("/invoices");
                  })
                }
              />
            ) : null
          }
        >
          <Button
            variant="secondary"
            onClick={async () => {
              if (await confirmIfDirty("/invoices")) navigate("/invoices");
            }}
          >
            {t.cancel}
          </Button>
          <Button
            variant="secondary"
            icon={ICONS.preview}
            onClick={() => save("preview")}
            disabled={createInvoice.isPending || updateInvoice.isPending}
          >
            {t.save_and_preview}
          </Button>
          <Button
            onClick={() => save()}
            disabled={createInvoice.isPending || updateInvoice.isPending}
          >
            {isEdit ? t.update_invoice : t.create_invoice}
          </Button>
        </FormActions>
      </FormLayout>

    </div>
  );
}

function DesignationInput({
  value,
  onChange,
  tasks,
}: {
  value: string;
  onChange: (v: string) => void;
  tasks: { title: string }[];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const filtered = tasks.filter(
    (tk) => tk.title.toLowerCase().includes(value.toLowerCase()) && tk.title !== value
  );

  return (
    <div>
      <Input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        placeholder={t.description}
        aria-label={t.designation}
      />
      {open && filtered.length > 0 && (
        <Popover
          anchor={ref}
          onClose={() => setOpen(false)}
          autoFocus={false}
          matchWidth
          padding="menu"
          className="max-h-40 overflow-y-auto"
          role="group"
          aria-label={t.designation}
        >
          {filtered.map((tk, idx) => (
            <button
              key={`${tk.title}-${idx}`}
              type="button"
              onClick={() => {
                onChange(tk.title);
                setOpen(false);
              }}
              className={`${MENU_ITEM} cursor-pointer hover:bg-[var(--color-hover-row)]`}
            >
              {tk.title}
            </button>
          ))}
        </Popover>
      )}
    </div>
  );
}
