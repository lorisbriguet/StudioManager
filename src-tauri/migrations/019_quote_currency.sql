-- A quote in another currency, as on invoices. The CHF value is worked out
-- when the quote becomes an invoice.
ALTER TABLE quotes ADD COLUMN currency TEXT NOT NULL DEFAULT 'CHF';
