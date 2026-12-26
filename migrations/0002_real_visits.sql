-- Visits that stayed, from somewhere other than a data center. See REAL in src/ga4.ts.
ALTER TABLE daily ADD COLUMN real INTEGER NOT NULL DEFAULT 0;
-- Makes the next update reload the full history, so past days get the new count too.
UPDATE sync SET ok_at = NULL;
