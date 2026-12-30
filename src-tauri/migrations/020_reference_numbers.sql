-- The highest number given for each quote prefix ("D-2026-"), so that deleting
-- the last quote of a year doesn't hand its number to the next one. Triggers
-- keep it, whatever writes the quotes. Invoices don't need it: one that has a
-- number can't be deleted.
CREATE TABLE IF NOT EXISTS reference_numbers (
    prefix TEXT PRIMARY KEY,
    last_number INTEGER NOT NULL
);

INSERT OR IGNORE INTO reference_numbers (prefix, last_number)
SELECT substr(reference, 1, 7), MAX(CAST(substr(reference, 8) AS INTEGER))
FROM quotes
WHERE reference GLOB 'D-[0-9][0-9][0-9][0-9]-[0-9]*'
GROUP BY substr(reference, 1, 7);

CREATE TRIGGER IF NOT EXISTS quotes_number_inserted AFTER INSERT ON quotes
WHEN NEW.reference GLOB 'D-[0-9][0-9][0-9][0-9]-[0-9]*'
BEGIN
    INSERT INTO reference_numbers (prefix, last_number)
    VALUES (substr(NEW.reference, 1, 7), CAST(substr(NEW.reference, 8) AS INTEGER))
    ON CONFLICT(prefix) DO UPDATE SET last_number = MAX(last_number, excluded.last_number);
END;

CREATE TRIGGER IF NOT EXISTS quotes_number_updated AFTER UPDATE OF reference ON quotes
WHEN NEW.reference GLOB 'D-[0-9][0-9][0-9][0-9]-[0-9]*'
BEGIN
    INSERT INTO reference_numbers (prefix, last_number)
    VALUES (substr(NEW.reference, 1, 7), CAST(substr(NEW.reference, 8) AS INTEGER))
    ON CONFLICT(prefix) DO UPDATE SET last_number = MAX(last_number, excluded.last_number);
END;
