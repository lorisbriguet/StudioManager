import { addDays } from "date-fns";
import { confirm } from "./confirm";
import { getExchangeRate, toCHF, type Currency } from "./exchangeRate";
import { getLabels, notify } from "./notify";
import { formatDisplayDate } from "../utils/formatDate";
import { parseLocalDate, todayLocalISO, toLocalISO } from "../utils/localDate";
import type { Invoice } from "../types/invoice";

type Draft = Pick<
  Invoice,
  "invoice_date" | "payment_terms_days" | "currency" | "total" | "exchange_rate" | "chf_equivalent"
>;
/** What a send writes on the invoice. */
type SendData = Partial<Invoice> & { status: "sent" };

/** The fields of a draft dated today: due date from its terms, and that day's rate for another currency. */
async function datedToday(inv: Draft): Promise<Partial<Invoice>> {
  const today = todayLocalISO();
  const dates = {
    invoice_date: today,
    due_date: toLocalISO(addDays(parseLocalDate(today), inv.payment_terms_days ?? 30)),
  };
  const currency = (inv.currency || "CHF") as Currency;
  // A CHF equivalent that isn't the total at the stored rate was typed by hand: keep it.
  const typed = !(inv.exchange_rate > 0) || Math.abs(toCHF(inv.total, inv.exchange_rate) - inv.chf_equivalent) > 0.01;
  if (currency === "CHF" || typed) return dates;
  const rate = await getExchangeRate(currency, today);
  if (rate === null) {
    notify.warning(getLabels().exchange_rate_kept);
    return dates;
  }
  return { ...dates, exchange_rate: rate, chf_equivalent: toCHF(inv.total, rate) };
}

/**
 * Ask before sending drafts dated before today: "Date it today?", one question
 * for a whole selection. Resolves to what to write on each invoice, or null
 * when the answer is Cancel (send nothing). Drafts dated today or later are
 * never changed. Every way to send an invoice goes through this.
 */
export async function sendDataFor<D extends Draft>(drafts: D[]): Promise<((inv: D) => Promise<SendData>) | null> {
  const today = todayLocalISO();
  const old = drafts.filter((d) => d.invoice_date < today);
  let redate = false;
  if (old.length > 0) {
    const t = getLabels();
    const many = drafts.length > 1;
    const answer = await confirm({
      title: many ? t.date_today_title_many : t.date_today_title,
      message: many
        ? t.date_today_message_many.replace("{count}", String(old.length))
        : t.date_today_message.replace("{date}", formatDisplayDate(old[0].invoice_date)),
      confirmLabel: many ? t.date_today_confirm_many : t.date_today_confirm,
      extra: { label: many ? t.date_today_keep_many : t.date_today_keep, value: "keep" },
    });
    if (answer === false) return null;
    redate = answer === true;
  }
  return async (inv) => ({
    ...(redate && inv.invoice_date < today ? await datedToday(inv) : {}),
    status: "sent",
  });
}
