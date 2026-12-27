import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { ICONS, Button, DatePicker, Input, PageHeader, Select, FormField, FieldError, FormLayout, FormGrid, FormActions, Textarea } from "../components/ui";
import * as v from "../lib/validate";
import { notify } from "../lib/notify";
import { addDays, format } from "date-fns";
import { useQuote, useCreateQuote, useUpdateQuote } from "../db/hooks/useQuotes";
import { useInvoiceTemplates, useDefaultTemplate } from "../db/hooks/useInvoiceTemplates";
import { useClients, useClientAddresses } from "../db/hooks/useClients";
import { useProjects } from "../db/hooks/useProjects";
import { getProject } from "../db/queries/projects";
import { getQuoteLineItems } from "../db/queries/quotes";
import { useT } from "../i18n/useT";
import { useActivities } from "../db/hooks/useActivities";
import type { Activity } from "../types/activity";
import { makeLineItem, useLineItemForm, toPersistedLineItems, unitShortLabel, round2, computeTotals } from "../lib/lineItems";
import { LineItemsTable } from "../components/shared/LineItemsTable";
import { GlobalRateControl, TemplateField } from "../components/shared/DocumentFields";
import { currencies, type Currency } from "../lib/exchangeRate";
import { asCurrency } from "../lib/expenseCurrency";
import { useUnsavedChangesWarning } from "../hooks/useUnsavedChangesWarning";
import { useTabName } from "../hooks/useTabName";
import { documentLabel } from "../lib/draftDocument";
import { confirmIfDirty } from "../lib/dirty-guard";
import { pickableClients, type Client } from "../types/client";
import { useKeepCurrent } from "../hooks/useKeepCurrent";
import { useChangedOrMount } from "../hooks/useChanged";

// Phase 2 E2 — inline validation (additive; only fields with rules appear in
// the schema, the rest are unvalidated). "line_items" has no schema rules —
// it is a region-level check performed in save() (at least one line with a
// description and an amount) whose message renders under LineItemsTable.
type QuoteField = "client_id" | "quote_date" | "line_items";

const quoteSchema: v.FormSchema<QuoteField> = {
  client_id: [v.required],
  quote_date: [v.required, v.dateValid],
};

