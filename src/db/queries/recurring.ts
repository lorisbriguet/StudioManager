import { getDb, validateFields } from "../index";
import { parseLocalDate, todayLocalISO } from "../../utils/localDate";
import { advanceDate } from "../../utils/recurringDates";
import type { RecurringInvoiceTemplate } from "../../types/recurring";

export async function getRecurringTemplates(): Promise<RecurringInvoiceTemplate[]> {
  const db = await getDb();
  return db.select<RecurringInvoiceTemplate[]>(
    "SELECT * FROM recurring_invoice_templates ORDER BY next_due ASC"
  );
}

export async function getRecurringTemplate(id: number): Promise<RecurringInvoiceTemplate | null> {
  const db = await getDb();
  const rows = await db.select<RecurringInvoiceTemplate[]>(
    "SELECT * FROM recurring_invoice_templates WHERE id = $1",
    [id]
  );
  return rows[0] ?? null;
}

export async function createRecurringTemplate(
  data: Omit<RecurringInvoiceTemplate, "id" | "created_at" | "updated_at">
): Promise<number> {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO recurring_invoice_templates (base_invoice_id, client_id, frequency, next_due, active)
     VALUES ($1, $2, $3, $4, $5)`,
    [data.base_invoice_id, data.client_id, data.frequency, data.next_due, data.active]
  );
  return result.lastInsertId as number;
}

export async function updateRecurringTemplate(
  id: number,
  data: Partial<Omit<RecurringInvoiceTemplate, "id" | "created_at" | "updated_at">>
): Promise<void> {
  const db = await getDb();
  const fields = Object.keys(data);
  validateFields(fields);
  const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(", ");
  const values = [id, ...fields.map((f) => data[f as keyof typeof data])];
  await db.execute(
    `UPDATE recurring_invoice_templates SET ${sets}, updated_at = datetime('now') WHERE id = $1`,
    values
  );
}

export async function deleteRecurringTemplate(id: number): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM recurring_invoice_templates WHERE id = $1", [id]);
}

/** Active templates whose next_due is today or in the past, except those of archived clients. */
export async function getDueTemplates(): Promise<RecurringInvoiceTemplate[]> {
  const db = await getDb();
  const today = todayLocalISO();
  return db.select<RecurringInvoiceTemplate[]>(
    `SELECT * FROM recurring_invoice_templates
     WHERE active = 1 AND next_due <= $1
       AND client_id NOT IN (SELECT id FROM clients WHERE archived_at IS NOT NULL)`,
    [today]
  );
}

/**
 * Move a client's templates past the dates missed while it was archived, to
 * the first one from today on: restoring a client must not create a draft for
 * each period it was away.
 */
export async function skipMissedDates(clientId: string): Promise<void> {
  const db = await getDb();
  const today = todayLocalISO();
  const rows = await db.select<(Pick<RecurringInvoiceTemplate, "id" | "frequency" | "next_due"> & { invoice_date: string })[]>(
    `SELECT r.id, r.frequency, r.next_due, i.invoice_date
     FROM recurring_invoice_templates r JOIN invoices i ON i.id = r.base_invoice_id
     WHERE r.client_id = $1 AND r.next_due < $2`,
    [clientId, today]
  );
  for (const row of rows) {
    // An unreadable date is left for the recurring check, which reports it.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.next_due)) continue;
    const anchorDay = parseLocalDate(row.invoice_date).getDate();
    let next = row.next_due;
    while (next < today) next = advanceDate(next, row.frequency, anchorDay);
    await updateRecurringTemplate(row.id, { next_due: next });
  }
}