export function QuoteFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = !!id;
  const quoteId = Number(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // "New quote" from a project page: prefill client, project, language and discount
  const fromProjectId = (!isEdit && Number(searchParams.get("project"))) || null;

  const t = useT();
  const { data: existingQuote } = useQuote(isEdit ? quoteId : 0);
  useTabName(existingQuote && documentLabel(existingQuote, t));
  const { data: clients } = useClients();
  const { data: projects } = useProjects();
  const { data: activityList } = useActivities();
  const createQuote = useCreateQuote();
  const updateQuote = useUpdateQuote();

  // Track whether the user has made any changes to the form
  const [formDirty, setFormDirty] = useState(false);
  const formLoadedRef = useRef(false);
  const markDirty = useCallback(() => {
    if (formLoadedRef.current) setFormDirty(true);
  }, []);
  useUnsavedChangesWarning(formDirty);

  // Phase 2 E2 — field errors (blur -> validate, change -> clear, submit -> block)
  const [errors, setErrors] = useState<Partial<Record<QuoteField, string>>>({});
  const setFieldError = (field: QuoteField, msg: string | null) =>
    setErrors((e) => {
      const next = { ...e };
      if (msg) next[field] = msg;
      else delete next[field];
      return next;
    });
  const clearError = (field: QuoteField) => setFieldError(field, null);

  const { data: invoiceTemplates } = useInvoiceTemplates();
  const { data: defaultTemplate } = useDefaultTemplate();
  const [templateId, setTemplateId] = useState<number | null>(null);

  const [clientId, setClientId] = useState("");
  const [billingAddressId, setBillingAddressId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  // Per-quote language: defaults to the client's, then stored as chosen
  const [language, setLanguage] = useState<Client["language"]>("FR");
  const [quoteDate, setQuoteDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [activity, setActivity] = useState("");
  const [activityId, setActivityId] = useState<number | null>(null);
  const [assignment, setAssignment] = useState("");
  const [notes, setNotes] = useState("");
  const [currency, setCurrency] = useState<Currency>("CHF");
  const [discountRate, setDiscountRate] = useState(0);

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

  // Hydrate the form during render, once per loaded quote (the effect below
  // fetches the line items).
  if (useChangedOrMount(existingQuote, quoteId) && existingQuote) {
    setClientId(existingQuote.client_id);
    setBillingAddressId(existingQuote.billing_address_id);
    setProjectId(existingQuote.project_id);
    setLanguage(existingQuote.language === "EN" ? "EN" : "FR");
    setQuoteDate(existingQuote.quote_date);
    setActivity(existingQuote.activity);
    setActivityId(existingQuote.activity_id ?? null);
    setAssignment(existingQuote.assignment);
    setNotes(existingQuote.notes);
    setCurrency(asCurrency(existingQuote.currency) ?? "CHF");
    setDiscountRate(existingQuote.discount_rate ?? 0);
    if ("template_id" in existingQuote) {
      setTemplateId((existingQuote as { template_id?: number | null }).template_id ?? null);
    }
  }

  useEffect(() => {
    if (existingQuote) {
      formLoadedRef.current = false;
      getQuoteLineItems(quoteId).then((lineItems) => {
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
        setTimeout(() => { formLoadedRef.current = true; }, 0);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate-once per loaded quote; adding t.* would re-hydrate (and clobber edits) on locale switch. setItems is a stable setState.
  }, [existingQuote, quoteId]);

  // Default activity for new quotes
  // Only when activities load, so clearing the field does not re-fill it.
  if (useChangedOrMount(activityList, isEdit)
    && !isEdit && !activity && activityId === null && activityList && activityList.length > 0) {
    setActivityId(activityList[0].id);
  }

  // Pre-select default template for new quotes
  if (!isEdit && !templateId && defaultTemplate) {
    setTemplateId(defaultTemplate.id);
  }

  // Pre-fill from a project (once clients are loaded, for language and discount)
  // Keyed on the project: "New quote" from another project while the form
  // stays mounted pre-fills again.
  const projectPrefilledRef = useRef<number | null>(null);
  useEffect(() => {
    if (!fromProjectId || !clients || projectPrefilledRef.current === fromProjectId) return;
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
  }, [fromProjectId, clients]);

  // Arm dirty tracking for new quotes (no existing data to load)
  useEffect(() => {
    if (!isEdit && !fromProjectId) {
      setTimeout(() => { formLoadedRef.current = true; }, 0);
    }
  }, [isEdit, fromProjectId]);

  const activityName = (a: Activity) => (language === "FR" ? a.name_fr : a.name_en);
  // Newly computed money values are rounded at every boundary — these are
  // what save() persists.
  const { subtotal, discountAmount, total } = computeTotals(items, discountRate);

  const { data: clientAddresses } = useClientAddresses(clientId);
  const clientProjects = projects?.filter((p) => p.client_id === clientId);

  // Fill in the client's only address on a new document, or once the client
  // is picked by hand. An existing document keeps what it is stored with, so
  // the form never shows an address the database doesn't hold.
  // Only when the address list loads, so deselecting does not re-select.
  const [autoSelectAddress, setAutoSelectAddress] = useState(!isEdit);
  if (useChangedOrMount(clientAddresses)
    && autoSelectAddress && clientAddresses && clientAddresses.length === 1 && !billingAddressId) {
    setBillingAddressId(clientAddresses[0].id);
  }

  /** The preview takes the form's place in history, so its back arrow skips the form. */
  const goAfterSave = (dest: "list" | "preview", quoteId: number) => {
    if (dest === "preview") navigate(`/quotes/${quoteId}/preview`, { replace: true });
    else navigate("/quotes");
  };

  const save = async (dest: "list" | "preview" = "list") => {
    // Phase 2 E2 — field-level validation replaces the old toast branches
    // (toasts remain the backstop for DB failures via onError below).
    const errs = v.validateForm<QuoteField>(
      { client_id: clientId, quote_date: quoteDate },
      quoteSchema
    );
    // Region-level line-items rule: at least one line that actually bills
    // something — a description plus a non-zero amount (amount covers both
    // rate*quantity and the direct flat-amount entry the table supports).
    if (!items.some((i) => i.designation.trim() && i.amount > 0)) {
      errs.line_items = t.line_items_required;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    // On edit, keep the stored validity date unless the quote date was changed.
    const validUntil =
      isEdit && existingQuote?.valid_until && quoteDate === existingQuote.quote_date
        ? existingQuote.valid_until
        : format(addDays(new Date(quoteDate), 30), "yyyy-MM-dd");
    const lineItems = toPersistedLineItems(items);

    try {
      if (isEdit) {
        updateQuote.mutate(
          {
            id: quoteId,
            data: {
              client_id: clientId,
              project_id: projectId,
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
              quote_date: quoteDate,
              valid_until: validUntil,
              subtotal,
              discount_applied: discountRate > 0 ? 1 : 0,
              discount_rate: discountRate,
              total,
              currency,
              notes,
              template_id: templateId,
            },
            lineItems,
          },
          {
            onSuccess: () => {
              setFormDirty(false);
              notify.success(t.quote_updated);
              goAfterSave(dest, quoteId);
            },
          }
        );
      } else {
        const reference = `DRAFT-${crypto.randomUUID()}`;
        createQuote.mutate(
          {
            data: {
              reference,
              client_id: clientId,
              project_id: projectId,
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
              quote_date: quoteDate,
              valid_until: validUntil,
              subtotal,
              discount_applied: discountRate > 0 ? 1 : 0,
              discount_rate: discountRate,
              total,
              currency,
              converted_to_invoice_id: null,
              converted_to_project_id: null,
              notes,
              template_id: templateId,
            },
            lineItems,
          },
          {
            onSuccess: (newId) => {
              setFormDirty(false);
              notify.success(t.quote_created);
              goAfterSave(dest, newId);
            },
          }
        );
      }
    } catch (e) {
      notify.error(t.error_save_quote, e);
    }
  };

  return (
    <div>
      <PageHeader
        title={isEdit ? t.edit_quote : t.new_quote}
        back={async () => { if (await confirmIfDirty("/quotes")) navigate("/quotes"); }}
      />

      {/* Dirty tracking: text fields bubble their change events up to this div.
          Select is a custom dropdown that sends no DOM event, so each Select's
          onChange calls markDirty() itself. */}
      <FormLayout onChange={markDirty}>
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
                setBillingAddressId(null);
                setAutoSelectAddress(true);
                setProjectId(null);
                // User picked a (new) client: derive discount and language from that client
                const newClient = clients?.find((c) => c.id === e.target.value);
                setLanguage(newClient?.language ?? "FR");
                setDiscountRate(newClient?.has_discount ? newClient.discount_rate : 0);
                clearError("client_id");
              }}
              onBlur={() => setFieldError("client_id", v.validateField(clientId, quoteSchema.client_id))}
            >
              <option value="">{t.select_client}</option>
              {pickableClients(clients, clientId).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </FormField>
          {clientId && (
            <FormField label={t.billing_address}>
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
          <FormField label={t.date} required error={errors.quote_date}>
            <DatePicker
              value={quoteDate || null}
              onChange={(d) => { markDirty(); setQuoteDate(d ?? ""); clearError("quote_date"); }}
              onBlur={(d) => setFieldError("quote_date", v.validateField(d ?? "", quoteSchema.quote_date))}
            />
          </FormField>
          <FormField label={t.activity}>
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

        <FormActions>
          <Button
            variant="secondary"
            onClick={async () => {
              if (await confirmIfDirty("/quotes")) navigate("/quotes");
            }}
          >
            {t.cancel}
          </Button>
          <Button
            variant="secondary"
            icon={ICONS.preview}
            onClick={() => save("preview")}
            disabled={createQuote.isPending || updateQuote.isPending}
          >
            {t.save_and_preview}
          </Button>
          <Button
            onClick={() => save()}
            disabled={createQuote.isPending || updateQuote.isPending}
          >
            {isEdit ? t.update_quote : t.create_quote}
          </Button>
        </FormActions>
      </FormLayout>
    </div>
  );
}
